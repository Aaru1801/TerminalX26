// Routing rules from TEAM_PROMPT.md §2. Pure: give it the fleet's state, get back a decision.

import { label, member } from './fleet.js';
import type { NodeId, Size } from './types.js';

export interface FleetView {
  /** Connected, with something able to run the task, and not running anything. */
  isFree(id: NodeId): boolean;
  /** Connected at all (may be busy). */
  isOnline(id: NodeId): boolean;
}

export interface Decision {
  /** The machine that runs it now, or null when it waits in the queue. */
  assign: NodeId | null;
  /** The machine shown on the task (assign, or who it is waiting for). */
  nodeId: NodeId;
  /** Machines that may pick it up from the queue, in order of preference. */
  candidates: NodeId[];
  reason: string;
}

const SPILL: Record<Exclude<Size, 'ST'>, NodeId[]> = {
  BT: ['sub1', 'sub2'],
  MT: ['sub2', 'sub1', 'sub3'],
};
const ST_ANY: NodeId[] = ['sub4', 'sub3', 'sub2', 'sub1'];

const short = (id: NodeId) => (member(id).rank === 0 ? 'the MC' : `Sub #${member(id).rank}`);

function why(view: FleetView, ids: NodeId[]): string {
  const busy = ids.filter((id) => view.isOnline(id)).map((id) => member(id).name);
  const off = ids.filter((id) => !view.isOnline(id)).map((id) => member(id).name);
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
  const parts: string[] = [];
  if (busy.length) parts.push(`${join(busy)} ${busy.length > 1 ? 'are' : 'is'} busy`);
  if (off.length) parts.push(`${join(off)} ${off.length > 1 ? 'are' : 'is'} offline`);
  return parts.join(' and ');
}

export class Router {
  /** Which small-task machine goes first next time both are idle. */
  private stTurn: NodeId = 'sub3';

  decide(size: Size, pinned: NodeId | null, view: FleetView): Decision {
    if (pinned) return this.pinned(size, pinned, view);
    if (size === 'ST') return this.small(view);

    const order = SPILL[size];
    const [first] = order;
    const free = order.find((id) => view.isFree(id));
    if (free === first) {
      return { assign: first, nodeId: first, candidates: order, reason: `${size} → ${label(first)}. ${short(first)} is idle.` };
    }
    if (free) {
      const skipped = order.slice(0, order.indexOf(free));
      return {
        assign: free,
        nodeId: free,
        candidates: order,
        reason: `${size} → ${label(free)}. ${why(view, skipped)}, so it spilled to the next strongest free machine.`,
      };
    }
    return {
      assign: null,
      nodeId: first,
      candidates: order,
      reason: `${size} queued for ${label(first)}. ${why(view, order)}. It starts on the first of them to free up.`,
    };
  }

  private pinned(size: Size, id: NodeId, view: FleetView): Decision {
    if (view.isFree(id)) {
      return { assign: id, nodeId: id, candidates: [id], reason: `${size} → ${label(id)}. You named ${member(id).name}, so the size was not used to route it.` };
    }
    return {
      assign: null,
      nodeId: id,
      candidates: [id],
      reason: `${size} queued for ${label(id)}, who you named. ${why(view, [id])}, so it waits for ${member(id).name}.`,
    };
  }

  private small(view: FleetView): Decision {
    const pair: NodeId[] = this.stTurn === 'sub3' ? ['sub3', 'sub4'] : ['sub4', 'sub3'];
    const idle = pair.find((id) => view.isFree(id));
    if (idle) {
      this.stTurn = idle === 'sub3' ? 'sub4' : 'sub3';
      const other = idle === 'sub3' ? 'sub4' : 'sub3';
      const note = view.isFree(other) ? `taking turns with ${short(other)}` : `${member(other).name} ${view.isOnline(other) ? 'is busy' : 'is offline'}`;
      return { assign: idle, nodeId: idle, candidates: ST_ANY, reason: `ST → ${label(idle)}. ${short(idle)} is idle (${note}).` };
    }
    const spill = ST_ANY.find((id) => view.isFree(id));
    if (spill) {
      return {
        assign: spill,
        nodeId: spill,
        candidates: ST_ANY,
        reason: `ST → ${label(spill)}. ${why(view, ['sub3', 'sub4'])}, so it spilled to the weakest free machine.`,
      };
    }
    return {
      assign: null,
      nodeId: pair[0],
      candidates: ST_ANY,
      reason: `ST queued. ${why(view, ['sub1', 'sub2', 'sub3', 'sub4'])}. It starts on the first sub to free up.`,
    };
  }
}
