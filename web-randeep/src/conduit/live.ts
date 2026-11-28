// Live backend: talks to the Conduit MC (conduit/ in this repo) over its REST + WebSocket API.
// The contract is conduit/shared/types.ts and conduit/docs/API.md.
//   - Every /api call carries the Conduit key in X-Conduit-Key (only /api/health is open).
//   - Browsers can't put headers on a WebSocket, so the live socket uses a single-use ticket:
//     POST /api/ws-ticket with the key, then connect to /ws?ticket=…  A new ticket is fetched for every reconnect.
//   - The MC accepts browser sockets only from its own origin (or one listed in CONDUIT_ALLOWED_ORIGINS). So the page is
//     served by the MC (CONDUIT_WEB_DIR) or by Vite's dev proxy (vite.config.ts), with VITE_API_URL=/ .

import type { Backend, ConduitEvent, NewTask, Node, Task } from './types';

/** The MC turned us away: no key, a wrong key, or too many wrong tries. */
export class KeyError extends Error {}

/** Not a failure: the MC answered a command with a message instead of a task ("Sent report.md to Arnav."). */
export class Notice extends Error {}

const KEY_STORE = 'conduit-key';

export function savedKey() {
  try {
    return localStorage.getItem(KEY_STORE) ?? '';
  } catch {
    return '';
  }
}

export function saveKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    /* private mode: the key lasts for this visit only */
  }
}

/** What POST /api/commands answers (conduit/shared/types.ts, CommandResult). Only the fields used here. */
type CommandResult =
  | { kind: 'task'; task: Task }
  | { kind: 'file.send'; message: string; delivery: { status: 'pending' | 'delivered' | 'failed' } }
  | { kind: 'clarify'; question: string; options: { name: string }[] }
  | { kind: 'error'; message: string };

/** MC events this UI understands. Others (file.created, file.delivery) are ignored: this UI has no file view. */
const PASSED = new Set(['node.updated', 'task.created', 'task.updated', 'task.done', 'task.failed', 'task.log']);

export class LiveBackend implements Backend {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private timer: number | undefined;
  private base: string;

  /** `base` may be a full URL or "/" for the MC that served this page. */
  constructor(base: string, private key: string, private onConnection: (up: boolean) => void = () => {}) {
    this.base = new URL(base, window.location.href).href.replace(/\/$/, '');
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    // Never call a protected route without a key: the MC counts each refusal as a failed login and
    // locks this address out for a while after 10 of them.
    if (!this.key && path !== '/api/health') throw new KeyError('This MC needs its Conduit key.');
    const res = await fetch(this.base + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(this.key ? { 'X-Conduit-Key': this.key } : {}),
        ...(init?.headers ?? {}),
      },
      signal: init?.signal ?? AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.status === 401) throw new KeyError(this.key ? body?.error || 'Wrong Conduit key.' : 'This MC needs its Conduit key.');
    if (!res.ok || body === null) throw new Error(body?.error || `${init?.method ?? 'GET'} ${path} returned ${res.status}`);
    return body;
  }

  private snapshot() {
    return Promise.all([this.json<Node[]>('/api/nodes'), this.json<Task[]>('/api/tasks')]);
  }

  async start(onEvent: (e: ConduitEvent) => void) {
    // /api/health needs no key, so a failure here means the MC can't be reached at all.
    await this.json<{ ok: boolean }>('/api/health', { signal: AbortSignal.timeout(4000) });
    const [nodes, tasks] = await this.snapshot(); // a missing or wrong key fails here with KeyError
    void this.connect(onEvent);
    return { nodes, tasks };
  }

  private later(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    const wait = Math.min(8000, 500 * 2 ** this.retry++);
    this.timer = window.setTimeout(() => void this.connect(onEvent), wait);
  }

  private async connect(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    let ticket: string;
    try {
      ({ ticket } = await this.json<{ ticket: string }>('/api/ws-ticket', { method: 'POST' }));
    } catch {
      this.onConnection(false);
      return this.later(onEvent);
    }
    if (this.stopped) return;
    const url = new URL(this.base);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = url.pathname.replace(/\/$/, '') + '/ws';
    url.search = `ticket=${encodeURIComponent(ticket)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.retry = 0;
      this.onConnection(true);
      // Events sent before the socket opened (or while it was down) are gone: catch up from the MC's state.
      this.snapshot()
        .then(([nodes, tasks]) => onEvent({ type: 'fleet.sync', data: { nodes, tasks } }))
        .catch(() => {});
    };
    ws.onmessage = (m) => {
      let e: { type?: string; data?: unknown };
      try {
        e = JSON.parse(m.data);
      } catch {
        return; // ignore malformed frames
      }
      if (e.type === 'state.reset') {
        // The demo was reset (maybe from another screen): the MC sends no data, so fetch the fresh fleet.
        this.json<Node[]>('/api/nodes')
          .then((nodes) => onEvent({ type: 'fleet.reset', data: { nodes } }))
          .catch(() => {});
      } else if (e.type && PASSED.has(e.type)) onEvent(e as ConduitEvent);
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.onConnection(false);
      this.later(onEvent);
    };
  }

  /**
   * Sends one sentence through /api/commands, so file commands such as "send Young's report to Arnav" work too.
   * Returns the task, or throws Notice with the MC's answer when the sentence was not a task.
   */
  async submit(input: NewTask) {
    const r = await this.json<CommandResult>('/api/commands', { method: 'POST', body: JSON.stringify(input) });
    if (r.kind === 'task') return r.task;
    if (r.kind === 'file.send') {
      if (r.delivery.status === 'delivered') throw new Notice(r.message);
      throw new Error(r.message);
    }
    if (r.kind === 'clarify') throw new Notice(`${r.question} ${r.options.map((f) => f.name).join(', ')}. Say the file name.`);
    throw new Error(r.message);
  }

  cancel(taskId: string) {
    return this.json<Task>(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' });
  }

  /** Reset demo: force, so running tasks are stopped too. Their machines free up once each worker confirms. */
  async reset() {
    await this.json<{ ok: boolean }>('/api/demo/reset', { method: 'POST', body: JSON.stringify({ force: true }) });
    return this.json<Node[]>('/api/nodes');
  }

  stop() {
    this.stopped = true;
    window.clearTimeout(this.timer);
    this.ws?.close();
  }
}
