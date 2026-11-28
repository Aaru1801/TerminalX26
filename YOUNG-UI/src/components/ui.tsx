import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Node, NodeId, Size, TaskStatus } from "../types";

export const SIZE_WORD: Record<Size, string> = { BT: "Big", MT: "Medium", ST: "Small" };
export const SIZE_HEX: Record<Size, string> = { BT: "#9d5c63", MT: "#e4bb97", ST: "#d6e3f8" };
export const SIZE_LEVEL: Record<Size, number> = { BT: 3, MT: 2, ST: 1 };

/** Light tint per machine, by the difficulty it handles. */
export const NODE_TINT: Record<NodeId, string> = {
  mc: "bg-white ring-1 ring-taupe/15",
  sub1: "bg-blush",
  sub2: "bg-sand-50",
  sub3: "bg-lav-50",
  sub4: "bg-lav-50",
};

const PILL: Record<Size, string> = {
  BT: "bg-blush text-rose",
  MT: "bg-sand-50 text-sand",
  ST: "bg-lav-50 text-lav",
};

/** "Conduit says" pill: the difficulty Conduit decided on. */
export function Pill({ size, children }: { size: Size; children?: ReactNode }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-[13px] font-medium ${PILL[size]}`}>
      {children ?? SIZE_WORD[size]}
    </span>
  );
}

/** Three bars, filled up to the difficulty level. */
export function Bars({ size }: { size: Size }) {
  const lvl = SIZE_LEVEL[size];
  return (
    <span className="inline-flex items-end gap-[3px]" title={`${SIZE_WORD[size]} task`}>
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={`w-[5px] rounded-[2px] transition-all duration-500 ${i <= lvl ? "bg-taupe" : "bg-taupe/15"}`}
          style={{ height: 6 + i * 5 }}
        />
      ))}
    </span>
  );
}

/** Difficulty as dots, like a 3-point meter. */
export function Dots({ size }: { size: Size }) {
  const lvl = SIZE_LEVEL[size];
  return (
    <span className="inline-flex gap-1">
      {[1, 2, 3].map((i) => (
        <span key={i} className={`h-1.5 w-1.5 rounded-full ${i <= lvl ? "bg-taupe" : "bg-taupe/15"}`} />
      ))}
    </span>
  );
}

export function initials(name: string) {
  const p = name.split(" ");
  return (p[0][0] + (p[1]?.[0] ?? p[0][1] ?? "")).toUpperCase();
}

export function Avatar({ node, size = 28 }: { node: Pick<Node, "id" | "name" | "role">; size?: number }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-taupe ${NODE_TINT[node.id]}`}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36) }}
    >
      {node.role === "mc" ? "MC" : initials(node.name)}
    </span>
  );
}

export function StatusDot({ status }: { status: TaskStatus | Node["status"] }) {
  const cls =
    status === "running" || status === "busy"
      ? "bg-rose breathe"
      : status === "queued"
        ? "bg-sand-deep"
        : status === "online"
          ? "bg-sand-deep"
          : status === "failed"
            ? "bg-rose"
            : "bg-taupe/25";
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${cls}`} />;
}

export const STATUS_WORD: Record<TaskStatus, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** Segmented control with a sliding thumb. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  readOnly,
}: {
  options: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange?: (v: T) => void;
  readOnly?: boolean;
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="relative grid rounded-xl bg-taupe/[0.06] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        className="absolute bottom-1 left-1 top-1 rounded-lg bg-white shadow-[0_1px_2px_rgb(0_0_0/0.6)] transition-transform duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
        style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${idx * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={readOnly}
          onClick={() => onChange?.(o.value)}
          className={`relative z-10 whitespace-nowrap px-3 py-1.5 text-[13px] transition-colors ${
            o.value === value ? "font-medium text-taupe" : "text-taupe/55 hover:text-taupe"
          } ${readOnly ? "cursor-default" : ""}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** White card with a header bar, like a panel in a control room. */
export function Panel({
  title,
  aside,
  children,
  className = "",
  bodyClass = "p-5",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-xl border border-taupe/10 bg-white transition-shadow duration-300 hover:shadow-[0_6px_24px_-12px_rgb(0_0_0/0.6)] ${className}`}>
      {(title || aside) && (
        <header className="flex items-center justify-between gap-3 border-b border-taupe/10 px-5 py-3.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {aside && <div className="text-[13px] text-taupe/55">{aside}</div>}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

/** Animate a number toward its new value. */
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(a + (target - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function Sparkline({ values, height = 40 }: { values: number[]; height?: number }) {
  const w = 300;
  if (values.length < 2) return <div style={{ height }} />;
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(height - (v / 100) * (height - 4) - 2).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="w-full" style={{ height }}>
      <polyline points={`0,${height} ${pts} ${w},${height}`} fill="#9d5c63" fillOpacity={0.08} stroke="none" />
      <polyline points={pts} fill="none" stroke="#9d5c63" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export const roleLine = (n: Node) =>
  n.role === "mc" ? "Master · routes tasks" : `Sub #${n.rank} · ${n.handles.map((s) => SIZE_WORD[s].toLowerCase()).join("/")} tasks`;

export function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export function fmtDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `0:${String(s).padStart(2, "0")}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
