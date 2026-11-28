import { useEffect, useRef, useState } from "react";
import type { AppCtx } from "../App";
import type { NodeId, Size, Task } from "../types";
import { runCommand } from "../commands";
import { usePushToTalk } from "../voice";
import { Orb } from "./Orb";
import { Pill, SIZE_WORD } from "./ui";

type Msg = { id: string; role: "you" | "conduit"; text?: string; taskId?: string };

const SUGGESTIONS = ["Have Young build a landing page", "Small task: summarize the README", "Who's free?", "What's running?"];

let mid = 0;
const nextId = () => `m${++mid}`;

/** Right-hand "Ask Conduit" panel: the voice + text way to give the fleet work. */
export function AskPanel({ ctx }: { ctx: AppCtx }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [size, setSize] = useState<Size | "auto">("auto");
  const [target, setTarget] = useState<NodeId | "auto">("auto");
  const [opts, setOpts] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  /** Everything typed or spoken goes through the same command engine as the voice dock and VoiceOS. */
  const sendTask = async (value: string, source: "voice" | "text") => {
    const v = value.trim();
    if (!v) return;
    setMsgs((m) => [...m, { id: nextId(), role: "you", text: v }]);
    setText("");
    // manual overrides from the options row skip intent parsing and go straight to the fleet
    if (size !== "auto" || target !== "auto") {
      const task = await ctx.send({ text: v, source, ...(size !== "auto" ? { size } : {}), ...(target !== "auto" ? { nodeId: target } : {}) });
      setMsgs((m) => [
        ...m,
        typeof task === "string"
          ? { id: nextId(), role: "conduit", text: task }
          : task
            ? { id: nextId(), role: "conduit", taskId: task.id }
            : { id: nextId(), role: "conduit", text: "I couldn't reach the master computer." },
      ]);
      return;
    }
    const r = await runCommand(v, ctx, { source, toggleSpeak: ctx.setSpeak });
    setMsgs((m) => [...m, r.task ? { id: nextId(), role: "conduit", taskId: r.task.id } : { id: nextId(), role: "conduit", text: r.reply }]);
    if (source === "voice") ctx.say(r.reply);
  };

  const ptt = usePushToTalk((t) => sendTask(t, "voice"));
  const working = ptt.listening || ctx.tasks.some((t) => t.status === "running");

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [msgs.length]);

  const describe = (t: Task) => {
    const n = ctx.nodes.find((x) => x.id === t.nodeId);
    if (t.status === "done") return t.spokenSummary ?? t.result ?? "Done.";
    if (t.status === "failed") return `That failed on ${n?.name ?? "the machine"}.`;
    if (t.status === "cancelled") return "Cancelled.";
    if (t.status === "queued") return `Queued. ${t.reason}`;
    return `Sent to ${n?.name}. ${t.reason}`;
  };

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-xl border border-taupe/10 bg-white">
      <header className="border-b border-taupe/10 px-5 py-3.5">
        <h2 className="text-[15px] font-semibold">Ask Conduit</h2>
      </header>

      <div ref={scroller} className="thin-scroll flex-1 overflow-y-auto px-5 py-6">
        <div className="flex flex-col items-center text-center">
          <Orb size={msgs.length ? 72 : 112} active={working} />
          <p className="mt-4 max-w-[16rem] text-[17px] leading-snug">
            {ptt.listening ? "Listening…" : `Hi ${ctx.user}. Tell me what the fleet should do.`}
          </p>
        </div>

        {msgs.length === 0 ? (
          <div className="mt-6 space-y-2">
            {SUGGESTIONS.map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => sendTask(s, "text")}
                className="rise block w-full rounded-xl border border-taupe/12 px-4 py-3 text-left text-[14px] transition-all duration-200 hover:-translate-y-0.5 hover:border-taupe/25 hover:bg-shell"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            {msgs.map((m) => {
              if (m.role === "you")
                return (
                  <div key={m.id} className="msg-in flex justify-end">
                    <span className="max-w-[85%] rounded-xl rounded-br-md bg-sand-50 px-3.5 py-2 text-[14px]">{m.text}</span>
                  </div>
                );
              const t = m.taskId ? ctx.tasks.find((x) => x.id === m.taskId) : undefined;
              return (
                <div key={m.id} className="msg-in max-w-[92%] text-[14px] leading-relaxed">
                  {t && (
                    <div className="mb-1 flex items-center gap-2 text-[12px] text-taupe/55">
                      <Pill size={t.size} />
                      {t.status === "running" && <span className="text-rose">running…</span>}
                      {t.status === "done" && <span>done</span>}
                    </div>
                  )}
                  <p>{t ? describe(t) : m.text}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-t border-taupe/10 p-3">
        {opts && (
          <div className="msg-in mb-2 flex flex-wrap gap-2 px-1 text-[12px]">
            <select value={size} onChange={(e) => setSize(e.target.value as Size | "auto")} className="rounded-md border border-taupe/15 bg-white px-2 py-1">
              <option value="auto">Difficulty: decide for me</option>
              {(["BT", "MT", "ST"] as Size[]).map((s) => (
                <option key={s} value={s}>
                  {SIZE_WORD[s]}
                </option>
              ))}
            </select>
            <select value={target} onChange={(e) => setTarget(e.target.value as NodeId | "auto")} className="rounded-md border border-taupe/15 bg-white px-2 py-1">
              <option value="auto">Machine: route for me</option>
              {ctx.nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendTask(text, "text");
          }}
          className={`flex items-center gap-1 rounded-xl border bg-white py-1.5 pl-1.5 pr-1.5 transition-colors duration-200 ${
            ptt.listening ? "border-rose" : "border-taupe/15 focus-within:border-taupe/40"
          }`}
        >
          <button
            type="button"
            onClick={() => (ptt.listening ? ptt.stop() : ptt.start())}
            disabled={!ptt.supported}
            title={ptt.supported ? (ptt.listening ? "Stop and send" : "Speak a task") : "Voice needs Chrome, Edge or Safari"}
            aria-label={ptt.listening ? "Stop and send" : "Speak a task"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all duration-200 disabled:opacity-30 ${
              ptt.listening ? "scale-105 bg-rose text-white" : "text-taupe/60 hover:bg-taupe/5 hover:text-taupe"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
          <input
            value={ptt.listening ? ptt.transcript : text}
            onChange={(e) => setText(e.target.value)}
            readOnly={ptt.listening}
            placeholder={ptt.listening ? "Listening…" : "Ask, assign or command the fleet"}
            className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-[14px] outline-none placeholder:text-taupe/40"
          />
          <button
            type="button"
            onClick={() => setOpts((o) => !o)}
            title="Routing options"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${opts || size !== "auto" || target !== "auto" ? "bg-taupe/5 text-taupe" : "text-taupe/45 hover:text-taupe"}`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
          </button>
          <button
            type="submit"
            disabled={!text.trim() || ptt.listening}
            aria-label="Send"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-taupe text-white transition-all duration-200 hover:scale-105 active:scale-95 disabled:bg-taupe/25"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        </form>
        {ptt.error && <p className="mt-1.5 px-2 text-[12px] text-rose">Microphone: {ptt.error}</p>}
      </div>
    </section>
  );
}
