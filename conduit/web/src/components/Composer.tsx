import { useEffect, useMemo, useRef, useState } from "react";
import type { FileRef, Node, NodeId, Size, TaskSource } from "@shared/types";
import { isIosStandalone, Recognizer, speechRecognitionSupported, unlockSpeech, UNSUPPORTED_MESSAGE } from "../lib/speech";

export interface Draft {
  text: string;
  source: TaskSource;
  size?: Size;
  nodeId?: NodeId;
}

export function Composer({
  nodes,
  attached,
  onDetach,
  onSubmit,
  autoSend,
  onAutoSend,
}: {
  nodes: Node[];
  attached: FileRef[];
  onDetach(id: string): void;
  /** Resolves true when the draft was accepted and the box should clear. */
  onSubmit(draft: Draft): Promise<boolean>;
  autoSend: boolean;
  onAutoSend(value: boolean): void;
}) {
  const [text, setText] = useState("");
  const [source, setSource] = useState<TaskSource>("text");
  const [listening, setListening] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [size, setSize] = useState<"auto" | Size>("auto");
  const [nodeId, setNodeId] = useState<"auto" | NodeId>("auto");

  const supported = useMemo(() => speechRecognitionSupported(), []);
  const iosApp = useMemo(() => isIosStandalone(), []);
  const prefix = useRef("");
  const downAt = useRef(0);
  const latched = useRef(false);
  const live = useRef({ autoSend, size, nodeId });
  live.current = { autoSend, size, nodeId };
  const submitRef = useRef<(t: string, s: TaskSource) => Promise<void>>(async () => {});

  const submit = async (value: string, from: TaskSource) => {
    const clean = value.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      const ok = await onSubmit({
        text: clean,
        source: from,
        size: live.current.size === "auto" ? undefined : live.current.size,
        nodeId: live.current.nodeId === "auto" ? undefined : live.current.nodeId,
      });
      if (ok) {
        setText("");
        setSource("text");
        setSize("auto");
        setNodeId("auto");
        setVoiceMsg("");
      }
    } finally {
      setSending(false);
    }
  };
  submitRef.current = submit;

  const recognizer = useRef<Recognizer | null>(null);
  if (!recognizer.current) {
    recognizer.current = new Recognizer({
      onText: (settled, interim) => setText([prefix.current, settled, interim].filter(Boolean).join(" ")),
      onError: (message) => setVoiceMsg(message),
      onEnd: (heard) => {
        setListening(false);
        latched.current = false;
        if (!heard) return;
        const full = [prefix.current, heard].filter(Boolean).join(" ");
        setText(full);
        if (live.current.autoSend) void submitRef.current(full, "voice");
        else setVoiceMsg("Check the words, then send or cancel.");
      },
    });
  }
  useEffect(() => () => recognizer.current?.abort(), []);

  const startListening = () => {
    unlockSpeech();
    setVoiceMsg("");
    prefix.current = text.trim();
    if (recognizer.current?.start()) {
      setListening(true);
      setSource("voice");
    }
  };
  const stopListening = () => recognizer.current?.stop();

  const overridden = size !== "auto" || nodeId !== "auto";
  const hint = !supported
    ? UNSUPPORTED_MESSAGE
    : iosApp
      ? "Installed iPhone apps may not offer speech recognition. If the mic stays silent, use the keyboard's dictation mic or open Conduit in Safari."
      : "";

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-deck/95 backdrop-blur">
      <div className="mx-auto max-w-3xl px-3 pb-[calc(env(safe-area-inset-bottom)+8px)] pt-2">
        {(voiceMsg || hint) && (
          <p role="status" className="mb-2 rounded-lg border border-line bg-ink/80 px-3 py-2 text-sm text-mute">
            {voiceMsg || hint}
          </p>
        )}

        {attached.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Files attached to the next task">
            {attached.map((f) => (
              <li
                key={f.id}
                className="flex items-center gap-1 rounded-full border border-signal/50 bg-signal/10 pl-3 font-mono text-xs text-fg"
              >
                <span className="max-w-[12rem] truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => onDetach(f.id)}
                  className="h-11 w-11 rounded-full text-mute"
                  aria-label={`Remove ${f.name} from the next task`}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        {showOptions && (
          <div className="mb-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="label">Size</span>
              <select
                value={size}
                onChange={(e) => setSize(e.target.value as "auto" | Size)}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-ink px-2 text-sm"
              >
                <option value="auto">Auto</option>
                <option value="ST">ST · Small</option>
                <option value="MT">MT · Medium</option>
                <option value="BT">BT · Big</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Machine</span>
              <select
                value={nodeId}
                onChange={(e) => setNodeId(e.target.value as "auto" | NodeId)}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-ink px-2 text-sm"
              >
                <option value="auto">Auto</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                    {n.status === "offline" ? " (offline)" : n.status === "busy" ? " (busy)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="flex items-end gap-2">
          <label htmlFor="task-text" className="sr-only">
            Task
          </label>
          <textarea
            id="task-text"
            rows={text.length > 60 || text.includes("\n") ? 3 : 1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value) setSource("text");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit(text, source);
              }
            }}
            placeholder={listening ? "Listening…" : "Say or type a task"}
            className={`min-h-12 flex-1 resize-none rounded-xl border bg-ink px-3 py-3 text-base leading-snug text-fg placeholder:text-mute/70 ${
              listening ? "border-signal" : "border-line"
            }`}
          />
          {text && !listening && (
            <button
              type="button"
              onClick={() => {
                setText("");
                setSource("text");
                setVoiceMsg("");
              }}
              className="h-12 rounded-xl border border-line px-3 text-sm text-mute"
              aria-label="Cancel and clear the draft"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={() => void submit(text, source)}
            disabled={!text.trim() || sending || listening}
            className="h-12 rounded-xl bg-signal px-4 font-semibold text-ink disabled:opacity-40"
          >
            {sending ? "…" : "Send"}
          </button>
        </div>

        <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center">
          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            aria-expanded={showOptions}
            className="h-11 justify-self-start rounded-lg px-1 text-sm text-mute"
          >
            {showOptions ? "▾" : "▸"} Override{overridden ? " ●" : ""}
          </button>

          <div className="relative flex items-center justify-center">
            {listening && <span className="mic-ring absolute h-[72px] w-[72px] rounded-full border-2 border-signal" aria-hidden="true" />}
            <button
              type="button"
              className={`mic relative flex h-[72px] w-[72px] items-center justify-center rounded-full border-2 transition-colors ${
                listening
                  ? "border-signal bg-signal text-ink"
                  : supported
                    ? "border-signal bg-ink text-signal"
                    : "border-line bg-ink text-mute"
              }`}
              aria-label={listening ? "Stop listening" : "Hold to talk"}
              aria-pressed={listening}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                e.preventDefault();
                try {
                  // Keep getting pointerup even if the finger slides off the button.
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  /* not supported: the release still works while over the button */
                }
                if (listening) {
                  stopListening();
                  return;
                }
                downAt.current = Date.now();
                latched.current = false;
                startListening();
              }}
              onPointerUp={() => {
                if (!recognizer.current?.active) return;
                // A quick tap latches the mic on; a real hold stops on release.
                if (Date.now() - downAt.current < 350) latched.current = true;
                else stopListening();
              }}
              onPointerCancel={() => {
                if (!latched.current) stopListening();
              }}
              onClick={(e) => {
                if (e.detail !== 0) return; // pointer taps are handled above; this is the keyboard
                if (listening) stopListening();
                else {
                  latched.current = true;
                  startListening();
                }
              }}
            >
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <label className="flex h-11 cursor-pointer items-center gap-2 justify-self-end text-sm text-mute">
            <input
              type="checkbox"
              checked={autoSend}
              onChange={(e) => onAutoSend(e.target.checked)}
              className="h-5 w-5 accent-[#ffb224]"
            />
            Auto-send
          </label>
        </div>
        <p className="mt-1 text-center font-mono text-[10.5px] tracking-wider text-mute">
          {listening ? "LISTENING · RELEASE OR TAP TO STOP" : "HOLD TO TALK · TAP TO LATCH"}
        </p>
      </div>
    </div>
  );
}
