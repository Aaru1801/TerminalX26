// The real worker.js (fake mode, no Claude Code) against a real server: inputs, outputs, cancel, timeout.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, afterEach, before, describe, it } from "node:test";
import type { FileRef, NodeId, Task } from "../../shared/types.js";
import { createTask, getTask, nodeOf, startConduit, until, type Harness } from "./helpers.js";

const WORKER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../worker/worker.js");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

let h: Harness;
let workspace: string;
let child: ChildProcess | null = null;
let output = "";

before(async () => void (h = await startConduit()));
after(() => h.close());
afterEach(async () => {
  // A child killed by a signal keeps exitCode null and sets signalCode, and its "exit" event may already have fired.
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((r) => child!.once("exit", r));
    child.kill();
    await exited;
  }
  child = null;
  rmSync(workspace, { recursive: true, force: true });
  await until(() => h.conduit.nodes.every((n) => n.status === "offline"), "workers gone");
});

async function startWorker(id: NodeId, env: Record<string, string> = {}) {
  workspace = mkdtempSync(path.join(os.tmpdir(), "conduit-ws-"));
  output = "";
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CONDUIT_")));
  child = spawn(process.execPath, [WORKER, "--mc", h.base, "--fake"], {
    env: { ...clean, CONDUIT_NODE_ID: id, CONDUIT_WORKER_TOKEN: h.cfg.workerTokens[id], CONDUIT_WORKSPACE: workspace, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  await until(() => nodeOf(h, id).status === "online", `${id} worker online. Output:\n${output}`, 8000);
}

const finished = (id: string, timeoutMs = 15_000) =>
  until(async () => { const t = await getTask(h, id); return t.status !== "queued" && t.status !== "running" ? t : null; }, "task finished", timeoutMs);

describe("real worker in fake mode", () => {
  it("downloads inputs, checks their hash, and sends outbox files back", { timeout: 30_000 }, async () => {
    await startWorker("sub1");
    const input = Buffer.from("# Spec\nmake it nice\n");
    const ref: FileRef = (await h.api("POST", "/api/files", { raw: input, headers: { "x-file-name": "spec.md" } })).json;
    const t = await createTask(h, { text: "Young, write a report about the spec", inputFileIds: [ref.id] });
    const done: Task = await finished(t.id);
    assert.equal(done.status, "done", done.result ?? "");
    assert.match(done.result!, /\[fake\] Completed/);
    assert.ok(done.logs.some((l) => l === "received input spec.md"));
    assert.deepEqual(done.outputFiles.map((f) => f.name), ["report.md"]);
    const saved = readFileSync(path.join(workspace, "inbox", t.id, "spec.md"));
    assert.equal(sha(saved), ref.sha256);
    const out = await h.api("GET", `/api/files/${done.outputFiles[0].id}`);
    assert.equal(sha(out.buf), done.outputFiles[0].sha256);
    assert.equal(nodeOf(h, "sub1").status, "online");
  });

  it("receives a delivered file into inbox/shared without overwriting", { timeout: 30_000 }, async () => {
    await startWorker("sub2");
    const ref: FileRef = (await h.api("POST", "/api/files", { raw: "v1", headers: { "x-file-name": "report.md" } })).json;
    const d1 = (await h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } })).json;
    const d2 = (await h.api("POST", `/api/files/${ref.id}/send`, { body: { nodeId: "sub2" } })).json;
    assert.equal(d1.status, "delivered", d1.error);
    assert.equal(d1.savedAs, "report.md");
    assert.equal(d2.savedAs, "report (1).md");
    assert.deepEqual(readdirSync(path.join(workspace, "inbox", "shared")).sort(), ["report (1).md", "report.md"]);
  });

  it("cancels: the node stays busy until the worker confirms, then frees", { timeout: 30_000 }, async () => {
    await startWorker("sub2");
    const t = await createTask(h, { text: "fix the login bug" });
    await until(() => nodeOf(h, "sub2").currentTaskId === t.id, "running");
    const r = await h.api("POST", `/api/tasks/${t.id}/cancel`);
    assert.equal(r.json.status, "cancelled");
    await until(() => nodeOf(h, "sub2").status === "online", "freed after confirmation", 8000);
    assert.equal((await getTask(h, t.id)).status, "cancelled");
  });

  it("times out a task that runs too long and reports it as failed", { timeout: 30_000 }, async () => {
    await startWorker("sub2", { CONDUIT_TASK_TIMEOUT_MS: "800" });
    const t = await createTask(h, { text: "fix the login bug" });
    const done = await finished(t.id);
    assert.equal(done.status, "failed");
    assert.match(done.result!, /Timed out after 1 s/);
    await until(() => nodeOf(h, "sub2").status === "online", "freed after timeout");
  });

  it("runs only allowlisted shell commands, with npm test off by default", { timeout: 30_000 }, async () => {
    await startWorker("sub3");
    const disk = await finished((await createTask(h, { text: "check disk usage" })).id);
    assert.equal(disk.status, "done", disk.result ?? "");
    assert.match(disk.result!, /^Disk: .* GB free of/);
    const tests = await finished((await createTask(h, { text: "Randeep, run the tests" })).id);
    assert.equal(tests.status, "failed");
    assert.match(tests.result!, /npm test is disabled/);
  });

  it("fails the task, not reruns it, when the worker process dies", { timeout: 30_000 }, async () => {
    await startWorker("sub2");
    const t = await createTask(h, { text: "fix the login bug" });
    await until(() => nodeOf(h, "sub2").currentTaskId === t.id, "running");
    child!.kill("SIGKILL");
    const done = await finished(t.id);
    assert.equal(done.status, "failed");
    assert.match(done.result!, /not rerun/);
  });
});
