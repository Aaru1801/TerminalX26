import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NODE_IDS } from "../../shared/fleet.js";
import { LIMITS } from "../../shared/limits.js";
import type { NodeId } from "../../shared/types.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export interface Config {
  port: number;
  host: string;
  apiKey: string;
  workerTokens: Record<NodeId, string>;
  dataDir: string;
  webDir: string;
  allowedOrigins: string[];
  maxStorageBytes: number;
  anthropicApiKey: string | null;
  anthropicBaseUrl: string | null;
  classifierModel: string;
  quiet: boolean;
  /** MC-side backstop for a running task. Defaults to the worker's own timeout plus a minute. */
  taskTimeoutMs?: number;
  /** Drop a worker after this long without any message. Defaults to LIMITS.workerSilentMs. */
  workerSilentMs?: number;
}

const PLACEHOLDER = /^(change-?me|placeholder|your[-_ ]|xxx+|todo|secret|password|example|test$)/i;

/** Why a secret is unusable, or null when it is fine. */
export function badSecret(value: string | undefined): string | null {
  if (!value) return "is missing";
  if (PLACEHOLDER.test(value)) return "is a placeholder";
  if (value.length < 24) return "is too short (24 characters or more)";
  return null;
}

export const workerTokenVar = (id: NodeId) => `CONDUIT_WORKER_TOKEN_${id.toUpperCase()}`;

/** Reads the environment. Throws one error listing every problem, so the server never starts half-secured. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const problems: string[] = [];
  const check = (name: string) => {
    const why = badSecret(env[name]);
    if (why) problems.push(`${name} ${why}`);
    return env[name] ?? "";
  };

  const apiKey = check("CONDUIT_API_KEY");
  const workerTokens = {} as Record<NodeId, string>;
  for (const id of NODE_IDS) workerTokens[id] = check(workerTokenVar(id));

  const all = [apiKey, ...Object.values(workerTokens)].filter(Boolean);
  if (new Set(all).size !== all.length) problems.push("every secret must be different (API key and each worker token)");

  if (problems.length)
    throw new Error(`Refusing to start:\n  - ${problems.join("\n  - ")}\nRun "npm run secrets" to generate them.`);

  const storageMb = Number(env.CONDUIT_MAX_STORAGE_MB);
  return {
    port: Number(env.PORT) || 8080,
    // Loopback by default: the tunnel and local workers need nothing more. HOST=0.0.0.0 opens it to the LAN (plain HTTP).
    host: env.HOST || "127.0.0.1",
    apiKey,
    workerTokens,
    // Relative paths are relative to conduit/ (where .env lives), however the server was started.
    dataDir: path.resolve(ROOT, env.CONDUIT_DATA_DIR || path.join(".data", "files")),
    // The team chose Randeep's UI (../web-randeep). The original conduit/web is the fallback.
    webDir: env.CONDUIT_WEB_DIR
      ? path.resolve(ROOT, env.CONDUIT_WEB_DIR)
      : [path.join(ROOT, "..", "web-randeep", "dist"), path.join(ROOT, "web", "dist")].find((d) => existsSync(path.join(d, "index.html"))) ??
        path.join(ROOT, "web", "dist"),
    allowedOrigins: (env.CONDUIT_ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean),
    maxStorageBytes: storageMb > 0 ? storageMb * 1024 * 1024 : LIMITS.storageBytes,
    anthropicApiKey: env.ANTHROPIC_API_KEY || null,
    anthropicBaseUrl: env.ANTHROPIC_BASE_URL || null,
    classifierModel: env.CLASSIFIER_MODEL || "claude-haiku-5-5",
    quiet: env.CONDUIT_QUIET === "1",
  };
}
