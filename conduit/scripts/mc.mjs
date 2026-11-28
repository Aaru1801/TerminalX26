#!/usr/bin/env node
// One command on the MC: server + Cloudflare Quick Tunnel + keep the Mac awake. Ctrl+C stops all of it.
//   npm run mc               (add -- --no-tunnel to skip the tunnel)
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch {}
const port = process.env.PORT || "8080";
const kids = [];
const run = (cmd, args, tag, onLine) => {
  const p = spawn(cmd, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  const out = (d) => String(d).split("\n").filter(Boolean).forEach((l) => { onLine?.(l); if (!onLine || process.env.VERBOSE) console.log(`[${tag}] ${l}`); });
  p.stdout.on("data", out); p.stderr.on("data", out);
  p.on("error", (e) => console.error(`[${tag}] could not start: ${e.message}`));
  p.on("exit", (c) => { if (!stopping) { console.error(`[${tag}] exited (${c}). Stopping.`); stop(); } });
  kids.push(p);
  return p;
};

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const k of kids) k.kill("SIGTERM");
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

run(path.join(root, "server/node_modules/.bin/tsx"), ["server/src/index.ts"], "mc", (l) => console.log(`[mc] ${l}`));
if (process.platform === "darwin") run("caffeinate", ["-dims", "-w", String(process.pid)], "awake", () => {});
if (!process.argv.includes("--no-tunnel")) {
  let shown = false;
  run("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://localhost:${port}`], "tunnel", (l) => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(l);
    if (m && !shown) {
      shown = true;
      console.log(`\n  Phone + workers address:  ${m[0]}\n  Workers:  node worker.js --mc ${m[0]}\n  (Quick Tunnel: the address changes every time this restarts.)\n`);
    }
    if (/ERR|error/i.test(l) && !/Cannot determine default/.test(l)) console.log(`[tunnel] ${l}`);
  });
}
console.log(`Starting Conduit on :${port}. Mac kept awake while this runs. Ctrl+C stops everything.`);
