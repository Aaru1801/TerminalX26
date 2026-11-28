import type { ReactNode } from "react";

/**
 * Buttons modelled on Vercel / Linear / Resend:
 * - primary: solid near-white, dark text, inner top highlight, arrow nudges on hover
 * - secondary: hairline border on a raised dark surface
 * - ghost: text only
 */
type Variant = "primary" | "secondary" | "ghost";

const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg font-medium transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";
const SIZES = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-[14px]", lg: "h-12 px-5 text-[15px]" };
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-ink text-[#0a0a0b] shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_1px_2px_rgb(0_0_0/0.4)] hover:bg-white hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_8px_30px_-8px_rgb(228_187_151/0.45)]",
  secondary:
    "bg-white text-taupe ring-1 ring-inset ring-taupe/12 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] hover:bg-[#19191c] hover:ring-taupe/20",
  ghost: "text-taupe/70 hover:bg-taupe/[0.06] hover:text-taupe",
};

export function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-taupe/15 bg-taupe/[0.06] px-1 font-mono text-[11px] text-taupe/70">
      {children}
    </kbd>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  href,
  onClick,
  children,
  arrow,
  className = "",
  type = "button",
  disabled,
}: {
  variant?: Variant;
  size?: keyof typeof SIZES;
  href?: string;
  onClick?: () => void;
  children: ReactNode;
  arrow?: boolean;
  className?: string;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  const cls = `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${className}`;
  const inner = (
    <>
      {variant === "primary" && (
        <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/50 opacity-0 blur-md transition-all duration-700 group-hover:left-[120%] group-hover:opacity-100" />
      )}
      <span className="relative inline-flex items-center gap-2">
        {children}
        {arrow && <Arrow />}
      </span>
    </>
  );
  if (href)
    return (
      <a href={href} className={cls} onClick={onClick}>
        {inner}
      </a>
    );
  return (
    <button type={type} className={cls} onClick={onClick} disabled={disabled}>
      {inner}
    </button>
  );
}
