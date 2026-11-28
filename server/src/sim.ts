// Practice workers (--simulate): stand in for machines with no real worker, so frontends can be built
// and the demo rehearsed before every sub has a worker running. Everything they say is marked as simulated.

import type { Engine, Executor } from './engine.js';
import { member } from './fleet.js';
import type { NodeId, Size, Task } from './types.js';

const SECONDS: Record<Size, [number, number]> = { ST: [4, 7], MT: [8, 13], BT: [15, 24] };
const RAM: Record<NodeId, number> = { mc: 32, sub1: 64, sub2: 32, sub3: 16, sub4: 8 };

const STEPS: Record<Size, string[]> = {
  ST: ['Reading the workspace', 'Collecting what was asked for', 'Writing the answer'],
  MT: ['Reading the relevant files', 'Planning the change', 'Editing code', 'Running the tests', 'Tests pass'],
  BT: ['Reading the project', 'Planning the work in steps', 'Creating files', 'Editing code', 'Installing dependencies', 'Building', 'Running the tests', 'All checks pass'],
};

export class SimulatedWorker implements Executor {
  readonly kind = 'simulated' as const;
  private timers = new Map<string, NodeJS.Timeout[]>();
  private beat: NodeJS.Timeout;
  private busy = false;

  constructor(private engine: Engine, private id: NodeId) {
    engine.heartbeat(id, { ramTotalGb: RAM[id], ...this.stats() });
    this.beat = setInterval(() => engine.heartbeat(id, this.stats()), 3000);
    this.beat.unref();
  }

  dispose() {
    clearInterval(this.beat);
    for (const id of this.timers.keys()) this.cancel(id);
  }

  private stats() {
    const total = RAM[this.id];
    const cpu = this.busy ? 55 + Math.random() * 40 : 3 + Math.random() * 9;
    const ramUsedGb = total * (this.busy ? 0.55 + Math.random() * 0.2 : 0.3 + Math.random() * 0.1);
    return { cpu, ramUsedGb };
  }

  run(task: Task) {
    const [lo, hi] = SECONDS[task.size];
    const total = (lo + Math.random() * (hi - lo)) * 1000;
    const steps = [`[simulated] No real worker on ${member(this.id).name} yet, so this run is practice.`, ...STEPS[task.size]];
    const timers = steps.map((line, i) => setTimeout(() => this.engine.log(task.id, line), (total * i) / steps.length));
    timers.push(
      setTimeout(() => {
        this.busy = false;
        this.timers.delete(task.id);
        this.engine.finish(task.id, `[simulated] Finished "${task.text}". Start a real worker on ${member(this.id).name} for real output.`);
      }, total),
    );
    this.busy = true;
    this.timers.set(task.id, timers);
  }

  cancel(taskId: string) {
    for (const t of this.timers.get(taskId) ?? []) clearTimeout(t);
    this.timers.delete(taskId);
    this.busy = false;
  }
}
