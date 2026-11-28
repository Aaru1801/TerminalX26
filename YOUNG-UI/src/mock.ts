// Local fake MC: implements the §2 routing rules so the UI behaves like the real thing.
import type { ConduitEvent, NewTask, Node, NodeId, Size, Task } from "./types";

type Listener = (e: ConduitEvent) => void;

const now = () => new Date().toISOString();
const rand = (a: number, b: number) => a + Math.random() * (b - a);
let seq = 1;
const newId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;

const SEED: Array<Pick<Node, "id" | "name" | "role" | "rank" | "handles" | "ramTotalGb">> = [
  { id: "mc", name: "Aarav B", role: "mc", rank: 0, handles: [], ramTotalGb: 16 },
  { id: "sub1", name: "Young", role: "sub", rank: 1, handles: ["BT"], ramTotalGb: 32 },
  { id: "sub2", name: "Arnav", role: "sub", rank: 2, handles: ["MT"], ramTotalGb: 16 },
  { id: "sub3", name: "Randeep", role: "sub", rank: 3, handles: ["ST"], ramTotalGb: 8 },
  { id: "sub4", name: "Aarav D", role: "sub", rank: 4, handles: ["ST"], ramTotalGb: 8 },
];

const NAME_PATTERNS: Array<[NodeId, RegExp]> = [
  ["sub4", /aarav\s*d\b/i],
  ["mc", /aarav\s*b\b/i],
  ["sub1", /young/i],
  ["sub2", /arnav/i],
  ["sub3", /randeep/i],
];

export function detectNode(text: string): NodeId | null {
  for (const [id, re] of NAME_PATTERNS) {
    const lead = new RegExp(`^\\s*(hey\\s+)?${re.source}\\s*[,:]`, "i");
    const verb = new RegExp(`\\b(send(\\s+it)?\\s+to|have|ask|tell|give\\s+it\\s+to|on)\\s+${re.source}`, "i");
    if (lead.test(text) || verb.test(text)) return id;
  }
  return null;
}

export function classify(text: string): Size {
  const t = text.toLowerCase();
  if (/\b(big|large|heavy) task\b/.test(t)) return "BT";
  if (/\bmedium task\b/.test(t)) return "MT";
  if (/\b(small|quick|tiny) task\b/.test(t)) return "ST";
  if (/\b(build|refactor|deploy|migrate|implement|scaffold|landing page|rewrite)\b/.test(t)) return "BT";
  if (/\b(fix|debug|write .*tests?|unit tests?|add|update|optimi[sz]e)\b/.test(t)) return "MT";
  if (/\b(summari[sz]e|list|check|status|show|what|how many|disk|count|todo)\b/.test(t)) return "ST";
  return "MT";
}

const SPILL: Record<Size, NodeId[]> = {
  BT: ["sub1", "sub2"],
  MT: ["sub2", "sub1", "sub3"],
  ST: ["sub4", "sub3", "sub2", "sub1"],
};
const PRIMARY: Record<Size, NodeId[]> = { BT: ["sub1"], MT: ["sub2"], ST: ["sub3", "sub4"] };

const LOGS: Record<Size, string[]> = {
  ST: ["▸ reading workspace", "▸ scanning files", "✓ done"],
  MT: ["▸ reading workspace", "▸ locating target files", "▸ editing utils.test.js", "$ npm test", "  14 passing", "✓ done"],
  BT: [
    "▸ planning: 4 steps",
    "▸ step 1/4 scaffold project",
    "$ npm create vite@latest landing",
    "▸ step 2/4 write components",
    "▸ step 3/4 styling + copy",
    "$ npm run build",
    "  built in 2.1s",
    "▸ step 4/4 run tests",
    "  22 passing",
    "✓ done",
  ],
};
const DURATION: Record<Size, number> = { ST: 3500, MT: 7000, BT: 12000 };

function fakeResult(task: Task, who: string): { result: string; spoken: string } {
  const t = task.text.toLowerCase();
  if (/readme/.test(t))
    return {
      result: "README: Conduit routes voice tasks across a fleet of laptops. Setup = npm run mc on the master, then node worker.js --mc <address> on each laptop.",
      spoken: `${who} summarized the README. It's a setup guide for Conduit's fleet.`,
    };
  if (/test/.test(t))
    return { result: "Added 14 unit tests in utils.test.js. All 14 pass.", spoken: `${who} wrote 14 tests. All passing.` };
  if (/landing|build/.test(t))
    return { result: "Built landing page in ~/conduit-workspace/landing. Build OK, 22 tests pass.", spoken: `${who} finished the build. Everything passes.` };
  if (/disk/.test(t)) return { result: "/ 412G of 1T used (41%)", spoken: `${who} reports disk at 41 percent.` };
  if (/todo/.test(t)) return { result: "7 open TODOs, 3 in server/router.ts", spoken: `${who} found 7 open TODOs.` };
  return { result: `Completed: "${task.text}"`, spoken: `${who} finished the task.` };
}

export class MockBackend {
  readonly mode = "mock" as const;
  private nodes = new Map<NodeId, Node>();
  private tasks: Task[] = [];
  private listeners = new Set<Listener>();
  private timers = new Map<string, number[]>();
  private rr = 0;

  constructor() {
    for (const s of SEED)
      this.nodes.set(s.id, {
        ...s,
        status: "online",
        cpu: Math.round(rand(4, 18)),
        ramUsedGb: +rand(s.ramTotalGb * 0.25, s.ramTotalGb * 0.4).toFixed(1),
        currentTaskId: null,
        lastSeen: now(),
      });
    this.seedHistory();
    globalThis.setInterval(() => this.heartbeat(), 2000);
  }

  /** A few finished tasks so machine pages and difficulty charts aren't empty on first load. */
  private seedHistory() {
    const H: Array<[NodeId, Size, string, number, string, string]> = [
      ["sub1", "BT", "Build the pricing page", 52, "Built pricing page with 3 tiers. Build OK.", "BT → Young (Sub #1). Young is idle."],
      ["sub1", "BT", "Refactor the payments module and run the tests", 38, "Refactored payments into 4 files. 31 tests pass.", "BT → Young (Sub #1). Young is idle."],
      ["sub1", "MT", "Fix the flaky login test", 30, "Fixed race in login.test.ts. Passes 20/20 runs.", "MT → Young (Sub #1). Spilled: Arnav busy or offline."],
      ["sub2", "MT", "Write unit tests for utils.js", 47, "Added 14 unit tests. All pass.", "MT → Arnav (Sub #2). Arnav is idle."],
      ["sub2", "MT", "Fix the date parsing bug", 33, "Fixed timezone offset in parseDate(). 3 tests added.", "MT → Arnav (Sub #2). Arnav is idle."],
      ["sub2", "BT", "Migrate the config loader to TypeScript", 25, "Migrated 6 files to TS. Type-check clean.", "BT → Arnav (Sub #2). Spilled: Young busy or offline."],
      ["sub2", "MT", "Add validation to the signup form", 12, "Added email + password rules with messages.", "MT → Arnav (Sub #2). Arnav is idle."],
      ["sub3", "ST", "Summarize yesterday's commits", 44, "9 commits: router spill rules, worker heartbeat, UI polish.", "ST → Randeep (Sub #3). Round-robin across idle light nodes."],
      ["sub3", "ST", "Check disk usage", 29, "/ 212G of 512G used (41%)", "ST → Randeep (Sub #3). Round-robin across idle light nodes."],
      ["sub3", "ST", "List open TODOs", 9, "7 open TODOs, 3 in server/router.ts", "ST → Randeep (Sub #3). Round-robin across idle light nodes."],
      ["sub4", "ST", "What's running on port 3000", 41, "node (pid 4121): vite dev server", "ST → Aarav D (Sub #4). Round-robin across idle light nodes."],
      ["sub4", "ST", "Count lines of code in server/", 27, "server/: 1,284 lines across 11 files", "ST → Aarav D (Sub #4). Round-robin across idle light nodes."],
      ["sub4", "MT", "Write a test for the queue drain", 18, "Added queue.test.ts (4 cases). All pass.", "MT → Aarav D (Sub #4). Spilled: Arnav busy or offline."],
    ];
    const secs: Record<Size, number> = { BT: 340, MT: 120, ST: 14 };
    for (const [nodeId, size, text, minsAgo, result, reason] of H) {
      const created = Date.now() - minsAgo * 60_000;
      const dur = secs[size] * (0.7 + Math.random() * 0.6) * 1000;
      const who = this.nodes.get(nodeId)!.name;
      this.tasks.push({
        id: newId(),
        text,
        source: Math.random() > 0.4 ? "voice" : "text",
        kind: "agent",
        size,
        sizeSource: "keywords",
        status: "done",
        nodeId,
        reason,
        logs: [...LOGS[size]],
        result,
        spokenSummary: `${who} finished: ${result}`,
        createdAt: new Date(created).toISOString(),
        startedAt: new Date(created + 400).toISOString(),
        finishedAt: new Date(created + 400 + dur).toISOString(),
      });
    }
    this.tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private emit(e: ConduitEvent) {
    this.listeners.forEach((l) => l(e));
  }
  private pushNode(n: Node) {
    this.emit({ type: "node.updated", data: { ...n } });
  }
  private pushTask(t: Task, type: "task.created" | "task.updated" | "task.done" | "task.failed" = "task.updated") {
    this.emit({ type, data: { ...t, logs: [...t.logs] } });
  }

  private heartbeat() {
    for (const n of this.nodes.values()) {
      if (n.status === "offline") continue;
      const busy = n.status === "busy";
      n.cpu = Math.round(busy ? rand(62, 96) : rand(3, 22));
      const base = n.ramTotalGb * (busy ? 0.6 : 0.32);
      n.ramUsedGb = +Math.min(n.ramTotalGb, base + rand(-0.6, 0.6)).toFixed(1);
      n.lastSeen = now();
      this.pushNode(n);
    }
  }

  private free(id: NodeId) {
    const n = this.nodes.get(id)!;
    return n.status === "online";
  }

  private route(task: Task, forced?: NodeId | null): { nodeId: NodeId | null; reason: string } {
    const label = (id: NodeId) => {
      const n = this.nodes.get(id)!;
      return n.role === "mc" ? `${n.name} (MC)` : `${n.name} (Sub #${n.rank})`;
    };
    if (forced) {
      const n = this.nodes.get(forced)!;
      if (n.status === "offline") return { nodeId: null, reason: `Addressed to ${label(forced)}, which is offline. Queued.` };
      if (!this.free(forced)) return { nodeId: null, reason: `Addressed to ${label(forced)}, which is busy. Queued until it frees up.` };
      return { nodeId: forced, reason: `${task.size} → ${label(forced)}. Addressed by name.` };
    }
    const size = task.size;
    if (size === "ST") {
      const prim = PRIMARY.ST.filter((id) => this.free(id));
      if (prim.length) {
        const pick = prim[this.rr++ % prim.length];
        return { nodeId: pick, reason: `ST → ${label(pick)}. ${prim.length > 1 ? "Round-robin across idle light nodes" : "Idle light node"}.` };
      }
    } else {
      const p = PRIMARY[size][0];
      if (this.free(p)) return { nodeId: p, reason: `${size} → ${label(p)}. ${label(p).split(" (")[0]} is idle.` };
    }
    const spill = SPILL[size].find((id) => this.free(id));
    if (spill) {
      const prim = PRIMARY[size].map((id) => this.nodes.get(id)!.name).join("/");
      return { nodeId: spill, reason: `${size} → ${label(spill)}. Spilled: ${prim} busy or offline.` };
    }
    return { nodeId: null, reason: `No free node for ${size}. Queued.` };
  }

  private start(task: Task, nodeId: NodeId) {
    const node = this.nodes.get(nodeId)!;
    task.nodeId = nodeId;
    task.status = "running";
    task.startedAt = now();
    node.status = "busy";
    node.currentTaskId = task.id;
    node.cpu = Math.round(rand(70, 92));
    this.pushNode(node);
    this.pushTask(task);

    const lines = task.kind === "shell" ? ["$ " + task.text, "✓ done"] : LOGS[task.size];
    const dur = DURATION[task.size];
    const step = dur / (lines.length + 1);
    const ids: number[] = [];
    lines.forEach((line, i) => {
      ids.push(
        globalThis.setTimeout(() => {
          task.logs.push(line);
          this.emit({ type: "task.log", data: { taskId: task.id, line } });
        }, step * (i + 1)),
      );
    });
    ids.push(globalThis.setTimeout(() => this.finish(task), dur));
    this.timers.set(task.id, ids);
  }

  private finish(task: Task) {
    const node = task.nodeId ? this.nodes.get(task.nodeId) : null;
    const { result, spoken } = fakeResult(task, node?.name ?? "Conduit");
    task.status = "done";
    task.result = result;
    task.spokenSummary = spoken;
    task.finishedAt = now();
    this.release(task);
    this.pushTask(task, "task.done");
    this.drain();
  }

  private release(task: Task) {
    this.timers.get(task.id)?.forEach((t) => clearTimeout(t));
    this.timers.delete(task.id);
    if (!task.nodeId) return;
    const node = this.nodes.get(task.nodeId)!;
    if (node.currentTaskId === task.id) {
      node.currentTaskId = null;
      if (node.status === "busy") node.status = "online";
      this.pushNode(node);
    }
  }

  private forced = new Map<string, NodeId>();

  private drain() {
    const queued = this.tasks.filter((t) => t.status === "queued").reverse(); // oldest first
    for (const t of queued) {
      const r = this.route(t, this.forced.get(t.id));
      if (r.nodeId) {
        t.reason = r.reason.replace(/\.$/, "") + " (was queued).";
        this.start(t, r.nodeId);
      }
    }
  }

  // ---- Backend interface ----
  async getNodes() {
    return [...this.nodes.values()].map((n) => ({ ...n }));
  }
  async getTasks() {
    return this.tasks.map((t) => ({ ...t, logs: [...t.logs] }));
  }
  async createTask(body: NewTask): Promise<Task> {
    const named = body.nodeId ?? detectNode(body.text);
    const size: Size = body.size ?? classify(body.text);
    const task: Task = {
      id: newId(),
      text: body.text,
      source: body.source,
      kind: body.kind ?? (/\b(disk usage|df -h|git log|uptime)\b/i.test(body.text) ? "shell" : "agent"),
      size,
      sizeSource: body.size ? "user" : "keywords",
      status: "queued",
      nodeId: null,
      reason: "",
      logs: [],
      result: null,
      spokenSummary: null,
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
    };
    if (named) this.forced.set(task.id, named);
    this.tasks.unshift(task);
    const r = this.route(task, named);
    task.reason = r.reason;
    this.pushTask(task, "task.created");
    if (r.nodeId) this.start(task, r.nodeId); // reserve the node now so back-to-back tasks spill correctly
    return { ...task, logs: [...task.logs] };
  }
  async cancelTask(id: string): Promise<Task> {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) throw new Error("not found");
    if (task.status === "queued" || task.status === "running") {
      task.status = "cancelled";
      task.finishedAt = now();
      this.release(task);
      this.pushTask(task);
      this.drain();
    }
    return { ...task, logs: [...task.logs] };
  }
  subscribe(fn: Listener, onStatus?: (s: "connected" | "disconnected") => void) {
    this.listeners.add(fn);
    onStatus?.("connected");
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Mock-only: tap a node to knock it offline / bring it back (demo the spill rules). */
  toggleOffline(id: NodeId) {
    const n = this.nodes.get(id)!;
    if (n.status === "offline") {
      n.status = "online";
      n.lastSeen = now();
      this.pushNode(n);
      this.drain();
      return;
    }
    const running = this.tasks.find((t) => t.id === n.currentTaskId);
    n.status = "offline";
    n.cpu = 0;
    n.currentTaskId = null;
    this.pushNode(n);
    if (running) {
      this.timers.get(running.id)?.forEach((t) => clearTimeout(t));
      running.status = "queued";
      running.logs.push(`✗ ${n.name} went offline, rerouting`);
      running.nodeId = null;
      const r = this.route(running, this.forced.get(running.id));
      running.reason = r.nodeId ? `${n.name} dropped. Rerouted: ${r.reason}` : `${n.name} dropped. ${r.reason}`;
      this.pushTask(running);
      if (r.nodeId) this.start(running, r.nodeId);
    }
  }
}
