#!/usr/bin/env node
// Local development: the MC server (tsx watch) and the web app (vite on 5173, proxying to 8080).
// Output is prefixed per process. Ctrl+C stops both.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const win = process.platform === "win32";
const tsx = path.join(root, "server", "node_modules", ".bin", win ? "tsx.cmd" : "tsx");

const procs = [
  { name: "server", color: 36, cmd: tsx, args: ["watch", path.join("server", "src", "index.ts")] },
  { name: "web   ", color: 35, cmd: win ? "npm.cmd" : "npm", args: ["run", "dev", "--prefix", "web"] },
];

let stopping = false;
const children = procs.map(({ name, color, cmd, args }) => {
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  const child = spawn(cmd, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], shell: win });
  for (const stream of [child.stdout, child.stderr]) {
    let buf = "";
    stream.on("data", (chunk) => {
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) (stream === child.stderr ? process.stderr : process.stdout).write(tag + line + "\n");
    });
  }
  child.on("error", (e) => console.error(tag + `could not start: ${e.message}`));
  child.on("exit", (code, signal) => {
    console.log(tag + `exited (${signal ?? code})`);
    if (!stopping) stop(code ?? 1);
  });
  return child;
});

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => {
    for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
    process.exit(code);
  }, 2000).unref();
  Promise.all(children.map((c) => (c.exitCode !== null ? null : new Promise((r) => c.on("exit", r))))).then(() => process.exit(code));
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
