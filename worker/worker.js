#!/usr/bin/env node
// Conduit worker. Each sub runs one:  node worker.js --node sub3
// It dials out to the MC's Cloudflare URL (wss://…/worker), so no ports are opened on this machine.
// It reports CPU/RAM every 3s and runs one task at a time:
//   kind "agent": a headless Claude Code run inside the workspace folder (prompt sent on stdin)
//   kind "shell": only exact commands from shared/shell-allowlist.json
// Settings come from worker/.env or the environment (see .env.example).

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(path.join(here, '.env'));
} catch {
  /* no .env */
}

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const NODE_ID = arg('node') || process.env.CONDUIT_NODE;
const MC_URL = arg('mc') || process.env.CONDUIT_MC_URL;
const MC = MC_URL ? MC_URL.trim().replace(/^http/, 'ws').replace(/\/+$/, '') + '/worker' : null;
const TOKEN = process.env.CONDUIT_TOKEN;
const WORKSPACE = path.resolve((process.env.CONDUIT_WORKSPACE || path.join(os.homedir(), 'conduit-workspace')).replace(/^~(?=$|[\\/])/, os.homedir()));
const AGENT = (process.env.CONDUIT_AGENT || 'claude').toLowerCase(); // "claude" or "dry" (fake run, no agent)
const AGENT_FLAGS = (process.env.CONDUIT_AGENT_FLAGS || '--permission-mode acceptEdits').split(/\s+/).filter(Boolean);
const TIMEOUT_MS = (Number(process.env.CONDUIT_TASK_TIMEOUT_MIN) || 20) * 60_000;
const IS_WIN = process.platform === 'win32';

const ALLOWED = JSON.parse(readFileSync(path.join(here, '..', 'shared', 'shell-allowlist.json'), 'utf8')).commands;
const normalize = (s) => String(s).trim().replace(/\s+/g, ' ');

if (!['mc', 'sub1', 'sub2', 'sub3', 'sub4'].includes(NODE_ID)) fatal('Pass --node sub1|sub2|sub3|sub4 (or mc).');
if (!MC || !/^wss?:\/\//.test(MC)) fatal("Set CONDUIT_MC_URL in worker/.env to the MC's Cloudflare URL, e.g. https://conduit.example.com (ask the MC owner).");
if (MC.startsWith('ws://') && !/^ws:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(MC)) {
  console.warn('conduit-worker: warning: CONDUIT_MC_URL is plain http, so the token travels unencrypted. Use the https:// Cloudflare URL.');
}
if (!TOKEN) fatal('Set CONDUIT_TOKEN in worker/.env (ask the MC owner for it by private DM).');
mkdirSync(WORKSPACE, { recursive: true });

function fatal(msg) {
  console.error(`conduit-worker: ${msg}`);
  process.exit(1);
}

// ---- machine stats

let lastCpu = cpuTimes();
function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}
function stats() {
  const now = cpuTimes();
  const dT = now.total - lastCpu.total;
  const dI = now.idle - lastCpu.idle;
  lastCpu = now;
  const gb = (b) => Math.round((b / 1024 ** 3) * 10) / 10;
  return { cpu: dT > 0 ? Math.round(100 * (1 - dI / dT)) : 0, ramUsedGb: gb(os.totalmem() - os.freemem()), ramTotalGb: gb(os.totalmem()) };
}

// ---- connection

let ws = null;
let beat = null;
let retry = 0;
let current = null; // { taskId, child, timer, cancelled }

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect() {
  ws = new WebSocket(MC);
  ws.on('open', () => {
    retry = 0;
    const s = stats();
    send({ type: 'hello', nodeId: NODE_ID, token: TOKEN, specs: { cpuCores: os.cpus().length, ramTotalGb: s.ramTotalGb } });
    beat = setInterval(() => send({ type: 'heartbeat', ...stats() }), 3000);
  });
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.type === 'welcome') console.log(`Connected to ${MC} as ${NODE_ID}. Workspace: ${WORKSPACE}. Agent: ${AGENT}.`);
    else if (msg.type === 'run') run(msg.task);
    else if (msg.type === 'cancel') cancel(msg.taskId);
  });
  ws.on('close', (code, reason) => {
    clearInterval(beat);
    if (code >= 4000) fatal(`The MC refused this worker: ${reason || code}.`);
    const wait = Math.min(10_000, 1000 * 2 ** retry++);
    console.log(`Not connected to ${MC}. Retrying in ${wait / 1000}s.`);
    setTimeout(connect, wait);
  });
  ws.on('error', () => {
    /* close follows */
  });
}

// ---- running tasks

function log(taskId, line) {
  const clean = String(line).replace(/\s+$/, '');
  if (!clean) return;
  console.log(`  [${taskId.slice(0, 8)}] ${clean.slice(0, 200)}`);
  send({ type: 'log', taskId, line: clean.slice(0, 500) });
}

function finish(taskId, ok, text) {
  if (!current || current.taskId !== taskId) return;
  clearTimeout(current.timer);
  const cancelled = current.cancelled;
  current = null;
  if (cancelled) return;
  send(ok ? { type: 'done', taskId, result: text } : { type: 'failed', taskId, error: text });
  console.log(`${ok ? 'Done' : 'Failed'}: ${taskId.slice(0, 8)}`);
}

function run(task) {
  if (current) return send({ type: 'failed', taskId: task.id, error: `${NODE_ID} is already running a task.` });
  console.log(`Task ${task.id.slice(0, 8)} (${task.size}, ${task.kind}): ${task.text}`);
  if (task.kind === 'shell') return runShell(task);
  if (AGENT === 'dry') return runDry(task);
  return runAgent(task);
}

// Child processes run in their own group so cancel can stop the whole tree.
function start(cmd, args, input) {
  const child = spawn(cmd, args, { cwd: WORKSPACE, shell: IS_WIN, detached: !IS_WIN, windowsHide: true, env: process.env });
  if (input != null) child.stdin.end(input);
  else child.stdin.end();
  return child;
}

function killTree(child) {
  if (!child || child.exitCode != null) return;
  if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

function track(task, child) {
  current = { taskId: task.id, child, cancelled: false, timer: null };
  current.timer = setTimeout(() => {
    log(task.id, `Stopped after ${TIMEOUT_MS / 60_000} minutes.`);
    killTree(child);
  }, TIMEOUT_MS);
}

function lines(stream, onLine) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      onLine(buf.slice(0, i).replace(/\r$/, ''));
      buf = buf.slice(i + 1);
    }
  });
  stream.on('end', () => buf && onLine(buf));
}

function runShell(task) {
  const cmd = normalize(task.text);
  if (!ALLOWED.includes(cmd)) return send({ type: 'failed', taskId: task.id, error: `"${cmd}" is not on this worker's allowlist.` });
  // Safe to hand to the shell: it is one of the fixed allowlisted strings, never free text.
  const child = spawn(cmd, { cwd: WORKSPACE, shell: true, detached: !IS_WIN, windowsHide: true });
  child.stdin.end();
  track(task, child);
  const out = [];
  const onLine = (l) => {
    out.push(l);
    log(task.id, l);
  };
  lines(child.stdout, onLine);
  lines(child.stderr, onLine);
  child.on('error', (e) => finish(task.id, false, `Could not run "${cmd}": ${e.message}`));
  child.on('close', (code) => {
    const text = out.slice(-60).join('\n').slice(-4000) || '(no output)';
    finish(task.id, code === 0, code === 0 ? text : `"${cmd}" exited with code ${code}.\n${text}`);
  });
}

function runAgent(task) {
  // Fixed arguments only; the task text goes in on stdin, so it never touches the shell.
  const args = ['-p', '--output-format', 'stream-json', '--verbose', ...AGENT_FLAGS];
  const child = start('claude', args, task.text);
  track(task, child);
  let result = null;
  let isError = false;
  const tail = [];

  lines(child.stdout, (line) => {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return log(task.id, line);
    }
    if (ev.type === 'system' && ev.subtype === 'init') log(task.id, `Agent started${ev.model ? ` (${ev.model})` : ''}.`);
    else if (ev.type === 'assistant') {
      for (const block of ev.message?.content ?? []) {
        if (block.type === 'text') block.text.split('\n').filter((l) => l.trim()).slice(0, 4).forEach((l) => log(task.id, l));
        else if (block.type === 'tool_use') log(task.id, `→ ${block.name} ${describe(block.input)}`.trim());
      }
    } else if (ev.type === 'result') {
      result = ev.result ?? '';
      isError = !!ev.is_error;
    }
  });
  lines(child.stderr, (l) => {
    tail.push(l);
    if (tail.length > 20) tail.shift();
  });
  child.on('error', (e) => finish(task.id, false, `Could not start the agent (is \`claude\` installed and logged in?): ${e.message}`));
  child.on('close', (code) => {
    if (result != null && !isError) return finish(task.id, true, result || '(The agent finished without a message.)');
    finish(task.id, false, result || tail.join('\n') || `The agent exited with code ${code}.`);
  });
}

function describe(input) {
  if (!input || typeof input !== 'object') return '';
  const v = input.file_path || input.path || input.command || input.pattern || input.url || input.description || '';
  return String(v).replace(WORKSPACE, '.').slice(0, 120);
}

function runDry(task) {
  const steps = ['Dry run: no agent is started (CONDUIT_AGENT=dry).', 'Reading the workspace', 'Working', 'Wrapping up'];
  const timers = steps.map((s, i) => setTimeout(() => log(task.id, s), i * 1200));
  const child = { exitCode: null, pid: 0 };
  track(task, child);
  current.dryTimers = timers;
  timers.push(setTimeout(() => finish(task.id, true, `Dry run finished "${task.text}" on ${os.hostname()}.`), steps.length * 1200));
}

function cancel(taskId) {
  if (!current || current.taskId !== taskId) return;
  current.cancelled = true;
  for (const t of current.dryTimers ?? []) clearTimeout(t);
  if (current.dryTimers) return finish(taskId, false, 'cancelled');
  killTree(current.child);
}

process.on('SIGINT', () => {
  if (current) killTree(current.child);
  process.exit(0);
});

console.log(`conduit-worker ${NODE_ID} → ${MC}`);
connect();
