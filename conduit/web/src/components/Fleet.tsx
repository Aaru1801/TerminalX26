import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Node, Task } from "@shared/types";
import { fmtElapsed } from "../lib/util";
import type { Pulse } from "../useConduit";

interface Geo {
  top: number;
  height: number;
  rows: Record<string, number>;
}

const TRUNK_X = 13;
const CARD_X = 36;

function sameGeo(a: Geo, b: Geo): boolean {
  if (a.top !== b.top || a.height !== b.height) return false;
  const ka = Object.keys(a.rows);
  if (ka.length !== Object.keys(b.rows).length) return false;
  return ka.every((k) => a.rows[k] === b.rows[k]);
}

const branch = (top: number, y: number) =>
  `M ${TRUNK_X} ${top} V ${Math.max(top, y - 10)} Q ${TRUNK_X} ${y} ${TRUNK_X + 10} ${y} H ${CARD_X}`;

export function Fleet({
  nodes,
  tasks,
  pulses,
  onPulseEnd,
  now,
}: {
  nodes: Node[];
  tasks: Task[];
  pulses: Pulse[];
  onPulseEnd(id: number): void;
  now: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const mcRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [geo, setGeo] = useState<Geo>({ top: 0, height: 0, rows: {} });

  const measure = () => {
    const w = wrap.current;
    const mc = mcRef.current;
    if (!w || !mc) return;
    const base = w.getBoundingClientRect();
    const rows: Record<string, number> = {};
    rowRefs.current.forEach((el, id) => {
      const r = el.getBoundingClientRect();
      rows[id] = Math.round(r.top - base.top + Math.min(r.height / 2, 30));
    });
    const next: Geo = {
      top: Math.round(mc.getBoundingClientRect().bottom - base.top),
      height: Math.round(base.height),
      rows,
    };
    setGeo((g) => (sameGeo(g, next) ? g : next));
  };

  // Cards change height as tasks come and go, so re-measure after every render (cheap, and guarded).
  useLayoutEffect(measure);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mc = nodes.find((n) => n.role === "mc");
  const subs = nodes.filter((n) => n.role !== "mc");
  const taskOf = (n: Node) => (n.currentTaskId ? tasks.find((t) => t.id === n.currentTaskId) : undefined);
  const queuedFor = (n: Node) => tasks.filter((t) => t.status === "queued" && t.nodeId === n.id).length;
  const flashing = new Set(pulses.map((p) => p.nodeId));

  return (
    <section aria-label="Fleet" className="relative" ref={wrap}>
      <svg
        className="pointer-events-none absolute left-0 top-0 z-0 w-full"
        height={geo.height}
        aria-hidden="true"
        focusable="false"
      >
        {subs.map((n) => {
          const y = geo.rows[n.id];
          if (y === undefined) return null;
          const busy = n.status === "busy";
          const off = n.status === "offline";
          return (
            <path
              key={n.id}
              d={branch(geo.top, y)}
              fill="none"
              strokeWidth={busy ? 2 : 1.5}
              strokeDasharray={off ? "3 5" : undefined}
              className={busy ? "stroke-signal" : off ? "stroke-line" : "stroke-ok/50"}
            />
          );
        })}
      </svg>

      {pulses.map((p) => {
        const y = geo.rows[p.nodeId];
        if (y === undefined) return null;
        return (
          <span
            key={p.id}
            className="pulse-dot"
            style={{ offsetPath: `path("${branch(geo.top, y)}")` }}
            onAnimationEnd={() => onPulseEnd(p.id)}
            aria-hidden="true"
          />
        );
      })}

      <div ref={mcRef} className="relative z-10">
        {mc ? (
          <NodeCard node={mc} task={taskOf(mc)} queued={queuedFor(mc)} now={now} flash={flashing.has(mc.id)} />
        ) : (
          <div className="rounded-2xl border border-line bg-deck p-4 text-sm text-mute">Waiting for the fleet…</div>
        )}
      </div>

      <ol className="relative z-10 mt-3 space-y-3" style={{ paddingLeft: CARD_X }}>
        {subs.map((n) => (
          <li key={n.id}>
            <div
              ref={(el) => {
                if (el) rowRefs.current.set(n.id, el);
                else rowRefs.current.delete(n.id);
              }}
            >
              <NodeCard node={n} task={taskOf(n)} queued={queuedFor(n)} now={now} flash={flashing.has(n.id)} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Bar({ label, pct, text }: { label: string; pct: number; text: string }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="flex items-center gap-2 font-mono text-[11px] text-mute">
      <span className="w-8 shrink-0">{label}</span>
      <div
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label={`${label} ${text}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={v}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-700 ${v > 80 ? "bg-signal" : "bg-ok/80"}`}
          style={{ width: `${v}%` }}
        />
      </div>
      <span className="w-[5.5rem] shrink-0 text-right tabular-nums">{text}</span>
    </div>
  );
}

function NodeCard({
  node,
  task,
  queued,
  now,
  flash,
}: {
  node: Node;
  task: Task | undefined;
  queued: number;
  now: number;
  flash: boolean;
}) {
  const isMc = node.role === "mc";
  const busy = node.status === "busy";
  const off = node.status === "offline";
  const statusText = busy ? "Busy" : off ? (isMc ? "Routing only" : "Offline") : "Idle";
  const statusTone = busy ? "text-signal border-signal/60" : off ? "text-mute border-line" : "text-ok border-ok/50";
  const lastLog = task && task.logs.length > 0 ? task.logs[task.logs.length - 1] : "";
  const started = task?.startedAt ? Date.parse(task.startedAt) : NaN;
  const ramPct = node.ramTotalGb > 0 ? (node.ramUsedGb / node.ramTotalGb) * 100 : 0;

  return (
    <article
      className={`rounded-2xl border bg-deck/95 p-3.5 ${busy ? "border-signal/50" : "border-line"} ${
        off && !isMc ? "opacity-70" : ""
      } ${flash ? "card-flash" : ""}`}
      aria-label={`${node.name}, ${statusText}`}
    >
      <header className="flex items-center gap-2">
        <span
          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
            busy ? "live-dot bg-signal" : off ? "bg-line" : "bg-ok"
          }`}
          aria-hidden="true"
        />
        <h3 className="min-w-0 truncate text-base font-semibold text-fg">{node.name}</h3>
        <span className="label shrink-0">{isMc ? "MC · router" : `Sub #${node.rank}`}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {node.handles.map((s) => (
            <span key={s} className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-fg">
              {s}
            </span>
          ))}
          <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone}`}>{statusText}</span>
        </span>
      </header>

      {!off && (
        <div className="mt-2.5 space-y-1.5">
          <Bar label="CPU" pct={node.cpu} text={`${Math.round(node.cpu)}%`} />
          <Bar
            label="RAM"
            pct={ramPct}
            text={node.ramTotalGb > 0 ? `${node.ramUsedGb.toFixed(1)}/${Math.round(node.ramTotalGb)} GB` : "n/a"}
          />
        </div>
      )}

      {task && busy ? (
        <div className="mt-2.5 rounded-xl border border-line bg-ink/70 p-2.5">
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 text-sm leading-snug text-fg">{task.text}</p>
            {!Number.isNaN(started) && (
              <span className="shrink-0 font-mono text-xs tabular-nums text-signal" aria-label="Elapsed time">
                {fmtElapsed(now - started)}
              </span>
            )}
          </div>
          <p className="mt-1 truncate font-mono text-[11px] text-mute">{lastLog || "Starting…"}</p>
        </div>
      ) : (
        !off && <p className="mt-2 text-sm text-mute">{isMc ? "Idle. Takes a task only when you name it." : "Idle"}</p>
      )}

      {isMc && off && <p className="mt-2 text-sm text-mute">Routes every task. Not running a worker itself.</p>}
      {queued > 0 && (
        <p className="mt-2 font-mono text-[11px] text-signal">
          {queued} queued for {node.name}
        </p>
      )}
    </article>
  );
}
