// The Conduit contract. Every frontend, the worker and the voiceOS integration use these shapes.
// Change it only together with every caller, the tests and docs/API.md.

export type NodeId = "mc" | "sub1" | "sub2" | "sub3" | "sub4";
export type Size = "BT" | "MT" | "ST";
export type TaskStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export type TaskKind = "agent" | "shell";
export type TaskSource = "voice" | "text";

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

export interface FileRef {
  id: string;
  name: string;
  sizeBytes: number;
  sha256: string;
  fromNodeId: NodeId | null;
  taskId: string | null;
  createdAt: string;
}

export interface Task {
  id: string;
  text: string;
  source: TaskSource;
  kind: TaskKind;
  size: Size;
  sizeSource: "llm" | "keywords" | "user";
  status: TaskStatus;
  /** Running or finished: the machine that ran it. Queued: the machine it is waiting for or prefers. */
  nodeId: NodeId | null;
  /** One line explaining the routing decision. */
  reason: string;
  logs: string[];
  result: string | null;
  spokenSummary: string | null;
  inputFileIds: string[];
  outputFiles: FileRef[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

// ---------------------------------------------------------------- REST bodies

export interface CreateTaskRequest {
  text: string;
  source: TaskSource;
  kind?: TaskKind;
  size?: Size;
  nodeId?: NodeId;
  inputFileIds?: string[];
}

export type DeliveryStatus = "pending" | "delivered" | "failed";

/** One attempt to put a file into a laptop's inbox. "delivered" means the worker confirmed the hash. */
export interface FileDelivery {
  id: string;
  fileId: string;
  fileName: string;
  toNodeId: NodeId;
  status: DeliveryStatus;
  /** The name it was saved under in the receiver's inbox (never overwrites, so it may differ). */
  savedAs: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface SendFileRequest {
  nodeId: NodeId;
}

/** POST /api/commands: one sentence that is either a task or a file command ("send Young's report to Arnav"). */
export type CommandRequest = CreateTaskRequest;

export type CommandResult =
  | { kind: "task"; task: Task }
  | { kind: "file.send"; file: FileRef; delivery: FileDelivery; message: string }
  /** More than one file matches. Ask the user, then call POST /api/files/:id/send with { nodeId: toNodeId }. */
  | { kind: "clarify"; question: string; toNodeId: NodeId; options: FileRef[] }
  | { kind: "error"; message: string };

export interface WsTicket {
  ticket: string;
  expiresInMs: number;
}

export interface ApiError {
  error: string;
}

// ---------------------------------------------------------------- live events on /ws

export type ServerEvent =
  | { type: "node.updated"; data: Node }
  | { type: "task.created"; data: Task }
  | { type: "task.updated"; data: Task }
  /** Sent once, after spokenSummary is ready. Speak on these two. */
  | { type: "task.done"; data: Task }
  | { type: "task.failed"; data: Task }
  | { type: "task.log"; data: { taskId: string; line: string } }
  | { type: "file.created"; data: FileRef }
  | { type: "file.delivery"; data: FileDelivery }
  /** Demo state was reset. Drop local state and refetch. */
  | { type: "state.reset"; data: Record<string, never> };

export type ServerEventType = ServerEvent["type"];

// ---------------------------------------------------------------- worker socket on /worker

export interface WorkerFile {
  id: string;
  name: string;
  sizeBytes: number;
  sha256: string;
}

/** Shell tasks are a closed set. The worker maps each id to a fixed command; no text reaches a shell. */
export type ShellCommandId = "disk-usage" | "git-log" | "git-status" | "npm-test";

export interface WorkerTask {
  id: string;
  text: string;
  kind: TaskKind;
  command: ShellCommandId | null;
  inputFiles: WorkerFile[];
}

export type WorkerToMc =
  | {
      type: "hello";
      nodeId: NodeId;
      token: string;
      specs: { cpuCores: number; ramTotalGb: number };
      platform?: string;
      fake?: boolean;
    }
  | { type: "heartbeat"; cpu: number; ramUsedGb: number }
  | { type: "log"; taskId: string; line: string }
  | { type: "done"; taskId: string; result: string }
  /** Also the confirmation that a cancelled task's process tree has stopped. */
  | { type: "failed"; taskId: string; error: string }
  | { type: "file.received"; deliveryId: string; ok: boolean; savedAs?: string; sha256?: string; error?: string };

export type McToWorker =
  | { type: "welcome"; nodeId: NodeId; name: string }
  | { type: "run"; task: WorkerTask }
  | { type: "cancel"; taskId: string }
  | { type: "file.deliver"; deliveryId: string; file: WorkerFile };

/** Close codes the MC uses on /worker. */
export const WORKER_CLOSE = {
  rejected: 4001,
  alreadyConnected: 4002,
  silent: 4003,
} as const;
