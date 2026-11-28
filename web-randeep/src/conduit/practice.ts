// Practice backend: a stand-in for the MC that runs entirely in the browser.
// It follows the same classification and routing rules as TEAM_PROMPT.md §2,
// and emits the same events as the live /ws socket, so the UI can't tell the difference.

import type { Backend, ConduitEvent, NewTask, Node, NodeId, Size, Task } from './types';
import { SIZE_WORD } from './types';

const now = () => new Date().toISOString();
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
/** Copy a task for the UI, so later pushes to the backend's log array don't leak into React state. */
const snap = (t: Task): Task => ({ ...t, logs: [...t.logs] });
const rid = () => 't_' + Math.random().toString(36).slice(2, 9);
const jitter = (base: number, spread: number) => Math.max(1, Math.min(99, base + (Math.random() - 0.5) * spread));

// Placeholder specs for practice mode. The live MC reports real numbers.
const FLEET: Node[] = [
  { id: 'mc', name: 'Aarav B', role: 'mc', rank: 0, handles: [], status: 'online', cpu: 9, ramUsedGb: 11, ramTotalGb: 32, currentTaskId: null, lastSeen: now() },
  { id: 'sub1', name: 'Young', role: 'sub', rank: 1, handles: ['BT'], status: 'online', cpu: 6, ramUsedGb: 14, ramTotalGb: 64, currentTaskId: null, lastSeen: now() },
  { id: 'sub2', name: 'Arnav', role: 'sub', rank: 2, handles: ['MT'], status: 'online', cpu: 5, ramUsedGb: 9, ramTotalGb: 32, currentTaskId: null, lastSeen: now() },
  { id: 'sub3', name: 'Randeep', role: 'sub', rank: 3, handles: ['ST'], status: 'online', cpu: 4, ramUsedGb: 6, ramTotalGb: 16, currentTaskId: null, lastSeen: now() },
  { id: 'sub4', name: 'Aarav D', role: 'sub', rank: 4, handles: ['ST'], status: 'online', cpu: 7, ramUsedGb: 5, ramTotalGb: 8, currentTaskId: null, lastSeen: now() },
];

const NAME_PATTERNS: [RegExp, NodeId][] = [
  [/aarav\s*b\b|\bmaster\b/i, 'mc'],
  [/aarav\s*d\b/i, 'sub4'],
  [/\byoung\b/i, 'sub1'],
  [/\barnav\b/i, 'sub2'],
  [/\brandeep\b/i, 'sub3'],
];

/** Only treat a name as an address when it's used like one: "Young, …", "send to Arnav", "have Randeep …". */
export function addressedNode(text: string): NodeId | undefined {
  for (const [re, id] of NAME_PATTERNS) {
    const name = re.source;
    const lead = new RegExp(`^\\s*(hey\\s+)?(${name})\\s*[,:]`, 'i');
    const verb = new RegExp(`\\b(send|give|have|ask|tell|get|put)\\s+(it\\s+|this\\s+)?(to\\s+|on\\s+)?(${name})`, 'i');
    const on = new RegExp(`\\bon\\s+(${name})('s)?\\s+(machine|computer|laptop)`, 'i');
    if (lead.test(text) || verb.test(text) || on.test(text)) return id;
  }
  return undefined;
}

export function classify(text: string): Size {
  const t = text.toLowerCase();
  if (/\b(build|refactor|deploy|migrate|redesign|rewrite|render|train|scaffold|landing page|whole|entire)\b/.test(t)) return 'BT';
  if (/\b(summari[sz]e|list|check|status|what'?s|how much|how many|show|count|disk|uptime|ping|remind)\b/.test(t)) return 'ST';
  return 'MT';
}

const CANDIDATES: Record<Size, NodeId[]> = {
  BT: ['sub1', 'sub2'],
  MT: ['sub2', 'sub1', 'sub3'],
  ST: ['sub4', 'sub3', 'sub2', 'sub1'],
};

function script(task: Task, who: string): { lines: string[]; ms: number; result: string; spoken: string } {
  const t = task.text.replace(/\s+/g, ' ').trim();
  const short = t.length > 48 ? t.slice(0, 46).trimEnd() + '…' : t;
  if (task.size === 'BT') {
    return {
      ms: 22000,
      lines: [
        'Opened ~/conduit-workspace',
        'Reading the project: 214 files',
        'Plan: 4 steps',
        'Step 1 of 4: set up the structure',
        'Created 6 files',
        'Step 2 of 4: write the main pieces',
        'Edited src/App.tsx (+182 lines)',
        'Step 3 of 4: wire it together',
        'Running npm run build',
        'Build passed in 6.2s',
        'Step 4 of 4: check it',
        'Running npm test: 14 passed',
      ],
      result: `Done: ${t}. 4 steps, 9 files changed, build and 14 tests pass.`,
      spoken: `${who} finished the big task. The build passes and all 14 tests are green.`,
    };
  }
  if (task.size === 'MT') {
    return {
      ms: 11000,
      lines: [
        'Opened ~/conduit-workspace',
        'Found 3 relevant files',
        'Writing the change',
        'Edited 2 files (+64 −12)',
        'Running npm test',
        'npm test: 9 passed',
      ],
      result: `Done: ${t}. 2 files changed, 9 tests pass.`,
      spoken: `${who} finished "${short}". Two files changed and the tests pass.`,
    };
  }
  return {
    ms: 5000,
    lines: ['Opened ~/conduit-workspace', 'Reading what it needs', 'Writing the answer'],
    result: `Answer for "${t}": 12 commits since yesterday, mostly the worker and the router. Nothing is failing.`,
    spoken: `${who} says: 12 commits since yesterday, mostly the worker and the router. Nothing is failing.`,
  };
}

export class PracticeBackend implements Backend {
  private nodes = new Map<NodeId, Node>();
  private tasks = new Map<string, Task>();
  private emit: (e: ConduitEvent) => void = () => {};
  private timers = new Set<number>();
  private beat = 0;
  private stRobin = 0;

  async start(onEvent: (e: ConduitEvent) => void) {
    this.emit = onEvent;
    FLEET.forEach((n) => this.nodes.set(n.id, { ...n, lastSeen: now() }));
    this.seed();
    this.beat = window.setInterval(() => this.heartbeat(), 2000);
    return { nodes: [...this.nodes.values()], tasks: this.sorted() };
  }

  stop() {
    window.clearInterval(this.beat);
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers.clear();
  }

  async submit(input: NewTask): Promise<Task> {
    const named = input.nodeId ?? addressedNode(input.text);
    const size: Size = input.size ?? classify(input.text);
    const task: Task = {
      id: rid(),
      text: input.text.trim(),
      source: input.source,
      kind: input.kind ?? 'agent',
      size,
      sizeSource: input.size ? 'user' : 'keywords',
      status: 'queued',
      nodeId: null,
      reason: '',
      logs: [],
      result: null,
      spokenSummary: null,
      createdAt: now(),
      startedAt: null,
      finishedAt: null,
    };
    this.tasks.set(task.id, task);
    this.place(task, named);
    this.emit({ type: 'task.created', data: snap(task) });
    if (task.status === 'running') this.run(task, 0);
    return snap(task);
  }

  async cancel(taskId: string): Promise<Task> {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error('No such task');
    if (task.status === 'running' || task.status === 'queued') {
      const wasRunning = task.status === 'running';
      task.status = 'cancelled';
      task.finishedAt = now();
      task.logs.push('Cancelled from Conduit');
      this.emit({ type: 'task.updated', data: snap(task) });
      if (wasRunning && task.nodeId) this.free(task.nodeId);
    }
    return snap(task);
  }

  async reset(): Promise<Node[]> {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers.clear();
    this.tasks.clear();
    this.named?.clear();
    this.stRobin = 0;
    for (const n of this.nodes.values()) {
      if (n.status === 'offline') continue;
      n.currentTaskId = null;
      n.status = 'online';
      n.cpu = jitter(n.role === 'mc' ? 12 : 6, 8);
    }
    const nodes = [...this.nodes.values()].map((n) => ({ ...n }));
    this.emit({ type: 'fleet.reset', data: { nodes } });
    return nodes;
  }

  // ---------------------------------------------------------------- routing

  private named?: Map<string, NodeId>;

  private place(task: Task, named?: NodeId) {
    if (named) {
      (this.named ??= new Map()).set(task.id, named);
      const n = this.nodes.get(named)!;
      task.nodeId = named;
      if (n.status === 'online' && !n.currentTaskId) {
        this.assign(task, n);
        task.reason = `You asked for ${n.name}, so it went straight there.`;
      } else {
        task.status = 'queued';
        task.reason = `You asked for ${n.name}. ${n.name} is busy, so it's next in line there.`;
      }
      return;
    }
    let order = CANDIDATES[task.size];
    if (task.size === 'ST' && this.stRobin++ % 2 === 1) order = ['sub3', 'sub4', 'sub2', 'sub1'];
    const free = order.map((id) => this.nodes.get(id)!).find((n) => n.status === 'online' && !n.currentTaskId);
    const first = this.nodes.get(order[0])!;
    const word = SIZE_WORD[task.size];
    if (free) {
      this.assign(task, free);
      task.reason =
        free.id === first.id || (task.size === 'ST' && (free.id === 'sub3' || free.id === 'sub4'))
          ? `${word} task, and ${free.name} was free.`
          : `${word} task. ${first.name} is busy, so it moved over to ${free.name}.`;
    } else {
      task.status = 'queued';
      task.nodeId = first.id;
      task.reason = `${word} task. Every machine that can take it is busy, so it's waiting for ${first.name}.`;
    }
  }

  private assign(task: Task, n: Node) {
    task.nodeId = n.id;
    task.status = 'running';
    task.startedAt = now();
    n.currentTaskId = task.id;
    n.status = 'busy';
    n.cpu = jitter(70, 20);
    this.emit({ type: 'node.updated', data: { ...n } });
  }

  private free(id: NodeId) {
    const n = this.nodes.get(id)!;
    n.currentTaskId = null;
    n.status = 'online';
    n.cpu = jitter(8, 6);
    this.emit({ type: 'node.updated', data: { ...n } });
    // Hand the oldest waiting task that can use this machine to it.
    const waiting = [...this.tasks.values()]
      .filter((t) => t.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const t of waiting) {
      const named = this.named?.get(t.id);
      const fits = named ? named === id : CANDIDATES[t.size].includes(id);
      if (!fits) continue;
      this.assign(t, n);
      t.reason += ` ${n.name} freed up and took it.`;
      this.emit({ type: 'task.updated', data: snap(t) });
      this.run(t, 0);
      break;
    }
  }

  private run(task: Task, fromLine: number) {
    const who = this.nodes.get(task.nodeId!)!.name;
    const s = script(task, who);
    const step = s.ms / (s.lines.length + 1);
    s.lines.slice(fromLine).forEach((line, i) => {
      this.later(step * (i + 1), () => {
        if (task.status !== 'running') return;
        task.logs.push(line);
        this.emit({ type: 'task.log', data: { taskId: task.id, line } });
      });
    });
    this.later(step * (s.lines.length - fromLine + 1), () => {
      if (task.status !== 'running') return;
      task.status = 'done';
      task.finishedAt = now();
      task.result = s.result;
      task.spokenSummary = s.spoken;
      this.emit({ type: 'task.done', data: snap(task) });
      this.free(task.nodeId!);
    });
  }

  private later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private heartbeat() {
    for (const n of this.nodes.values()) {
      if (n.status === 'offline') continue;
      n.cpu = Math.round(n.currentTaskId ? jitter(74, 30) : jitter(n.role === 'mc' ? 12 : 6, 8));
      n.ramUsedGb = Math.round(Math.min(n.ramTotalGb * 0.92, Math.max(2, n.ramUsedGb + (Math.random() - 0.5) * 0.8)) * 10) / 10;
      n.lastSeen = now();
      this.emit({ type: 'node.updated', data: { ...n } });
    }
  }

  private sorted() {
    return [...this.tasks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(snap);
  }

  // A believable moment to open on: Young mid-way through a big job, two jobs already finished.
  private seed() {
    const done = (text: string, size: Size, nodeId: NodeId, minsAgo: number): Task => {
      const who = this.nodes.get(nodeId)!.name;
      const base: Task = {
        id: rid(), text, source: 'voice', kind: 'agent', size, sizeSource: 'llm', status: 'done', nodeId,
        reason: `${SIZE_WORD[size]} task, and ${who} was free.`, logs: [], result: null, spokenSummary: null,
        createdAt: ago(minsAgo * 60 + 20), startedAt: ago(minsAgo * 60 + 18), finishedAt: ago(minsAgo * 60),
      };
      const s = script(base, who);
      return { ...base, logs: s.lines, result: s.result, spokenSummary: s.spoken };
    };
    const a = done("Summarize yesterday's commits", 'ST', 'sub4', 7);
    const b = done('Write unit tests for utils.js', 'MT', 'sub2', 3);
    this.tasks.set(a.id, a);
    this.tasks.set(b.id, b);

    const young = this.nodes.get('sub1')!;
    const live: Task = {
      id: rid(), text: 'Build a landing page for Conduit', source: 'voice', kind: 'agent', size: 'BT', sizeSource: 'llm',
      status: 'running', nodeId: 'sub1', reason: 'Big task, and Young was free.', logs: [], result: null,
      spokenSummary: null, createdAt: ago(9), startedAt: ago(8), finishedAt: null,
    };
    const s = script(live, young.name);
    live.logs = s.lines.slice(0, 4);
    this.tasks.set(live.id, live);
    young.currentTaskId = live.id;
    young.status = 'busy';
    young.cpu = 81;
    this.run(live, 4);
  }
}
