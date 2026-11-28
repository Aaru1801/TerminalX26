import { MockBackend } from "./mock";
import type { ConduitEvent, NewTask, Node, NodeId, Task } from "./types";

export interface Backend {
  mode: "live" | "mock";
  getNodes(): Promise<Node[]>;
  getTasks(): Promise<Task[]>;
  createTask(body: NewTask): Promise<Task>;
  cancelTask(id: string): Promise<Task>;
  subscribe(fn: (e: ConduitEvent) => void, onStatus?: (s: "connected" | "disconnected") => void): () => void;
  toggleOffline?(id: NodeId): void;
}

class LiveBackend implements Backend {
  readonly mode = "live" as const;
  constructor(private base: string) {}

  private async req<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.base + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  }
  getNodes() {
    return this.req<Node[]>("/api/nodes");
  }
  getTasks() {
    return this.req<Task[]>("/api/tasks");
  }
  createTask(body: NewTask) {
    return this.req<Task>("/api/tasks", { method: "POST", body: JSON.stringify(body) });
  }
  cancelTask(id: string) {
    return this.req<Task>(`/api/tasks/${id}/cancel`, { method: "POST" });
  }
  subscribe(fn: (e: ConduitEvent) => void, onStatus?: (s: "connected" | "disconnected") => void) {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 500;
    const url = this.base.replace(/^http/, "ws") + "/ws";
    const open = () => {
      ws = new WebSocket(url);
      ws.onopen = () => {
        retry = 500;
        onStatus?.("connected");
      };
      ws.onmessage = (m) => {
        try {
          fn(JSON.parse(m.data));
        } catch {
          /* ignore malformed */
        }
      };
      ws.onclose = () => {
        onStatus?.("disconnected");
        if (!closed) setTimeout(open, (retry = Math.min(retry * 2, 8000)));
      };
    };
    open();
    return () => {
      closed = true;
      ws?.close();
    };
  }
}

/** Live backend if VITE_API_URL is set and healthy, otherwise mock mode. */
export async function connectBackend(): Promise<Backend> {
  const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "");
  if (base) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch(base + "/api/health", { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) return new LiveBackend(base);
    } catch {
      /* fall through to mock */
    }
    console.warn(`[conduit] ${base} unreachable, using mock mode`);
  }
  return new MockBackend();
}
