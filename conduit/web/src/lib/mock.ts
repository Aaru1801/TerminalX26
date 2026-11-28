// Demo data. Used only when the user picks "Use demo data" or opens ?demo=1.
// It imitates the server closely enough to rehearse the demo with no network.
import { FLEET, ROUTES } from "@shared/fleet";
import { LIMITS } from "@shared/limits";
import type {
  CommandRequest,
  CommandResult,
  FileDelivery,
  FileRef,
  Node,
  NodeId,
  ServerEvent,
  Size,
  Task,
} from "@shared/types";
import { ApiError, saveBlob } from "./api";
import type { Backend, Conn, Snapshot } from "./api";

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
let seq = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(++seq).toString(36)}`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nameOf = (id: NodeId) => FLEET.find((m) => m.id === id)?.name ?? id;
const label = (id: NodeId) => {
  const m = FLEET.find((x) => x.id === id);
  return m ? `${m.name} (${m.role === "mc" ? "MC" : `Sub #${m.rank}`})` : id;
};

const SCRIPT: Record<Size, string[]> = {
  ST: ["Reading README.md", "→ Read README.md", "Drafting a short summary"],
  MT: [
    "Looking at src/utils.js",
    "→ Read src/utils.js",
    "→ Write test/utils.test.js",
    "Covered slugify, clamp and formatBytes",
    "Checking edge cases",
  ],
  BT: [
    "Planning the page structure",
    "→ Read README.md",
    "→ Write outbox/index.html",
    "→ Write outbox/styles.css",
    "Adding the hero and the fleet section",
    "Tightening copy and spacing",
    "Final pass over the layout",
  ],
};

const RESULT: Record<Size, string> = {
  ST: "The README describes a small sample project: a utils module, an auth module with login and token checks, and a short TODO list. Three TODOs are open.",
  MT: "Wrote test/utils.test.js with 9 tests covering slugify, clamp and formatBytes, including empty input and out-of-range values. The tests were written but not run on this machine.",
  BT: "Built a one-page landing page: hero with the pitch line, a fleet section showing the five machines, and a short how-it-works strip. Files are in the outbox.",
};

function sizeOf(text: string): Size {
  const t = text.toLowerCase();
  if (/\b(build|refactor|deploy|migrate|redesign|implement|landing page)\b/.test(t)) return "BT";
  if (/\b(fix|debug|write|add|update|tests?)\b/.test(t)) return "MT";
  if (/\b(summari[sz]e|list|check|show|status|disk|count|what|how much)\b/.test(t)) return "ST";
  return "MT";
}

function namedNode(text: string): NodeId | null {
  const t = text.toLowerCase().trim();
  for (const m of FLEET) {
    for (const alias of m.aliases) {
      const n = esc(alias);
      const hit =
        new RegExp(`^(?:(?:hey|ok|okay)[ ,]+)?${n}\\s*[,:]`).test(t) ||
        new RegExp(`^(?:please\\s+)?(?:have|ask|tell|get)\\s+${n}\\b`).test(t) ||
        new RegExp(`\\b(?:send (?:this |it )?to|on)\\s+${n}[.!]?$`).test(t);
      if (hit) return m.id;
    }
  }
  return null;
}

function nodeByWord(word: string): NodeId | null {
  const w = word.toLowerCase().replace(/[^a-z ]/g, "").trim();
  for (const m of FLEET) if (m.aliases.some((a) => a === w)) return m.id;
  return null;
}

export class MockBackend implements Backend {
  readonly demo = true;
  private nodes: Node[] = [];
  private tasks: Task[] = []; // newest first
  private files: FileRef[] = [];
  private deliveries: FileDelivery[] = [];
  private pins = new Map<string, NodeId>();
  private timers = new Set<number>();
  private lastSt: NodeId = ROUTES.ST.alternate[1];
  private emit: (e: ServerEvent) => void = () => {};

  constructor() {
    this.seed();
  }

  private seed(): void {
    this.nodes = FLEET.map((m, i) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      rank: m.rank,
      handles: [...m.handles],
      status: m.role === "mc" ? ("offline" as const) : ("online" as const),
      cpu: m.role === "mc" ? 0 : 6 + i * 4,
      ramUsedGb: m.role === "mc" ? 0 : Math.round((m.ramTotalGb || 16) * 0.38 * 10) / 10,
      ramTotalGb: m.ramTotalGb || 16,
      currentTaskId: null,
      lastSeen: iso(),
    }));
    const report: FileRef = {
      id: "demo-file-report",
      name: "auth-review.md",
      sizeBytes: 2841,
      sha256: "demo",
      fromNodeId: "sub1",
      taskId: "demo-task-1",
      createdAt: iso(-9 * 60_000),
    };
    this.files = [report];
    this.tasks = [
      {
        id: "demo-task-2",
        text: "Summarize the README",
        source: "voice",
        kind: "agent",
        size: "ST",
        sizeSource: "keywords",
        status: "done",
        nodeId: "sub3",
        reason: `ST → ${label("sub3")}. It is idle`,
        logs: SCRIPT.ST,
        result: RESULT.ST,
        spokenSummary: "Randeep summarized the README. It is a small sample project with three open TODOs.",
        inputFileIds: [],
        outputFiles: [],
        createdAt: iso(-4 * 60_000),
        startedAt: iso(-4 * 60_000),
        finishedAt: iso(-4 * 60_000 + 6000),
      },
      {
        id: "demo-task-1",
        text: "Young, review the auth module and write up what you find",
        source: "voice",
        kind: "agent",
        size: "MT",
        sizeSource: "keywords",
        status: "done",
        nodeId: "sub1",
        reason: `MT → ${label("sub1")}. You chose this machine`,
        logs: ["→ Read src/auth.js", "→ Write outbox/auth-review.md"],
        result: "Reviewed src/auth.js. Wrote auth-review.md with two findings: tokens never expire, and login does not rate-limit.",
        spokenSummary: "Young reviewed the auth module and wrote a report with two findings.",
        inputFileIds: [],
        outputFiles: [report],
        createdAt: iso(-10 * 60_000),
        startedAt: iso(-10 * 60_000),
        finishedAt: iso(-9 * 60_000),
      },
    ];
    this.deliveries = [];
  }

  start(onEvent: (e: ServerEvent) => void, onConn: (c: Conn) => void): void {
    this.stop();
    this.emit = onEvent;
    onConn("demo");
    this.every(LIMITS.heartbeatMs, () => {
      for (const n of this.nodes) {
        if (n.status === "offline") continue;
        const busy = n.status === "busy";
        n.cpu = Math.round(busy ? 55 + Math.random() * 35 : 4 + Math.random() * 14);
        const base = n.ramTotalGb * (busy ? 0.6 : 0.38);
        n.ramUsedGb = Math.round((base + Math.random() * 0.8) * 10) / 10;
        n.lastSeen = iso();
        this.emit({ type: "node.updated", data: { ...n } });
      }
    });
  }

  stop(): void {
    for (const t of this.timers) {
      window.clearInterval(t);
      window.clearTimeout(t);
    }
    this.timers.clear();
    this.emit = () => {};
  }

  private every(ms: number, fn: () => void): number {
    const id = window.setInterval(fn, ms);
    this.timers.add(id);
    return id;
  }

  private after(ms: number, fn: () => void): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private node(id: NodeId): Node {
    return this.nodes.find((n) => n.id === id)!;
  }

  private free(id: NodeId): boolean {
    const n = this.node(id);
    return n.status === "online" && !n.currentTaskId;
  }

  private pick(size: Size, pinned: NodeId | null): { nodeId: NodeId; reason: string } | null {
    if (pinned) {
      return this.free(pinned)
        ? { nodeId: pinned, reason: `${size} → ${label(pinned)}. You chose this machine` }
        : null;
    }
    if (size === "ST") {
      const [a, b] = ROUTES.ST.alternate;
      const order = this.lastSt === a ? [b, a] : [a, b];
      const primary = order.find((id) => this.free(id));
      if (primary) {
        this.lastSt = primary;
        return { nodeId: primary, reason: `ST → ${label(primary)}. It is idle` };
      }
      const spill = ROUTES.ST.spill.find((id) => this.free(id));
      return spill
        ? { nodeId: spill, reason: `ST → ${label(spill)}. Both small-task machines are busy, spilled` }
        : null;
    }
    const chain = ROUTES[size];
    const found = chain.find((id) => this.free(id));
    if (!found) return null;
    return {
      nodeId: found,
      reason:
        found === chain[0]
          ? `${size} → ${label(found)}. It is idle`
          : `${size} → ${label(found)}. ${label(chain[0])} is busy, spilled`,
    };
  }

  private copy(task: Task): Task {
    return { ...task, logs: [...task.logs], outputFiles: [...task.outputFiles] };
  }

  private dispatch(): void {
    for (const task of [...this.tasks].reverse()) {
      if (task.status !== "queued") continue;
      const choice = this.pick(task.size, this.pins.get(task.id) ?? null);
      if (!choice) continue;
      const node = this.node(choice.nodeId);
      Object.assign(task, { status: "running", nodeId: node.id, reason: choice.reason, startedAt: iso() });
      Object.assign(node, { status: "busy", currentTaskId: task.id });
      this.emit({ type: "task.updated", data: this.copy(task) });
      this.emit({ type: "node.updated", data: { ...node } });
      this.run(task);
    }
  }

  private run(task: Task): void {
    const lines = SCRIPT[task.size];
    let step = 0;
    const timer = this.every(task.size === "BT" ? 1900 : 1300, () => {
      if (task.status !== "running") {
        window.clearInterval(timer);
        this.timers.delete(timer);
        return;
      }
      if (step < lines.length) {
        const line = lines[step++];
        task.logs.push(line);
        this.emit({ type: "task.log", data: { taskId: task.id, line } });
        return;
      }
      window.clearInterval(timer);
      this.timers.delete(timer);
      this.finish(task);
    });
  }

  private release(task: Task): void {
    if (!task.nodeId) return;
    const node = this.node(task.nodeId);
    if (node.currentTaskId !== task.id) return;
    Object.assign(node, { status: "online", currentTaskId: null });
    this.emit({ type: "node.updated", data: { ...node } });
  }

  private finish(task: Task): void {
    const who = task.nodeId ? nameOf(task.nodeId) : "The fleet";
    task.status = "done";
    task.finishedAt = iso();
    task.result = RESULT[task.size];
    if (task.size === "BT" && task.nodeId) {
      const file: FileRef = {
        id: uid("demo-file"),
        name: "index.html",
        sizeBytes: 6120,
        sha256: "demo",
        fromNodeId: task.nodeId,
        taskId: task.id,
        createdAt: iso(),
      };
      this.files.unshift(file);
      task.outputFiles.push(file);
      this.emit({ type: "file.created", data: file });
    }
    this.release(task);
    this.emit({ type: "task.updated", data: this.copy(task) });
    this.dispatch();
    this.after(500, () => {
      task.spokenSummary = `${who} finished. ${task.result?.split(". ")[0] ?? ""}.`;
      this.emit({ type: "task.done", data: this.copy(task) });
    });
  }

  async snapshot(): Promise<Snapshot> {
    return {
      nodes: this.nodes.map((n) => ({ ...n })),
      tasks: this.tasks.map((t) => this.copy(t)),
      files: [...this.files],
      deliveries: [...this.deliveries],
    };
  }

  async command(req: CommandRequest): Promise<CommandResult> {
    const text = req.text.trim();
    if (!text) return { kind: "error", message: "Say or type a task first." };

    const send = /^(?:please\s+)?(?:send|share|give)\s+(.+?)\s+to\s+(.+?)[.!]?$/i.exec(text);
    if (send) {
      const to = nodeByWord(send[2]);
      if (to) {
        const words = send[1]
          .toLowerCase()
          .replace(/'s\b/g, "")
          .split(/[^a-z0-9.]+/)
          .filter((w) => w && !["the", "a", "file", "my", "that", "this"].includes(w));
        const matches = this.files.filter((f) => {
          const hay = `${f.name} ${f.fromNodeId ? nameOf(f.fromNodeId) : "upload"}`.toLowerCase();
          return words.length > 0 && words.every((w) => hay.includes(w) || (w === "report" && /review|report/.test(hay)));
        });
        if (matches.length === 0) return { kind: "error", message: `No file matches "${send[1]}".` };
        if (matches.length > 1) {
          return { kind: "clarify", question: `Which file should go to ${nameOf(to)}?`, toNodeId: to, options: matches };
        }
        const delivery = await this.sendFile(matches[0].id, to);
        return { kind: "file.send", file: matches[0], delivery, message: `Sent ${matches[0].name} to ${nameOf(to)}.` };
      }
    }

    const pinned = req.nodeId ?? namedNode(text);
    const size = req.size ?? sizeOf(text);
    const task: Task = {
      id: uid("demo-task"),
      text,
      source: req.source,
      kind: req.kind ?? "agent",
      size,
      sizeSource: req.size ? "user" : "keywords",
      status: "queued",
      nodeId: pinned ?? (size === "BT" ? ROUTES.BT[0] : size === "MT" ? ROUTES.MT[0] : ROUTES.ST.alternate[0]),
      reason: pinned
        ? `Queued for ${label(pinned)} (your choice). It is busy`
        : `Queued. No machine that can take a ${size} is free`,
      logs: [],
      result: null,
      spokenSummary: null,
      inputFileIds: req.inputFileIds ?? [],
      outputFiles: [],
      createdAt: iso(),
      startedAt: null,
      finishedAt: null,
    };
    if (pinned) this.pins.set(task.id, pinned);
    this.tasks.unshift(task);
    this.emit({ type: "task.created", data: this.copy(task) });
    this.dispatch();
    return { kind: "task", task: this.copy(task) };
  }

  async cancel(taskId: string): Promise<Task> {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error("Task not found.");
    if (task.status === "queued" || task.status === "running") {
      task.status = "cancelled";
      task.finishedAt = iso();
      this.release(task);
      this.emit({ type: "task.updated", data: this.copy(task) });
      this.dispatch();
    }
    return this.copy(task);
  }

  async upload(file: File): Promise<FileRef> {
    if (/^\.env|\.pem$|\.key$|^id_(rsa|ed25519)/i.test(file.name)) {
      throw new Error("That looks like a secret file, so it was refused.");
    }
    const ref: FileRef = {
      id: uid("demo-file"),
      name: file.name,
      sizeBytes: file.size,
      sha256: "demo",
      fromNodeId: null,
      taskId: null,
      createdAt: iso(),
    };
    this.files.unshift(ref);
    this.emit({ type: "file.created", data: ref });
    return ref;
  }

  async download(file: FileRef): Promise<void> {
    saveBlob(new Blob([`Demo data: ${file.name}\nThis file is a placeholder.\n`], { type: "text/plain" }), file.name);
  }

  async reset(force: boolean): Promise<void> {
    if (!force && this.tasks.some((t) => t.status === "running")) {
      throw new ApiError(409, "Tasks are still running. Cancel them first, or force the reset.");
    }
    const emit = this.emit;
    for (const t of this.timers) {
      window.clearInterval(t);
      window.clearTimeout(t);
    }
    this.timers.clear();
    this.seed();
    this.tasks = [];
    this.files = [];
    this.deliveries = [];
    this.pins.clear();
    this.start(emit, () => {});
    emit({ type: "state.reset", data: {} });
  }

  async sendFile(fileId: string, nodeId: NodeId): Promise<FileDelivery> {
    const file = this.files.find((f) => f.id === fileId);
    if (!file) throw new Error("File not found.");
    const delivery: FileDelivery = {
      id: uid("demo-delivery"),
      fileId,
      fileName: file.name,
      toNodeId: nodeId,
      status: "pending",
      savedAs: null,
      error: null,
      createdAt: iso(),
      finishedAt: null,
    };
    this.deliveries.unshift(delivery);
    this.emit({ type: "file.delivery", data: { ...delivery } });
    await new Promise<void>((resolve) => this.after(900, resolve));
    if (this.node(nodeId).status === "offline") {
      Object.assign(delivery, { status: "failed", error: `${nameOf(nodeId)} is offline.`, finishedAt: iso() });
    } else {
      Object.assign(delivery, { status: "delivered", savedAs: file.name, finishedAt: iso() });
    }
    this.emit({ type: "file.delivery", data: { ...delivery } });
    return { ...delivery };
  }
}
