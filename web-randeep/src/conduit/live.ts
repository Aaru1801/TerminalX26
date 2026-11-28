// Live backend: talks to the MC over the REST + WebSocket contract in TEAM_PROMPT.md §6.

import type { Backend, ConduitEvent, NewTask, Node, Task } from './types';

export class LiveBackend implements Backend {
  private ws: WebSocket | null = null;
  private stopped = false;
  private retry = 0;
  private base: string;

  constructor(base: string, private onConnection: (up: boolean) => void = () => {}) {
    this.base = base.replace(/\/$/, '');
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.base + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      signal: init?.signal ?? AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} returned ${res.status}`);
    return res.json() as Promise<T>;
  }

  async start(onEvent: (e: ConduitEvent) => void) {
    await this.json<{ ok: boolean }>('/api/health', { signal: AbortSignal.timeout(2500) });
    const [nodes, tasks] = await Promise.all([this.json<Node[]>('/api/nodes'), this.json<Task[]>('/api/tasks')]);
    this.connect(onEvent);
    return { nodes, tasks };
  }

  private connect(onEvent: (e: ConduitEvent) => void) {
    if (this.stopped) return;
    const ws = new WebSocket(this.base.replace(/^http/, 'ws') + '/ws');
    this.ws = ws;
    ws.onopen = () => {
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

  stop() {
    this.stopped = true;
    this.ws?.close();
  }
}
