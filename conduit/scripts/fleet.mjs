#!/usr/bin/env node
// Starts five local workers (mc, sub1..sub4) against the MC, using the tokens in .env.
//   npm run fleet                 fake workers (no Claude Code)
//   npm run fleet -- --real sub3  sub3 runs real Claude Code, the rest stay fake
//   npm run fleet -- --mc http://localhost:8090
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch {}
const argv = process.argv.slice(2);
const val = (f) => { const i = argv.indexOf(f); return i > -1 ? argv[i + 1] : undefined; };
const mc = val("--mc") || `http://localhost:${process.env.PORT || 8080}`;
const real = new Set((val("--real") || "").split(",").filter(Boolean));
const ids = (val("--only") || "mc,sub1,sub2,sub3,sub4").split(",");

const kids = ids.map((id) => {
  const env = { ...process.env, CONDUIT_NODE_ID: id, CONDUIT_WORKER_TOKEN: process.env[`CONDUIT_WORKER_TOKEN_${id.toUpperCase()}`],
    CONDUIT_WORKSPACE: process.env.CONDUIT_WORKSPACE || path.join(os.homedir(), "conduit-workspace", "fleet-" + id) };
  for (const k of Object.keys(env)) if (k.startsWith("CONDUIT_WORKER_TOKEN_") || k === "CONDUIT_API_KEY" || k === "ANTHROPIC_API_KEY") delete env[k];
  const args = [path.join(root, "worker", "worker.js"), "--mc", mc, ...(real.has(id) ? [] : ["--fake"])];
  const p = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
  const tag = (d) => String(d).split("\n").filter(Boolean).forEach((l) => console.log(`[${id}] ${l}`));
  p.stdout.on("data", tag); p.stderr.on("data", tag);
  return p;
});
const stop = () => { for (const k of kids) k.kill("SIGTERM"); setTimeout(() => process.exit(0), 2500).unref(); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
