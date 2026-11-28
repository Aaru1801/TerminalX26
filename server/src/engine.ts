// The MC's brain: holds machines and tasks in memory, routes, dispatches, queues, and emits live events.

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { classify } from './classify.js';
import { initialNodes, label, member } from './fleet.js';
import { Router } from './router.js';
import { cpuPercent, ram } from './stats.js';
import { spokenSummary } from './summary.js';
import type { ConduitEvent, NewTask, Node, NodeId, Task } from './types.js';

/** Something that can run tasks for one machine: a connected worker, or the practice simulator. */
export interface Executor {
  kind: 'worker' | 'simulated';
  run(task: Task): void;
  cancel(taskId: string): void;
}

const MAX_LOG_LINES = 400;
const copy = <T>(x: T): T => structuredClone(x);

export class Engine {
  readonly bus = new EventEmitter();
  private nodes = new Map<NodeId, Node>(initialNodes().map((n) => [n.id, n]));
  private tasks: Task[] = []; // oldest first; the API reverses it
  private byId = new Map<string, Task>();
  private candidates = new Map<string, NodeId[]>();
  private executors = new Map<NodeId, Executor>();
  private router = new Router();
  private timer: NodeJS.Timeout;

  constructor() {
    this.timer = setInterval(() => this.mcHeartbeat(), 3000);
    this.timer.unref();
    this.mcHeartbeat();
  }

  stop() {
    clearInterval(this.timer);
  }

  // ---- reads

  listNodes(): Node[] {
    return [...this.nodes.values()].sort((a, b) => a.rank - b.rank).map(copy);
  }

  listTasks(): Task[] {
    return [...this.tasks].reverse().map(copy);
  }

  getTask(id: string): Task | null {
    const t = this.byId.get(id);
    return t ? copy(t) : null;
  }

  executorKind(id: NodeId): Executor['kind'] | null {
    return this.executors.get(id)?.kind ?? null;
  }

  // ---- machines

  /** A worker (or simulator) is now running for this machine. Replaces any previous one. */
  attach(id: NodeId, ex: Executor, specs?: { ramTotalGb?: number }) {
    const old = this.executors.get(id);
    const node = this.nodes.get(id)!;
    this.executors.set(id, ex); // set first, so failing the old task never re-dispatches to the old executor
    if (old && old !== ex && node.currentTaskId) this.fail(node.currentTaskId, `${member(id).name}'s worker was replaced.`);
    if (specs?.ramTotalGb) node.ramTotalGb = specs.ramTotalGb;
    node.status = node.currentTaskId ? 'busy' : 'online';
    node.lastSeen = new Date().toISOString();
    this.emit({ type: 'node.updated', data: copy(node) });
    this.drain();
  }

  /** The executor went away. Only acts if it is still the current one for that machine. */
  detach(id: NodeId, ex: Executor, fallback?: () => Executor | undefined) {
    if (this.executors.get(id) !== ex) return;
    this.executors.delete(id);
    const node = this.nodes.get(id)!;
    if (node.currentTaskId) this.fail(node.currentTaskId, `Lost connection to ${member(id).name}.`);
    const next = fallback?.();
    if (next) return this.attach(id, next);
    if (id !== 'mc') {
      node.status = 'offline';
      node.cpu = 0;
      node.ramUsedGb = 0;
    }
    this.emit({ type: 'node.updated', data: copy(node) });
  }

  heartbeat(id: NodeId, stats: { cpu?: number; ramUsedGb?: number; ramTotalGb?: number }) {
    const node = this.nodes.get(id)!;
    if (typeof stats.cpu === 'number') node.cpu = Math.max(0, Math.min(100, Math.round(stats.cpu)));
    if (typeof stats.ramUsedGb === 'number') node.ramUsedGb = Math.round(stats.ramUsedGb * 10) / 10;
    if (typeof stats.ramTotalGb === 'number' && stats.ramTotalGb > 0) node.ramTotalGb = Math.round(stats.ramTotalGb * 10) / 10;
    node.lastSeen = new Date().toISOString();
    this.emit({ type: 'node.updated', data: copy(node) });
  }

  private mcHeartbeat() {
    // The MC reports its own machine, unless a worker on the MC already does.
    if (this.executors.get('mc')?.kind === 'worker') return;
    this.heartbeat('mc', { cpu: cpuPercent(), ...ram() });
  }

  // ---- tasks

  async submit(input: NewTask): Promise<Task> {
    const c = await classify(input);
    const decision = this.router.decide(c.size, c.nodeId, this.view());
    const task: Task = {
      id: randomUUID(),
      text: input.text.trim(),
      source: input.source,
      kind: c.kind,
      size: c.size,
      sizeSource: c.sizeSource,
      status: 'queued',
      nodeId: decision.nodeId,
      reason: decision.reason,
      logs: [],
      result: null,
      spokenSummary: null,
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
    };
    this.tasks.push(task);
    this.byId.set(task.id, task);
    this.candidates.set(task.id, decision.candidates);
    this.emit({ type: 'task.created', data: copy(task) });
    if (decision.assign) this.start(task, decision.assign);
    return copy(task);
  }

  cancel(id: string): Task | null {
    const task = this.byId.get(id);
    if (!task) return null;
    if (task.status === 'queued') {
      this.close(task, 'cancelled', null);
      this.emit({ type: 'task.updated', data: copy(task) });
    } else if (task.status === 'running') {
      const nodeId = task.nodeId!;
      this.executors.get(nodeId)?.cancel(task.id);
      this.close(task, 'cancelled', null);
      task.logs.push('Cancelled.');
      task.spokenSummary = `Cancelled "${task.text.slice(0, 60)}" on ${member(nodeId).name}.`;
      this.emit({ type: 'task.updated', data: copy(task) });
      this.free(nodeId);
    }
    return copy(task);
  }

  /** Reset demo: stop every running task, forget all tasks, and put each machine back to idle. */
  reset() {
    for (const task of this.tasks) {
      if (task.status === 'running' && task.nodeId) this.executors.get(task.nodeId)?.cancel(task.id);
    }
    this.tasks = [];
    this.byId.clear();
    this.candidates.clear();
    this.router = new Router();
    for (const node of this.nodes.values()) {
      node.currentTaskId = null;
      node.status = this.executors.has(node.id) || node.id === 'mc' ? 'online' : 'offline';
    }
    this.emit({ type: 'fleet.reset', data: { nodes: this.listNodes() } });
  }

  // Called by executors.

  log(taskId: string, line: string) {
    const task = this.byId.get(taskId);
    if (!task || task.status !== 'running') return;
    const clean = String(line).replace(/\s+$/, '').slice(0, 500);
    if (!clean) return;
    task.logs.push(clean);
    if (task.logs.length > MAX_LOG_LINES) task.logs.splice(0, task.logs.length - MAX_LOG_LINES);
    this.emit({ type: 'task.log', data: { taskId, line: clean } });
  }

  finish(taskId: string, result: string) {
    void this.end(taskId, 'done', result);
  }

  fail(taskId: string, error: string) {
    void this.end(taskId, 'failed', error);
  }

  private async end(taskId: string, status: 'done' | 'failed', result: string) {
    const task = this.byId.get(taskId);
    if (!task || task.status !== 'running') return; // late message for a cancelled task
    const nodeId = task.nodeId!;
    this.close(task, status, String(result ?? '').slice(0, 20000));
    this.free(nodeId);
    task.spokenSummary = await spokenSummary(copy(task));
    if (this.byId.get(taskId) !== task) return; // the demo was reset while the summary was written
    this.emit({ type: status === 'done' ? 'task.done' : 'task.failed', data: copy(task) });
  }

  // ---- internals

  private view() {
    return {
      isOnline: (id: NodeId) => this.executors.has(id),
      isFree: (id: NodeId) => this.executors.has(id) && !this.nodes.get(id)!.currentTaskId,
    };
  }

  private start(task: Task, nodeId: NodeId) {
    const node = this.nodes.get(nodeId)!;
    task.status = 'running';
    task.nodeId = nodeId;
    task.startedAt = new Date().toISOString();
    node.currentTaskId = task.id;
    node.status = 'busy';
    this.emit({ type: 'task.updated', data: copy(task) });
    this.emit({ type: 'node.updated', data: copy(node) });
    this.executors.get(nodeId)!.run(copy(task));
  }

  private close(task: Task, status: Task['status'], result: string | null) {
    task.status = status;
    task.result = result;
    task.finishedAt = new Date().toISOString();
    this.candidates.delete(task.id);
  }

  private free(nodeId: NodeId) {
    const node = this.nodes.get(nodeId)!;
    node.currentTaskId = null;
    node.status = this.executors.has(nodeId) || nodeId === 'mc' ? 'online' : 'offline';
    this.emit({ type: 'node.updated', data: copy(node) });
    this.drain();
  }

  /** Start queued tasks, oldest first, on any free machine they may use. */
  private drain() {
    const view = this.view();
    for (const task of this.tasks) {
      if (task.status !== 'queued') continue;
      const target = (this.candidates.get(task.id) ?? []).find((id) => view.isFree(id));
      if (!target) continue;
      task.reason = `${task.size} → ${label(target)}. It waited in the queue until ${member(target).name} was free.`;
      this.start(task, target);
    }
  }

  private emit(e: ConduitEvent) {
    this.bus.emit('event', e);
  }
}
