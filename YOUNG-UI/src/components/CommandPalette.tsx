import { useEffect, useMemo, useRef, useState } from "react";
import type { AppCtx } from "../App";
import { go } from "../router";
import { Avatar } from "./ui";
import { Kbd } from "./Button";

type Item = { id: string; group: string; label: string; hint?: string; icon?: React.ReactNode; run: () => void };

/** ⌘K palette (Linear / Raycast style): jump anywhere or run a task by typing it. */
export function CommandPalette({ ctx, open, setOpen, toggleSpeak }: { ctx: AppCtx; open: boolean; setOpen: (v: boolean) => void; toggleSpeak: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      setTimeout(() => input.current?.focus(), 10);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const close = (f: () => void) => () => {
      f();
      setOpen(false);
    };
    const base: Item[] = [
      { id: "home", group: "Go to", label: "Overview", hint: "G O", run: close(() => go({ page: "home" })) },
      { id: "connect", group: "Go to", label: "Connect a machine", run: close(() => go({ page: "connect" })) },
      ...ctx.nodes.map((n) => ({
        id: `m-${n.id}`,
        group: "Machines",
        label: n.name,
        hint: n.status === "busy" ? "working" : n.status,
        icon: <Avatar node={n} size={20} />,
        run: close(() => go({ page: "machine", id: n.id })),
      })),
      { id: "speak", group: "Actions", label: "Toggle spoken replies", run: close(toggleSpeak) },
      { id: "landing", group: "Actions", label: "Back to the website", run: close(() => go({ page: "landing" })) },
      ...(ctx.backend?.toggleOffline
        ? ctx.nodes
            .filter((n) => n.role === "sub")
            .map((n) => ({
              id: `off-${n.id}`,
              group: "Demo",
              label: `${n.status === "offline" ? "Bring back" : "Take offline"}: ${n.name}`,
              run: close(() => ctx.backend!.toggleOffline!(n.id)),
            }))
        : []),
    ];
    const ql = q.trim().toLowerCase();
    const filtered = ql ? base.filter((i) => i.label.toLowerCase().includes(ql) || i.group.toLowerCase().includes(ql)) : base;
    return ql
      ? [{ id: "run", group: "Run", label: `Send to the fleet: “${q.trim()}”`, hint: "↵", run: close(() => void ctx.send({ text: q.trim(), source: "text" })) }, ...filtered]
      : filtered;
  }, [ctx, q, setOpen, toggleSpeak]);

  useEffect(() => setSel(0), [q]);

  if (!open) return null;
  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm" onMouseDown={() => setOpen(false)}>
      <div
        className="msg-in w-full max-w-[600px] overflow-hidden rounded-xl border border-taupe/12 bg-[#111113] shadow-[0_30px_80px_-20px_rgb(0_0_0/0.8)]"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => Math.min(items.length - 1, s + 1)));
          if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => Math.max(0, s - 1)));
          if (e.key === "Enter") (e.preventDefault(), items[sel]?.run());
        }}
      >
        <div className="flex items-center gap-3 border-b border-taupe/10 px-4">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-taupe/40" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Jump to a machine, or type a task to run…"
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-taupe/35"
          />
          <Kbd>esc</Kbd>
        </div>
        <ul className="thin-scroll max-h-[360px] overflow-y-auto p-2">
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? ((lastGroup = it.group), it.group) : null;
            return (
              <li key={it.id}>
                {header && <div className="px-3 pb-1 pt-3 text-[11px] uppercase tracking-wider text-taupe/35">{header}</div>}
                <button
                  type="button"
                  onMouseEnter={() => setSel(i)}
                  onClick={it.run}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[14px] transition-colors ${sel === i ? "bg-taupe/[0.07] text-taupe" : "text-taupe/70"}`}
                >
                  {it.icon}
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.hint && <span className="font-mono text-[11px] text-taupe/35">{it.hint}</span>}
                </button>
              </li>
            );
          })}
          {items.length === 0 && <li className="px-3 py-8 text-center text-[14px] text-taupe/40">No matches</li>}
        </ul>
        <div className="flex items-center gap-4 border-t border-taupe/10 px-4 py-2.5 text-[12px] text-taupe/40">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd> select
          </span>
        </div>
      </div>
    </div>
  );
}
