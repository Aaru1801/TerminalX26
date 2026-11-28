// Live backend: talks to the Conduit MC (conduit/docs/API.md, conduit/shared/types.ts).
// REST calls carry the key as the X-Conduit-Key header. The live socket uses a single-use ticket
// from POST /api/ws-ticket, so the key never goes in a URL.

import type { Backend, ConduitEvent, NewTask, Node, Task } from './types';

/** The MC turned us away: no key, a wrong key, or too many wrong tries. */
export class KeyError extends Error {}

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

/**
 * Where the MC is. A build served by the MC talks to its own origin. `npm run dev` without
 * VITE_API_URL has no MC, so it uses practice data.
 */
export function apiBase(): string | undefined {
  const url = import.meta.env.VITE_API_URL as string | undefined;
  if (url) return url;
  return import.meta.env.DEV ? undefined : '/';
}

const abs = (base: string) => new URL(base, window.location.href).href.replace(/\/$/, '');

async function errorText(res: Response) {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error || `The MC answered ${res.status}`;
}

/** Downloads one file the fleet made. Files are always sent as attachments, never opened on this page. */
export async function downloadFile(fileId: string, name: string) {
  const base = apiBase();
  if (!base) throw new Error('Files need the live MC');
  const res = await fetch(`${abs(base)}/api/files/${encodeURIComponent(fileId)}`, {
    headers: { 'X-Conduit-Key': savedKey() },
  });
  if (!res.ok) throw new Error(await errorText(res));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const PASS_THROUGH = new Set(['node.updated', 'task.created', 'task.updated', 'task.done', 'task.failed', 'task.log']);

export class LiveBackend implements Backend {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private timer: number | undefined;
  private base: string;

  /** `base` may be a full URL or "/" for the MC that served this page. */
  constructor(base: string, private key: string, private onConnection: (up: boolean) => void = () => {}) {
    this.base = abs(base);
  }

  private async json<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
    // Never call a protected route without a key: each refusal counts as a failed login for this address.
    if (!this.key && path !== '/api/health') throw new KeyError('The MC needs its Conduit key.');
    const res = await fetch(this.base + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(this.key ? { 'X-Conduit-Key': this.key } : {}),
        ...(init?.headers ?? {}),
      },
      signal: init?.signal ?? AbortSignal.timeout(init?.timeoutMs ?? 8000),
    });
    if (res.status === 401) throw new KeyError(this.key ? 'Wrong key. Check the key on the main computer.' : 'The MC needs its Conduit key.');
    if (res.status === 429) {
      const wait = res.headers.get('Retry-After');
      throw new KeyError(`${await errorText(res)}${wait ? ` (try again in ${wait} s)` : ''}`);
    }
    if (!res.ok) throw new Error(await errorText(res));
    return res.json() as Promise<T>;
  }

  async start(onEvent: (e: ConduitEvent) => void) {
    await this.json<{ ok: boolean }>('/api/health', { timeoutMs: 5000 });
    const [nodes, tasks] = await Promise.all([this.json<Node[]>('/api/nodes'), this.json<Task[]>('/api/tasks')]);
    void this.connect(onEvent);
    return { nodes, tasks };
  }

  private async connect(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    let ticket: string;
    try {
      ticket = (await this.json<{ ticket: string }>('/api/ws-ticket', { method: 'POST' })).ticket;
    } catch {
      return this.retryLater(onEvent);
    }
    if (this.stopped) return;
    const ws = new WebSocket(`${this.base.replace(/^http/, 'ws')}/ws?ticket=${encodeURIComponent(ticket)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onConnection(true);
      // Events sent before this socket opened (or while it was down) are gone: catch up from the MC's state.
      Promise.all([this.json<Node[]>('/api/nodes'), this.json<Task[]>('/api/tasks')]).then(
        ([nodes, tasks]) => !this.stopped && onEvent({ type: 'fleet.sync', data: { nodes, tasks } }),
        () => {},
      );
    };
    ws.onmessage = (m) => {
      let e: { type?: string; data?: unknown };
      try {
        e = JSON.parse(m.data);
      } catch {
        return;
      }
      if (e.type === 'state.reset') {
        // The demo was reset: refetch the fleet and clear the feed.
        this.json<Node[]>('/api/nodes').then((nodes) => onEvent({ type: 'fleet.reset', data: { nodes } }), () => {});
      } else if (e.type && PASS_THROUGH.has(e.type)) onEvent(e as ConduitEvent);
      // file.created and file.delivery are not shown in this UI.
    };
    ws.onclose = () => {
      this.onConnection(false);
      this.retryLater(onEvent);
    };
  }

  private retryLater(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    const wait = Math.min(8000, 500 * 2 ** this.retry++);
    this.timer = window.setTimeout(() => void this.connect(onEvent), wait);
  }

  /** One sentence: a task, or a file command such as "send Randeep's summary to Arnav". */
  async submit(input: NewTask): Promise<Task> {
    type CommandResult =
      | { kind: 'task'; task: Task }
      | { kind: 'file.send'; message: string; delivery: { id: string; toNodeId: Task['nodeId']; status: string } }
      | { kind: 'clarify'; question: string; toNodeId: Task['nodeId']; options: { name: string }[] }
      | { kind: 'error'; message: string };
    // The file send waits for the laptop to confirm the hash, so give it time.
    const r = await this.json<CommandResult>('/api/commands', { method: 'POST', body: JSON.stringify(input), timeoutMs: 70_000 });
    if (r.kind === 'task') return r.task;
    if (r.kind === 'error') throw new Error(r.message);
    // File commands are not tasks on the MC. Show them in the conversation as a finished note.
    const now = new Date().toISOString();
    const note = (status: Task['status'], nodeId: Task['nodeId'], reason: string, result: string): Task => ({
      id: `note-${crypto.randomUUID()}`, text: input.text, source: input.source, kind: 'agent', size: 'ST',
      sizeSource: 'keywords', status, nodeId, reason, logs: [], result, spokenSummary: result,
      createdAt: now, startedAt: now, finishedAt: now,
    });
    if (r.kind === 'file.send')
      return note(r.delivery.status === 'delivered' ? 'done' : 'failed', r.delivery.toNodeId, 'File sent through the MC, checked by SHA-256', r.message);
    const names = r.options.map((o) => o.name).join(', ');
    return note('failed', r.toNodeId, r.question, `${r.question} Matching files: ${names}. Say the exact file name, for example "send ${r.options[0]?.name} to ...".`);
  }

  cancel(taskId: string) {
    return this.json<Task>(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' });
  }

  async reset() {
    // The Reset button already asks twice, so stop running tasks too.
    await this.json<{ ok: boolean }>('/api/demo/reset', { method: 'POST', body: JSON.stringify({ force: true }) });
    return this.json<Node[]>('/api/nodes');
  }

  stop() {
    this.stopped = true;
    window.clearTimeout(this.timer);
    this.ws?.close();
  }
}
