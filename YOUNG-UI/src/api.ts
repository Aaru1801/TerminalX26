import { MockBackend } from "./mock";
import type { ConduitEvent, NewTask, Node, NodeId, Task } from "./types";

export interface Backend {
  mode: "live" | "mock";
  getNodes(): Promise<Node[]>;
  getTasks(): Promise<Task[]>;
  /** A task, or throws Notice when the master answered with a message instead (e.g. a file was sent). */
  createTask(body: NewTask): Promise<Task>;
  cancelTask(id: string): Promise<Task>;
  subscribe(fn: (e: ConduitEvent) => void, onStatus?: (s: "connected" | "disconnected") => void): () => void;
  toggleOffline?(id: NodeId): void;
}

/** The master computer refused the Conduit key (or none was given). */
export class KeyError extends Error {}
/** Not a failure: the master answered a sentence with a message, e.g. "Sent report.md to Arnav." */
export class Notice extends Error {}

const KEY_STORE = "conduit.key";
export function savedKey() {
  try {
    return localStorage.getItem(KEY_STORE) ?? "";
  } catch {
    return "";
  }
}
export function saveKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    /* private mode: the key lasts for this visit */
  }
}

/** POST /api/commands (conduit/shared/types.ts, CommandResult). Only the fields used here. */
type CommandResult =
  | { kind: "task"; task: Task }
  | { kind: "file.send"; message: string; delivery: { status: "pending" | "delivered" | "failed" } }
  | { kind: "clarify"; question: string; options: { name: string }[] }
  | { kind: "error"; message: string };

/** Events this UI understands. file.created and file.delivery are ignored; state.reset becomes a fleet.sync. */
const PASSED = new Set(["node.updated", "task.created", "task.updated", "task.done", "task.failed", "task.log"]);

/**
 * The Conduit master computer (conduit/ in this repo). Contract: conduit/shared/types.ts and conduit/docs/API.md.
 * Every /api call carries the Conduit key. The live socket uses a single-use ticket, and the master accepts it only
 * from its own origin (or one in CONDUIT_ALLOWED_ORIGINS), so this page is served by the master or by Vite's dev proxy (VITE_API_URL=/).
 */
class LiveBackend implements Backend {
  readonly mode = "live" as const;
  private root: URL;
  constructor(base: string, private key: string) {
    this.root = new URL(base || "/", window.location.href);
  }

  private url(path: string) {
    return this.root.href.replace(/\/$/, "") + path;
  }

  private async req<T>(path: string, init?: RequestInit): Promise<T> {
    // Never call a protected route without a key: the master counts each refusal as a failed login and
    // locks this address out for a while after 10 of them.
    if (!this.key) throw new KeyError("The master computer needs its Conduit key.");
    const res = await fetch(this.url(path), {
      ...init,
      headers: { "Content-Type": "application/json", ...(this.key ? { "X-Conduit-Key": this.key } : {}), ...(init?.headers ?? {}) },
      signal: init?.signal ?? AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.status === 401) throw new KeyError(this.key ? body?.error || "Wrong Conduit key." : "The master computer needs its Conduit key.");
    if (!res.ok || body === null) throw new Error(body?.error || `${res.status} from the master computer`);
    return body;
  }

  getNodes() {
    return this.req<Node[]>("/api/nodes");
  }
  getTasks() {
    return this.req<Task[]>("/api/tasks");
  }
  /** Goes through /api/commands, so "send Young's report to Arnav" works as well as tasks. */
  async createTask(body: NewTask) {
    const r = await this.req<CommandResult>("/api/commands", { method: "POST", body: JSON.stringify(body) });
    if (r.kind === "task") return r.task;
    if (r.kind === "file.send") {
      if (r.delivery.status === "delivered") throw new Notice(r.message);
      throw new Error(r.message);
    }
    if (r.kind === "clarify") throw new Notice(`${r.question} ${r.options.map((f) => f.name).join(", ")}. Say the file name.`);
    throw new Error(r.message);
  }
  cancelTask(id: string) {
    return this.req<Task>(`/api/tasks/${encodeURIComponent(id)}/cancel`, { method: "POST" });
  }

  subscribe(fn: (e: ConduitEvent) => void, onStatus?: (s: "connected" | "disconnected") => void) {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 500;
    let timer: number | undefined;
    const sync = () =>
      Promise.all([this.getNodes(), this.getTasks()])
        .then(([nodes, tasks]) => !closed && fn({ type: "fleet.sync", data: { nodes, tasks } }))
        .catch(() => {});
    const later = () => {
      if (!closed) timer = window.setTimeout(open, (retry = Math.min(retry * 2, 8000)));
    };
    const open = async () => {
      let ticket: string;
      try {
        ({ ticket } = await this.req<{ ticket: string }>("/api/ws-ticket", { method: "POST" }));
      } catch {
        onStatus?.("disconnected");
        return later();
      }
      if (closed) return;
      const u = new URL(this.root.href);
      u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
      u.pathname = u.pathname.replace(/\/$/, "") + "/ws";
      u.search = `ticket=${encodeURIComponent(ticket)}`;
      const sock = new WebSocket(u);
      ws = sock;
      sock.onopen = () => {
        retry = 500;
        onStatus?.("connected");
        void sync(); // events sent before this socket opened are gone
      };
      sock.onmessage = (m) => {
        let e: { type?: string };
        try {
          e = JSON.parse(m.data);
        } catch {
          return; // ignore malformed
        }
        if (e.type === "state.reset") void sync();
        else if (e.type && PASSED.has(e.type)) fn(e as ConduitEvent);
      };
      sock.onclose = () => {
        if (ws === sock) ws = null;
        onStatus?.("disconnected");
        later();
      };
    };
    void open();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      ws?.close();
    };
  }
}

/**
 * Live backend if VITE_API_URL is set and the master answers, otherwise sample data.
 * VITE_API_URL=/ means "the master that serves this page" (or Vite's dev proxy to it).
 */
export async function connectBackend(opts: { sample?: boolean } = {}): Promise<Backend> {
  const raw = import.meta.env.VITE_API_URL as string | undefined;
  if (raw && !opts.sample) {
    const base = raw.replace(/\/$/, "");
    try {
      const res = await fetch(base + "/api/health", { signal: AbortSignal.timeout(2500) });
      if (res.ok) return new LiveBackend(base, savedKey());
    } catch {
      /* fall through to sample data */
    }
    console.warn(`[conduit] ${raw} unreachable, using sample data`);
  }
  return new MockBackend();
}
