// Every way authentication can fail: API key, worker tokens, node identity, WebSocket tickets, rate limits.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { WebSocket } from "ws";
import { WORKER_CLOSE } from "../../shared/types.js";
import { freshIp, nodeOf, sleep, startConduit, until, type Harness } from "./helpers.js";

let h: Harness;
before(async () => void (h = await startConduit()));
after(() => h.close());

/** Opens /ws and reports how the upgrade went: "open" or the HTTP status of the refusal. */
function uiSocket(query: string, headers: Record<string, string> = {}): Promise<string | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${h.wsBase}/ws${query}`, { headers });
    ws.on("open", () => { resolve("open"); ws.terminate(); });
    ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
    ws.on("error", () => resolve("error"));
  });
}

describe("API key", () => {
  it("lets /api/health through without a key", async () => {
    const r = await h.api("GET", "/api/health", { key: null });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
  });

  it("refuses every other /api route without a key or with a wrong one", async () => {
    const routes: [string, string][] = [
      ["GET", "/api/nodes"], ["GET", "/api/tasks"], ["GET", "/api/files"], ["GET", "/api/deliveries"],
      ["POST", "/api/tasks"], ["POST", "/api/commands"], ["POST", "/api/files"], ["POST", "/api/ws-ticket"],
      ["POST", "/api/demo/reset"], ["GET", "/api/tasks/x"], ["GET", "/api/files/x"], ["POST", "/api/files/x/send"],
    ];
    for (const [m, p] of routes) {
      const ip = freshIp();
      const none = await h.api(m, p, { key: null, headers: { "cf-connecting-ip": ip } });
      assert.equal(none.status, 401, `${m} ${p} without a key`);
      assert.equal(none.json.error, "Missing or wrong API key");
      const wrong = await h.api(m, p, { key: h.cfg.apiKey + "x", headers: { "cf-connecting-ip": ip } });
      assert.equal(wrong.status, 401, `${m} ${p} with a wrong key`);
    }
  });

  it("refuses a worker token used as the API key", async () => {
    const r = await h.api("GET", "/api/nodes", { key: h.cfg.workerTokens.sub1, headers: { "cf-connecting-ip": freshIp() } });
    assert.equal(r.status, 401);
  });

  it("accepts the key as a Bearer token too", async () => {
    const r = await h.api("GET", "/api/nodes", { key: null, headers: { authorization: `Bearer ${h.cfg.apiKey}` } });
    assert.equal(r.status, 200);
    assert.equal(r.json.length, 5);
  });

  it("rate limits after 10 failures and says when to retry, but always lets the right key in", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) assert.equal((await h.api("GET", "/api/nodes", { key: "nope", headers: { "cf-connecting-ip": ip } })).status, 401);
    for (const key of ["nope", null]) {
      const blocked = await h.api("GET", "/api/nodes", { key, headers: { "cf-connecting-ip": ip } });
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    }
    // The right key still works from the blocked address: many people share one venue IP, so one person's
    // typos must not lock out everyone else.
    assert.equal((await h.api("GET", "/api/nodes", { headers: { "cf-connecting-ip": ip } })).status, 200);
    // Another caller is unaffected.
    assert.equal((await h.api("GET", "/api/nodes", { headers: { "cf-connecting-ip": freshIp() } })).status, 200);
  });

  it("sends no-store and safety headers on API answers", async () => {
    const r = await h.api("GET", "/api/nodes");
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.equal(r.headers.get("x-powered-by"), null);
  });

  it("does not answer CORS for an unlisted origin", async () => {
    const r = await h.api("GET", "/api/nodes", { headers: { origin: "https://evil.example" } });
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  });

  it("answers 404 as JSON for unknown API and worker paths", async () => {
    assert.equal((await h.api("GET", "/api/nope")).status, 404);
    assert.equal((await h.api("GET", "/worker/nope", { key: null })).status, 404);
  });
});

describe("worker socket", () => {
  it("rejects a wrong token with 4001", async () => {
    const w = await h.worker("sub1", { token: "x".repeat(32) });
    assert.equal(w.welcomed, false);
    assert.equal((await w.closed).code, WORKER_CLOSE.rejected);
  });

  it("rejects the API key used as a worker token", async () => {
    const w = await h.worker("sub1", { token: h.cfg.apiKey });
    assert.equal((await w.closed).code, WORKER_CLOSE.rejected);
  });

  it("rejects a worker claiming another node's ID with its own token", async () => {
    const w = await h.worker("sub2", { claim: "sub1" }); // sub2's token, claiming sub1
    assert.equal((await w.closed).code, WORKER_CLOSE.rejected);
    assert.equal(nodeOf(h, "sub1").status, "offline");
  });

  it("rejects an unknown node ID", async () => {
    const w = await h.worker("sub1", { claim: "sub9" });
    assert.equal((await w.closed).code, WORKER_CLOSE.rejected);
    const proto = await h.worker("sub1", { claim: "__proto__" });
    assert.equal((await proto.closed).code, WORKER_CLOSE.rejected);
  });

  it("rejects anything but hello as the first message", async () => {
    const ws = new WebSocket(`${h.wsBase}/worker`, { headers: { "cf-connecting-ip": freshIp() } });
    await new Promise((r) => ws.on("open", r));
    ws.send(JSON.stringify({ type: "done", taskId: "x", result: "pwned" }));
    const code = await new Promise((r) => ws.on("close", (c) => r(c)));
    assert.equal(code, WORKER_CLOSE.rejected);
  });

  it("refuses a second connection while the first is live (4002), and allows it after", async () => {
    const first = await h.worker("sub3");
    assert.equal(first.welcomed, true);
    const second = await h.worker("sub3");
    assert.equal(second.welcomed, false);
    assert.equal((await second.closed).code, WORKER_CLOSE.alreadyConnected);
    assert.equal(nodeOf(h, "sub3").status, "online"); // the first one keeps the node
    first.ws.close();
    await until(() => nodeOf(h, "sub3").status === "offline", "sub3 offline");
    const third = await h.worker("sub3");
    assert.equal(third.welcomed, true);
    third.ws.close();
    await until(() => nodeOf(h, "sub3").status === "offline", "sub3 offline again");
  });

  it("closes a socket that never says hello", { timeout: 10_000 }, async () => {
    const ws = new WebSocket(`${h.wsBase}/worker`, { headers: { "cf-connecting-ip": freshIp() } });
    const code = await new Promise((r) => ws.on("close", (c) => r(c)));
    assert.equal(code, WORKER_CLOSE.rejected);
  });

  it("rate limits repeated bad hellos from one address, but not the right token", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await (await h.worker("sub4", { token: "y".repeat(32), ip })).closed;
    const bad = await (await h.worker("sub4", { token: "y".repeat(32), ip })).closed;
    assert.equal(bad.code, WORKER_CLOSE.rejected);
    assert.equal(bad.reason, "rate limited");
    // The right token still connects from that address: laptops on the same network can't lock each other out.
    const w = await h.worker("sub4", { ip });
    assert.equal(w.welcomed, true);
  });
});

describe("worker HTTP routes", () => {
  it("refuse a missing token, a wrong token, and another node's token", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const cases: Record<string, string>[] = [
      { "x-conduit-node": "sub1" },
      { "x-conduit-node": "sub1", authorization: `Bearer ${"z".repeat(32)}` },
      { "x-conduit-node": "sub1", authorization: `Bearer ${h.cfg.workerTokens.sub2}` },
      { authorization: `Bearer ${h.cfg.workerTokens.sub1}` },
      { "x-conduit-node": "sub1", authorization: `Bearer ${h.cfg.apiKey}` },
    ];
    for (const headers of cases) {
      const ip = freshIp();
      const get = await h.api("GET", `/worker/files/${id}`, { key: null, headers: { ...headers, "cf-connecting-ip": ip } });
      assert.equal(get.status, 401, JSON.stringify(Object.keys(headers)));
      const post = await h.api("POST", `/worker/tasks/${id}/files`, { key: null, raw: "x", headers: { ...headers, "cf-connecting-ip": ip, "x-file-name": "a.txt" } });
      assert.equal(post.status, 401);
    }
  });

  it("do not accept the API key", async () => {
    const r = await h.api("GET", "/worker/files/abc", { headers: { "cf-connecting-ip": freshIp() } });
    assert.equal(r.status, 401);
  });
});

describe("live-events tickets", () => {
  const ticket = async () => (await h.api("POST", "/api/ws-ticket")).json.ticket as string;

  it("refuses /ws without a ticket or with a made-up one", async () => {
    assert.equal(await uiSocket(""), 401);
    assert.equal(await uiSocket("?ticket=made-up"), 401);
    assert.equal(await uiSocket(`?ticket=${encodeURIComponent(h.cfg.apiKey)}`), 401);
  });

  it("accepts a fresh ticket once only", async () => {
    const t = await ticket();
    assert.equal(await uiSocket(`?ticket=${t}`), "open");
    assert.equal(await uiSocket(`?ticket=${t}`), 401);
  });

  it("refuses an expired ticket", async () => {
    const t = await ticket();
    const realNow = Date.now;
    Date.now = () => realNow() + 31_000;
    try {
      assert.equal(await uiSocket(`?ticket=${t}`), 401);
    } finally {
      Date.now = realNow;
    }
  });

  it("refuses a foreign browser origin even with a valid ticket", async () => {
    const t = await ticket();
    assert.equal(await uiSocket(`?ticket=${t}`, { origin: "https://evil.example" }), 403);
    // The refused attempt did not burn a different ticket, and same-origin works.
    const t2 = await ticket();
    assert.equal(await uiSocket(`?ticket=${t2}`, { origin: h.base }), "open");
  });

  it("refuses unknown upgrade paths", async () => {
    const status = await new Promise((resolve) => {
      const ws = new WebSocket(`${h.wsBase}/elsewhere`);
      ws.on("unexpected-response", (_q, res) => resolve(res.statusCode));
      ws.on("error", () => resolve("error"));
    });
    assert.equal(status, 404);
  });

  it("delivers events to a connected client", async () => {
    const t = await ticket();
    const ws = new WebSocket(`${h.wsBase}/ws?ticket=${t}`);
    const got: any[] = [];
    ws.on("message", (raw) => got.push(JSON.parse(String(raw))));
    await new Promise((r) => ws.on("open", r));
    const w = await h.worker("sub2");
    await until(() => got.some((e) => e.type === "node.updated" && e.data.id === "sub2" && e.data.status === "online"), "node.updated event");
    // Nothing a client sends has any effect.
    ws.send(JSON.stringify({ type: "task.done", data: {} }));
    await sleep(50);
    ws.terminate();
    w.ws.close();
  });
});
