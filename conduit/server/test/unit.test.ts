// Pure functions: routing, name matching, classifier fallback, file names, config.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FLEET } from "../../shared/fleet.js";
import type { FileRef, Node, NodeId } from "../../shared/types.js";
import { ambiguousName, classify, keywordSize, matchFiles, namedNode, parseFileSend, plainSummary, shellCommandFor } from "../src/classify.js";
import { badSecret, loadConfig, workerTokenVar } from "../src/config.js";
import { blockedReason, sanitizeName } from "../src/files.js";
import { createRouter } from "../src/router.js";

function fleet(status: Partial<Record<NodeId, "online" | "busy" | "offline">>): Node[] {
  return FLEET.map((m) => ({
    id: m.id, name: m.name, role: m.role, rank: m.rank, handles: [...m.handles],
    status: status[m.id] ?? "offline", cpu: 0, ramUsedGb: 0, ramTotalGb: 0,
    currentTaskId: status[m.id] === "busy" ? "x" : null, lastSeen: "",
  }));
}
const allOnline = { mc: "online", sub1: "online", sub2: "online", sub3: "online", sub4: "online" } as const;

describe("router", () => {
  it("sends BT to Young, then spills to Arnav", () => {
    assert.equal(createRouter(fleet(allOnline)).pick("BT", null)?.nodeId, "sub1");
    const r = createRouter(fleet({ ...allOnline, sub1: "busy" })).pick("BT", null)!;
    assert.equal(r.nodeId, "sub2");
    assert.match(r.reason, /Young \(Sub #1\) is busy, spilled/);
    assert.match(createRouter(fleet({ ...allOnline, sub1: "offline" })).pick("BT", null)!.reason, /is offline, spilled/);
  });

  it("walks MT as Arnav, Young, Randeep and never uses the MC unless named", () => {
    assert.equal(createRouter(fleet(allOnline)).pick("MT", null)?.nodeId, "sub2");
    assert.equal(createRouter(fleet({ ...allOnline, sub2: "busy" })).pick("MT", null)?.nodeId, "sub1");
    assert.equal(createRouter(fleet({ ...allOnline, sub2: "busy", sub1: "busy" })).pick("MT", null)?.nodeId, "sub3");
    assert.equal(createRouter(fleet({ mc: "online", sub4: "online" })).pick("MT", null), null);
    assert.equal(createRouter(fleet({ mc: "online" })).pick("BT", null), null);
  });

  it("alternates ST between Randeep and Aarav D, then spills to Arnav and Young", () => {
    const nodes = fleet(allOnline);
    const r = createRouter(nodes);
    assert.deepEqual([r.pick("ST", null)!.nodeId, r.pick("ST", null)!.nodeId, r.pick("ST", null)!.nodeId], ["sub3", "sub4", "sub3"]);
    r.reset();
    assert.equal(r.pick("ST", null)!.nodeId, "sub3");
    const spill = createRouter(fleet({ ...allOnline, sub3: "busy", sub4: "offline" })).pick("ST", null)!;
    assert.equal(spill.nodeId, "sub2");
    assert.match(spill.reason, /spilled/);
    assert.equal(createRouter(fleet({ sub1: "online" })).pick("ST", null)?.nodeId, "sub1");
  });

  it("honours a pin only when that machine is free", () => {
    assert.equal(createRouter(fleet(allOnline)).pick("BT", "sub4")?.nodeId, "sub4");
    assert.equal(createRouter(fleet(allOnline)).pick("ST", "mc")?.nodeId, "mc");
    assert.equal(createRouter(fleet({ ...allOnline, sub4: "busy" })).pick("BT", "sub4"), null);
    assert.match(createRouter(fleet({})).queuedInfo("BT", "sub4").reason, /your choice\). It is offline/);
  });
});

describe("name matching", () => {
  it("pins when a machine is addressed", () => {
    for (const [text, id] of [
      ["Young, build a landing page", "sub1"],
      ["hey arnav: fix the login bug", "sub2"],
      ["ask Randeep to list the TODOs", "sub3"],
      ["have Aarav D summarize the README", "sub4"],
      ["Aarav B please check disk usage", "mc"],
      ["summarize the README on Young's laptop", "sub1"],
      ["send this to arnab", "sub2"],
    ] as const)
      assert.equal(namedNode(text), id, text);
  });

  it("does not pin on a name that is only mentioned", () => {
    for (const text of [
      "fix the young-user bug",
      "fix the young user bug",
      "ask Young's script to stop crashing",
      "write tests for the youngest-first sort",
      "summarize Randeep's notes",
      "Aarav, summarize the README",
      "aarav: fix the bug",
    ])
      assert.equal(namedNode(text), null, text);
  });

  it("flags a bare Aarav as ambiguous, but not Aarav B or D", () => {
    assert.equal(ambiguousName("Aarav, summarize the README"), true);
    assert.equal(ambiguousName("ask aarav to fix the bug"), true);
    assert.equal(ambiguousName("Aarav D, summarize the README"), false);
    assert.equal(ambiguousName("summarize the README"), false);
  });
});

describe("classifier keyword fallback", () => {
  it("sizes by keywords", () => {
    assert.equal(keywordSize("build a landing page for the app"), "BT");
    assert.equal(keywordSize("refactor the auth module"), "BT");
    assert.equal(keywordSize("fix the login bug"), "MT");
    assert.equal(keywordSize("write unit tests for utils.js"), "MT");
    assert.equal(keywordSize("summarize the README"), "ST");
    assert.equal(keywordSize("list the TODOs"), "ST");
    assert.equal(keywordSize("Young, summarize the README"), "ST");
    assert.equal(keywordSize("small task: rewrite everything"), "ST");
    assert.equal(keywordSize("do something vague"), "MT");
  });

  it("uses keywords and never calls out without an API key", async () => {
    const r = await classify({ apiKey: null, model: "x" }, "build a landing page");
    assert.deepEqual(r, { size: "BT", kind: "agent", sizeSource: "keywords" });
  });

  it("falls back to keywords when the Claude API is unreachable", async () => {
    const warn = console.warn;
    console.warn = () => {};
    try {
      const r = await classify({ apiKey: "sk-test", baseUrl: "http://127.0.0.1:9", model: "x" }, "list the TODOs");
      assert.equal(r.sizeSource, "keywords");
      assert.equal(r.size, "ST");
    } finally {
      console.warn = warn;
    }
  });

  it("maps only exact phrases to the shell allowlist", () => {
    assert.equal(shellCommandFor("check disk usage"), "disk-usage");
    assert.equal(shellCommandFor("show git status"), "git-status");
    assert.equal(shellCommandFor("show the recent commits"), "git-log");
    assert.equal(shellCommandFor("run the tests"), "npm-test");
    assert.equal(shellCommandFor("run the tests and fix failures"), null);
    assert.equal(shellCommandFor("git status; rm -rf /"), "git-status"); // only the id travels, never the text
    assert.equal(shellCommandFor("delete everything"), null);
  });

  it("writes a plain summary from the first line", () => {
    assert.equal(plainSummary("Young", "# Done\nall good", true), "Young finished the task. Done");
    assert.equal(plainSummary("Arnav", "", false), "Arnav could not finish the task.");
  });
});

describe("file commands", () => {
  const ref = (name: string, from: NodeId | null, createdAt: string): FileRef =>
    ({ id: name, name, sizeBytes: 1, sha256: "", fromNodeId: from, taskId: null, createdAt });
  const files = [
    ref("report.md", "sub1", "2026-01-01T00:00:01Z"),
    ref("report.md", "sub3", "2026-01-01T00:00:02Z"),
    ref("landing.html", "sub1", "2026-01-01T00:00:03Z"),
    ref("analysis.csv", "sub2", "2026-01-01T00:00:04Z"),
  ];

  it("parses send commands", () => {
    assert.deepEqual(parseFileSend("Send Young's report to Arnav."), { query: "young's report", to: "sub2" });
    assert.deepEqual(parseFileSend("please forward landing.html to Aarav D"), { query: "landing.html", to: "sub4" });
    assert.equal(parseFileSend("send a message to Arnav"), null);
    assert.equal(parseFileSend("Young, build a page"), null);
  });

  it("matches files by owner and words", () => {
    // "report" is a generic word, so the owner alone narrows it: only Young's files, never Randeep's report.
    const youngs = matchFiles("young's report", files);
    assert.ok(youngs.length > 0 && youngs.every((f) => f.fromNodeId === "sub1"));
    assert.deepEqual(matchFiles("young's landing page", files).map((f) => f.name), ["landing.html"]);
    assert.equal(matchFiles("report.md", files).length, 2);
    assert.deepEqual(matchFiles("the report", files), []); // only generic words: ask, never guess
    assert.equal(matchFiles("landing.html", files)[0].name, "landing.html");
    assert.equal(matchFiles("arnav's analysis", files)[0].name, "analysis.csv");
    assert.deepEqual(matchFiles("the file", files), []);
    assert.deepEqual(matchFiles("budget.xlsx", files), []);
  });
});

describe("file names", () => {
  it("strips paths so traversal is impossible", () => {
    assert.equal(sanitizeName("../../etc/passwd"), "passwd");
    assert.equal(sanitizeName("..\\..\\Windows\\win.ini"), "win.ini");
    assert.equal(sanitizeName("/abs/path/x.txt"), "x.txt");
    for (const n of ["..", ".", "../..", "..\\"]) assert.ok(!/[\\/]|^\.+$/.test(sanitizeName(n)), n);
    assert.equal(sanitizeName("a\u0000b.txt"), "ab.txt");
    assert.equal(sanitizeName("CON.txt"), "_CON.txt");
    assert.equal(sanitizeName('a<b>:"c|?*.txt'), "a_b___c___.txt");
    assert.equal(sanitizeName(".hidden"), "_hidden");
    assert.ok(sanitizeName("x".repeat(500) + ".md").length <= 120);
    assert.ok(sanitizeName("x".repeat(500) + ".md").endsWith(".md"));
  });

  it("blocks secret-looking names", () => {
    for (const n of [".env", ".env.local", "dir/.ENV", "id_rsa", "server.pem", "cert.p12", "credentials.json",
      ".npmrc", "secrets.yaml", "my-service-account-123.json", "authorized_keys"])
      assert.ok(blockedReason(n), n);
    for (const n of ["report.md", "env.md", "keys.txt", "README"]) assert.equal(blockedReason(n), null, n);
  });

  it("blocks secret names hidden by trailing dots or spaces", () => {
    // sanitizeName strips these, so the stored name would be the secret name.
    for (const n of ["id_rsa.", "server.pem.", ".npmrc.", "credentials.json ", "id_ed25519. . ", ".env..."]) {
      assert.ok(blockedReason(n), JSON.stringify(n));
    }
  });
});

describe("config", () => {
  const good = () => {
    const env: Record<string, string> = { CONDUIT_API_KEY: "k".repeat(30) };
    ["mc", "sub1", "sub2", "sub3", "sub4"].forEach((id, i) => (env[workerTokenVar(id as NodeId)] = String(i).repeat(30)));
    return env;
  };

  it("rejects missing, short, placeholder and shared secrets", () => {
    assert.equal(badSecret(undefined), "is missing");
    assert.equal(badSecret("change-me-please-xxxxxxxxxxxxxxxx"), "is a placeholder");
    assert.match(badSecret("short")!, /too short/);
    assert.throws(() => loadConfig({}), /CONDUIT_API_KEY is missing/);
    assert.throws(() => loadConfig({ ...good(), CONDUIT_WORKER_TOKEN_SUB1: "k".repeat(30) }), /must be different/);
    assert.equal(loadConfig(good()).apiKey, "k".repeat(30));
  });
});
