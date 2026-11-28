import { useState } from "react";
import type { AppCtx } from "../App";
import { AskPanel } from "../components/AskPanel";
import {
  Avatar,
  Bars,
  Pill,
  Segmented,
  SIZE_WORD,
  STATUS_WORD,
  StatusDot,
  ago,
  clock,
  fmtDuration,
  useCountUp,
  useNow,
} from "../components/ui";
import { HERO_PHOTO } from "../photos";
import { go, hrefFor } from "../router";
import type { Node, Size, Task, TaskStatus } from "../types";
import { speak } from "../voice";

type Filter = "all" | "running" | "queued" | "done";
const FILTERS: Array<{ value: Filter; label: string; match?: TaskStatus[] }> = [
  { value: "all", label: "All" },
  { value: "running", label: "Running", match: ["running"] },
  { value: "queued", label: "Queued", match: ["queued"] },
  { value: "done", label: "Done", match: ["done", "failed", "cancelled"] },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Stat({ label, value, display, sub, hot }: { label: string; value: number; display?: (v: number) => string; sub: string; hot?: boolean }) {
  const v = useCountUp(value);
  return (
    <div className="px-6 py-5">
      <div className="flex items-center gap-2 text-[14px] text-taupe/70">
        {hot && <span className="h-2 w-2 rounded-full bg-rose" />}
        {label}
      </div>
      <div className={`mt-1.5 text-[32px] font-semibold leading-none tracking-tight ${hot ? "text-rose" : ""}`}>
        {display ? display(v) : Math.round(v)}
      </div>
      <div className="mt-2 text-[13px] text-taupe/55">{sub}</div>
    </div>
  );
}

export function HomePage({ ctx, size }: { ctx: AppCtx; size?: Size }) {
  const { nodes, tasks } = ctx;
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<"table" | "timeline">("table");
  const subs = nodes.filter((n) => n.role === "sub");
  const online = subs.filter((n) => n.status !== "offline").length;
  const running = tasks.filter((t) => t.status === "running").length;
  const queued = tasks.filter((t) => t.status === "queued").length;
  const durs = tasks
    .filter((t) => t.status === "done" && t.startedAt && t.finishedAt)
    .map((t) => new Date(t.finishedAt!).getTime() - new Date(t.startedAt!).getTime())
    .sort((a, b) => a - b);
  const median = durs.length ? durs[Math.floor(durs.length / 2)] : 0;

  const f = FILTERS.find((x) => x.value === filter)!;
  const list = tasks.filter((t) => (!size || t.size === size) && (!f.match || f.match.includes(t.status)));

  return (
    <div className="grid min-h-screen gap-6 p-6 xl:grid-cols-[minmax(0,1fr)_380px] xl:p-8">
      <div className="min-w-0 space-y-6">
        <header className="group relative overflow-hidden rounded-2xl">
          <img
            src={HERO_PHOTO}
            alt=""
            className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1.6s] ease-out group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/55 via-black/25 to-transparent" />
          <div className="relative flex flex-wrap items-end justify-between gap-4 px-8 pb-8 pt-20 text-ink">
            <div>
              <h1 className="font-display text-[52px] leading-none drop-shadow-sm">{greeting()}, {ctx.user}</h1>
              <p className="mt-1 text-[17px] text-ink/80">
                {size ? `${SIZE_WORD[size]} tasks` : "Your fleet"} · {online} of {subs.length || 4} machines online
                {queued ? ` · ${queued} waiting for a machine` : running ? ` · ${running} running` : " · all quiet"}
              </p>
            </div>
            <a
              href="#/app/connect"
              className="rounded-lg bg-ink px-4 py-2.5 text-[14px] font-medium text-[#0a0a0b] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_30px_-10px_rgb(0_0_0/0.5)] active:translate-y-0"
            >
              Connect a machine
            </a>
          </div>
        </header>

        <div className="grid grid-cols-2 divide-taupe/10 overflow-hidden rounded-xl border border-taupe/10 bg-white lg:grid-cols-4 lg:divide-x">
          <Stat label="Online" value={online} sub={`of ${subs.length || 4} subs connected`} />
          <Stat label="Running" value={running} sub="tasks on machines now" />
          <Stat label="Waiting" value={queued} hot={queued > 0} sub="queued for a free machine" />
          <Stat label="Median task" value={median} display={(v) => fmtDuration(v)} sub={`across ${durs.length} finished`} />
        </div>

        <section className="overflow-hidden rounded-xl border border-taupe/10 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 pb-4 pt-5">
            <div>
              <h2 className="text-[18px] font-semibold">
                Tasks · {view === "table" ? "newest first" : "last hour"}
                {size && (
                  <a href="#/app" className="ml-2 text-[13px] font-normal text-taupe/50 underline-offset-4 hover:underline">
                    {SIZE_WORD[size].toLowerCase()} only · clear
                  </a>
                )}
              </h2>
              {view === "table" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {FILTERS.map((x) => {
                    const n = tasks.filter((t) => (!size || t.size === size) && (!x.match || x.match.includes(t.status))).length;
                    return (
                      <button
                        key={x.value}
                        type="button"
                        onClick={() => setFilter(x.value)}
                        className={`rounded-full border px-3 py-1 text-[13px] transition-all duration-200 ${
                          filter === x.value ? "border-taupe/30 bg-taupe text-white" : "border-taupe/15 text-taupe/70 hover:border-taupe/30 hover:text-taupe"
                        }`}
                      >
                        {x.label} <span className="ml-0.5 opacity-60">{n}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <Segmented
              options={[
                { value: "table", label: "Table" },
                { value: "timeline", label: "Timeline" },
              ]}
              value={view}
              onChange={setView}
            />
          </div>

          {view === "table" ? <TaskTable ctx={ctx} list={list} /> : <Timeline nodes={nodes} tasks={tasks} />}
        </section>
      </div>

      <div className="xl:sticky xl:top-8 xl:h-[calc(100vh-4rem)]">
        <AskPanel ctx={ctx} />
      </div>
    </div>
  );
}

function TaskTable({ ctx, list }: { ctx: AppCtx; list: Task[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const nodeOf = (t: Task) => ctx.nodes.find((n) => n.id === t.nodeId);
  if (list.length === 0) return <p className="border-t border-taupe/10 px-6 py-12 text-center text-taupe/50">No tasks here yet. Ask Conduit on the right.</p>;

  return (
    <div className="border-t border-taupe/10">
      <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] gap-3 border-b border-taupe/10 px-4 py-3 text-[13px] text-taupe/55 sm:grid-cols-[36px_minmax(0,1fr)_88px_44px_56px_100px] sm:px-6">
        <span>#</span>
        <span>Task</span>
        <span className="hidden sm:block">Conduit says</span>
        <span className="hidden sm:block">Load</span>
        <span className="hidden sm:block">Time</span>
        <span>Status</span>
      </div>
      <ul>
        {list.map((t, i) => {
          const n = nodeOf(t);
          const isOpen = open === t.id;
          const fresh = Date.now() - new Date(t.createdAt).getTime() < 2500;
          const dur = t.startedAt ? (t.finishedAt ? new Date(t.finishedAt).getTime() : Date.now()) - new Date(t.startedAt).getTime() : null;
          return (
            <li key={t.id} className={`rise border-b border-taupe/[0.07] last:border-0 ${fresh ? "flash" : ""}`} style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : t.id)}
                className={`group grid w-full grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 text-left sm:grid-cols-[36px_minmax(0,1fr)_88px_44px_56px_100px] sm:px-6 transition-colors duration-200 ${
                  isOpen ? "bg-shell" : "hover:bg-shell/70"
                }`}
              >
                <span className="font-mono text-[14px] text-taupe/45">{String(i + 1).padStart(2, "0")}</span>
                <span className="flex min-w-0 items-center gap-3">
                  {n ? <Avatar node={n} size={34} /> : <span className="h-[34px] w-[34px] shrink-0 rounded-full border border-dashed border-taupe/25" />}
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium transition-transform duration-200 group-hover:translate-x-0.5">{t.text}</span>
                    <span className="block truncate text-[13px] text-taupe/55">{n ? `${n.name} · ${n.role === "mc" ? "Master" : `Sub #${n.rank}`}` : "Waiting for a machine"}</span>
                  </span>
                </span>
                <span className="hidden sm:block">
                  <Pill size={t.size} />
                </span>
                <span className="hidden sm:block">
                  <Bars size={t.size} />
                </span>
                <span className="hidden font-mono text-[14px] sm:block">{dur != null ? fmtDuration(dur) : "--"}</span>
                <span className="flex items-center gap-2 text-[14px]">
                  <StatusDot status={t.status} />
                  <span className={t.status === "running" ? "text-rose" : t.status === "cancelled" ? "text-taupe/45" : ""}>{STATUS_WORD[t.status]}</span>
                </span>
              </button>
              <div className="expand" data-open={isOpen}>
                <div>
                  <div className="space-y-3 bg-shell px-4 pb-5 text-[14px] sm:px-6 sm:pl-[72px]">
                    <p>
                      <span className="text-taupe/50">Why it went there: </span>
                      {t.reason || "Not routed yet."}
                    </p>
                    {t.logs.length > 0 && (
                      <pre className="thin-scroll max-h-40 overflow-auto rounded-lg bg-black px-4 py-3 font-mono text-[12px] leading-relaxed text-taupe/85 ring-1 ring-taupe/10">{t.logs.join("\n")}</pre>
                    )}
                    {t.result && (
                      <p className="rounded-xl bg-white px-4 py-3 ring-1 ring-taupe/10">
                        <span className="text-taupe/50">Result: </span>
                        {t.result}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-4 text-[13px]">
                      <span className="text-taupe/45">
                        Sent {clock(t.createdAt)} ({ago(t.createdAt)}) by {t.source}
                      </span>
                      {n && (
                        <a href={hrefFor({ page: "machine", id: n.id })} className="font-medium underline decoration-taupe/25 underline-offset-4 hover:decoration-taupe">
                          Open {n.name}
                        </a>
                      )}
                      {t.spokenSummary && (
                        <button type="button" onClick={() => speak(t.spokenSummary!)} className="font-medium hover:text-rose">
                          ▶ Play summary
                        </button>
                      )}
                      {(t.status === "running" || t.status === "queued") && (
                        <button type="button" onClick={() => ctx.cancel(t.id)} className="font-medium text-rose hover:underline">
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Machines as columns, the last hour as rows, like a calendar week view. */
function Timeline({ nodes, tasks }: { nodes: Node[]; tasks: Task[] }) {
  const now = useNow(5000);
  const subs = nodes.filter((n) => n.role === "sub");
  const span = 60 * 60_000;
  const start = now - span + 5 * 60_000;
  const H = 560;
  const y = (ms: number) => ((ms - start) / span) * H;
  const ticks = Array.from({ length: 7 }, (_, i) => start + i * 10 * 60_000);

  return (
    <div className="border-t border-taupe/10 px-6 pb-6 pt-4">
      <div className="grid grid-cols-[64px_repeat(4,minmax(0,1fr))] overflow-hidden rounded-xl border border-taupe/10">
        <div className="border-b border-taupe/10 bg-shell/60" />
        {subs.map((n) => (
          <a
            key={n.id}
            href={hrefFor({ page: "machine", id: n.id })}
            className="flex items-center justify-center gap-2 border-b border-l border-taupe/10 bg-shell/60 py-3 text-[14px] transition-colors hover:bg-shell"
          >
            <Avatar node={n} size={22} />
            <span className="font-medium">{n.name}</span>
          </a>
        ))}

        <div className="relative" style={{ height: H }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-2 -translate-y-1/2 font-mono text-[11px] text-taupe/45" style={{ top: y(t) }}>
              {new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </span>
          ))}
        </div>
        {subs.map((n) => (
          <div key={n.id} className="relative border-l border-taupe/10" style={{ height: H }}>
            {ticks.map((t) => (
              <span key={t} className="absolute inset-x-0 border-t border-taupe/[0.06]" style={{ top: y(t) }} />
            ))}
            {tasks
              .filter((t) => t.nodeId === n.id && t.startedAt)
              .map((t) => {
                const s = new Date(t.startedAt!).getTime();
                const e = t.finishedAt ? new Date(t.finishedAt).getTime() : now;
                if (e < start) return null;
                const top = Math.max(0, y(s));
                const h = Math.max(26, y(e) - top);
                const live = t.status === "running";
                const tint = t.size === "BT" ? "bg-blush" : t.size === "MT" ? "bg-sand-50" : "bg-lav-50";
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => go({ page: "machine", id: n.id })}
                    title={t.text}
                    className={`rise absolute inset-x-1.5 overflow-hidden rounded-lg px-2 py-1 text-left transition-all duration-200 hover:z-10 hover:-translate-y-0.5 hover:shadow-[0_6px_16px_-8px_rgb(0_0_0/0.6)] ${
                      live ? "border-l-[3px] border-rose bg-white ring-1 ring-rose/20" : tint
                    }`}
                    style={{ top, height: h }}
                  >
                    <span className={`block truncate text-[12px] font-medium ${live ? "text-rose" : ""}`}>{t.text}</span>
                    {h > 34 && <span className="block truncate text-[11px] text-taupe/55">{clock(t.startedAt!)} · {SIZE_WORD[t.size]}</span>}
                  </button>
                );
              })}
            {/* now line */}
            <span className="absolute inset-x-0 z-20 h-[2px] bg-rose" style={{ top: y(now) }}>
              {n.id === "sub1" && <span className="absolute -left-1.5 -top-[5px] h-3 w-3 rounded-full bg-rose" />}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
