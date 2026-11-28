import { ROUTES } from "../../shared/fleet.js";
import type { Node, NodeId, Size } from "../../shared/types.js";

export interface Choice {
  nodeId: NodeId;
  reason: string;
}

/** Routing decisions over a live node list. Holds only the small-task round-robin state. */
export function createRouter(nodes: Node[]) {
  const get = (id: NodeId) => nodes.find((n) => n.id === id)!;
  const label = (id: NodeId) => {
    const n = get(id);
    return `${n.name} (${n.role === "mc" ? "MC" : "Sub #" + n.rank})`;
  };
  const isFree = (id: NodeId) => {
    const n = get(id);
    return n.status === "online" && !n.currentTaskId;
  };
  const why = (id: NodeId) => (get(id).status === "offline" ? "offline" : "busy");

  let lastSt: NodeId = ROUTES.ST.alternate[1]; // so the first small task goes to the first of the pair

  /** The machine that can start this task right now, or null if it has to wait. */
  function pick(size: Size, pinned: NodeId | null): Choice | null {
    if (pinned)
      return isFree(pinned) ? { nodeId: pinned, reason: `${size} → ${label(pinned)}. You chose this machine` } : null;

    if (size === "ST") {
      const [a, b] = ROUTES.ST.alternate;
      const order = lastSt === a ? [b, a] : [a, b];
      const primary = order.find(isFree);
      if (primary) {
        lastSt = primary;
        return { nodeId: primary, reason: `ST → ${label(primary)}. It is idle (small tasks alternate)` };
      }
      const spill = ROUTES.ST.spill.find(isFree);
      return spill
        ? { nodeId: spill, reason: `ST → ${label(spill)}. Both small-task machines are unavailable, spilled` }
        : null;
    }

    const chain = ROUTES[size];
    const found = chain.find(isFree);
    if (!found) return null;
    return found === chain[0]
      ? { nodeId: found, reason: `${size} → ${label(found)}. It is idle` }
      : { nodeId: found, reason: `${size} → ${label(found)}. ${label(chain[0])} is ${why(chain[0])}, spilled` };
  }

  /** For a task that has to wait: the machine to show it under, and why. */
  function queuedInfo(size: Size, pinned: NodeId | null): Choice {
    if (pinned)
      return { nodeId: pinned, reason: `Queued for ${label(pinned)} (your choice). It is ${why(pinned)}` };
    const preferred: NodeId =
      size === "ST"
        ? (ROUTES.ST.alternate.find((id) => get(id).status !== "offline") ?? ROUTES.ST.alternate[0])
        : ROUTES[size][0];
    return { nodeId: preferred, reason: `Queued. No machine that takes a ${size} is free right now` };
  }

  return { pick, queuedInfo, label, reset: () => void (lastSt = ROUTES.ST.alternate[1]) };
}

export type Router = ReturnType<typeof createRouter>;
