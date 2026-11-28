import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { LIMITS } from "@shared/limits";
import type { FileDelivery, FileRef, Node, NodeId, ServerEvent, Task } from "@shared/types";
import { ApiError } from "./lib/api";
import type { Backend, Conn, Snapshot } from "./lib/api";

export interface Pulse {
  id: number;
  nodeId: NodeId;
}

interface State {
  nodes: Node[];
  tasks: Task[];
  files: FileRef[];
  deliveries: FileDelivery[];
  loaded: boolean;
  /** When each task or node last changed through a live event. Guards against stale refetches. */
  touched: Record<string, number>;
}

type Action =
  | { t: "snapshot"; s: Snapshot; startedAt: number }
  | { t: "event"; e: ServerEvent; at: number }
  | { t: "clear" };

const empty: State = { nodes: [], tasks: [], files: [], deliveries: [], loaded: false, touched: {} };

const byRank = (nodes: Node[]) => [...nodes].sort((a, b) => a.rank - b.rank);

function upsert<T extends { id: string }>(list: T[], item: T, front = true): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return front ? [item, ...list] : [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

/** Prefer what a live event told us after the fetch began over what the fetch returned. */
function merge<T extends { id: string }>(fetched: T[], current: T[], touched: Record<string, number>, since: number): T[] {
  const fresh = new Map(current.filter((x) => (touched[x.id] ?? 0) > since).map((x) => [x.id, x]));
  const out = fetched.map((x) => fresh.get(x.id) ?? x);
  const ids = new Set(fetched.map((x) => x.id));
  const extra = [...fresh.values()].filter((x) => !ids.has(x.id));
  return [...extra, ...out];
}

function reduce(state: State, a: Action): State {
  if (a.t === "clear") return empty;
  if (a.t === "snapshot") {
    return {
      nodes: byRank(merge(a.s.nodes, state.nodes, state.touched, a.startedAt)),
      tasks: merge(a.s.tasks, state.tasks, state.touched, a.startedAt),
      files: a.s.files,
      deliveries: a.s.deliveries,
      loaded: true,
      touched: state.touched,
    };
  }
  const e = a.e;
  switch (e.type) {
    case "node.updated":
      return {
        ...state,
        nodes: byRank(upsert(state.nodes, e.data, false)),
        touched: { ...state.touched, [e.data.id]: a.at },
      };
    case "task.created":
      // "created" never overwrites: a late echo must not undo a newer status.
      if (state.tasks.some((t) => t.id === e.data.id)) return state;
      return { ...state, tasks: [e.data, ...state.tasks], touched: { ...state.touched, [e.data.id]: a.at } };
    case "task.updated":
    case "task.done":
    case "task.failed":
      return { ...state, tasks: upsert(state.tasks, e.data), touched: { ...state.touched, [e.data.id]: a.at } };
    case "task.log": {
      const i = state.tasks.findIndex((t) => t.id === e.data.taskId);
      if (i === -1) return state;
      const task = state.tasks[i];
      const tasks = state.tasks.slice();
      tasks[i] = { ...task, logs: [...task.logs, e.data.line].slice(-LIMITS.logLinesPerTask) };
      return { ...state, tasks };
    }
    case "file.created":
      return { ...state, files: upsert(state.files, e.data) };
    case "file.delivery":
      return { ...state, deliveries: upsert(state.deliveries, e.data) };
    case "state.reset":
      return { ...state, tasks: [], files: [], deliveries: [], touched: {} };
    default:
      return state;
  }
}

export interface ConduitHandlers {
  /** A task finished while we were watching live. Never called for tasks loaded by a refetch. */
  onFinish(task: Task): void;
  onUnauthorized(): void;
}

export function useConduit(backend: Backend, handlers: ConduitHandlers) {
  const [state, dispatch] = useReducer(reduce, empty);
  const [conn, setConn] = useState<Conn>(backend.demo ? "demo" : "connecting");
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const seenRunning = useRef(new Set<string>());
  const pulseSeq = useRef(0);
  const h = useRef(handlers);
  h.current = handlers;

  const refetch = useCallback(async () => {
    const startedAt = Date.now();
    try {
      const s = await backend.snapshot();
      for (const t of s.tasks) if (t.status === "running") seenRunning.current.add(t.id);
      dispatch({ t: "snapshot", s, startedAt });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) h.current.onUnauthorized();
    }
  }, [backend]);

  const ingest = useCallback((e: ServerEvent) => {
    dispatch({ t: "event", e, at: Date.now() });
    if (
      (e.type === "task.created" || e.type === "task.updated") &&
      e.data.status === "running" &&
      e.data.nodeId &&
      !seenRunning.current.has(e.data.id)
    ) {
      seenRunning.current.add(e.data.id);
      const pulse: Pulse = { id: ++pulseSeq.current, nodeId: e.data.nodeId };
      setPulses((ps) => [...ps.slice(-5), pulse]);
      // The dot removes itself when its animation ends; this covers reduced motion, where it never runs.
      window.setTimeout(() => setPulses((ps) => ps.filter((p) => p.id !== pulse.id)), 1600);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    dispatch({ t: "clear" });
    seenRunning.current = new Set();
    setPulses([]);
    backend.start(
      (e) => {
        if (!alive) return;
        ingest(e);
        if (e.type === "task.done" || e.type === "task.failed") h.current.onFinish(e.data);
        if (e.type === "state.reset") void refetch();
      },
      (c) => {
        if (!alive) return;
        setConn(c);
        if (c === "live" || c === "demo") void refetch();
        if (c === "unauthorized") h.current.onUnauthorized();
      },
    );
    void refetch();
    return () => {
      alive = false;
      backend.stop();
    };
  }, [backend, ingest, refetch]);

  const endPulse = useCallback((id: number) => setPulses((ps) => ps.filter((p) => p.id !== id)), []);

  return { ...state, conn, pulses, endPulse, refetch, ingest };
}

/** Re-render every `ms` so elapsed times tick. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}
