import { useState } from "react";
import type { NewTask, Node, NodeId, Size } from "../types";
import { usePushToTalk } from "../voice";
import { SIZE_WORD } from "./ui";

export function Composer({
  nodes,
  onSend,
  fixedTarget,
  examples,
  large,
}: {
  nodes: Node[];
  onSend: (t: NewTask) => void;
  fixedTarget?: Node;
  examples?: string[];
  large?: boolean;
}) {
  const [text, setText] = useState("");
  const [size, setSize] = useState<Size | "auto">("auto");
  const [target, setTarget] = useState<NodeId | "auto">("auto");
  const [opts, setOpts] = useState(false);

  const send = (value: string, source: "voice" | "text") => {
    const v = value.trim();
    if (!v) return;
    const nodeId = fixedTarget?.id ?? (target !== "auto" ? target : undefined);
    onSend({ text: v, source, ...(size !== "auto" ? { size } : {}), ...(nodeId ? { nodeId } : {}) });
    setText("");
  };
  const ptt = usePushToTalk((t) => send(t, "voice"));

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text, "text");
        }}
        className={`flex items-center gap-2 rounded-xl border bg-white pl-2 pr-2 transition-colors ${
          ptt.listening ? "border-rose" : "border-taupe/20 focus-within:border-taupe/50"
        } ${large ? "py-2" : "py-1.5"}`}
      >
        <button
          type="button"
          onClick={() => (ptt.listening ? ptt.stop() : ptt.start())}
          disabled={!ptt.supported}
          title={ptt.supported ? (ptt.listening ? "Stop and send" : "Speak a task") : "Voice input needs Chrome, Edge or Safari"}
          aria-label={ptt.listening ? "Stop and send" : "Speak a task"}
          className={`flex shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${large ? "h-11 w-11" : "h-9 w-9"} ${
            ptt.listening ? "bg-rose text-white" : "text-taupe/70 hover:bg-sand/30 hover:text-taupe"
          }`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
        <input
          value={ptt.listening ? ptt.transcript : text}
          onChange={(e) => setText(e.target.value)}
          readOnly={ptt.listening}
          placeholder={ptt.listening ? "Listening… click the mic again to send" : fixedTarget ? `Tell ${fixedTarget.name} what to do` : "Summarize the README"}
          className={`min-w-0 flex-1 bg-transparent outline-none placeholder:text-taupe/35 ${large ? "text-lg" : "text-[15px]"}`}
        />
        <button
          type="submit"
          disabled={!text.trim() || ptt.listening}
          className={`shrink-0 rounded-lg bg-sand font-medium text-taupe transition-colors hover:bg-sand-deep hover:text-white disabled:opacity-40 ${large ? "px-5 py-2.5" : "px-4 py-2 text-sm"}`}
        >
          Send
        </button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-taupe/55">
        {examples && (
          <span className="flex flex-wrap items-center gap-x-1">
            Try
            {examples.map((ex, i) => (
              <span key={ex}>
                <button type="button" onClick={() => send(ex, "text")} className="text-taupe/80 underline decoration-sand-deep underline-offset-4 hover:decoration-taupe">
                  {ex.toLowerCase()}
                </button>
                {i < examples.length - 1 ? "," : ""}
              </span>
            ))}
          </span>
        )}
        <button type="button" onClick={() => setOpts((o) => !o)} className="hover:text-taupe">
          {opts ? "Hide options" : size !== "auto" || target !== "auto" ? "Options (set)" : "Options"}
        </button>
        {ptt.error && <span className="text-rose">Microphone: {ptt.error}</span>}
      </div>

      {opts && (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
          <label className="flex items-center gap-2 text-taupe/60">
            Difficulty
            <select value={size} onChange={(e) => setSize(e.target.value as Size | "auto")} className="rounded-md border border-taupe/20 bg-white px-2 py-1 text-taupe">
              <option value="auto">Decide for me</option>
              {(["BT", "MT", "ST"] as Size[]).map((s) => (
                <option key={s} value={s}>
                  {SIZE_WORD[s]} ({s})
                </option>
              ))}
            </select>
          </label>
          {!fixedTarget && (
            <label className="flex items-center gap-2 text-taupe/60">
              Machine
              <select value={target} onChange={(e) => setTarget(e.target.value as NodeId | "auto")} className="rounded-md border border-taupe/20 bg-white px-2 py-1 text-taupe">
                <option value="auto">Route automatically</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
