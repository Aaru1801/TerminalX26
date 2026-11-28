import { useEffect, useRef } from "react";
import type { AppCtx } from "../App";
import { Composer } from "../components/Composer";
import { Avatar, Dots, Panel, Pill, Segmented, SIZE_WORD, Sparkline, StatusDot, ago, clock, fmtDuration, roleLine, useCountUp, useNow } from "../components/ui";
import { MACHINE_PHOTO } from "../photos";
import { PROFILES } from "../profiles";
import type { Node, NodeId, Size, Task } from "../types";
import { speak } from "../voice";

const SIZES: Size[] = ["BT", "MT", "ST"];
const SIZE_BLURB: Record<Size, string> = {
  BT: "Multi-step builds, refactors, long test runs.",
  MT: "One focused job: tests, a bug fix, a small feature.",
  ST: "Quick lookups, summaries and status checks.",
};

const dur = (t: Task, now: number) => (t.startedAt ? (t.finishedAt ? new Date(t.finishedAt).getTime() : now) - new Date(t.startedAt).getTime() : null);

function brief(node: Node, mine: Task[], current: Task | undefined, now: number) {
  const done = mine.filter((t) => t.status === "done");
  const big = done.filter((t) => t.size === "BT").length;
  const p = PROFILES[node.id];
  const lines = [`${node.name} is the fleet's ${p.role.toLowerCase()}. ${p.tagline}`];
  if (current) lines.push(`Right now it's working on "${current.text}", ${fmtDuration(dur(current, now) ?? 0)} in.`);
  else if (node.status === "offline") lines.push("It's offline, so its work is going to the next machine in line.");
  else lines.push(`It's idle and ready for ${node.handles.map((s) => SIZE_WORD[s].toLowerCase()).join(" or ")} tasks.`);
  lines.push(`It has finished ${done.length} task${done.length === 1 ? "" : "s"}${big ? `, ${big} of them big` : ""}.`);
  return lines;
}

export function MachinePage({ ctx, id }: { ctx: AppCtx; id: NodeId }) {
  const now = useNow();
  const logRef = useRef<HTMLDivElement>(null);
  const node = ctx.nodes.find((n) => n.id === id);
  const current = node ? ctx.tasks.find((t) => t.id === node.currentTaskId) : undefined;
  const mine = ctx.tasks.filter((t) => t.nodeId === id);
  const last = current ?? mine.find((t) => t.logs.length > 0);
  const cpu = useCountUp(node && node.status !== "offline" ? node.cpu : 0);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [last?.logs.length]);

  if (!node) return <p className="py-24 text-center text-taupe/50">Connecting…</p>;

  const p = PROFILES[id];
  const counted = mine.filter((t) => t.status !== "cancelled");
  const counts = Object.fromEntries(SIZES.map((s) => [s, counted.filter((t) => t.size === s).length])) as Record<Size, number>;
  const covered = node.role === "sub" ? counted.filter((t) => !node.handles.includes(t.size)) : [];
  const queuedHere = ctx.tasks.filter((t) => t.status === "queued" && t.reason.includes(node.name));
  const off = node.status === "offline";

  // event history for this machine
  const events = mine
    .flatMap((t) => {
      const ev: Array<{ at: string; text: string; icon: string }> = [{ at: t.createdAt, text: `Routed "${t.text}": ${t.reason}`, icon: "◇" }];
      if (t.startedAt) ev.push({ at: t.startedAt, text: `Started ${SIZE_WORD[t.size].toLowerCase()} task`, icon: "●" });
      if (t.finishedAt) ev.push({ at: t.finishedAt, text: t.status === "done" ? `Finished: ${t.result ?? t.text}` : `${t.status === "failed" ? "Failed" : "Cancelled"}: ${t.text}`, icon: t.status === "done" ? "✓" : "×" });
      return ev;
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 10);

  return (
    <div className="mx-auto max-w-[1240px] p-6 xl:p-8">
      <a
        href="#/app"
        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[13px] text-taupe/70 ring-1 ring-taupe/10 transition-all duration-200 hover:-translate-x-0.5 hover:text-taupe"
      >
        ← Overview · Fleet
      </a>

      {/* cover photo + identity */}
      <div className="relative mt-4 overflow-hidden rounded-2xl">
        <img src={MACHINE_PHOTO[id]} alt="" className="h-40 w-full object-cover transition-transform duration-[1.2s] ease-out hover:scale-[1.03]" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
      </div>

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-6 px-6">
        <div className="flex items-start gap-5">
          <span className="-mt-11 rounded-full ring-[6px] ring-shell">
            <Avatar node={node} size={84} />
          </span>
          <div className="pt-4">
            <h1 className="text-[40px] font-semibold leading-none tracking-[-0.02em]">{node.name}</h1>
            <p className="mt-2 text-[15px] text-taupe/60">
              {roleLine(node)} · {node.ramTotalGb} GB RAM · seen {ago(node.lastSeen)}
            </p>
            <p className="mt-1.5 flex items-center gap-2 text-[14px]">
              <StatusDot status={node.status} />
              {node.status === "busy" ? "Working" : off ? "Offline" : "Idle"}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-5 rounded-xl bg-white px-5 py-4 ring-1 ring-taupe/10">
          <div>
            <div className="font-mono text-[44px] font-semibold leading-none tracking-tight">{Math.round(cpu)}%</div>
            <div className="mt-1 text-[12px] text-taupe/55">CPU now</div>
          </div>
          <div>
            <div className="mb-1.5 text-[12px] text-taupe/55">{node.role === "mc" ? "Routes" : "Takes"}</div>
            <Segmented
              readOnly
              options={SIZES.map((s) => ({ value: s, label: SIZE_WORD[s] }))}
              value={node.role === "mc" ? "BT" : node.handles[0]}
            />
          </div>
        </div>
      </div>

      {/* brief */}
      <div className="mt-8 flex justify-end">
        <span className="msg-in rounded-xl rounded-br-md bg-white px-4 py-2.5 text-[15px] ring-1 ring-taupe/10">Brief me on {node.name}.</span>
      </div>
      <div className="msg-in mt-4 max-w-3xl space-y-2 text-[16px] leading-relaxed" style={{ animationDelay: "120ms" }}>
        {brief(node, mine, current, now).map((l) => (
          <p key={l}>{l}</p>
        ))}
        {covered.length > 0 && <p>One thing to know: it covered {covered.length} task{covered.length === 1 ? "" : "s"} outside its size when another machine was busy.</p>}
        <p className="text-taupe/50">Press ▶ on any task to hear its spoken summary.</p>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {/* tasks with replay */}
          <Panel title="Tasks" aside="▶ plays the spoken summary" bodyClass="">
            {mine.length === 0 ? (
              <p className="px-5 py-10 text-center text-taupe/50">Nothing has run here yet.</p>
            ) : (
              <ul className="thin-scroll max-h-[460px] overflow-y-auto">
                {mine.map((t, i) => (
                  <li key={t.id} className="rise group flex gap-4 border-b border-taupe/[0.07] px-5 py-4 transition-colors duration-200 last:border-0 hover:bg-shell/70" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                    <button
                      type="button"
                      disabled={!t.spokenSummary}
                      onClick={() => t.spokenSummary && speak(t.spokenSummary)}
                      aria-label="Play spoken summary"
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 ring-taupe/15 transition-all duration-200 hover:scale-110 hover:bg-taupe hover:text-white disabled:opacity-30 disabled:hover:scale-100 disabled:hover:bg-transparent disabled:hover:text-taupe"
                    >
                      <svg viewBox="0 0 24 24" className="ml-0.5 h-3.5 w-3.5" fill="currentColor">
                        <path d="M7 5v14l11-7z" />
                      </svg>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[15px] font-semibold">{t.text}</span>
                        <span className="flex shrink-0 items-center gap-2 font-mono text-[12px] text-taupe/50">
                          <Dots size={t.size} />
                          {SIZE_WORD[t.size].toLowerCase()}
                        </span>
                      </div>
                      <p className="mt-1 text-[14px] leading-snug text-taupe/80">
                        {t.result ? `“${t.result}”` : t.status === "running" ? "Working on it…" : t.status === "queued" ? "Waiting in the queue." : "No result."}
                      </p>
                      <p className="mt-1.5 text-[12px] text-taupe/50">
                        {t.status === "running" ? <span className="text-rose">running</span> : t.status} · {dur(t, now) != null ? fmtDuration(dur(t, now)!) : "--"} · {ago(t.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* difficulty cards */}
          <Panel title="Difficulty handled" aside={node.role === "sub" ? `assigned: ${node.handles.map((s) => SIZE_WORD[s].toLowerCase()).join(", ")}` : undefined}>
            <div className="grid gap-3 sm:grid-cols-3">
              {SIZES.map((s) => {
                const mineSize = node.handles.includes(s);
                return (
                  <div
                    key={s}
                    className={`rounded-xl p-4 transition-all duration-300 hover:-translate-y-0.5 ${s === "BT" ? "bg-blush" : s === "MT" ? "bg-sand-50" : "bg-lav-50"} ${mineSize ? "ring-2 ring-taupe/20" : ""}`}
                  >
                    <div className="text-[30px] font-semibold leading-none">{counts[s]}</div>
                    <div className="mt-2 text-[14px] font-medium">{SIZE_WORD[s]} tasks</div>
                    <p className="mt-1 text-[13px] leading-snug text-taupe/60">{SIZE_BLURB[s]}</p>
                  </div>
                );
              })}
            </div>
            {covered.length > 0 && (
              <div className="mt-3 rounded-xl bg-blush/70 px-4 py-3 text-[14px]">
                <div className="mb-1 font-medium text-rose">Covered for others</div>
                <ul className="list-disc space-y-0.5 pl-5">
                  {covered.map((t) => (
                    <li key={t.id}>
                      {t.text} <span className="text-taupe/50">({SIZE_WORD[t.size].toLowerCase()})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          {/* dossier */}
          <Panel
            title={`Why ${node.name}`}
            aside={
              <span className="flex gap-1.5 font-mono text-[11px]">
                <span className="rounded-md bg-shell px-2 py-0.5 ring-1 ring-taupe/10">{off ? "○" : "●"} TAILSCALE</span>
                <span className="rounded-md bg-shell px-2 py-0.5 ring-1 ring-taupe/10">{node.ramTotalGb} GB</span>
              </span>
            }
          >
            <p className="text-[16px] leading-relaxed">{p.tagline}</p>
            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              <div>
                <div className="mb-2 text-[13px] text-taupe/55">Why it gets this work</div>
                <ul className="list-disc space-y-1.5 pl-5 text-[14px] leading-snug">
                  {p.why.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="mb-2 text-[13px] text-taupe/55">Best for</div>
                <ol className="list-decimal space-y-1.5 pl-5 text-[14px]">
                  {p.bestFor.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ol>
                <div className="mb-2 mt-5 text-[13px] text-taupe/55">Specs</div>
                <dl className="text-[14px]">
                  {p.specs.map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 border-b border-taupe/[0.07] py-1.5 last:border-0">
                      <dt className="text-taupe/55">{k}</dt>
                      <dd className="text-right">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </Panel>
        </div>

        <div className="space-y-5">
          {/* send */}
          <Panel title="Send a task" aside={queuedHere.length ? `${queuedHere.length} queued here` : undefined}>
            {current ? (
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-taupe/55">Busy until</span>
                <span className="text-[16px] font-semibold">this finishes ({fmtDuration(dur(current, now) ?? 0)} in)</span>
              </div>
            ) : (
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-taupe/55">Available</span>
                <span className="text-[16px] font-semibold">{off ? "Offline" : "Right now"}</span>
              </div>
            )}
            {queuedHere.length > 0 && (
              <div className="mb-4 rounded-xl bg-shell p-3 text-[14px]">
                <div className="mb-1 text-[12px] text-taupe/55">Next up</div>
                {queuedHere.map((t) => (
                  <div key={t.id} className="flex items-center gap-2">
                    <Pill size={t.size} /> <span className="truncate">{t.text}</span>
                  </div>
                ))}
              </div>
            )}
            <Composer nodes={ctx.nodes} onSend={(t) => void ctx.send(t)} fixedTarget={node} />
            {current && (
              <button
                type="button"
                onClick={() => ctx.cancel(current.id)}
                className="mt-3 rounded-full px-4 py-2 text-[14px] font-medium ring-1 ring-taupe/15 transition-all duration-200 hover:bg-taupe/5 active:scale-95"
              >
                Cancel current task
              </button>
            )}
            {ctx.backend?.toggleOffline && node.role === "sub" && (
              <button
                type="button"
                onClick={() => ctx.backend!.toggleOffline!(id)}
                className="mt-3 w-full rounded-xl border border-dashed border-taupe/30 px-4 py-2.5 text-[14px] transition-all duration-200 hover:border-rose hover:text-rose"
              >
                {off ? `Bring ${node.name} back online` : `Demo: take ${node.name} offline`}
              </button>
            )}
          </Panel>

          {/* live log as a transcript */}
          <Panel title="Live log" aside={last ? (current ? <span className="text-rose">● live</span> : "last task") : undefined} bodyClass="">
            {!last ? (
              <p className="px-5 py-10 text-center text-taupe/50">Logs show up here while a task runs.</p>
            ) : (
              <div ref={logRef} className="thin-scroll max-h-[380px] space-y-2 overflow-y-auto p-4">
                <div className="px-2 py-1">
                  <div className="flex justify-between text-[12px] font-medium">
                    <span>Conduit</span>
                    <span className="font-mono text-taupe/45">{clock(last.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-[14px] text-taupe/75">
                    {last.text}. {last.reason}
                  </p>
                </div>
                {last.logs.map((l, i) => (
                  <div key={i} className="msg-in rounded-xl bg-shell px-3 py-2">
                    <div className="flex justify-between text-[12px] font-medium">
                      <span>{node.name}</span>
                      <span className="font-mono text-taupe/45">step {i + 1}</span>
                    </div>
                    <p className="mt-0.5 font-mono text-[13px]">{l}</p>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          {/* CPU */}
          <Panel title="Load" aside={`RAM ${node.ramUsedGb.toFixed(1)} / ${node.ramTotalGb} GB`}>
            <Sparkline values={ctx.cpu[id] ?? []} height={56} />
          </Panel>

          {/* what conduit did */}
          <Panel title="What Conduit did" bodyClass="">
            {events.length === 0 ? (
              <p className="px-5 py-8 text-center text-taupe/50">No activity yet.</p>
            ) : (
              <ol className="relative px-5 py-4">
                <span className="absolute bottom-6 left-[29px] top-6 w-px bg-taupe/10" />
                {events.map((e, i) => (
                  <li key={i} className="rise relative flex gap-3 py-2" style={{ animationDelay: `${i * 35}ms` }}>
                    <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] text-taupe/60 ring-1 ring-taupe/15">{e.icon}</span>
                    <span className="min-w-0 flex-1 text-[14px] leading-snug">{e.text}</span>
                    <span className="shrink-0 font-mono text-[12px] text-taupe/45">{clock(e.at)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
