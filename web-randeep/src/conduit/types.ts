// Mirrors the Conduit contract: conduit/shared/types.ts and conduit/docs/API.md. Change it there first.
// Only the fields this UI uses. fleet.reset and fleet.sync are made by live.ts and practice.ts, not sent by the MC.

export type NodeId = 'mc' | 'sub1' | 'sub2' | 'sub3' | 'sub4';
export type Size = 'BT' | 'MT' | 'ST';
export type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface Node {
  id: NodeId;
  name: string;
  role: 'mc' | 'sub';
  rank: number;
  handles: Size[];
  status: 'online' | 'busy' | 'offline';
  cpu: number;
  ramUsedGb: number;
  ramTotalGb: number;
  currentTaskId: string | null;
  lastSeen: string;
}

export interface Task {
  id: string;
  text: string;
  source: 'voice' | 'text';
  kind: 'agent' | 'shell';
  size: Size;
  sizeSource: 'llm' | 'keywords' | 'user';
  status: TaskStatus;
  nodeId: NodeId | null;
  reason: string;
  logs: string[];
  result: string | null;
  spokenSummary: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface NewTask {
  text: string;
  source: 'voice' | 'text';
  kind?: 'agent' | 'shell';
  size?: Size;
  nodeId?: NodeId;
}

export type ConduitEvent =
  | { type: 'node.updated'; data: Node }
  | { type: 'task.created' | 'task.updated' | 'task.done' | 'task.failed'; data: Task }
  | { type: 'task.log'; data: { taskId: string; line: string } }
  | { type: 'fleet.reset'; data: { nodes: Node[] } }
  /** The whole state again, after the live socket (re)connects. */
  | { type: 'fleet.sync'; data: { nodes: Node[]; tasks: Task[] } };

/** What every backend (practice or live) gives the UI. */
export interface Backend {
  start(onEvent: (e: ConduitEvent) => void): Promise<{ nodes: Node[]; tasks: Task[] }>;
  submit(input: NewTask): Promise<Task>;
  cancel(taskId: string): Promise<Task>;
  /** Reset demo: stop everything, clear every task, free every machine. */
  reset(): Promise<Node[]>;
  stop(): void;
}

export const SIZE_WORD: Record<Size, string> = { BT: 'Big', MT: 'Medium', ST: 'Small' };
