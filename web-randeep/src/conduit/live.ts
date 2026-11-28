// Live backend: talks to the MC over the REST + WebSocket contract in TEAM_PROMPT.md §6.
// The MC sits behind a Cloudflare Tunnel. Off the MC machine it wants the Conduit key:
// as the X-Conduit-Key header on REST calls, and as the first WebSocket message.

import type { Backend, ConduitEvent, NewTask, Node, Task } from './types';

/** The MC turned us away: no key, a wrong key, or remote access switched off. */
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

export class LiveBackend implements Backend {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private base: string;

  /** `base` may be a full URL or "/" for the MC that served this page. */
  constructor(base: string, private key: string, private onConnection: (up: boolean) => void = () => {}) {
    this.base = new URL(base, window.location.href).href.replace(/\/$/, '');
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.base + path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(this.key ? { 'X-Conduit-Key': this.key } : {}),
        ...(init?.headers ?? {}),
      },
      signal: init?.signal ?? AbortSignal.timeout(6000),
    });
    if (res.status === 401 || res.status === 403) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new KeyError(body.error || 'The MC needs its Conduit key.');
    }
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} returned ${res.status}`);
    return res.json() as Promise<T>;
  }

  async start(onEvent: (e: ConduitEvent) => void) {
    const health = await this.json<{ ok: boolean; keyRequired?: boolean }>('/api/health', { signal: AbortSignal.timeout(4000) });
    if (health.keyRequired && !this.key) throw new KeyError('This MC needs its Conduit key.');
    const [nodes, tasks] = await Promise.all([this.json<Node[]>('/api/nodes'), this.json<Task[]>('/api/tasks')]);
    this.connect(onEvent);
    return { nodes, tasks };
  }

  private connect(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    const ws = new WebSocket(this.base.replace(/^http/, 'ws') + '/ws');
    this.ws = ws;
    ws.onopen = () => {
      // Browsers can't put headers on a WebSocket, so the key goes in the first message. The MC ignores it locally.
      if (this.key) ws.send(JSON.stringify({ type: 'auth', key: this.key }));
      this.retry = 0;
      this.onConnection(true);
    };
    ws.onmessage = (m) => {
      try {
        onEvent(JSON.parse(m.data) as ConduitEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      this.onConnection(false);
      if (this.stopped) return;
      const wait = Math.min(8000, 500 * 2 ** this.retry++);
      window.setTimeout(() => this.connect(onEvent), wait);
    };
  }

  submit(input: NewTask) {
    return this.json<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(input) });
  }

  cancel(taskId: string) {
    return this.json<Task>(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST' });
  }

  async reset() {
    return (await this.json<{ nodes: Node[] }>('/api/reset', { method: 'POST' })).nodes;
  }

  stop() {
    this.stopped = true;
    this.ws?.close();
  }
}
