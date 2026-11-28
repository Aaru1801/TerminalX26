import { useEffect, useRef, useState } from "react";
import type { FileRef, Task } from "@shared/types";
import { fmtBytes, fmtElapsed, fmtTime, nodeName, SIZE_NAME, STATUS_LABEL } from "../lib/util";

const STATUS_TONE: Record<Task["status"], string> = {
  queued: "border-line text-mute",
  running: "border-signal/60 text-signal",
  done: "border-ok/50 text-ok",
  failed: "border-bad/60 text-bad",
  cancelled: "border-line text-mute",
};

export function TaskFeed({
  tasks,
  now,
  onCancel,
  onDownload,
  onAttach,
}: {
  tasks: Task[];
  now: number;
  onCancel(id: string): Promise<void>;
  onDownload(file: FileRef): void;
  onAttach(file: FileRef): void;
}) {
  if (tasks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-mute">
        No tasks yet. Hold the mic and say “Summarize the README”.
      </div>
    );
  }
  return (
    <ol className="space-y-3" aria-label="Tasks, newest first">
      {tasks.map((t) => (
        <li key={t.id}>
          <TaskCard task={t} now={now} onCancel={onCancel} onDownload={onDownload} onAttach={onAttach} />
        </li>
      ))}
    </ol>
  );
}

function TaskCard({
  task,
  now,
  onCancel,
  onDownload,
  onAttach,
}: {
  task: Task;
  now: number;
  onCancel(id: string): Promise<void>;
  onDownload(file: FileRef): void;
  onAttach(file: FileRef): void;
}) {
  const [openChoice, setOpenChoice] = useState<boolean | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const logBox = useRef<HTMLDivElement>(null);
  const running = task.status === "running";
  const open = openChoice ?? running;
  const active = running || task.status === "queued";
  const started = task.startedAt ? Date.parse(task.startedAt) : NaN;
  const ended = task.finishedAt ? Date.parse(task.finishedAt) : now;

  useEffect(() => {
    if (open && logBox.current) logBox.current.scrollTop = logBox.current.scrollHeight;
  }, [open, task.logs.length]);

  const cancel = async () => {
    setCancelling(true);
    try {
      await onCancel(task.id);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <article className={`rise rounded-2xl border bg-deck/95 p-3.5 ${running ? "border-signal/50" : "border-line"}`}>
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-[15px] leading-snug text-fg">{task.text}</p>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_TONE[task.status]}`}>
          {STATUS_LABEL[task.status]}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-mute">
        <span className="rounded border border-line px-1.5 py-0.5 text-fg" title={`Sized by ${task.sizeSource}`}>
          {task.size} · {SIZE_NAME[task.size]}
        </span>
        <span className="text-fg">{task.status === "queued" ? `for ${nodeName(task.nodeId)}` : nodeName(task.nodeId)}</span>
        <span>{task.source === "voice" ? "voice" : "typed"}</span>
        {task.kind === "shell" && <span>shell</span>}
        <span>{fmtTime(task.createdAt)}</span>
        {!Number.isNaN(started) && (
          <span className="tabular-nums" aria-label="Run time">
            {fmtElapsed(ended - started)}
          </span>
        )}
      </div>

      {task.status === "queued" ? (
        <p className="mt-2 text-sm text-fg" role="status">
          <span className="font-medium text-signal">Waiting for {nodeName(task.nodeId)}</span>
          {task.reason && <span className="text-mute"> · {task.reason}</span>}
        </p>
      ) : running ? (
        <p className="mt-2 flex items-start gap-2 text-sm text-fg">
          <span className="live-dot mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-signal" aria-hidden="true" />
          <span>
            <span className="font-medium text-signal">Routed to {nodeName(task.nodeId)}</span>
            {task.reason && <span className="text-mute"> · {task.reason}</span>}
          </span>
        </p>
      ) : (
        task.reason && <p className="mt-2 text-sm text-mute">Why {nodeName(task.nodeId)}: {task.reason}</p>
      )}

      {task.result && (
        <pre className="mt-2.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-ink/70 p-2.5 font-sans text-sm leading-relaxed text-fg">
          {task.result}
        </pre>
      )}

      {task.outputFiles.length > 0 && (
        <ul className="mt-2.5 space-y-1.5" aria-label="Output files">
          {task.outputFiles.map((f) => (
            <li key={f.id} className="flex items-center gap-2 rounded-xl border border-line px-2.5 py-1.5">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{f.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-mute">{fmtBytes(f.sizeBytes)}</span>
              <button
                type="button"
                onClick={() => onAttach(f)}
                className="h-11 shrink-0 rounded-lg px-2 text-xs text-mute underline"
              >
                Attach
              </button>
              <button
                type="button"
                onClick={() => onDownload(f)}
                className="h-11 shrink-0 rounded-lg border border-line px-3 text-xs font-medium text-fg"
                aria-label={`Download ${f.name}`}
              >
                Download
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpenChoice(!open)}
          aria-expanded={open}
          className="h-11 rounded-lg px-1 font-mono text-xs text-mute"
        >
          {open ? "▾" : "▸"} Logs ({task.logs.length})
        </button>
        {active && (
          <button
            type="button"
            onClick={cancel}
            disabled={cancelling}
            className="ml-auto h-11 rounded-lg border border-bad/60 px-4 text-sm font-medium text-bad disabled:opacity-50"
            aria-label={`Cancel task: ${task.text}`}
          >
            {cancelling ? "Cancelling…" : "Cancel"}
          </button>
        )}
      </div>

      {open && (
        <div
          ref={logBox}
          className="mt-1 max-h-48 overflow-auto rounded-xl border border-line bg-ink p-2.5 font-mono text-[11.5px] leading-relaxed text-mute"
          role="log"
          aria-label="Live logs"
        >
          {task.logs.length === 0 ? (
            <span>{task.status === "queued" ? "Waiting for a machine…" : "No log lines yet."}</span>
          ) : (
            task.logs.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-words">
                {line}
              </div>
            ))
          )}
        </div>
      )}
    </article>
  );
}
