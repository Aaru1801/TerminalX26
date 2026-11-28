import assert from "node:assert/strict";
import { test } from "node:test";
import { FLEET, NODE_IDS } from "../../shared/fleet.js";
import type { Node, NodeId } from "../../shared/types.js";
import { ambiguousName, classify, keywordSize, namedNode, shellCommandFor } from "../src/classify.js";
import { loadConfig, workerTokenVar } from "../src/config.js";
import { createRouter } from "../src/router.js";
import { secret } from "./helpers.js";

const fleet = (): Node[] =>
  FLEET.map((m) => ({
    id: m.id, name: m.name, role: m.role, rank: m.rank, handles: [...m.handles], status: "online",
    cpu: 0, ramUsedGb: 0, ramTotalGb: m.ramTotalGb, currentTaskId: null, lastSeen: new Date().toISOString(),
  }));
const busy = (nodes: Node[], ...ids: NodeId[]) => ids.forEach((id) => (nodes.find((n) => n.id === id)!.currentTaskId = "x"));
const off = (nodes: Node[], ...ids: NodeId[]) => ids.forEach((id) => (nodes.find((n) => n.id === id)!.status = "offline"));

test("router: BT goes to sub1, then sub2", () => {
  const nodes = fleet();
  const r = createRouter(nodes);
  assert.equal(r.pick("BT", null)?.nodeId, "sub1");
  busy(nodes, "sub1");
  assert.equal(r.pick("BT", null)?.nodeId, "sub2");
  busy(nodes, "sub2");
  assert.equal(r.pick("BT", null), null);
});

test("router: MT goes sub2, sub1, sub3", () => {
  const nodes = fleet();
  const r = createRouter(nodes);
  assert.equal(r.pick("MT", null)?.nodeId, "sub2");
  busy(nodes, "sub2");
  assert.equal(r.pick("MT", null)?.nodeId, "sub1");
  off(nodes, "sub1");
  assert.equal(r.pick("MT", null)?.nodeId, "sub3");
});

test("router: ST alternates sub3/sub4, then spills to sub2, then sub1", () => {
  const nodes = fleet();
  const r = createRouter(nodes);
  assert.deepEqual([1, 2, 3, 4].map(() => r.pick("ST", null)?.nodeId), ["sub3", "sub4", "sub3", "sub4"]);
  busy(nodes, "sub3");
  off(nodes, "sub4");
  assert.equal(r.pick("ST", null)?.nodeId, "sub2");
  busy(nodes, "sub2");
  assert.equal(r.pick("ST", null)?.nodeId, "sub1");
});

test("router: a pinned machine is never swapped", () => {
  const nodes = fleet();
  const r = createRouter(nodes);
  assert.equal(r.pick("BT", "sub4")?.nodeId, "sub4");
  busy(nodes, "sub4");
  assert.equal(r.pick("BT", "sub4"), null);
  assert.equal(r.queuedInfo("BT", "sub4").nodeId, "sub4");
  const n2 = fleet();
  off(n2, "sub3");
  assert.equal(createRouter(n2).pick("ST", "sub3"), null);
});

test("router: the MC takes work only when named", () => {
  const nodes = fleet();
  const r = createRouter(nodes);
  busy(nodes, "sub1", "sub2", "sub3", "sub4");
  for (const s of ["BT", "MT", "ST"] as const) assert.equal(r.pick(s, null), null);
  assert.equal(r.pick("ST", "mc")?.nodeId, "mc");
});

test("namedNode and ambiguousName", () => {
  assert.equal(namedNode("Young, build the landing page"), "sub1");
  assert.equal(namedNode("send this to Randeep"), "sub3");
  assert.equal(namedNode("fix the young-user bug"), null);
  assert.equal(namedNode("Aarav, list the todos"), null);
  assert.equal(ambiguousName("Aarav, list the todos"), true);
  assert.equal(namedNode("Aarav D, list the todos"), "sub4");
  assert.equal(ambiguousName("Aarav D, list the todos"), false);
});

test("classifier: keyword sizes and no-key fallback", async () => {
  assert.equal(keywordSize("build a landing page for the app"), "BT");
  assert.equal(keywordSize("Young, refactor the auth module"), "BT");
  assert.equal(keywordSize("fix the login bug"), "MT");
  assert.equal(keywordSize("write unit tests for the parser"), "MT");
  assert.equal(keywordSize("summarize the README"), "ST");
  assert.equal(keywordSize("small task: rename a variable"), "ST");
  const c = await classify({ apiKey: null, model: "x" }, "fix the login bug");
  assert.deepEqual(c, { size: "MT", kind: "agent", sizeSource: "keywords" });
  assert.equal((await classify({ apiKey: null, model: "x" }, "check disk usage")).kind, "shell");
});

test("classifier: shellCommandFor maps the closed set only", () => {
  assert.equal(shellCommandFor("check disk usage"), "disk-usage");
  assert.equal(shellCommandFor("show the git log"), "git-log");
  assert.equal(shellCommandFor("git status"), "git-status");
  assert.equal(shellCommandFor("run npm test"), "npm-test");
  assert.equal(shellCommandFor("git status and then fix the conflicts"), null);
  assert.equal(shellCommandFor("run npm test then summarize"), null);
  assert.equal(shellCommandFor("rm -rf /"), null);
});

function goodEnv(): Record<string, string> {
  const env: Record<string, string> = { CONDUIT_API_KEY: secret() };
  for (const id of NODE_IDS) env[workerTokenVar(id)] = secret();
  return env;
}

test("config: refuses missing, placeholder, short and duplicate secrets", () => {
  assert.doesNotThrow(() => loadConfig(goodEnv()));
  const missing = goodEnv();
  delete missing.CONDUIT_API_KEY;
  assert.throws(() => loadConfig(missing), /CONDUIT_API_KEY is missing/);
  assert.throws(() => loadConfig({ ...goodEnv(), CONDUIT_API_KEY: "change-me-change-me-change-me-123" }), /placeholder/);
  assert.throws(() => loadConfig({ ...goodEnv(), CONDUIT_WORKER_TOKEN_SUB1: "abc123" }), /too short/);
  const dup = goodEnv();
  dup.CONDUIT_WORKER_TOKEN_SUB2 = dup.CONDUIT_WORKER_TOKEN_SUB1;
  assert.throws(() => loadConfig(dup), /must be different/);
});
