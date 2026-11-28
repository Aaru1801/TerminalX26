import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { KeyError, LiveBackend, apiBase, saveKey, savedKey } from './live';
import { PracticeBackend } from './practice';
import type { Backend, ConduitEvent, NewTask, Node, NodeId, Task } from './types';

interface State {
  nodes: Node[];
  tasks: Task[];
}

type Action = { type: 'reset'; nodes: Node[]; tasks: Task[] } | { type: 'event'; e: ConduitEvent };

function upsert(tasks: Task[], t: Task) {
  const i = tasks.findIndex((x) => x.id === t.id);
  if (i === -1) return [t, ...tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const next = tasks.slice();
  next[i] = t;
  return next;
}

function reducer(s: State, a: Action): State {
  if (a.type === 'reset') return { nodes: [...a.nodes].sort((x, y) => x.rank - y.rank), tasks: a.tasks };
  const e = a.e;
  switch (e.type) {
    case 'fleet.sync':
      return { nodes: [...e.data.nodes].sort((x, y) => x.rank - y.rank), tasks: e.data.tasks };
    case 'fleet.reset':
      return { nodes: [...e.data.nodes].sort((x, y) => x.rank - y.rank), tasks: [] };
    case 'node.updated':
      return { ...s, nodes: s.nodes.map((n) => (n.id === e.data.id ? e.data : n)) };
    case 'task.log':
      return {
        ...s,
        tasks: s.tasks.map((t) => (t.id === e.data.taskId ? { ...t, logs: [...t.logs, e.data.line] } : t)),
      };
    default:
      return { ...s, tasks: upsert(s.tasks, e.data) };
  }
}

export type Mode = 'connecting' | 'live' | 'practice' | 'locked';

export interface Dispatch {
  key: number;
  nodeId: NodeId;
  size: Task['size'];
}

/** onFinished runs once per task, when it ends as done or failed with its spoken summary ready. */
export function useConduit(opts: { onFinished?: (t: Task) => void }) {
  const [state, send] = useReducer(reducer, { nodes: [], tasks: [] });
  const [mode, setMode] = useState<Mode>('connecting');
  const [practiceWhy, setPracticeWhy] = useState('');
  const [linkUp, setLinkUp] = useState(true);
  const [dispatch, setDispatch] = useState<Dispatch | null>(null);
  const [keyProblem, setKeyProblem] = useState('');
  // Bumped to reconnect: after a key is entered, or to switch to practice data.
  const [attempt, setAttempt] = useState<{ n: number; practice?: boolean }>({ n: 0 });
  const backend = useRef<Backend | null>(null);
  const statusSeen = useRef(new Map<string, Task['status']>());
  const onFinished = useRef(opts.onFinished);
  onFinished.current = opts.onFinished;

  const handle = useCallback((e: ConduitEvent) => {
    if (e.type === 'fleet.reset') {
      statusSeen.current.clear();
      setDispatch(null);
    } else if (e.type === 'fleet.sync') {
      // Catching up after a (re)connect: remember what is already known, but animate and speak nothing.
      statusSeen.current.clear();
      e.data.tasks.forEach((t) => statusSeen.current.set(t.id, t.status));
    } else if (e.type !== 'node.updated' && e.type !== 'task.log') {
      const t = e.data;
      const before = statusSeen.current.get(t.id);
      statusSeen.current.set(t.id, t.status);
      if (t.nodeId && t.status === 'running' && before !== 'running') {
        setDispatch({ key: Date.now(), nodeId: t.nodeId, size: t.size });
      }
      // task.done / task.failed come once, after the spoken summary is ready. The MC may send a task.updated
      // with the final status first, without the summary, so the status change alone is not the signal.
      if (e.type === 'task.done' || e.type === 'task.failed') onFinished.current?.(t);
    }
    send({ type: 'event', e });
  }, []);

  useEffect(() => {
    let alive = true;
    const url = apiBase();

    const usePractice = async (why: string) => {
      const p = new PracticeBackend();
      backend.current = p;
      const snap = await p.start(handle);
      if (!alive) return p.stop();
      snap.tasks.forEach((t) => statusSeen.current.set(t.id, t.status));
      send({ type: 'reset', ...snap });
      setPracticeWhy(why);
      setMode('practice');
    };

    (async () => {
      if (!url) return usePractice('No backend address is set, so this is practice data.');
      if (attempt.practice) return usePractice('You chose practice data instead of entering the key.');
      setMode('connecting');
      const live = new LiveBackend(url, savedKey(), (up) => alive && setLinkUp(up));
      try {
        const snap = await live.start(handle);
        if (!alive) return live.stop();
        backend.current = live;
        snap.tasks.forEach((t) => statusSeen.current.set(t.id, t.status));
        send({ type: 'reset', ...snap });
        setKeyProblem('');
        setMode('live');
      } catch (err) {
        live.stop();
        if (!alive) return;
        if (err instanceof KeyError) {
          setKeyProblem(savedKey() ? err.message : '');
          setMode('locked');
          return;
        }
        usePractice(`Couldn't reach the main computer${url === '/' ? '' : ` at ${url}`}, so this is practice data.`);
      }
    })();

    return () => {
      alive = false;
      backend.current?.stop();
    };
  }, [handle, attempt]);

  const submit = useCallback(async (input: NewTask) => {
    if (!backend.current) throw new Error('Still connecting');
    const t = await backend.current.submit(input);
    // The socket usually beats us to it; this covers a slow or missed event.
    if (!statusSeen.current.has(t.id)) handle({ type: 'task.created', data: t });
    return t;
  }, [handle]);

  const cancel = useCallback(async (id: string) => {
    if (!backend.current) return;
    const t = await backend.current.cancel(id);
    handle({ type: 'task.updated', data: t });
  }, [handle]);

  const reset = useCallback(async () => {
    if (!backend.current) throw new Error('Still connecting');
    const nodes = await backend.current.reset();
    handle({ type: 'fleet.reset', data: { nodes } }); // in case the socket event is slow
  }, [handle]);

  const unlock = useCallback((key: string) => {
    saveKey(key.trim());
    setAttempt((a) => ({ n: a.n + 1 }));
  }, []);
  const practiceInstead = useCallback(() => setAttempt((a) => ({ n: a.n + 1, practice: true })), []);

  return { ...state, mode, practiceWhy, linkUp, dispatch, keyProblem, submit, cancel, reset, unlock, practiceInstead };
}
