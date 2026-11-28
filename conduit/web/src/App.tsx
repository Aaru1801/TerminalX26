import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandResult, FileRef, NodeId, Task } from "@shared/types";
import { Composer } from "./components/Composer";
import type { Draft } from "./components/Composer";
import { FilesPanel } from "./components/Files";
import { Fleet } from "./components/Fleet";
import { Pair } from "./components/Pair";
import { TaskFeed } from "./components/Tasks";
import { ApiError, RealBackend } from "./lib/api";
import type { Backend, Conn } from "./lib/api";
import { MockBackend } from "./lib/mock";
import { speak, speechSynthesisSupported, stopSpeaking, unlockSpeech } from "./lib/speech";
import { errText, loadFlag, loadKey, nodeName, saveFlag, saveKey, STORE } from "./lib/util";
import { useConduit, useNow } from "./useConduit";

type Session = { mode: "real"; key: string } | { mode: "demo" } | null;

function initialSession(): Session {
  // Demo data is only ever chosen explicitly: ?demo=1 or the button on the pairing screen.
  if (new URLSearchParams(location.search).get("demo") === "1") return { mode: "demo" };
  const key = loadKey();
  return key ? { mode: "real", key } : null;
}

export default function App() {
  const [session, setSession] = useState<Session>(initialSession);
  const [pairError, setPairError] = useState("");

  const backend = useMemo<Backend | null>(() => {
    if (!session) return null;
    return session.mode === "demo" ? new MockBackend() : new RealBackend(session.key);
  }, [session]);

  const signOut = useCallback((message = "") => {
    stopSpeaking();
    saveKey("");
    setPairError(message);
    setSession(null);
    if (location.search.includes("demo=1")) history.replaceState(null, "", location.pathname);
  }, []);

  if (!session || !backend) {
    return (
      <Pair
        initialError={pairError}
        onPaired={(key) => {
          saveKey(key);
          saveFlag(STORE.paired, true);
          setPairError("");
          setSession({ mode: "real", key });
        }}
        onDemo={() => {
          setPairError("");
          setSession({ mode: "demo" });
        }}
      />
    );
  }

  return <Console key={session.mode === "demo" ? "demo" : "real"} backend={backend} onSignOut={signOut} />;
}

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "bad" | "info";
}

const CONN_LABEL: Record<Conn, string> = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
  offline: "Offline",
  demo: "Demo data",
  unauthorized: "Signed out",
};

function Console({ backend, onSignOut }: { backend: Backend; onSignOut(message?: string): void }) {
  const [tab, setTab] = useState<"control" | "files">("control");
  const [speakOn, setSpeakOn] = useState(() => loadFlag(STORE.speak, true));
  const [autoSend, setAutoSend] = useState(() => loadFlag(STORE.autoSend, false));
  const [attached, setAttached] = useState<FileRef[]>([]);
  const [clarify, setClarify] = useState<Extract<CommandResult, { kind: "clarify" }> | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [resetStep, setResetStep] = useState<null | "confirm" | "force" | "busy">(null);
  const [resetMsg, setResetMsg] = useState("");
  const [a2hs, setA2hs] = useState(() => {
    const ua = navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return ios && safari && !standalone && !loadFlag(STORE.a2hsDismissed, false);
  });
  const toastSeq = useRef(0);
  const spoken = useRef(new Set<string>());
  const speakRef = useRef(speakOn);
  speakRef.current = speakOn;
  const now = useNow(1000);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = ++toastSeq.current;
    setToasts((ts) => [...ts.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 5000);
  }, []);

  const conduit = useConduit(backend, {
    onFinish: (task: Task) => {
      // Live events only, and once per task: a reconnect or refetch never repeats old results.
      if (spoken.current.has(task.id)) return;
      spoken.current.add(task.id);
      if (speakRef.current && task.spokenSummary) speak(task.spokenSummary);
    },
    onUnauthorized: () => onSignOut("The key was rejected. Pair this device again."),
  });
  const { nodes, tasks, files, deliveries, conn, pulses, endPulse, ingest, loaded } = conduit;

  // Phones only allow speech after a tap, so unlock on the first touch anywhere.
  useEffect(() => {
    const unlock = () => unlockSpeech();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const submit = async (draft: Draft): Promise<boolean> => {
    try {
      const result = await backend.command({
        text: draft.text,
        source: draft.source,
        size: draft.size,
        nodeId: draft.nodeId,
        inputFileIds: attached.length > 0 ? attached.map((f) => f.id) : undefined,
      });
      if (result.kind === "task") {
        ingest({ type: "task.created", data: result.task });
        setAttached([]);
        setTab("control");
        return true;
      }
      if (result.kind === "file.send") {
        ingest({ type: "file.delivery", data: result.delivery });
        const failed = result.delivery.status === "failed";
        const text = failed
          ? `Could not send ${result.file.name}: ${result.delivery.error ?? "delivery failed"}`
          : result.message || `Sent ${result.file.name} to ${nodeName(result.delivery.toNodeId)}.`;
        toast(text, failed ? "bad" : "ok");
        if (speakRef.current) speak(text);
        return true;
      }
      if (result.kind === "clarify") {
        setClarify(result);
        if (speakRef.current) speak(result.question);
        return true;
      }
      toast(result.message, "bad");
      return false;
    } catch (e) {
      toast(errText(e), "bad");
      return false;
    }
  };

  const cancel = async (id: string) => {
    try {
      ingest({ type: "task.updated", data: await backend.cancel(id) });
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const runReset = async (force: boolean) => {
    setResetStep("busy");
    try {
      await backend.reset(force);
      setResetStep(null);
      setResetMsg("");
      setAttached([]);
      toast("Demo state reset.", "ok");
      void conduit.refetch();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && !force) {
        setResetMsg(errText(e));
        setResetStep("force");
      } else {
        setResetMsg(errText(e));
        setResetStep("confirm");
      }
    }
  };

  const download = (file: FileRef) => {
    backend.download(file).catch((e: unknown) => toast(`Download failed: ${errText(e)}`, "bad"));
  };

  const sendFile = async (file: FileRef, nodeId: NodeId) => {
    try {
      const d = await backend.sendFile(file.id, nodeId);
      ingest({ type: "file.delivery", data: d });
      if (d.status === "delivered") toast(`${file.name} delivered to ${nodeName(nodeId)}.`, "ok");
      else if (d.status === "failed") toast(`${file.name} was not delivered: ${d.error ?? "unknown error"}`, "bad");
    } catch (e) {
      toast(`Could not send ${file.name}: ${errText(e)}`, "bad");
    }
  };

  const upload = async (file: File) => {
    ingest({ type: "file.created", data: await backend.upload(file) });
  };

  const attach = (file: FileRef) => {
    setAttached((list) => (list.some((f) => f.id === file.id) ? list : [...list, file].slice(-20)));
    toast(`${file.name} will go with the next task.`, "info");
  };
  const detach = (id: string) => setAttached((list) => list.filter((f) => f.id !== id));
  const attachedIds = useMemo(() => new Set(attached.map((f) => f.id)), [attached]);

  const live = conn === "live";
  const connTone = live ? "border-ok/50 text-ok" : conn === "demo" ? "border-signal/60 text-signal" : "border-line text-mute";
  const running = tasks.filter((t) => t.status === "running").length;
  const queued = tasks.filter((t) => t.status === "queued").length;

  return (
    <div className="scan min-h-dvh">
      {backend.demo && (
        <div
          role="status"
          className="sticky top-0 z-50 flex items-center justify-center gap-3 border-b border-signal/60 bg-signal px-3 py-1.5 text-center text-sm font-semibold text-ink"
        >
          <span>DEMO DATA. Nothing here is real.</span>
          <button type="button" onClick={() => onSignOut()} className="h-11 rounded-lg border border-ink/40 px-3 text-sm">
            Exit demo
          </button>
        </div>
      )}

      <header className="mx-auto flex max-w-6xl items-center gap-2 px-3 pt-3">
        <div className="min-w-0">
          <h1 className="font-mono text-lg font-semibold tracking-[0.22em] text-fg">CONDUIT</h1>
          <p className="hidden truncate text-xs text-mute sm:block">Your computers keep working while you walk.</p>
        </div>
        <span
          className={`ml-auto flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${connTone}`}
          role="status"
          aria-label={`Connection: ${CONN_LABEL[conn]}`}
        >
          <span className={`inline-block h-2 w-2 rounded-full ${live ? "live-dot bg-ok" : conn === "demo" ? "bg-signal" : "bg-mute"}`} aria-hidden="true" />
          {CONN_LABEL[conn]}
        </span>
        {speechSynthesisSupported() && (
          <button
            type="button"
            onClick={() => {
              const next = !speakOn;
              setSpeakOn(next);
              saveFlag(STORE.speak, next);
              if (next) unlockSpeech();
              else stopSpeaking();
            }}
            aria-pressed={speakOn}
            aria-label={speakOn ? "Spoken results on. Tap to mute." : "Spoken results off. Tap to turn on."}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              speakOn ? "border-signal/60 text-signal" : "border-line text-mute"
            }`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
              {speakOn ? (
                <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              ) : (
                <path d="M17 9l5 6M22 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              )}
            </svg>
          </button>
        )}
        {!backend.demo && (
          <button
            type="button"
            onClick={() => onSignOut()}
            className="h-11 shrink-0 rounded-xl border border-line px-3 text-sm text-mute"
          >
            Sign out
          </button>
        )}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="More options"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-line text-mute"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5" cy="12" r="2" fill="currentColor" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
              <circle cx="19" cy="12" r="2" fill="currentColor" />
            </svg>
          </button>
          {menuOpen && (
            <div role="menu" className="absolute right-0 top-12 z-50 w-48 rounded-xl border border-line bg-deck p-1 shadow-lg">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setResetMsg("");
                  setResetStep("confirm");
                }}
                className="h-11 w-full rounded-lg px-3 text-left text-sm text-fg hover:bg-panel"
              >
                Reset demo…
              </button>
            </div>
          )}
        </div>
      </header>

      <p className="mx-auto max-w-6xl px-3 pt-1 text-xs text-mute sm:hidden">Your computers keep working while you walk.</p>

      <nav className="mx-auto mt-3 flex max-w-6xl gap-2 px-3" aria-label="Sections">
        {(
          [
            ["control", `Control${running + queued > 0 ? ` · ${running} running${queued ? `, ${queued} queued` : ""}` : ""}`],
            ["files", `Files (${files.length})`],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            aria-current={tab === id ? "page" : undefined}
            className={`h-11 flex-1 rounded-xl border px-3 text-sm font-medium lg:flex-none ${
              tab === id ? "border-signal/70 bg-signal/10 text-signal" : "border-line text-mute"
            }`}
          >
            {text}
          </button>
        ))}
      </nav>

      <main className="mx-auto max-w-6xl px-3 pb-64 pt-3">
        {a2hs && (
          <div role="note" className="mb-3 flex items-start gap-2 rounded-xl border border-line bg-deck px-3 py-2 text-sm text-mute">
            <p className="min-w-0 flex-1">
              Add Conduit to your Home Screen: tap the Share button in Safari, then “Add to Home Screen”.
            </p>
            <button
              type="button"
              onClick={() => {
                setA2hs(false);
                saveFlag(STORE.a2hsDismissed, true);
              }}
              aria-label="Dismiss Home Screen hint"
              className="h-11 w-11 shrink-0 rounded-lg text-mute"
            >
              ✕
            </button>
          </div>
        )}
        {!loaded && !backend.demo && (
          <p role="status" className="mb-3 rounded-xl border border-line bg-deck px-3 py-2 text-sm text-mute">
            {conn === "offline" || conn === "reconnecting"
              ? "Can't reach the main computer. Retrying…"
              : "Loading the fleet…"}
          </p>
        )}
        <div className="lg:grid lg:grid-cols-[minmax(340px,420px)_1fr] lg:items-start lg:gap-6">
          <div className={`${tab === "control" ? "" : "hidden lg:block"} lg:sticky lg:top-3`}>
            <h2 className="label mb-2">Fleet</h2>
            <Fleet nodes={nodes} tasks={tasks} pulses={pulses} onPulseEnd={endPulse} now={now} />
          </div>
          <div className="mt-5 lg:mt-0">
            {tab === "control" ? (
              <>
                <h2 className="label mb-2">Tasks</h2>
                <TaskFeed tasks={tasks} now={now} onCancel={cancel} onDownload={download} onAttach={attach} />
              </>
            ) : (
              <>
                <h2 className="label mb-2">Files</h2>
                <FilesPanel
                  files={files}
                  deliveries={deliveries}
                  nodes={nodes}
                  attachedIds={attachedIds}
                  onUpload={upload}
                  onDownload={download}
                  onSend={sendFile}
                  onAttach={attach}
                  onDetach={detach}
                />
              </>
            )}
          </div>
        </div>
      </main>

      <div className="pointer-events-none fixed inset-x-0 top-14 z-50 mx-auto flex max-w-md flex-col gap-2 px-3" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`rise pointer-events-auto rounded-xl border bg-deck px-3 py-2 text-sm shadow-lg ${
              t.tone === "bad" ? "border-bad/60 text-bad" : t.tone === "ok" ? "border-ok/50 text-ok" : "border-line text-fg"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {clarify && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/80 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={clarify.question}>
          <div className="w-full max-w-md rounded-2xl border border-signal/60 bg-deck p-4">
            <p className="text-base font-semibold text-fg">{clarify.question}</p>
            <ul className="mt-3 space-y-2">
              {clarify.options.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-line px-3 py-2 text-left"
                    onClick={() => {
                      const target = clarify.toNodeId;
                      setClarify(null);
                      void sendFile(f, target);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-sm text-fg">{f.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-mute">
                      {f.fromNodeId ? nodeName(f.fromNodeId) : "upload"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setClarify(null)} className="mt-3 h-11 w-full rounded-xl border border-line text-sm text-mute">
              Cancel
            </button>
          </div>
        </div>
      )}

      {resetStep && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/80 p-3 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="reset-title">
          <div className="w-full max-w-md rounded-2xl border border-bad/60 bg-deck p-4">
            <p id="reset-title" className="text-base font-semibold text-fg">
              {resetStep === "force" ? "Tasks are still running" : "Reset the demo?"}
            </p>
            <p className="mt-2 text-sm text-mute">
              {resetStep === "force"
                ? "Force reset stops tracking the running tasks and clears everything."
                : "This clears all tasks, files and queues on the main computer."}
            </p>
            {resetMsg && <p className="mt-2 text-sm text-bad" role="alert">{resetMsg}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setResetStep(null)} className="h-11 flex-1 rounded-xl border border-line text-sm text-mute">
                Cancel
              </button>
              <button
                type="button"
                disabled={resetStep === "busy"}
                onClick={() => void runReset(resetStep === "force")}
                className="h-11 flex-1 rounded-xl border border-bad/60 text-sm font-medium text-bad disabled:opacity-50"
              >
                {resetStep === "busy" ? "Resetting…" : resetStep === "force" ? "Force reset" : "Reset"}
              </button>
            </div>
          </div>
        </div>
      )}

      <Composer
        nodes={nodes}
        attached={attached}
        onDetach={detach}
        onSubmit={submit}
        autoSend={autoSend}
        onAutoSend={(v) => {
          setAutoSend(v);
          saveFlag(STORE.autoSend, v);
        }}
      />
    </div>
  );
}
