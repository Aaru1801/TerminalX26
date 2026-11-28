// Files: upload checks, hash integrity, path traversal, blocked names, per-worker access, deliveries.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { LIMITS } from "../../shared/limits.js";
import type { FileRef, NodeId } from "../../shared/types.js";
import { createTask, startConduit, until, type Harness } from "./helpers.js";

let h: Harness;
beforeEach(async () => void (h = await startConduit({ maxStorageBytes: 3 * 1024 * 1024 })));
afterEach(() => h.close());

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const upload = (name: string, body: Buffer | string, extra: Record<string, string> = {}) =>
  h.api("POST", "/api/files", { raw: body, headers: { "x-file-name": encodeURIComponent(name), "content-type": "application/octet-stream", ...extra } });
/** Status of an upload the server may refuse before reading the body. It closes the socket then, so a reset counts as refused. */
const uploadStatus = (name: string, body: Buffer) => upload(name, body).then((r) => r.status, (e) => (/ECONNRESET|EPIPE|other side closed|fetch failed/.test(String(e?.cause ?? e)) ? "reset" : Promise.reject(e)));
const workerHeaders = (id: NodeId) => ({ authorization: `Bearer ${h.cfg.workerTokens[id]}`, "x-conduit-node": id });
const workerGet = (id: NodeId, fileId: string) => h.api("GET", `/worker/files/${encodeURIComponent(fileId)}`, { key: null, headers: workerHeaders(id) });
const workerPost = (id: NodeId, taskId: string, name: string, body: string) =>
  h.api("POST", `/worker/tasks/${taskId}/files`, { key: null, raw: body, headers: { ...workerHeaders(id), "x-file-name": encodeURIComponent(name) } });

describe("upload", () => {
  it("stores the bytes, the size and the SHA-256, and serves them back unchanged", async () => {
    const body = Buffer.from("hello conduit\né");
    const r = await upload("notes.txt", body);
    assert.equal(r.status, 200);
    const ref: FileRef = r.json;
    assert.equal(ref.name, "notes.txt");
    assert.equal(ref.sizeBytes, body.length);
    assert.equal(ref.sha256, sha(body));
    const got = await h.api("GET", `/api/files/${ref.id}`);
    assert.equal(got.status, 200);
    assert.deepEqual(got.buf, body);
    assert.equal(sha(got.buf), ref.sha256);
  });

  it("serves files as inert attachments", async () => {
    const ref: FileRef = (await upload("evil.html", "<script>alert(1)</script>")).json;
    const got = await h.api("GET", `/api/files/${ref.id}`);
    assert.equal(got.headers.get("content-type"), "application/octet-stream");
    assert.match(got.headers.get("content-disposition")!, /^attachment; filename="evil.html"/);
    assert.match(got.headers.get("content-security-policy")!, /sandbox/);
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  });

  it("stores under a server-made name, so a traversal name never touches the path", async () => {
    for (const name of ["../../../../etc/passwd", "..\\..\\Windows\\win.ini", "/tmp/abs.txt", "a/../../b.txt", "%2e%2e%2fx.txt"]) {
      const r = await upload(name, "x");
      assert.equal(r.status, 200, name);
      assert.ok(!/[\\/]/.test(r.json.name), r.json.name);
      assert.ok(!r.json.name.startsWith(".."), r.json.name);
    }
    for (const f of readdirSync(h.cfg.dataDir)) assert.match(f, /^[0-9a-f-]{36}$/);
  });

  it("refuses secret-looking names, including disguised ones", async () => {
    for (const name of [".env", "config/.env.production", "id_rsa", "id_rsa.", "deploy.pem", "server.key ", "credentials.json", ".npmrc."]) {
      const r = await upload(name, "x");
      assert.equal(r.status, 400, name);
      assert.match(r.json.error, /secret or credential/);
    }
  });

  it("refuses private keys by content, empty files and missing names", async () => {
    const key = await upload("notes.txt", "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n");
    assert.equal(key.status, 400);
    assert.match(key.json.error, /private key/);
    assert.equal((await upload("empty.txt", "")).status, 400);
    assert.equal((await h.api("POST", "/api/files", { raw: "x" })).status, 400);
    assert.equal((await h.api("GET", "/api/files")).json.length, 0); // nothing refused was kept
    assert.equal(readdirSync(h.cfg.dataDir).length, 0);
  });

  it("refuses a file over 25 MB and stops at the storage cap", async () => {
    assert.ok([413, "reset"].includes(await uploadStatus("big.bin", Buffer.alloc(LIMITS.fileBytes + 1))));
    assert.equal(await uploadStatus("a.bin", Buffer.alloc(2 * 1024 * 1024)), 200);
    assert.ok([507, "reset"].includes(await uploadStatus("b.bin", Buffer.alloc(2 * 1024 * 1024))));
    assert.equal(readdirSync(h.cfg.dataDir).length, 1);
  });

  it("counts uploads still in flight against the storage cap", async () => {
    const two = Buffer.alloc(2 * 1024 * 1024);
    const results = await Promise.all([uploadStatus("a.bin", two), uploadStatus("b.bin", two), uploadStatus("c.bin", two)]);
    assert.equal(results.filter((s) => s === 200).length, 1, results.join(","));
    assert.equal(readdirSync(h.cfg.dataDir).length, 1);
  });

  it("matches files by words for the search box", async () => {
    await upload("landing.html", "x");
    await upload("report.md", "y");
    const q = await h.api("GET", "/api/files?q=landing");
    assert.deepEqual(q.json.map((f: FileRef) => f.name), ["landing.html"]);
  });
});

describe("worker file access", () => {
  it("lets a worker fetch only its running task's inputs", async () => {
    const young = await h.worker("sub1");
    const arnav = await h.worker("sub2");
    const input: FileRef = (await upload("spec.md", "the spec")).json;
    const other: FileRef = (await upload("private.md", "not yours")).json;
    const t = await createTask(h, { text: "build a landing page", inputFileIds: [input.id] });
    const run = await young.next("run");
    assert.deepEqual(run.task.inputFiles, [{ id: input.id, name: "spec.md", sizeBytes: 8, sha256: input.sha256 }]);

    const ok = await workerGet("sub1", input.id);
    assert.equal(ok.status, 200);
    assert.equal(sha(ok.buf), input.sha256);
    assert.equal((await workerGet("sub1", other.id)).status, 403); // not an input of its task
    assert.equal((await workerGet("sub2", input.id)).status, 403); // another laptop's task input
    assert.equal((await workerGet("sub1", "../../etc/passwd")).status, 403);

    young.done(t.id);
    await until(async () => (await h.api("GET", `/api/tasks/${t.id}`)).json.status === "done", "done");
    assert.equal((await workerGet("sub1", input.id)).status, 403); // task over: access ends
    void arnav;
  });

  it("lets a worker fetch a file only while a delivery to it is pending", async () => {
    const arnav = await h.worker("sub2");
    const ref: FileRef = (await upload("report.md", "young's report")).json;
    assert.equal((await workerGet("sub2", ref.id)).status, 403);
    const sending = h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } });
    const msg = await arnav.next("file.deliver");
    assert.equal((await workerGet("sub3", ref.id)).status, 403); // the delivery is to Arnav, not Randeep
    const got = await workerGet("sub2", ref.id);
    assert.equal(got.status, 200);
    arnav.send({ type: "file.received", deliveryId: msg.deliveryId, ok: true, savedAs: "report.md", sha256: sha(got.buf) });
    const d = (await sending).json;
    assert.equal(d.status, "delivered");
    assert.equal(d.savedAs, "report.md");
    assert.equal((await workerGet("sub2", ref.id)).status, 403);
  });
});

describe("worker output upload", () => {
  it("accepts files only for that worker's own running task", async () => {
    const young = await h.worker("sub1");
    await h.worker("sub2");
    const t = await createTask(h, { text: "build a landing page" });
    await young.next("run");
    assert.equal((await workerPost("sub2", t.id, "x.md", "forged")).status, 403);
    assert.equal((await workerPost("sub1", "00000000-0000-4000-8000-000000000000", "x.md", "x")).status, 403);
    const ok = await workerPost("sub1", t.id, "landing.html", "<h1>hi</h1>");
    assert.equal(ok.status, 200);
    assert.equal(ok.json.fromNodeId, "sub1");
    assert.equal(ok.json.taskId, t.id);
    assert.equal((await workerPost("sub1", t.id, ".env", "SECRET=1")).status, 400);
    young.done(t.id);
    await until(async () => (await h.api("GET", `/api/tasks/${t.id}`)).json.status === "done", "done");
    assert.equal((await workerPost("sub1", t.id, "late.md", "x")).status, 403);
    const task = (await h.api("GET", `/api/tasks/${t.id}`)).json;
    assert.deepEqual(task.outputFiles.map((f: FileRef) => f.name), ["landing.html"]);
  });
});

describe("delivery", () => {
  it("fails when the saved file's hash does not match", async () => {
    const arnav = await h.worker("sub2");
    const ref: FileRef = (await upload("report.md", "real")).json;
    const sending = h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } });
    const msg = await arnav.next("file.deliver");
    assert.equal(msg.file.sha256, ref.sha256);
    arnav.send({ type: "file.received", deliveryId: msg.deliveryId, ok: true, savedAs: "report.md", sha256: sha("tampered") });
    const d = (await sending).json;
    assert.equal(d.status, "failed");
    assert.match(d.error, /hash did not match/);
  });

  it("ignores a confirmation from a different worker", async () => {
    const arnav = await h.worker("sub2");
    const young = await h.worker("sub1");
    const ref: FileRef = (await upload("report.md", "real")).json;
    const sending = h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } });
    const msg = await arnav.next("file.deliver");
    young.send({ type: "file.received", deliveryId: msg.deliveryId, ok: true, sha256: ref.sha256 });
    arnav.send({ type: "file.received", deliveryId: msg.deliveryId, ok: false, error: "disk full" });
    const d = (await sending).json;
    assert.equal(d.status, "failed");
    assert.equal(d.error, "disk full");
  });

  it("sanitizes the saved name a worker reports", async () => {
    const arnav = await h.worker("sub2");
    const ref: FileRef = (await upload("report.md", "real")).json;
    const sending = h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } });
    const msg = await arnav.next("file.deliver");
    arnav.send({ type: "file.received", deliveryId: msg.deliveryId, ok: true, savedAs: "../../evil<>.md", sha256: ref.sha256 });
    assert.equal((await sending).json.savedAs, "evil__.md");
  });

  it("fails when the receiver disconnects, and refuses an offline receiver", async () => {
    const arnav = await h.worker("sub2");
    const ref: FileRef = (await upload("report.md", "real")).json;
    const sending = h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } });
    await arnav.next("file.deliver");
    arnav.ws.close();
    const d = (await sending).json;
    assert.equal(d.status, "failed");
    assert.match(d.error, /disconnected/);
    const offline = await h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub3" } });
    assert.equal(offline.status, 409);
    assert.equal((await h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "nobody" } })).status, 400);
    assert.equal((await h.api("POST", "/api/files/nope/send", { body: { nodeId: "sub2" } })).status, 404);
  });

  it("sends \"Young's report to Arnav\" through /api/commands", async () => {
    const young = await h.worker("sub1");
    const arnav = await h.worker("sub2");
    const t = await createTask(h, { text: "Young, write a report on the codebase" });
    await young.next("run");
    await workerPost("sub1", t.id, "report.md", "# Report");
    young.done(t.id);
    const cmd = h.api("POST", "/api/commands", { body: { text: "Send Young's report to Arnav", source: "voice" } });
    const msg = await arnav.next("file.deliver");
    assert.equal(msg.file.name, "report.md");
    arnav.send({ type: "file.received", deliveryId: msg.deliveryId, ok: true, savedAs: "report.md", sha256: msg.file.sha256 });
    const r = (await cmd).json;
    assert.equal(r.kind, "file.send");
    assert.equal(r.message, "Sent report.md to Arnav.");
  });

  it("asks which file when several match, and says when none do", async () => {
    await upload("notes-a.md", "a");
    await upload("notes-b.md", "b");
    const several = (await h.api("POST", "/api/commands", { body: { text: "send the notes to Arnav", source: "voice" } })).json;
    assert.equal(several.kind, "clarify");
    assert.equal(several.options.length, 2);
    const none = (await h.api("POST", "/api/commands", { body: { text: "send budget.xlsx to Arnav", source: "voice" } })).json;
    assert.equal(none.kind, "error");
  });
});
