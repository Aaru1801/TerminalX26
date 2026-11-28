import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { connectBackend, KeyError, Notice, saveKey, savedKey, type Backend } from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { KeyPrompt } from "./components/KeyPrompt";
import { MobileBar } from "./components/MobileBar";
import { Sidebar } from "./components/Sidebar";
import { VoiceDock } from "./components/VoiceDock";
import { ConnectPage } from "./pages/Connect";
import { LandingPage } from "./pages/Landing";
import { LoginPage } from "./pages/Login";
import { HomePage } from "./pages/Home";
import { MachinePage } from "./pages/Machine";
import { routeKey, useRoute } from "./router";
import type { ConduitEvent, NewTask, Node, NodeId, Task } from "./types";
import { speak } from "./voice";

export interface Pulse {
  id: string;
  nodeId: NodeId;
}

type State = { nodes: Node[]; tasks: Task[]; cpu: Partial<Record<NodeId, number[]>> };
type Action =
  | { type: "init"; nodes: Node[]; tasks: Task[] }
  | { type: "node"; node: Node }
  | { type: "task"; task: Task; onlyIfNew?: boolean }
  | { type: "log"; taskId: string; line: string };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "init":
      return { ...s, nodes: a.nodes, tasks: a.tasks };
    case "node": {
      const exists = s.nodes.some((n) => n.id === a.node.id);
      return {
        ...s,
        nodes: exists ? s.nodes.map((n) => (n.id === a.node.id ? a.node : n)) : [...s.nodes, a.node],
        cpu: { ...s.cpu, [a.node.id]: [...(s.cpu[a.node.id] ?? []), a.node.cpu].slice(-40) },
      };
    }
    case "task": {
      const exists = s.tasks.some((t) => t.id === a.task.id);
      if (exists && a.onlyIfNew) return s; // REST response may be older than WS events
      return { ...s, tasks: exists ? s.tasks.map((t) => (t.id === a.task.id ? a.task : t)) : [a.task, ...s.tasks] };
    }
    case "log":
      return { ...s, tasks: s.tasks.map((t) => (t.id === a.taskId ? { ...t, logs: [...t.logs, a.line] } : t)) };
  }
}

export interface AppCtx {
  nodes: Node[];
  tasks: Task[];
  cpu: Partial<Record<NodeId, number[]>>;
  pulses: Pulse[];
  backend: Backend | null;
  error: string | null;
  /** The task, the master's answer as text (a sent file, a question, an error), or undefined if unreachable. */
  send: (t: NewTask) => Promise<Task | string | undefined>;
  cancel: (id: string) => void;
  user: string;
  /** Speak a reply aloud if spoken replies are on. */
  say: (s: string) => void;
  setSpeak: (on?: boolean) => void;
}

function readSpeakPref() {
  try {
    return localStorage.getItem("conduit.speak") !== "off";
  } catch {
    return true;
  }
}

export default function App() {
  const route = useRoute();
  const [state, dispatch] = useReducer(reducer, { nodes: [], tasks: [], cpu: {} });
  const [backend, setBackend] = useState<Backend | null>(null);
  const [conn, setConn] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [speakOn, setSpeakOn] = useState(readSpeakPref);
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  // null: no key needed. "": the master wants its Conduit key. Otherwise: why the last key was refused.
  const [needKey, setNeedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{ n: number; sample?: boolean }>({ n: 0 });
  const [user, setUser] = useState(() => {
    try {
      return localStorage.getItem("conduit.user") || "Young";
    } catch {
      return "Young";
    }
  });

  const speakRef = useRef(speakOn);
  speakRef.current = speakOn;
  const pulsed = useRef(new Map<string, NodeId>());
  const spoken = useRef(new Set<string>());

  const onEvent = useCallback((e: ConduitEvent) => {
    if (e.type === "fleet.sync") {
      // Catching up after a (re)connect or a reset: remember what is known, but pulse and speak nothing.
      e.data.tasks.forEach((t) => {
        if (t.spokenSummary) spoken.current.add(t.id);
        if (t.nodeId) pulsed.current.set(t.id, t.nodeId);
      });
      return dispatch({ type: "init", nodes: e.data.nodes, tasks: e.data.tasks });
    }
    if (e.type === "node.updated") return dispatch({ type: "node", node: e.data });
    if (e.type === "task.log") return dispatch({ type: "log", ...e.data });
    const t = e.data;
    dispatch({ type: "task", task: t });
    if (t.status === "running" && t.nodeId && pulsed.current.get(t.id) !== t.nodeId) {
      pulsed.current.set(t.id, t.nodeId);
      const p = { id: `${t.id}-${t.nodeId}-${Date.now()}`, nodeId: t.nodeId };
      setPulses((ps) => [...ps, p]);
      setTimeout(() => setPulses((ps) => ps.filter((x) => x.id !== p.id)), 1400);
    }
    // The master sends task.done / task.failed once the spoken summary is ready, after a task.updated without it.
    if ((t.status === "done" || t.status === "failed") && t.spokenSummary && !spoken.current.has(t.id)) {
      spoken.current.add(t.id);
      if (speakRef.current) speak(t.spokenSummary);
    }
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const b = await connectBackend({ sample: attempt.sample });
      if (cancelled) return;
      let nodes: Node[], tasks: Task[];
      try {
        [nodes, tasks] = await Promise.all([b.getNodes(), b.getTasks()]);
      } catch (err) {
        if (err instanceof KeyError) return void (!cancelled && setNeedKey(savedKey() ? err.message : ""));
        throw err;
      }
      if (cancelled) return;
      setNeedKey(null);
      setBackend(b);
      tasks.forEach((t) => {
        if (t.status === "done" || t.status === "failed") spoken.current.add(t.id);
        if (t.nodeId) pulsed.current.set(t.id, t.nodeId);
      });
      dispatch({ type: "init", nodes, tasks });
      unsub = b.subscribe(onEvent, setConn);
    })().catch((err) => setError(String(err)));
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [onEvent, attempt]);

  const send = async (t: NewTask) => {
    if (!backend) return undefined;
    setError(null);
    try {
      const task = await backend.createTask(t);
      dispatch({ type: "task", task, onlyIfNew: true });
      return task;
    } catch (err) {
      if (err instanceof Notice) return err.message;
      if (err instanceof KeyError) {
        setNeedKey(err.message);
        return err.message;
      }
      setError(`Couldn't send task: ${String(err)}`);
      // A network failure or timeout means the master is unreachable; anything else is the master's own answer.
      if (err instanceof TypeError || err instanceof DOMException) return undefined;
      return err instanceof Error ? err.message : String(err);
    }
  };

  const cancel = (id: string) =>
    backend
      ?.cancelTask(id)
      .then((x) => dispatch({ type: "task", task: x }))
      .catch((err) => setError(`Couldn't cancel: ${String(err)}`));

  const toggleSpeak = (force?: boolean) => {
    const next = typeof force === "boolean" ? force : !speakOn;
    setSpeakOn(next);
    try {
      localStorage.setItem("conduit.speak", next ? "on" : "off");
    } catch {
      /* ignore */
    }
    if (!next) window.speechSynthesis?.cancel();
  };

  const login = (name: string) => {
    setUser(name);
    try {
      localStorage.setItem("conduit.user", name);
    } catch {
      /* ignore */
    }
  };

  const nodes = [...state.nodes].sort((a, b) => a.rank - b.rank);
  const say = (s: string) => {
    if (speakRef.current) speak(s);
  };
  const ctx: AppCtx = { nodes, tasks: state.tasks, cpu: state.cpu, pulses, backend, error, send, cancel, user, say, setSpeak: toggleSpeak };

  if (route.page === "landing") return <LandingPage />;
  if (route.page === "login") return <LoginPage user={user} onLogin={login} />;
  if (needKey !== null)
    return (
      <KeyPrompt
        problem={needKey}
        onSubmit={(key) => {
          saveKey(key);
          setNeedKey(null);
          setAttempt((a) => ({ n: a.n + 1 }));
        }}
        onSample={() => {
          setNeedKey(null);
          setAttempt((a) => ({ n: a.n + 1, sample: true }));
        }}
      />
    );

  return (
    <div className="flex min-h-screen">
      <Sidebar
        route={route}
        nodes={nodes}
        tasks={state.tasks}
        pulses={pulses}
        mode={backend?.mode ?? null}
        conn={conn}
        speakOn={speakOn}
        onToggleSpeak={() => toggleSpeak()}
        user={user}
        onOpenPalette={() => setPalette(true)}
      />
      <CommandPalette ctx={ctx} open={palette} setOpen={setPalette} toggleSpeak={() => toggleSpeak()} />
      <VoiceDock ctx={ctx} />
      <main className="min-w-0 flex-1">
        <MobileBar route={route} nodes={nodes} mode={backend?.mode ?? null} conn={conn} speakOn={speakOn} onToggleSpeak={() => toggleSpeak()} />
        <div key={routeKey(route)} className="page-in">
          {route.page === "home" && <HomePage ctx={ctx} size={route.size} />}
          {route.page === "machine" && <MachinePage ctx={ctx} id={route.id} />}
          {route.page === "connect" && <ConnectPage ctx={ctx} />}
        </div>
      </main>
    </div>
  );
}
