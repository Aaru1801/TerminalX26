import { hrefFor, routeKey, type Route } from "../router";
import type { Node } from "../types";
import { Logo } from "./Logo";
import { Avatar, StatusDot } from "./ui";

/** Phones only (the sidebar takes over from md up): logo, live state, spoken replies, and a scrollable nav row. */
export function MobileBar({ route, nodes, mode, conn, speakOn, onToggleSpeak }: {
  route: Route;
  nodes: Node[];
  mode: "live" | "mock" | null;
  conn: string;
  speakOn: boolean;
  onToggleSpeak: () => void;
}) {
  const active = routeKey(route);
  const state = !mode ? "Connecting…" : mode === "mock" ? "Sample data" : conn === "connected" ? "Live" : "Reconnecting…";
  const chip = (href: string, label: React.ReactNode, key: string) => (
    <a
      key={key}
      href={href}
      className={`flex shrink-0 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] ring-1 transition-colors ${
        active === href ? "bg-taupe/10 font-medium text-taupe ring-taupe/20" : "text-taupe/65 ring-taupe/10"
      }`}
    >
      {label}
    </a>
  );
  return (
    <header className="sticky top-0 z-40 border-b border-taupe/10 bg-side/95 backdrop-blur md:hidden">
      <div className="flex items-center gap-3 px-4 pt-3">
        <a href="#/" aria-label="Conduit home">
          <Logo height={20} />
        </a>
        <span className="ml-auto flex items-center gap-1.5 text-[12px] text-taupe/60">
          <span className={`h-1.5 w-1.5 rounded-full ${state === "Live" ? "bg-sand" : "bg-taupe/40"}`} />
          {state}
        </span>
        <button
          type="button"
          onClick={onToggleSpeak}
          aria-label={speakOn ? "Spoken replies on" : "Spoken replies off"}
          aria-pressed={speakOn}
          className={`flex h-9 w-9 items-center justify-center rounded-lg ${speakOn ? "text-taupe" : "text-taupe/35"}`}
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            {speakOn ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m16 9 6 6M22 9l-6 6" />}
          </svg>
        </button>
      </div>
      <nav className="thin-scroll flex gap-2 overflow-x-auto px-4 pb-3 pt-2" aria-label="Pages">
        {chip(hrefFor({ page: "home" }), "Overview", "home")}
        {nodes.map((n) =>
          chip(
            hrefFor({ page: "machine", id: n.id }),
            <>
              <Avatar node={n} size={18} />
              {n.name}
              <StatusDot status={n.status} />
            </>,
            n.id,
          ),
        )}
        {chip(hrefFor({ page: "connect" }), "Connect", "connect")}
      </nav>
    </header>
  );
}
