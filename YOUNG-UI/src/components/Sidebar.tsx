import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { hrefFor, routeKey, type Route } from "../router";
import type { Node, Size, Task } from "../types";
import type { Pulse } from "../App";
import { Avatar, SIZE_WORD } from "./ui";
import { Logo } from "./Logo";
import { Kbd } from "./Button";

export function Sidebar({
  route,
  nodes,
  tasks,
  pulses,
  mode,
  conn,
  speakOn,
  onToggleSpeak,
  user,
  onOpenPalette,
}: {
  user: string;
  onOpenPalette: () => void;
  route: Route;
  nodes: Node[];
  tasks: Task[];
  pulses: Pulse[];
  mode: "live" | "mock" | null;
  conn: string;
  speakOn: boolean;
  onToggleSpeak: () => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const items = useRef(new Map<string, HTMLAnchorElement>());
  const [ind, setInd] = useState<{ top: number; height: number } | null>(null);
  const active = routeKey(route);

  // slide the highlight to whichever item is active
  useLayoutEffect(() => {
    const el = items.current.get(active);
    setInd(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [active, nodes.length]);

  const reg = (key: string) => (el: HTMLAnchorElement | null) => {
    if (el) items.current.set(key, el);
    else items.current.delete(key);
  };

  const item = (key: string, children: ReactNode, extra = "") => (
    <a
      key={key}
      ref={reg(key)}
      href={key}
      className={`relative z-10 flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition-colors duration-200 ${
        active === key ? "font-medium text-taupe" : "text-taupe/70 hover:bg-taupe/[0.04] hover:text-taupe"
      } ${extra}`}
    >
      {children}
    </a>
  );

  const count = (n: number) => <span className="ml-auto font-mono text-[12px] text-taupe/45">{n}</span>;
  const sizes: Size[] = ["BT", "MT", "ST"];

  return (
    <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 flex-col border-r border-taupe/10 bg-side md:flex">
      <div className="flex items-center justify-between px-5 pb-4 pt-5">
        <a href="#/" aria-label="Conduit home">
          <Logo height={24} />
        </a>
      </div>

      <div className="mx-3 mb-3 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-taupe/[0.04]">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[13px] font-semibold ring-1 ring-taupe/10">X</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">xcantutor fleet</div>
          <div className="truncate text-[12px] text-taupe/55">Cloudflare tunnel · 5 machines</div>
        </div>
        <svg viewBox="0 0 16 16" className="h-4 w-4 text-taupe/40" fill="none" stroke="currentColor" strokeWidth={1.5}>
          <path d="m5 6 3-3 3 3M5 10l3 3 3-3" />
        </svg>
      </div>

      <button
        type="button"
        onClick={onOpenPalette}
        className="mx-3 mb-4 flex items-center gap-2.5 rounded-lg border border-taupe/10 bg-white px-3 py-2 text-left text-[13px] text-taupe/45 transition-colors hover:border-taupe/20 hover:text-taupe/70"
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span className="flex-1">Search or run a task</span>
        <span className="flex gap-0.5">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <nav ref={navRef} className="no-scrollbar relative flex-1 overflow-y-auto px-3 pb-4">
        {ind && (
          <span
            className="absolute left-3 right-3 z-0 rounded-lg bg-white shadow-[0_1px_2px_rgb(0_0_0/0.6)] ring-1 ring-taupe/[0.06] transition-all duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
            style={{ top: ind.top, height: ind.height }}
          />
        )}

        {item(
          "#/app",
          <>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7}>
              <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
              <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
              <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
              <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
            </svg>
            Overview
            {count(tasks.length)}
          </>,
        )}
        {item(
          "#/app/connect",
          <>
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
              <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
            </svg>
            Connect a machine
          </>,
        )}

        <div className="mb-1 mt-6 px-3 text-[12px] text-taupe/50">Difficulty</div>
        {sizes.map((s) =>
          item(
            hrefFor({ page: "home", size: s }),
            <>
              {SIZE_WORD[s]} tasks
              {count(tasks.filter((t) => t.size === s).length)}
            </>,
          ),
        )}

        <div className="mb-1 mt-6 px-3 text-[12px] text-taupe/50">Fleet</div>
        {nodes.map((n) => {
          const flashing = pulses.some((p) => p.nodeId === n.id);
          return item(
            hrefFor({ page: "machine", id: n.id }),
            <>
              <Avatar node={n} size={24} />
              <span className={`truncate ${n.status === "offline" ? "text-taupe/40 line-through decoration-taupe/30" : ""}`}>{n.name}</span>
              {n.status === "busy" && <span className="breathe ml-auto h-2 w-2 rounded-full bg-rose" />}
              {n.status === "offline" && <span className="ml-auto h-2 w-2 rounded-full border border-taupe/30" />}
            </>,
            flashing ? "flash" : "",
          );
        })}
      </nav>

      <div className="flex items-center gap-3 border-t border-taupe/10 px-5 py-4">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blush text-[13px] font-semibold">{user.slice(0, 2).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{user}</div>
          <div className="truncate text-[12px] text-taupe/55">
            {!mode ? "Connecting…" : mode === "mock" ? "Sample data" : conn === "connected" ? "Live from the master" : "Reconnecting…"}
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleSpeak}
          title={speakOn ? "Spoken replies on" : "Spoken replies off"}
          aria-pressed={speakOn}
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${speakOn ? "text-taupe hover:bg-taupe/5" : "text-taupe/35 hover:bg-taupe/5"}`}
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            {speakOn ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 6 6M22 9l-6 6" />}
          </svg>
        </button>
      </div>
    </aside>
  );
}
