import type {
  CommandRequest,
  CommandResult,
  FileDelivery,
  FileRef,
  Node,
  NodeId,
  ServerEvent,
  Task,
  WsTicket,
} from "@shared/types";

/** status 0 means the network request itself failed (backend unreachable). */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export type Conn = "connecting" | "live" | "reconnecting" | "offline" | "demo" | "unauthorized";

export interface Snapshot {
  nodes: Node[];
  tasks: Task[];
  files: FileRef[];
  deliveries: FileDelivery[];
}

/** The real API and the demo data implement the same surface, so the UI cannot tell them apart. */
export interface Backend {
  readonly demo: boolean;
  start(onEvent: (e: ServerEvent) => void, onConn: (c: Conn) => void): void;
  stop(): void;
  snapshot(): Promise<Snapshot>;
  command(req: CommandRequest): Promise<CommandResult>;
  cancel(taskId: string): Promise<Task>;
  upload(file: File): Promise<FileRef>;
  download(file: FileRef): Promise<void>;
  sendFile(fileId: string, nodeId: NodeId): Promise<FileDelivery>;
  /** POST /api/demo/reset. 409 while tasks run unless force. */
  reset(force: boolean): Promise<void>;
}

interface Init {
  method?: string;
  body?: BodyInit;
  headers?: Record<string, string>;
}

async function request(key: string, path: string, init: Init = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? "GET",
      body: init.body,
      headers: { "x-conduit-key": key, ...(init.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "Can't reach Conduit. Check the connection.");
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    try {
      const body: unknown = await res.json();
      if (body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string") {
        message = (body as { error: string }).error;
      }
    } catch {
      /* not JSON */
    }
    if (res.status === 429) {
      const after = Number(res.headers.get("retry-after"));
      message += Number.isFinite(after) && after > 0 ? ` Try again in ${Math.ceil(after)} s.` : " Try again shortly.";
    }
    throw new ApiError(res.status, message);
  }
  return res;
}

async function json<T>(key: string, path: string, init?: Init): Promise<T> {
  const res = await request(key, path, init);
  return (await res.json()) as T;
}

const postJson = <T>(key: string, path: string, body: unknown): Promise<T> =>
  json<T>(key, path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });

/** The files endpoints may not exist on an older server: treat 404 as "no files yet". */
async function listOrEmpty<T>(key: string, path: string): Promise<T[]> {
  try {
    const v = await json<unknown>(key, path);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return [];
    throw e;
  }
}

/** Throws ApiError: 401 wrong key, 429 rate limited, 0 unreachable. */
export async function verifyKey(key: string): Promise<void> {
  const nodes = await json<unknown>(key, "/api/nodes");
  if (!Array.isArray(nodes)) throw new ApiError(0, "This address did not answer like a Conduit server.");
}

export async function backendReachable(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return !!body && typeof body === "object" && (body as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export class RealBackend implements Backend {
  readonly demo = false;
  private readonly key: string;
  private ws: WebSocket | null = null;
  private stopped = true;
  private connecting = false;
  private retry = 0;
  private timer: number | undefined;
  private hiddenAt = 0;
  private onEvent: (e: ServerEvent) => void = () => {};
  private onConn: (c: Conn) => void = () => {};

  constructor(key: string) {
    this.key = key;
  }

  start(onEvent: (e: ServerEvent) => void, onConn: (c: Conn) => void): void {
    this.onEvent = onEvent;
    this.onConn = onConn;
    this.stopped = false;
    this.retry = 0;
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("online", this.wake);
    window.addEventListener("pageshow", this.wake);
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("pageshow", this.wake);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped || this.connecting) return;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.connecting = true;
    this.onConn(this.retry === 0 ? "connecting" : "reconnecting");
    try {
      // A short-lived single-use ticket, so the API key never appears in a URL.
      const { ticket } = await postJson<WsTicket>(this.key, "/api/ws-ticket", {});
      if (this.stopped) return;
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${location.host}/ws?ticket=${encodeURIComponent(ticket)}`);
      this.ws = ws;
      ws.onopen = () => {
        this.retry = 0;
        this.onConn("live");
      };
      ws.onmessage = (m) => {
        try {
          const e: unknown = JSON.parse(String(m.data));
          if (e && typeof e === "object" && typeof (e as { type?: unknown }).type === "string") {
            this.onEvent(e as ServerEvent);
          }
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.schedule();
        }
      };
      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      };
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        this.stopped = true;
        this.onConn("unauthorized");
        return;
      }
      this.schedule();
    } finally {
      this.connecting = false;
    }
  }

  private schedule(): void {
    if (this.stopped) return;
    this.onConn(navigator.onLine === false ? "offline" : "reconnecting");
    const delay = Math.min(10_000, 800 * 2 ** this.retry);
    this.retry += 1;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.connect(), delay);
  }

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden") {
      this.hiddenAt = Date.now();
      return;
    }
    // A phone that slept can hold a socket that looks open but is dead: replace it.
    const sleptMs = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = 0;
    if (sleptMs > 4000 && this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.wake();
  };

  private wake = (): void => {
    if (this.stopped || document.visibilityState === "hidden") return;
    if (!this.ws || this.ws.readyState > WebSocket.OPEN) {
      window.clearTimeout(this.timer);
      this.retry = 0;
      void this.connect();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.onConn("live"); // makes the UI refetch
    }
  };

  async snapshot(): Promise<Snapshot> {
    const [nodes, tasks, files, deliveries] = await Promise.all([
      json<Node[]>(this.key, "/api/nodes"),
      json<Task[]>(this.key, "/api/tasks"),
      listOrEmpty<FileRef>(this.key, "/api/files"),
      listOrEmpty<FileDelivery>(this.key, "/api/deliveries"),
    ]);
    return { nodes, tasks, files, deliveries };
  }

  command(req: CommandRequest): Promise<CommandResult> {
    return postJson<CommandResult>(this.key, "/api/commands", req);
  }

  cancel(taskId: string): Promise<Task> {
    return postJson<Task>(this.key, `/api/tasks/${encodeURIComponent(taskId)}/cancel`, {});
  }

  upload(file: File): Promise<FileRef> {
    return json<FileRef>(this.key, "/api/files", {
      method: "POST",
      headers: { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) },
      body: file,
    });
  }

  async download(file: FileRef): Promise<void> {
    const res = await request(this.key, `/api/files/${encodeURIComponent(file.id)}`);
    saveBlob(await res.blob(), file.name);
  }

  sendFile(fileId: string, nodeId: NodeId): Promise<FileDelivery> {
    return postJson<FileDelivery>(this.key, `/api/files/${encodeURIComponent(fileId)}/send`, { nodeId });
  }

  async reset(force: boolean): Promise<void> {
    await postJson<unknown>(this.key, "/api/demo/reset", force ? { force: true } : {});
  }
}
