#!/usr/bin/env node
// Development: the server in watch mode plus Vite on http://localhost:5173 (which proxies /api, /ws, /worker
// to the server). Ctrl+C stops both. Uses PORT from .env, so the proxy always points at the right server.
//   npm run dev
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch {}
const port = process.env.PORT || "8080";
const WIN = process.platform === "win32";

for (const dir of ["server", "web"])
  if (!existsSync(path.join(root, dir, "node_modules"))) {
    console.error(`${dir}/node_modules is missing. Run "npm run setup" first.`);
    process.exit(1);
  }

let stopping = false;
const kids = [];
function run(tag, cwd, args, env = {}) {
  // npm is npm.cmd on Windows, which needs a shell. The arguments are fixed strings, never user input.
  const p = spawn(WIN ? "npm.cmd" : "npm", args, { cwd: path.join(root, cwd), env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], shell: WIN });
  const out = (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(`[${tag}] ${l}`));
  p.stdout.on("data", out);
  p.stderr.on("data", out);
  p.on("error", (e) => console.error(`[${tag}] could not start: ${e.message}`));
  p.on("exit", (code) => { if (!stopping) { console.error(`[${tag}] exited (${code}). Stopping.`); stop(); } });
  kids.push(p);
}

function stop() {
  if (stopping) return;
  stopping = true;
  for (const k of kids) {
    if (WIN && k.pid) spawn("taskkill", ["/pid", String(k.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => {});
    else k.kill("SIGTERM");
  }
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

run("server", "server", ["run", "dev"]);
run("web", "web", ["run", "dev", "--", "--port", "5173", "--strictPort"], { CONDUIT_DEV_API: process.env.CONDUIT_DEV_API || `http://localhost:${port}` });
console.log(`Dev: server on :${port} (restarts on change), web app on http://localhost:5173. Ctrl+C stops both.`);
