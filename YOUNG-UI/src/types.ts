// Mirrors the Conduit contract: conduit/shared/types.ts and conduit/docs/API.md. Only the fields this UI uses.
export type NodeId = "mc" | "sub1" | "sub2" | "sub3" | "sub4";
export type Size = "BT" | "MT" | "ST";
export type TaskStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface Node {
  id: NodeId;
  name: string;
  role: "mc" | "sub";
  rank: number;
  handles: Size[];
  status: "online" | "busy" | "offline";
  cpu: number;
  ramUsedGb: number;
  ramTotalGb: number;
  currentTaskId: string | null;
  lastSeen: string;
}

export interface Task {
  id: string;
  text: string;
  source: "voice" | "text";
  kind: "agent" | "shell";
  size: Size;
  sizeSource: "llm" | "keywords" | "user";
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
  source: "voice" | "text";
  kind?: "agent" | "shell";
  size?: Size;
  nodeId?: NodeId;
}

export type ConduitEvent =
  | { type: "node.updated"; data: Node }
  | { type: "task.created" | "task.updated" | "task.done" | "task.failed"; data: Task }
  | { type: "task.log"; data: { taskId: string; line: string } }
  /** The whole state again: made by api.ts when the live socket (re)connects or the demo is reset. */
  | { type: "fleet.sync"; data: { nodes: Node[]; tasks: Task[] } };
