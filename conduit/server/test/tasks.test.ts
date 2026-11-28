// Task lifecycle over a real server: routing, queue order, cancel, disconnect, timeout, limits, reset.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { LIMITS } from "../../shared/limits.js";
import { WORKER_CLOSE } from "../../shared/types.js";
import { createTask, getTask, nodeOf, sleep, startConduit, until, type FakeWorker, type Harness } from "./helpers.js";

let h: Harness;
beforeEach(async () => void (h = await startConduit({ taskTimeoutMs: 600, workerSilentMs: 400 })));
afterEach(() => h.close());

/** Keeps a worker alive past the silent-worker sweep. */
function keepAlive(...ws: FakeWorker[]) {
  const t = setInterval(() => ws.forEach((w) => w.ws.readyState === 1 && w.heartbeat()), 100);
  return () => clearInterval(t);
}

describe("lifecycle", () => {
  it("routes, runs, streams logs and finishes with a spoken summary", async () => {
    const w = await h.worker("sub1");
    const stop = keepAlive(w);
    try {
      const t = await createTask(h, { text: "build a landing page for the demo" });
      assert.equal(t.size, "BT");
      assert.equal(t.sizeSource, "keywords");
      assert.equal(t.kind, "agent");
      const run = await w.next("run");
      assert.equal(run.task.id, t.id);
      assert.equal(run.task.command, null);
      assert.equal((await getTask(h, t.id)).status, "running");
      assert.equal(nodeOf(h, "sub1").status, "busy");
      w.send({ type: "log", taskId: t.id, line: "step 1\u0007\u001b[31m" });
      w.done(t.id, "Built landing.html\nmore");
      const done = await until(async () => { const x = await getTask(h, t.id); return x.spokenSummary ? x : null; }, "summary");
      assert.equal(done.status, "done");
      assert.deepEqual(done.logs, ["step 1[31m"]); // control characters stripped
      assert.equal(done.spokenSummary, "Young finished the task. Built landing.html");
      assert.equal(nodeOf(h, "sub1").status, "online");
      assert.equal(nodeOf(h, "sub1").currentTaskId, null);
    } finally { stop(); }
  });

  it("sends only the allowlisted command id for shell tasks", async () => {
    const w = await h.worker("sub3");
    const t = await createTask(h, { text: "check disk usage; rm -rf ~" });
    const run = await w.next("run");
    assert.equal(t.kind, "shell");
    assert.equal(run.task.command, "disk-usage");
    assert.equal((await h.api("POST", "/api/tasks", { body: { text: "delete my files", source: "text", kind: "shell" } })).status, 400);
  });

  it("pins to a named machine and waits for it instead of spilling", async () => {
    const young = await h.worker("sub1");
    const arnav = await h.worker("sub2");
    const stop = keepAlive(young, arnav);
    try {
      const a = await createTask(h, { text: "Young, build a landing page" });
      await young.next("run");
      const b = await createTask(h, { text: "Young, refactor the auth module" });
      assert.equal(b.status, "queued");
      assert.equal(b.nodeId, "sub1");
      assert.match(b.reason, /your choice/);
      assert.equal(await arnav.receives("run", 200), false); // did not spill to Arnav
      young.done(a.id);
      const run = await young.next("run");
      assert.equal(run.task.id, b.id);
    } finally { stop(); }
  });

  it("does not pin on a mentioned name, and notes a bare Aarav", async () => {
    const arnav = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the young-user bug" });
    assert.equal(t.nodeId, "sub2");
    const run = await arnav.next("run");
    assert.equal(run.task.id, t.id);
    const r = await createTask(h, { text: "Aarav, write tests for utils" });
    assert.match(r.reason, /could be Aarav B or Aarav D/);
  });

  it("uses the MC only when it is named", async () => {
    const mc = await h.worker("mc");
    const t = await createTask(h, { text: "list the TODOs" });
    assert.equal(t.status, "queued");
    assert.equal(await mc.receives("run", 200), false);
    const named = await createTask(h, { text: "list the TODOs", nodeId: "mc" });
    assert.equal((await mc.next("run")).task.id, named.id);
  });
});

describe("queue", () => {
  it("starts the oldest queued task first", async () => {
    const t1 = await createTask(h, { text: "fix bug one" });
    const t2 = await createTask(h, { text: "fix bug two" });
    const t3 = await createTask(h, { text: "fix bug three" });
    const w = await h.worker("sub2");
    const stop = keepAlive(w);
    try {
      const order: string[] = [];
      for (let i = 0; i < 3; i++) {
        const run = await w.next("run");
        order.push(run.task.id);
        w.done(run.task.id);
      }
      assert.deepEqual(order, [t1.id, t2.id, t3.id]);
    } finally { stop(); }
  });

  it("never lets a blocked pinned task block the others", async () => {
    const pinned = await createTask(h, { text: "Randeep, list the TODOs" }); // Randeep is offline
    const free = await createTask(h, { text: "fix the login bug" });
    const w = await h.worker("sub2");
    const run = await w.next("run");
    assert.equal(run.task.id, free.id);
    assert.equal((await getTask(h, pinned.id)).status, "queued");
  });

  it("refuses new tasks when too many are waiting", async () => {
    for (let i = 0; i < LIMITS.tasksQueuedMax; i++) {
      const r = await h.api("POST", "/api/tasks", { body: { text: `fix bug ${i}`, source: "text" }, headers: { "cf-connecting-ip": `q${i % 50}` } });
      assert.equal(r.status, 200);
    }
    const over = await h.api("POST", "/api/tasks", { body: { text: "one more", source: "text" }, headers: { "cf-connecting-ip": "q-last" } });
    assert.equal(over.status, 429);
  });
});

describe("cancel", () => {
  it("cancels a queued task without involving any worker", async () => {
    const t = await createTask(h, { text: "fix the bug" });
    const r = await h.api("POST", `/api/tasks/${t.id}/cancel`);
    assert.equal(r.json.status, "cancelled");
    const w = await h.worker("sub2");
    assert.equal(await w.receives("run", 200), false);
  });

  it("keeps the machine busy until the worker confirms the stop", async () => {
    const w = await h.worker("sub2");
    const stop = keepAlive(w);
    try {
      const t = await createTask(h, { text: "fix the bug" });
      await w.next("run");
      const next = await createTask(h, { text: "fix another bug" });
      const r = await h.api("POST", `/api/tasks/${t.id}/cancel`);
      assert.equal(r.json.status, "cancelled");
      assert.equal((await w.next("cancel")).taskId, t.id);
      assert.equal(nodeOf(h, "sub2").status, "busy");
      assert.equal(await w.receives("run", 200), false); // nothing new lands on a laptop still stopping
      w.failed(t.id, "Cancelled");
      assert.equal((await w.next("run")).task.id, next.id);
      assert.equal((await getTask(h, t.id)).status, "cancelled"); // the late "failed" did not overwrite it
    } finally { stop(); }
  });

  it("ignores a late done for a cancelled task", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    await h.api("POST", `/api/tasks/${t.id}/cancel`);
    w.done(t.id, "I finished anyway");
    await until(() => nodeOf(h, "sub2").status === "online", "released");
    const after = await getTask(h, t.id);
    assert.equal(after.status, "cancelled");
    assert.notEqual(after.result, "I finished anyway");
  });

  it("does nothing to a finished task", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    w.done(t.id);
    await until(async () => (await getTask(h, t.id)).status === "done", "done");
    assert.equal((await h.api("POST", `/api/tasks/${t.id}/cancel`)).json.status, "done");
    assert.equal((await h.api("POST", "/api/tasks/nope/cancel")).status, 404);
  });
});

describe("worker reports", () => {
  it("ignore reports on another node's task", async () => {
    const young = await h.worker("sub1");
    const arnav = await h.worker("sub2");
    const t = await createTask(h, { text: "build a landing page" });
    await young.next("run");
    arnav.done(t.id, "forged");
    arnav.send({ type: "log", taskId: t.id, line: "forged log" });
    await sleep(100);
    const now = await getTask(h, t.id);
    assert.equal(now.status, "running");
    assert.deepEqual(now.logs, []);
  });

  it("survive junk messages", async () => {
    const w = await h.worker("sub2");
    for (const junk of ["not json", "null", "[]", '{"type":5}', '{"type":"done"}', '{"type":"heartbeat","cpu":"x","ramUsedGb":1e99}'])
      w.ws.send(junk);
    await sleep(100);
    assert.equal(w.ws.readyState, 1);
    assert.equal(nodeOf(h, "sub2").cpu, 0);
    assert.equal(nodeOf(h, "sub2").ramUsedGb, 4096);
  });
});

describe("disconnect", () => {
  it("fails the running task and never reruns it", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    w.ws.close();
    const failed = await until(async () => { const x = await getTask(h, t.id); return x.status === "failed" ? x : null; }, "failed");
    assert.match(failed.result!, /disconnected during the task. It was not rerun/);
    assert.equal(nodeOf(h, "sub2").status, "offline");
    const again = await h.worker("sub2");
    assert.equal(await again.receives("run", 300), false);
  });

  it("drops a silent worker and fails its task", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    const closed = await w.closed; // no heartbeats sent
    assert.equal(closed.code, WORKER_CLOSE.silent);
    await until(async () => (await getTask(h, t.id)).status === "failed", "failed after silence");
  });

  it("frees a cancelled task's machine when the worker drops instead of confirming", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    await h.api("POST", `/api/tasks/${t.id}/cancel`);
    w.ws.terminate();
    await until(() => nodeOf(h, "sub2").status === "offline" && !nodeOf(h, "sub2").currentTaskId, "freed");
  });
});

describe("timeout", () => {
  it("fails a task the worker never finishes, and keeps the machine busy until the worker confirms", async () => {
    const w = await h.worker("sub2");
    const stop = keepAlive(w);
    try {
      const t = await createTask(h, { text: "fix the bug" });
      await w.next("run");
      const queued = await createTask(h, { text: "fix another bug" });
      const cancel = await w.next("cancel", undefined, 2000);
      assert.equal(cancel.taskId, t.id);
      const failed = await getTask(h, t.id);
      assert.equal(failed.status, "failed");
      assert.match(failed.result!, /did not finish within/);
      assert.equal(nodeOf(h, "sub2").status, "busy");
      w.failed(t.id, "Timed out");
      assert.equal((await w.next("run")).task.id, queued.id);
    } finally { stop(); }
  });
});

describe("input limits", () => {
  it("rejects bad task bodies with 400", async () => {
    const bad: unknown[] = [
      null, [], "text", {}, { text: "" }, { text: "   " }, { text: "x", source: "phone" },
      { text: "x".repeat(LIMITS.taskTextChars + 1), source: "text" },
      { text: "x", source: "text", size: "XL" }, { text: "x", source: "text", kind: "root" },
      { text: "x", source: "text", nodeId: "sub9" }, { text: "x", source: "text", inputFileIds: "abc" },
      { text: "x", source: "text", inputFileIds: [1] }, { text: "x", source: "text", inputFileIds: ["nope"] },
      { text: "x", source: "text", inputFileIds: Array.from({ length: LIMITS.filesPerTask + 1 }, (_, i) => String(i)) },
    ];
    for (const body of bad) {
      const r = await h.api("POST", "/api/tasks", { body, headers: { "cf-connecting-ip": "limits" } });
      assert.equal(r.status, 400, JSON.stringify(body)?.slice(0, 80));
      assert.equal(typeof r.json.error, "string");
    }
  });

  it("rejects malformed and oversized JSON", async () => {
    const malformed = await h.api("POST", "/api/tasks", { raw: "{nope", headers: { "content-type": "application/json" } });
    assert.equal(malformed.status, 400);
    const huge = await h.api("POST", "/api/tasks", { body: { text: "x", source: "text", pad: "y".repeat(LIMITS.jsonBodyBytes) } });
    assert.equal(huge.status, 413);
  });

  it("clips worker output and log lines", async () => {
    const w = await h.worker("sub2");
    const t = await createTask(h, { text: "fix the bug" });
    await w.next("run");
    w.send({ type: "log", taskId: t.id, line: "L".repeat(LIMITS.logLineChars * 3) });
    w.done(t.id, "R".repeat(LIMITS.resultChars * 2));
    const done = await until(async () => { const x = await getTask(h, t.id); return x.status === "done" ? x : null; }, "done");
    assert.ok(done.logs[0].length <= LIMITS.logLineChars);
    assert.ok(done.result!.length <= LIMITS.resultChars);
  });

  it("rate limits task creation per caller", async () => {
    let limited = false;
    for (let i = 0; i < 31 && !limited; i++) {
      const r = await h.api("POST", "/api/tasks", { body: { text: "fix", source: "text" }, headers: { "cf-connecting-ip": "flood" } });
      limited = r.status === 429;
    }
    assert.ok(limited);
  });
});

describe("demo reset", () => {
  it("refuses while a task runs, unless forced", async () => {
    const w = await h.worker("sub2");
    await createTask(h, { text: "fix the bug" });
    await w.next("run");
    assert.equal((await h.api("POST", "/api/demo/reset", { body: {} })).status, 409);
    assert.equal((await h.api("POST", "/api/demo/reset", { body: { force: true } })).status, 200);
    assert.deepEqual((await h.api("GET", "/api/tasks")).json, []);
  });

  it("frees a machine after a forced reset once its worker confirms the stop", async () => {
    const w = await h.worker("sub2");
    const stop = keepAlive(w);
    try {
      const t = await createTask(h, { text: "fix the bug" });
      await w.next("run");
      await h.api("POST", "/api/demo/reset", { body: { force: true } });
      assert.equal((await w.next("cancel")).taskId, t.id);
      w.failed(t.id, "Cancelled");
      await until(() => nodeOf(h, "sub2").status === "online", "sub2 free after reset");
      const fresh = await createTask(h, { text: "fix another bug" });
      assert.equal((await w.next("run")).task.id, fresh.id);
    } finally { stop(); }
  });
});
