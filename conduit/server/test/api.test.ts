import assert from "node:assert/strict";
import { request } from "node:http";
import { mock, test } from "node:test";
import { WORKER_CLOSE } from "../../shared/types.js";
import { closed, events, sha, sleep, start, tryWs, until, worker, type Env } from "./api-helpers.js";

async function withEnv(fn: (env: Env) => Promise<void>) {
  const env = await start();
  try {
    await fn(env);
  } finally {
    await env.close();
  }
}

const upload = (env: Env, name: string, body: string) =>
  env.api("/api/files", { method: "POST", headers: { "x-file-name": encodeURIComponent(name) }, body });

test("auth: health open, key required, 429 after repeated failures", () =>
  withEnv(async (env) => {
    assert.equal((await fetch(env.base + "/api/health")).status, 200);
    assert.equal((await fetch(env.base + "/api/nodes")).status, 401);
    assert.equal((await fetch(env.base + "/api/nodes", { headers: { "x-conduit-key": "wrong".repeat(10) } })).status, 401);
    assert.equal((await env.api("/api/nodes")).status, 200);
    let status = 0;
    for (let i = 0; i < 12 && status !== 429; i++) status = (await fetch(env.base + "/api/nodes")).status;
    assert.equal(status, 429);
  }));

test("auth: /ws needs a single-use, unexpired ticket", () =>
  withEnv(async (env) => {
    assert.equal(await tryWs(`${env.wsBase}/ws`), 401);
    const { ticket } = await (await env.api("/api/ws-ticket", { method: "POST" })).json();
    assert.equal(await tryWs(`${env.wsBase}/ws?ticket=${ticket}`), "open");
    assert.equal(await tryWs(`${env.wsBase}/ws?ticket=${ticket}`), 401);
    const { ticket: t2 } = await (await env.api("/api/ws-ticket", { method: "POST" })).json();
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 31_000 });
    try {
      assert.equal(await tryWs(`${env.wsBase}/ws?ticket=${t2}`), 401);
    } finally {
      mock.timers.reset();
    }
  }));

test("auth: worker hello is checked per node", () =>
  withEnv(async (env) => {
    const wrong = await worker(env, "sub1", { token: "f".repeat(48) });
    assert.equal(wrong.rejectedWith, WORKER_CLOSE.rejected);
    const impostor = await worker(env, "sub1", { helloAs: "sub2" }); // sub1's token, claims sub2
    assert.equal(impostor.rejectedWith, WORKER_CLOSE.rejected);
    const real = await worker(env, "sub1");
    assert.equal(real.rejectedWith, null);
    const twin = await worker(env, "sub1");
    assert.equal(twin.rejectedWith, WORKER_CLOSE.alreadyConnected);
    assert.equal((await env.node("sub1")).status, "online");
    real.close();
  }));

test("input limits: bad bodies get 400 and never crash the server", () =>
  withEnv(async (env) => {
    assert.equal((await env.post("/api/tasks", { text: "x".repeat(4001), source: "text" })).status, 400);
    assert.equal((await env.post("/api/tasks", { text: "hi", source: "email" })).status, 400);
    assert.equal((await env.post("/api/tasks", { text: "hi", source: "text", size: "XL" })).status, 400);
    assert.equal((await env.post("/api/tasks", { text: "hi", source: "text", nodeId: "sub9" })).status, 400);
    const bad = await env.api("/api/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(env.base + "/api/health")).status, 200);

    const w = await worker(env, "sub1");
    w.send("this is not json");
    w.send({ type: "log", taskId: { evil: true }, line: 42 });
    w.send({ type: "done" });
    w.send(null as unknown as string);
    w.ws.send("x".repeat(300 * 1024)); // over the worker message cap
    await closed(w.ws);
    assert.equal((await fetch(env.base + "/api/health")).status, 200);
  }));

test("lifecycle: run, logs, then task.done once with spokenSummary", () =>
  withEnv(async (env) => {
    const ev = await events(env);
    const w = await worker(env, "sub1");
    const t = await env.task("Young, build the landing page");
    const run = await w.next((m) => m.type === "run");
    assert.equal(run.task.id, t.id);
    w.send({ type: "log", taskId: t.id, line: "step one" });
    w.send({ type: "done", taskId: t.id, result: "Built the landing page." });
    const done = await ev.next((m) => m.type === "task.done" && m.data.id === t.id);
    assert.ok(done.data.spokenSummary && done.data.spokenSummary.includes("Young"));
    w.send({ type: "done", taskId: t.id, result: "again" });
    await sleep(200);
    assert.equal(ev.msgs.filter((m) => m.type === "task.done" && m.data.id === t.id).length, 1);
    const got = await env.getTask(t.id);
    assert.equal(got.status, "done");
    assert.deepEqual(got.logs, ["step one"]);
    assert.ok(ev.msgs.some((m) => m.type === "task.log" && m.data.line === "step one"));
    ev.close();
    w.close();
  }));

test("queue: oldest eligible first; a pinned blocked task does not block others", () =>
  withEnv(async (env) => {
    const w = await worker(env, "sub1");
    const pinned = await env.task("Arnav, write tests for the parser"); // sub2 is offline
    const a = await env.task("build the landing page");
    const b = await env.task("build the admin page");
    assert.equal((await env.getTask(pinned.id)).status, "queued");
    assert.equal((await env.getTask(a.id)).status, "running");
    assert.equal((await env.getTask(b.id)).status, "queued");
    w.send({ type: "done", taskId: a.id, result: "ok" });
    await until(async () => (await env.getTask(b.id)).status === "running");
    assert.equal((await env.getTask(pinned.id)).status, "queued");
    assert.equal((await env.getTask(pinned.id)).nodeId, "sub2");
    w.close();
  }));

test("cancel: node stays busy until the worker confirms, then the next task runs", () =>
  withEnv(async (env) => {
    const w = await worker(env, "sub1");
    const a = await env.task("Young, build page A");
    const b = await env.task("Young, build page B");
    await w.next((m) => m.type === "run" && m.task.id === a.id);
    assert.equal((await (await env.api(`/api/tasks/${a.id}/cancel`, { method: "POST" })).json()).status, "cancelled");
    await w.next((m) => m.type === "cancel" && m.taskId === a.id);
    const n = await env.node("sub1");
    assert.equal(n.status, "busy");
    assert.equal(n.currentTaskId, a.id);
    assert.equal((await env.getTask(b.id)).status, "queued");
    w.send({ type: "failed", taskId: a.id, error: "killed" });
    await w.next((m) => m.type === "run" && m.task.id === b.id);
    assert.equal((await env.getTask(b.id)).status, "running");
    assert.equal((await env.getTask(a.id)).status, "cancelled");
    w.close();
  }));

test("disconnect: a task interrupted by a dropped worker fails and is not rerun", () =>
  withEnv(async (env) => {
    const w = await worker(env, "sub1");
    const t = await env.task("Young, build the page");
    await w.next((m) => m.type === "run");
    w.close();
    await until(async () => (await env.getTask(t.id)).status === "failed");
    assert.match((await env.getTask(t.id)).result, /disconnected/);
    const w2 = await worker(env, "sub1");
    await sleep(200);
    assert.equal(w2.msgs.filter((m) => m.type === "run").length, 0);
    assert.equal((await env.getTask(t.id)).status, "failed");
    w2.close();
  }));

test("files: upload, download headers, refused names and content, sanitizing", () =>
  withEnv(async (env) => {
    const body = "hello conduit\n";
    const ref = await (await upload(env, "notes.txt", body)).json();
    assert.equal(ref.sha256, sha(body));
    const dl = await env.api(`/api/files/${ref.id}`);
    assert.equal(dl.headers.get("content-type"), "application/octet-stream");
    assert.match(dl.headers.get("content-disposition") ?? "", /^attachment;/);
    assert.equal(await dl.text(), body);
    for (const name of [".env", "id_rsa", "x.pem"]) assert.equal((await upload(env, name, "data")).status, 400, name);
    const key = "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n";
    assert.equal((await upload(env, "harmless.txt", key)).status, 400);
    assert.equal((await (await upload(env, "../../etc/passwd", "root")).json()).name, "passwd");
    assert.equal((await (await upload(env, "CON.txt", "x")).json()).name, "_CON.txt");
  }));

test("files: over 25 MB is refused with 413", () =>
  withEnv(async (env) => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(env.base + "/api/files", {
        method: "POST",
        headers: { "x-conduit-key": env.cfg.apiKey, "x-file-name": "big.bin", "content-length": String(26 * 1024 * 1024) },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
        req.destroy();
      });
      req.on("error", reject);
      req.write(Buffer.alloc(64 * 1024));
    });
    assert.equal(status, 413);
    assert.equal((await fetch(env.base + "/api/health")).status, 200);
  }));

test("worker file access is limited to its own files and tasks", () =>
  withEnv(async (env) => {
    const ref = await (await upload(env, "plan.txt", "secret plan")).json();
    const w1 = await worker(env, "sub1");
    const w2 = await worker(env, "sub2");
    assert.equal((await fetch(`${env.base}/worker/files/${ref.id}`, { headers: w1.auth })).status, 403);
    assert.equal(
      (await fetch(`${env.base}/worker/files/${ref.id}`, { headers: { ...w1.auth, authorization: "Bearer " + "0".repeat(48) } })).status,
      401,
    );
    const t = await env.task("Young, build from the plan", { inputFileIds: [ref.id] });
    await w1.next((m) => m.type === "run");
    assert.equal((await fetch(`${env.base}/worker/files/${ref.id}`, { headers: w1.auth })).status, 200);
    assert.equal((await fetch(`${env.base}/worker/files/${ref.id}`, { headers: w2.auth })).status, 403);
    const up = (w: typeof w1, taskId: string) =>
      fetch(`${env.base}/worker/tasks/${taskId}/files`, { method: "POST", headers: { ...w.auth, "x-file-name": "out.txt" }, body: "out" });
    assert.equal((await up(w2, t.id)).status, 403);
    const ok = await up(w1, t.id);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).fromNodeId, "sub1");
    w1.send({ type: "done", taskId: t.id, result: "ok" });
    await until(async () => (await env.getTask(t.id)).status === "done");
    assert.equal((await up(w1, t.id)).status, 403); // no longer running
    w1.close();
    w2.close();
  }));

test("delivery: confirmed hash delivers, wrong hash fails, offline is 409", () =>
  withEnv(async (env) => {
    const ref = await (await upload(env, "report.md", "# Report\n")).json();
    const good = await worker(env, "sub2", { autoReceive: "ok" });
    const d1 = await (await env.post(`/api/files/${ref.id}/send`, { nodeId: "sub2" })).json();
    assert.equal(d1.status, "delivered");
    assert.equal(d1.savedAs, "report.md");
    const bad = await worker(env, "sub3", { autoReceive: "badhash" });
    const d2 = await (await env.post(`/api/files/${ref.id}/send`, { nodeId: "sub3" })).json();
    assert.equal(d2.status, "failed");
    assert.match(d2.error, /hash/);
    assert.equal((await env.post(`/api/files/${ref.id}/send`, { nodeId: "sub4" })).status, 409);
    good.close();
    bad.close();
  }));

/** Puts files made by Young (sub1) into storage through real tasks. */
async function youngMakes(env: Env, names: string[]) {
  const w = await worker(env, "sub1");
  for (const name of names) {
    const t = await env.task(`Young, write the ${name}`);
    await w.next((m) => m.type === "run" && m.task.id === t.id);
    const r = await fetch(`${env.base}/worker/tasks/${t.id}/files`, { method: "POST", headers: { ...w.auth, "x-file-name": name }, body: name });
    assert.equal(r.status, 200);
    w.send({ type: "done", taskId: t.id, result: "ok" });
    await until(async () => (await env.getTask(t.id)).status === "done");
  }
  return w;
}

test("commands: two matching files ask which one", () =>
  withEnv(async (env) => {
    const w = await youngMakes(env, ["report.md", "report-v2.md"]);
    const r = await (await env.post("/api/commands", { text: "send Young's report to Arnav", source: "voice" })).json();
    assert.equal(r.kind, "clarify");
    assert.equal(r.toNodeId, "sub2");
    assert.equal(r.options.length, 2);
    w.close();
  }));

test("commands: one matching file is sent", () =>
  withEnv(async (env) => {
    const w = await youngMakes(env, ["report.md"]);
    const arnav = await worker(env, "sub2", { autoReceive: "ok" });
    const r = await (await env.post("/api/commands", { text: "send Young's report to Arnav", source: "voice" })).json();
    assert.equal(r.kind, "file.send");
    assert.equal(r.file.name, "report.md");
    assert.equal(r.delivery.status, "delivered");
    w.close();
    arnav.close();
  }));
