import { useEffect, useRef, useState } from "react";
import type { AppCtx } from "../App";
import { runCommand } from "../commands";
import { usePushToTalk } from "../voice";
import { Kbd } from "./Button";
import { Orb } from "./Orb";

/**
 * Hands-free voice control on every app page: hold Space (or click the mic) and talk.
 * The words show as a live caption, Conduit acts on them, then answers out loud.
 */
// Keyboard push-to-talk (hold Space), so desktop only. On phones the Ask panel has its own mic button.
export function VoiceDock({ ctx }: { ctx: AppCtx }) {
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hide = useRef<ReturnType<typeof setTimeout>>();
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const handle = async (text: string) => {
    setBusy(true);
    const r = await runCommand(text, ctxRef.current, { source: "voice", toggleSpeak: ctxRef.current.setSpeak });
    setBusy(false);
    setReply(r.reply);
    ctxRef.current.say(r.reply);
    clearTimeout(hide.current);
    hide.current = setTimeout(() => setReply(null), 6000);
  };

  const ptt = usePushToTalk(handle);
  const pttRef = useRef(ptt);
  pttRef.current = ptt;

  // hold Space to talk (ignored while typing in a field)
  useEffect(() => {
    const typing = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e.target)) return;
      e.preventDefault();
      setReply(null);
      pttRef.current.start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      pttRef.current.stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const open = ptt.listening || busy || !!reply;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[90] hidden justify-center px-4 md:flex">
      <div
        className={`pointer-events-auto flex items-center gap-3 rounded-2xl border border-taupe/12 bg-[#111113]/90 shadow-[0_20px_60px_-20px_rgb(0_0_0/0.9)] backdrop-blur-xl transition-all duration-500 ease-[cubic-bezier(.2,.7,.2,1)] ${
          open ? "w-[min(560px,100%)] py-2.5 pl-2.5 pr-4" : "w-auto py-1.5 pl-1.5 pr-3"
        }`}
      >
        <button
          type="button"
          onClick={() => (ptt.listening ? ptt.stop() : (setReply(null), ptt.start()))}
          disabled={!ptt.supported}
          aria-label={ptt.listening ? "Stop listening" : "Talk to Conduit"}
          title={ptt.supported ? "Talk to Conduit" : "Voice needs Chrome, Edge or Safari"}
          className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl transition-all duration-300 disabled:opacity-40 ${
            open ? "h-11 w-11" : "h-8 w-8"
          } ${ptt.listening ? "bg-sand/15" : "hover:bg-taupe/[0.06]"}`}
        >
          {open ? (
            <Orb size={40} active={ptt.listening || busy} />
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-taupe/70" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          )}
        </button>

        {open ? (
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-sand/80">
              {ptt.listening ? "Listening" : busy ? "Working on it" : "Conduit"}
            </div>
            <p className="msg-in truncate text-[15px]" key={reply ?? ptt.transcript}>
              {ptt.listening ? ptt.transcript || <span className="text-taupe/40">Say a task or a command…</span> : reply ?? ptt.transcript}
            </p>
          </div>
        ) : (
          <span className="flex items-center gap-1.5 text-[13px] text-taupe/55">
            Hold <Kbd>Space</Kbd> to talk
          </span>
        )}
        {ptt.error && <span className="text-[12px] text-rose">mic: {ptt.error}</span>}
      </div>
    </div>
  );
}
