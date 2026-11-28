// Who is in the fleet, strongest first (TEAM_PROMPT.md §2), and the words that name each machine.

import type { Node, NodeId, Size } from './types.js';

interface Member {
  id: NodeId;
  name: string;
  rank: number;
  handles: Size[];
  /** Lower-case phrases that address this machine in a spoken or typed task. */
  aliases: string[];
}

export const MEMBERS: Member[] = [
  { id: 'mc', name: 'Aarav B', rank: 0, handles: [], aliases: ['aarav b', 'master computer', 'the mc', 'conduit-mc'] },
  { id: 'sub1', name: 'Young', rank: 1, handles: ['BT'], aliases: ['young', 'sub 1', 'sub one', 'sub1', 'conduit-sub1'] },
  { id: 'sub2', name: 'Arnav', rank: 2, handles: ['MT'], aliases: ['arnav', 'sub 2', 'sub two', 'sub2', 'conduit-sub2'] },
  { id: 'sub3', name: 'Randeep', rank: 3, handles: ['ST'], aliases: ['randeep', 'sub 3', 'sub three', 'sub3', 'conduit-sub3'] },
  { id: 'sub4', name: 'Aarav D', rank: 4, handles: ['ST'], aliases: ['aarav d', 'sub 4', 'sub four', 'sub4', 'conduit-sub4'] },
];

export function member(id: NodeId): Member {
  return MEMBERS.find((m) => m.id === id)!;
}

/** "Young (Sub #1)" or "Aarav B (MC)". */
export function label(id: NodeId): string {
  const m = member(id);
  return m.rank === 0 ? `${m.name} (MC)` : `${m.name} (Sub #${m.rank})`;
}

export function initialNodes(): Node[] {
  const now = new Date().toISOString();
  return MEMBERS.map((m) => ({
    id: m.id,
    name: m.name,
    role: m.rank === 0 ? 'mc' : 'sub',
    rank: m.rank,
    handles: m.handles,
    status: m.rank === 0 ? 'online' : 'offline',
    cpu: 0,
    ramUsedGb: 0,
    ramTotalGb: 0,
    currentTaskId: null,
    lastSeen: now,
  }));
}
