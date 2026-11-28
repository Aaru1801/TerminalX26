#!/usr/bin/env node
// One command on the MC: server + Cloudflare Quick Tunnel + keep the Mac awake. Ctrl+C stops all of it.
//   npm run mc               (add -- --no-tunnel to skip the tunnel)
// If the tunnel process dies, it is restarted (the address changes and is printed again); the server keeps running.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NO_TUNNEL = process.argv.includes("--no-tunnel");

try { process.loadEnvFile(path.join(root, ".env")); } catch {}

// ---- preflight: explain what is missing instead of failing halfway
const missing = [];
if (!fs.existsSync(path.join(root, ".env"))) missing.push(".env is missing: run `npm run setup`");
const tsx = path.join(root, "server/node_modules/.bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
if (!fs.existsSync(tsx)) missing.push("server packages are not installed: run `npm run setup`");
// The same choice as server/src/config.ts: CONDUIT_WEB_DIR (relative to conduit/), else Randeep's UI, else web/.
const webDirs = process.env.CONDUIT_WEB_DIR
  ? [path.resolve(root, process.env.CONDUIT_WEB_DIR)]
  : [path.join(root, "..", "web-randeep", "dist"), path.join(root, "web", "dist")];
if (!webDirs.some((d) => fs.existsSync(path.join(d, "index.html"))))
  missing.push(process.env.CONDUIT_WEB_DIR ? `no build in ${webDirs[0]}: run \`npm run build\` in that UI's folder` : "the web app is not built: run `npm run build`");
if (missing.length) {
  console.error(`Cannot start yet:\n  - ${missing.join("\n  - ")}`);
  process.exit(1);
}
const port = process.env.PORT || "8080";
const kids = new Set();
let stopping = false;

function run(cmd, args, tag, { onLine, onExit, shell } = {}) {
  const p = spawn(cmd, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], shell });
  const out = (d) => String(d).split("\n").filter(Boolean).forEach((l) => { onLine?.(l); if (!onLine || process.env.VERBOSE) console.log(`[${tag}] ${l}`); });
  p.stdout.on("data", out);
  p.stderr.on("data", out);
  let reported = false;
  const finish = (code, err) => {
    if (reported) return;
    reported = true;
    kids.delete(p);
    if (!stopping) onExit?.(code, err);
  };
  p.on("error", (e) => finish(null, e));
  p.on("exit", (code) => finish(code, null));
  kids.add(p);
  return p;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const k of kids) k.kill("SIGTERM");
  setTimeout(() => process.exit(code), 2000).unref();
  if (!kids.size) process.exit(code);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

// ---- server
let serverUp = false;
run(tsx, ["server/src/index.ts"], "mc", {
  shell: process.platform === "win32",
  onLine: (l) => {
    console.log(`[mc] ${l}`);
    if (/Port \d+ is already in use/.test(l) && process.platform !== "win32")
      console.log(`[mc] See what holds it:  lsof -nP -iTCP:${port} -sTCP:LISTEN   then stop it (kill <PID>) and rerun.`);
    if (/Conduit MC on /.test(l)) serverUp = true;
  },
  onExit: (code, err) => {
    console.error(err ? `[mc] could not start: ${err.message}` : `[mc] server exited (${code}). Stopping everything.`);
    stop(1);
  },
});

// ---- keep the Mac awake while this process lives
if (process.platform === "darwin") run("caffeinate", ["-dims", "-w", String(process.pid)], "awake", { onLine: () => {} });

// ---- tunnel
async function verify(url) {
  // A new Quick Tunnel can take a few seconds before it answers.
  for (let i = 0; i < 30 && !stopping && current === url; i++) {
    try {
      const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) });
      if (r.ok && (await r.json().catch(() => null))?.ok) {
        console.log(`[tunnel] Verified: ${url}/api/health answers through the tunnel.`);
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!stopping && current === url)
    console.log(`[tunnel] WARNING: ${url} did not answer after 60 s. Check this Mac's network, or restart with Ctrl+C and \`npm run mc\`.`);
}

let current = null;
let restarts = 0;
function startTunnel() {
  let shown = false;
  run("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`], "tunnel", {
    onLine: (l) => {
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(l);
      if (m && !shown) {
        shown = true;
        current = m[0];
        console.log(`\n  Phone + workers address:  ${m[0]}\n  Workers:  node worker.js --mc ${m[0]}\n  (Quick Tunnel: the address changes every time this restarts.)\n`);
        if (restarts) console.log("  The address CHANGED. Send the new one to every teammate; each worker must be restarted with the new --mc.\n");
        void verify(m[0]);
      }
      if (/\bERR\b|error/i.test(l) && !/Cannot determine default/.test(l)) console.log(`[tunnel] ${l}`);
    },
    onExit: (code, err) => {
      current = null;
      if (err?.code === "ENOENT") {
        console.error("[tunnel] cloudflared is not installed. Install it with:  brew install cloudflared");
        console.error(`[tunnel] The server keeps running on http://localhost:${port} (same Wi-Fi only). Ctrl+C, install, and rerun \`npm run mc\`.`);
        return;
      }
      if (++restarts > 5) { console.error("[tunnel] cloudflared keeps exiting. The server keeps running locally; fix the network and rerun."); return; }
      console.error(`[tunnel] cloudflared exited (${err ? err.message : code}). Restarting it in 3 s; the address will change.`);
      setTimeout(() => { if (!stopping) startTunnel(); }, 3000).unref();
    },
  });
}

console.log(`Starting Conduit on :${port}.${process.platform === "darwin" ? " Mac kept awake while this runs." : ""} Ctrl+C stops everything.`);
if (!NO_TUNNEL) {
  // Start the tunnel once the server listens, so the first health check can pass.
  const t0 = Date.now();
  const wait = setInterval(() => {
    if (stopping) return clearInterval(wait);
    if (serverUp || Date.now() - t0 > 15000) { clearInterval(wait); startTunnel(); }
  }, 200);
}
