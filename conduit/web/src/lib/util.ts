import { FLEET } from "@shared/fleet";
import type { NodeId, Size, TaskStatus } from "@shared/types";

/** localStorage keys. The API key is the only secret; it is never put in a URL or a build. */
export const STORE = {
  key: "conduit.key",
  speak: "conduit.speak",
  autoSend: "conduit.autosend",
  paired: "conduit.everPaired",
  a2hsDismissed: "conduit.a2hsDismissed",
} as const;

export function loadFlag(name: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(name);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

export function saveFlag(name: string, value: boolean): void {
  try {
    localStorage.setItem(name, value ? "1" : "0");
  } catch {
    /* private mode: keep it in memory only */
  }
}

export function loadKey(): string {
  try {
    return localStorage.getItem(STORE.key) || "";
  } catch {
    return "";
  }
}

export function saveKey(key: string): void {
  try {
    if (key) localStorage.setItem(STORE.key, key);
    else localStorage.removeItem(STORE.key);
  } catch {
    /* ignore */
  }
}

export const nodeName = (id: NodeId | null | undefined): string =>
  id ? (FLEET.find((m) => m.id === id)?.name ?? id) : "Unassigned";

export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function fmtTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export const SIZE_NAME: Record<Size, string> = { BT: "Big", MT: "Medium", ST: "Small" };

export const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const errText = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong.");
