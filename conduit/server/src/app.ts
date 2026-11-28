import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import express, { type NextFunction, type Request, type Response } from "express";
import { WebSocket, WebSocketServer } from "ws";
import { FLEET, NODE_IDS } from "../../shared/fleet.js";
import { LIMITS } from "../../shared/limits.js";
import {
  WORKER_CLOSE,
  type CommandResult,
  type CreateTaskRequest,
  type FileDelivery,
  type FileRef,
  type McToWorker,
  type Node,
  type NodeId,
  type ServerEvent,
  type Task,
  type WorkerFile,
} from "../../shared/types.js";
import {
  ambiguousName,
  classify,
  matchFiles,
  namedNode,
  parseFileSend,
  plainSummary,
  shellCommandFor,
  summarize,
  type LlmOptions,
} from "./classify.js";
import type { Config } from "./config.js";
import { blockedReason, looksLikePrivateKey, sanitizeName } from "./files.js";
import { createRouter } from "./router.js";

class HttpError extends Error {
  constructor(public status: number, message: string, public retryAfter?: number) {
    super(message);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = (s: string) => createHash("sha256").update(s).digest();
/** Constant-time comparison. Hashing first hides the length too. */
export const safeEqual = (a: unknown, b: string) => typeof a === "string" && a.length > 0 && timingSafeEqual(digest(a), digest(b));
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 16) + "\n… (truncated)" : s);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const bearer = (req: IncomingMessage) => /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ""))?.[1];

function createLimiter(max: number, windowMs: number) {
  const seen = new Map<string, { count: number; resetAt: number }>();
  const entry = (key: string) => {
    const t = Date.now();
    let e = seen.get(key);
    if (!e || e.resetAt <= t) {
      if (seen.size > 5000) for (const [k, v] of seen) if (v.resetAt <= t) seen.delete(k);
      e = { count: 0, resetAt: t + windowMs };
      seen.set(key, e);
    }
    return e;
  };
  return {
    /** Counts one event. False once the caller is over the limit. */
    take: (key: string) => ++entry(key).count <= max,
    blocked: (key: string) => entry(key).count >= max,
    retryAfter: (key: string) => Math.max(1, Math.ceil((entry(key).resetAt - Date.now()) / 1000)),
  };
}

/**
 * Who is calling, for rate limits. Requests through the Cloudflare tunnel all arrive from the local
 * cloudflared process, so for loopback peers the caller is the address Cloudflare reports.
 */
export function clientId(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? "unknown";
  const loopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  const cf = req.headers["cf-connecting-ip"];
  return loopback && typeof cf === "string" && cf.length < 64 ? `cf:${cf}` : `ip:${peer}`;
}

export function createConduit(cfg: Config) {
  const llm: LlmOptions = { apiKey: cfg.anthropicApiKey, baseUrl: cfg.anthropicBaseUrl, model: cfg.classifierModel };
  const log = (...a: unknown[]) => void (cfg.quiet || console.log(...a));
  const now = () => new Date().toISOString();

  const nodes: Node[] = FLEET.map((m) => ({
    id: m.id, name: m.name, role: m.role, rank: m.rank, handles: [...m.handles],
    status: "offline", cpu: 0, ramUsedGb: 0, ramTotalGb: m.ramTotalGb,
    currentTaskId: null, lastSeen: new Date(0).toISOString(),
  }));
  const getNode = (id: unknown) => nodes.find((n) => n.id === id);
  const isNodeId = (id: unknown): id is NodeId => NODE_IDS.includes(id as NodeId);
  const router = createRouter(nodes);

  const tasks: Task[] = []; // oldest first; this is also the queue order
  const pins = new Map<string, NodeId>();
  const notes = new Map<string, string>();
  const workers = new Map<NodeId, WebSocket>();
  const clients = new Set<WebSocket>();
  const files = new Map<string, { ref: FileRef; path: string }>();
  const deliveries: FileDelivery[] = []; // newest first
  const pending = new Map<string, { d: FileDelivery; sha256: string; resolve: (d: FileDelivery) => void; timer: NodeJS.Timeout }>();
  const tickets = new Map<string, number>();
  const authFails = createLimiter(10, 5 * 60_000);
  const taskRate = createLimiter(30, 60_000);
  const deadlines = new Map<string, NodeJS.Timeout>();
  const taskTimeoutMs = cfg.taskTimeoutMs ?? LIMITS.taskTimeoutMs + 60_000;
  const silentMs = cfg.workerSilentMs ?? LIMITS.workerSilentMs;
  let storageUsed = 0;
  let storageInFlight = 0; // bytes of uploads still streaming, so parallel uploads can't overshoot the cap

  // The file index lives in memory, so storage left by an earlier run is unreachable. Remove only our own names.
  mkdirSync(cfg.dataDir, { recursive: true });
  for (const f of readdirSync(cfg.dataDir)) if (UUID.test(f)) rmSync(path.join(cfg.dataDir, f), { force: true });

  function emit<T extends ServerEvent["type"]>(type: T, data: Extract<ServerEvent, { type: T }>["data"]) {
    const msg = JSON.stringify({ type, data });
    for (const c of clients) if (c.readyState === WebSocket.OPEN) c.send(msg);
  }

  const sendTo = (id: NodeId, m: McToWorker) => {
    const ws = workers.get(id);
    if (ws?.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(m));
    return true;
  };
  const workerFile = (f: FileRef): WorkerFile => ({ id: f.id, name: f.name, sizeBytes: f.sizeBytes, sha256: f.sha256 });

  // ---------------------------------------------------------------- tasks

  function addLog(task: Task, line: string) {
    const clean = clip(line.replace(/[\u0000-\u0008\u000b-\u001f]/g, ""), LIMITS.logLineChars);
    if (!clean.trim()) return;
    task.logs.push(clean);
    if (task.logs.length > LIMITS.logLinesPerTask) task.logs.shift();
    emit("task.log", { taskId: task.id, line: clean });
  }

  /** Start every queued task that has a free machine, oldest first. A blocked task never blocks the rest. */
  function dispatch() {
    for (const task of tasks) {
      if (task.status !== "queued") continue;
      const choice = router.pick(task.size, pins.get(task.id) ?? null);
      if (!choice) continue;
      const node = getNode(choice.nodeId)!;
      const inputFiles = task.inputFileIds.flatMap((id) => (files.has(id) ? [workerFile(files.get(id)!.ref)] : []));
      const sent = sendTo(node.id, {
        type: "run",
        task: { id: task.id, text: task.text, kind: task.kind, command: task.kind === "shell" ? shellCommandFor(task.text) : null, inputFiles },
      });
      if (!sent) continue;
      Object.assign(task, { status: "running", nodeId: node.id, reason: choice.reason + (notes.get(task.id) ?? ""), startedAt: now() });
      Object.assign(node, { status: "busy", currentTaskId: task.id });
      deadlines.set(task.id, setTimeout(() => timedOut(task), taskTimeoutMs));
      emit("task.updated", task);
      emit("node.updated", node);
    }
  }

  function release(nodeId: NodeId, taskId: string) {
    const node = getNode(nodeId)!;
    if (node.currentTaskId !== taskId) return;
    node.currentTaskId = null;
    if (node.status === "busy") node.status = "online";
    emit("node.updated", node);
  }

  /**
   * The only way a running task ends. Safe to call twice: the second call does nothing.
   * keepBusy: the laptop may still be running it, so the machine stays busy until its worker confirms.
   */
  async function finish(task: Task, ok: boolean, output: string, keepBusy = false) {
    if (task.status !== "running") return;
    clearTimeout(deadlines.get(task.id));
    deadlines.delete(task.id);
    task.status = ok ? "done" : "failed";
    task.result = clip(output, LIMITS.resultChars);
    task.finishedAt = now();
    const nodeId = task.nodeId!;
    const who = getNode(nodeId)!.name;
    if (!keepBusy) release(nodeId, task.id);
    emit("task.updated", task);
    dispatch();
    const fileNames = task.outputFiles.map((f) => f.name);
    try {
      task.spokenSummary = await summarize(llm, who, task.text, task.result, ok, fileNames);
    } catch {
      task.spokenSummary = plainSummary(who, task.result, ok, fileNames);
    }
    if (tasks.includes(task)) emit(ok ? "task.done" : "task.failed", task); // once, with the summary ready
  }

  /** MC-side backstop. The worker has its own, shorter timeout, so this fires only if the worker hangs. */
  function timedOut(task: Task) {
    deadlines.delete(task.id);
    if (task.status !== "running") return;
    const who = getNode(task.nodeId!)!.name;
    sendTo(task.nodeId!, { type: "cancel", taskId: task.id });
    const mins = Math.max(1, Math.round(taskTimeoutMs / 60_000));
    void finish(task, false, `${who} did not finish within ${mins} minute(s). The MC stopped waiting and asked the laptop to stop it.`, true);
  }

  function parseTask(b: any): CreateTaskRequest {
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "Send a JSON object");
    const text = typeof b.text === "string" ? b.text.trim() : "";
    if (!text) throw new HttpError(400, "text is required");
    if (text.length > LIMITS.taskTextChars) throw new HttpError(400, `text is too long (max ${LIMITS.taskTextChars} characters)`);
    if (b.source !== "voice" && b.source !== "text") throw new HttpError(400, 'source must be "voice" or "text"');
    if (b.size != null && !["BT", "MT", "ST"].includes(b.size)) throw new HttpError(400, "size must be BT, MT or ST");
    if (b.kind != null && !["agent", "shell"].includes(b.kind)) throw new HttpError(400, "kind must be agent or shell");
    if (b.nodeId != null && !isNodeId(b.nodeId)) throw new HttpError(400, "nodeId must be mc, sub1, sub2, sub3 or sub4");
    if (b.kind === "shell" && !shellCommandFor(text))
      throw new HttpError(400, "Shell tasks are limited to: disk usage, git log, git status, npm test");
    const ids = b.inputFileIds ?? [];
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string")) throw new HttpError(400, "inputFileIds must be a list of file ids");
    if (ids.length > LIMITS.filesPerTask) throw new HttpError(400, `At most ${LIMITS.filesPerTask} files per task`);
    const missing = ids.find((x: string) => !files.has(x));
    if (missing) throw new HttpError(400, `Unknown file id: ${String(missing).slice(0, 40)}`);
    return { text, source: b.source, size: b.size ?? undefined, kind: b.kind ?? undefined, nodeId: b.nodeId ?? undefined, inputFileIds: [...new Set<string>(ids)] };
  }

  async function createTask(input: CreateTaskRequest): Promise<Task> {
    if (tasks.filter((t) => t.status === "queued").length >= LIMITS.tasksQueuedMax)
      throw new HttpError(429, `${LIMITS.tasksQueuedMax} tasks are already waiting. Cancel some or wait.`, 30);
    const guess = await classify(llm, input.text);
    const pinned = input.nodeId ?? namedNode(input.text);
    const task: Task = {
      id: randomUUID(), text: input.text, source: input.source,
      kind: input.kind ?? guess.kind, size: input.size ?? guess.size, sizeSource: input.size ? "user" : guess.sizeSource,
      status: "queued", nodeId: null, reason: "", logs: [], result: null, spokenSummary: null,
      inputFileIds: input.inputFileIds ?? [], outputFiles: [],
      createdAt: now(), startedAt: null, finishedAt: null,
    };
    if (pinned) pins.set(task.id, pinned);
    else if (ambiguousName(input.text)) notes.set(task.id, '. "Aarav" could be Aarav B or Aarav D, so it was routed by size');
    const waiting = router.queuedInfo(task.size, pinned);
    task.nodeId = waiting.nodeId;
    task.reason = waiting.reason + (notes.get(task.id) ?? "");
    tasks.push(task);
    while (tasks.length > LIMITS.tasksKept) {
      const i = tasks.findIndex((t) => t.status !== "queued" && t.status !== "running" && !nodes.some((n) => n.currentTaskId === t.id));
      if (i < 0) break;
      const [gone] = tasks.splice(i, 1);
      pins.delete(gone.id);
      notes.delete(gone.id);
    }
    emit("task.created", task);
    dispatch();
    return task;
  }

  function cancelTask(task: Task): Task {
    if (task.status === "queued") {
      pins.delete(task.id);
      notes.delete(task.id);
      Object.assign(task, { status: "cancelled", finishedAt: now(), result: "Cancelled before it started." });
      emit("task.updated", task);
    } else if (task.status === "running") {
      clearTimeout(deadlines.get(task.id));
      deadlines.delete(task.id);
      Object.assign(task, { status: "cancelled", finishedAt: now(), result: "Cancelled." });
      emit("task.updated", task);
      // The machine stays busy until its worker confirms the whole process tree has stopped.
      sendTo(task.nodeId!, { type: "cancel", taskId: task.id });
    }
    return task;
  }

  // ---------------------------------------------------------------- files

  function fileNameOf(req: Request): string {
    const header = req.headers["x-file-name"];
    const raw = typeof header === "string" ? header : typeof req.query.name === "string" ? req.query.name : "";
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }

  /** Streams one upload to disk under a server-generated name, with the size, storage and name checks. */
  function receiveFile(req: Request, rawName: string, meta: { fromNodeId: NodeId | null; taskId: string | null }): Promise<FileRef> {
    return new Promise((resolve, reject) => {
      if (!rawName.trim()) return reject(new HttpError(400, "Send the file name in the x-file-name header"));
      const blocked = blockedReason(rawName) ?? blockedReason(sanitizeName(rawName));
      if (blocked) return reject(new HttpError(400, blocked));
      const declared = Number(req.headers["content-length"]) || 0;
      if (declared > LIMITS.fileBytes) return reject(new HttpError(413, "File is larger than 25 MB"));
      if (storageUsed + storageInFlight + declared > cfg.maxStorageBytes) return reject(new HttpError(507, "Conduit storage is full. Reset the demo state or delete files."));

      const id = randomUUID();
      const target = path.join(cfg.dataDir, id);
      const out = createWriteStream(target, { flags: "wx", mode: 0o600 });
      const hash = createHash("sha256");
      let size = 0;
      let head = Buffer.alloc(0);
      let settled = false;
      const fail = (e: Error) => {
        if (settled) return;
        settled = true;
        storageInFlight -= size;
        req.unpipe(out);
        out.destroy();
        rmSync(target, { force: true });
        reject(e);
      };
      req.on("data", (chunk: Buffer) => {
        if (settled) return;
        size += chunk.length;
        storageInFlight += chunk.length;
        if (size > LIMITS.fileBytes) return fail(new HttpError(413, "File is larger than 25 MB"));
        if (storageUsed + storageInFlight > cfg.maxStorageBytes) return fail(new HttpError(507, "Conduit storage is full."));
        if (head.length < 4096) head = Buffer.concat([head, chunk]).subarray(0, 4096);
        hash.update(chunk);
      });
      req.on("aborted", () => fail(new HttpError(400, "Upload was interrupted")));
      req.on("error", () => fail(new HttpError(400, "Upload failed")));
      out.on("error", () => fail(new HttpError(500, "Could not store the file")));
      out.on("finish", () => {
        if (settled) return;
        if (size === 0) return fail(new HttpError(400, "The file is empty"));
        if (looksLikePrivateKey(head)) return fail(new HttpError(400, "This file contains a private key, so Conduit refuses it"));
        settled = true;
        storageInFlight -= size;
        const ref: FileRef = {
          id, name: sanitizeName(rawName), sizeBytes: size, sha256: hash.digest("hex"),
          fromNodeId: meta.fromNodeId, taskId: meta.taskId, createdAt: now(),
        };
        files.set(id, { ref, path: target });
        storageUsed += size;
        emit("file.created", ref);
        resolve(ref);
      });
      req.pipe(out);
    });
  }

  function sendFile(res: Response, f: { ref: FileRef; path: string }) {
    const ascii = f.ref.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    // Always an attachment with an opaque type, so uploaded HTML or SVG never runs on Conduit's origin.
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.ref.name)}`);
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
    res.setHeader("Content-Length", String(f.ref.sizeBytes));
    res.setHeader("Cache-Control", "no-store");
    createReadStream(f.path).on("error", () => res.destroy()).pipe(res);
  }

  function settle(id: string, ok: boolean, savedAs?: string, error?: string) {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    Object.assign(p.d, { status: ok ? "delivered" : "failed", savedAs: ok ? (savedAs ?? null) : null, error: ok ? null : (error ?? "Delivery failed"), finishedAt: now() });
    emit("file.delivery", p.d);
    p.resolve(p.d);
  }

  /** Asks a worker to fetch a file. Resolves only when the worker has answered (or the wait ran out). */
  function deliver(ref: FileRef, nodeId: NodeId): Promise<FileDelivery> {
    const name = getNode(nodeId)!.name;
    if (workers.get(nodeId)?.readyState !== WebSocket.OPEN) throw new HttpError(409, `${name} is offline. Start its worker and try again.`);
    const d: FileDelivery = {
      id: randomUUID(), fileId: ref.id, fileName: ref.name, toNodeId: nodeId,
      status: "pending", savedAs: null, error: null, createdAt: now(), finishedAt: null,
    };
    deliveries.unshift(d);
    deliveries.length = Math.min(deliveries.length, 200);
    emit("file.delivery", d);
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(d.id, false, undefined, `${name} did not confirm in time`), LIMITS.deliveryTimeoutMs);
      pending.set(d.id, { d, sha256: ref.sha256, resolve, timer });
      sendTo(nodeId, { type: "file.deliver", deliveryId: d.id, file: workerFile(ref) });
    });
  }

  // ---------------------------------------------------------------- HTTP

  const app = express();
  app.disable("x-powered-by");
  const json = express.json({ limit: LIMITS.jsonBodyBytes });

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    // Same origin by default. Other origins only when listed in CONDUIT_ALLOWED_ORIGINS.
    const origin = req.headers.origin;
    if (typeof origin === "string" && cfg.allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "content-type, x-conduit-key, x-file-name, authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") return void res.status(204).end();
    }
    next();
  });

  app.get("/api/health", (_req, res) => void res.json({ ok: true }));

  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    const who = clientId(req);
    // A correct key always passes, so one teammate's typos can't lock out everyone behind the same venue IP.
    if (safeEqual(req.headers["x-conduit-key"] ?? bearer(req), cfg.apiKey)) return next();
    if (authFails.blocked(who)) return next(new HttpError(429, "Too many failed attempts. Try again later.", authFails.retryAfter(who)));
    authFails.take(who);
    next(new HttpError(401, "Missing or wrong API key"));
  });

  app.get("/api/nodes", (_req, res) => void res.json(nodes));
  app.get("/api/tasks", (_req, res) => void res.json([...tasks].reverse()));
  app.get("/api/tasks/:id", (req, res) => {
    const task = tasks.find((t) => t.id === req.params.id);
    if (!task) throw new HttpError(404, "Task not found");
    res.json(task);
  });

  const limitTasks = (req: Request) => {
    const who = clientId(req);
    if (!taskRate.take(who)) throw new HttpError(429, "Too many tasks in a short time. Wait a moment.", taskRate.retryAfter(who));
  };

  app.post("/api/tasks", json, async (req, res) => {
    limitTasks(req);
    res.json(await createTask(parseTask(req.body)));
  });

  app.post("/api/tasks/:id/cancel", (req, res) => {
    const task = tasks.find((t) => t.id === req.params.id);
    if (!task) throw new HttpError(404, "Task not found");
    res.json(cancelTask(task));
  });

  app.post("/api/commands", json, async (req, res) => {
    limitTasks(req);
    const input = parseTask(req.body);
    const send = parseFileSend(input.text);
    let result: CommandResult;
    if (send) {
      const found = matchFiles(send.query, [...files.values()].map((f) => f.ref));
      const to = getNode(send.to)!.name;
      if (found.length === 0) result = { kind: "error", message: `I could not find a file matching "${send.query}".` };
      else if (found.length > 1)
        result = { kind: "clarify", question: `Which file should go to ${to}? ${found.length} files match.`, toNodeId: send.to, options: found.slice(0, 8) };
      else {
        try {
          const delivery = await deliver(found[0], send.to);
          result = {
            kind: "file.send", file: found[0], delivery,
            message: delivery.status === "delivered" ? `Sent ${found[0].name} to ${to}.` : `Could not send ${found[0].name} to ${to}: ${delivery.error}`,
          };
        } catch (e) {
          if (!(e instanceof HttpError)) throw e;
          result = { kind: "error", message: e.message };
        }
      }
    } else result = { kind: "task", task: await createTask(input) };
    res.json(result);
  });

  app.get("/api/files", (req, res) => {
    const all = [...files.values()].map((f) => f.ref).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 200) : "";
    res.json(q ? matchFiles(q, all) : all);
  });
  app.post("/api/files", async (req, res) => void res.json(await receiveFile(req, fileNameOf(req), { fromNodeId: null, taskId: null })));
  app.get("/api/files/:id", (req, res) => {
    const f = files.get(String(req.params.id));
    if (!f) throw new HttpError(404, "File not found");
    sendFile(res, f);
  });
  app.post("/api/files/:id/send", json, async (req, res) => {
    const f = files.get(String(req.params.id));
    if (!f) throw new HttpError(404, "File not found");
    if (!isNodeId(req.body?.nodeId)) throw new HttpError(400, "nodeId must be mc, sub1, sub2, sub3 or sub4");
    res.json(await deliver(f.ref, req.body.nodeId));
  });
  app.get("/api/deliveries", (_req, res) => void res.json(deliveries));

  app.post("/api/ws-ticket", (_req, res) => {
    const t = Date.now();
    for (const [k, exp] of tickets) if (exp <= t) tickets.delete(k);
    if (tickets.size > 2000) throw new HttpError(429, "Too many open tickets", 30);
    const ticket = randomBytes(24).toString("base64url");
    tickets.set(ticket, t + LIMITS.wsTicketTtlMs);
    res.json({ ticket, expiresInMs: LIMITS.wsTicketTtlMs });
  });

  app.post("/api/demo/reset", json, (req, res) => {
    const running = tasks.filter((t) => t.status === "running");
    if (running.length && req.body?.force !== true)
      throw new HttpError(409, `${running.length} task(s) are still running. Cancel them first, or send {"force": true}.`);
    for (const t of running) cancelTask(t);
    tasks.length = 0;
    pins.clear();
    notes.clear();
    for (const id of [...pending.keys()]) settle(id, false, undefined, "Demo state was reset");
    deliveries.length = 0;
    for (const f of files.values()) rmSync(f.path, { force: true });
    files.clear();
    storageUsed = 0;
    router.reset();
    emit("state.reset", {});
    for (const n of nodes) emit("node.updated", n);
    res.json({ ok: true });
  });

  // ---- worker file transfer: authenticated per laptop, and only for files that laptop is entitled to

  function workerOf(req: Request): NodeId {
    const who = "w:" + clientId(req);
    const id = req.headers["x-conduit-node"];
    if (isNodeId(id) && safeEqual(bearer(req), cfg.workerTokens[id])) return id;
    if (authFails.blocked(who)) throw new HttpError(429, "Too many failed attempts", authFails.retryAfter(who));
    authFails.take(who);
    throw new HttpError(401, "Unknown worker or wrong token");
  }

  app.get("/worker/files/:id", (req, res) => {
    const nodeId = workerOf(req);
    const fileId = String(req.params.id);
    const current = tasks.find((t) => t.id === getNode(nodeId)!.currentTaskId && t.status === "running");
    const assigned = current?.inputFileIds.includes(fileId) || [...pending.values()].some((p) => p.d.toNodeId === nodeId && p.d.fileId === fileId);
    const f = files.get(fileId);
    if (!assigned || !f) throw new HttpError(403, "That file is not assigned to this worker");
    sendFile(res, f);
  });

  app.post("/worker/tasks/:taskId/files", async (req, res) => {
    const nodeId = workerOf(req);
    const task = tasks.find((t) => t.id === req.params.taskId);
    if (!task || task.nodeId !== nodeId || task.status !== "running" || getNode(nodeId)!.currentTaskId !== task.id)
      throw new HttpError(403, "A worker may upload only for its own running task");
    if (task.outputFiles.length >= LIMITS.filesPerTask) throw new HttpError(400, `At most ${LIMITS.filesPerTask} output files per task`);
    const ref = await receiveFile(req, fileNameOf(req), { fromNodeId: nodeId, taskId: task.id });
    task.outputFiles.push(ref);
    emit("task.updated", task);
    res.json(ref);
  });

  app.use(["/api", "/worker"], (_req, _res, next) => next(new HttpError(404, "Not found")));

  // ---- the web app, from the same origin

  const indexHtml = path.join(cfg.webDir, "index.html");
  const csp = (host: string) =>
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
    `connect-src 'self' ws://${host} wss://${host}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`;
  if (existsSync(indexHtml)) {
    app.use((req, res, next) => {
      const host = /^[a-z0-9.:\[\]-]{1,255}$/i.test(req.headers.host ?? "") ? req.headers.host! : "localhost";
      res.setHeader("Content-Security-Policy", csp(host));
      next();
    });
    app.use(express.static(cfg.webDir, {
      setHeaders: (res, p) => {
        if (!/[\\/]assets[\\/]/.test(p)) res.setHeader("Cache-Control", "no-cache");
      },
    }));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path === "/ws") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  } else {
    app.get("/", (_req, res) => void res.type("text/plain").send("Conduit MC is running. The web app is not built yet: run `npm run build`.\n"));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return void res.destroy();
    const known = err instanceof HttpError;
    const status: number = known ? err.status : err?.status >= 400 && err?.status < 500 ? err.status : 500;
    if (known && err.retryAfter) res.setHeader("Retry-After", String(err.retryAfter));
    if (status === 413 || status === 507) res.setHeader("Connection", "close");
    if (status === 500) console.error("Unexpected error:", err?.message ?? err);
    const message = known ? err.message : status === 413 ? "Request body is too large" : status === 500 ? "Internal error" : "Bad request";
    res.status(status).json({ error: message });
  });

  // ---------------------------------------------------------------- sockets

  const server = createServer(app);
  const uiWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const workerWss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.workerMessageBytes });

  const refuse = (socket: Duplex, code: number, text: string) => {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };
  const originOk = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    if (!origin) return true; // not a browser; it still needs a ticket or a worker token
    try {
      return new URL(origin).host === req.headers.host || cfg.allowedOrigins.includes(origin);
    } catch {
      return false;
    }
  };

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    let pathname = "";
    let ticket: string | null = null;
    try {
      const url = new URL(req.url ?? "/", "http://conduit");
      pathname = url.pathname;
      ticket = url.searchParams.get("ticket");
    } catch {
      return refuse(socket, 400, "Bad Request");
    }
    if (pathname === "/ws") {
      if (!originOk(req)) return refuse(socket, 403, "Forbidden");
      const expires = ticket ? tickets.get(ticket) : undefined;
      if (ticket) tickets.delete(ticket); // single use, whether or not it was still valid
      if (!expires || expires < Date.now()) return refuse(socket, 401, "Unauthorized");
      uiWss.handleUpgrade(req, socket, head, (ws) => {
        clients.add(ws);
        ws.on("close", () => clients.delete(ws));
        ws.on("error", () => {});
        ws.on("message", () => {}); // one-way: anything a client sends is ignored
      });
    } else if (pathname === "/worker") {
      workerWss.handleUpgrade(req, socket, head, (ws) => onWorker(ws, req));
    } else refuse(socket, 404, "Not Found");
  });

  function onWorker(ws: WebSocket, req: IncomingMessage) {
    let id: NodeId | null = null;
    const who = "w:" + clientId(req);
    const helloTimer = setTimeout(() => void (id || ws.close(WORKER_CLOSE.rejected, "no hello")), 5000);
    ws.on("error", () => {});

    const handle = (raw: unknown) => {
      let m: any;
      try {
        m = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!m || typeof m !== "object" || typeof m.type !== "string") return;

      if (!id) {
        const node = m.type === "hello" ? getNode(m.nodeId) : undefined;
        if (!node || !safeEqual(m.token, cfg.workerTokens[node.id])) {
          if (authFails.blocked(who)) return ws.close(WORKER_CLOSE.rejected, "rate limited");
          authFails.take(who);
          return ws.close(WORKER_CLOSE.rejected, "rejected");
        }
        if (workers.has(node.id)) return ws.close(WORKER_CLOSE.alreadyConnected, "node already connected");
        id = node.id;
        clearTimeout(helloTimer);
        workers.set(id, ws);
        const ram = Number(m.specs?.ramTotalGb);
        Object.assign(node, {
          status: "online", currentTaskId: null, cpu: 0, ramUsedGb: 0, lastSeen: now(),
          ramTotalGb: ram > 0 && ram < 4096 ? Math.round(ram * 10) / 10 : node.ramTotalGb,
        });
        sendTo(id, { type: "welcome", nodeId: id, name: node.name });
        log(`${node.name} connected${m.fake === true ? " (fake worker)" : ""}`);
        emit("node.updated", node);
        return dispatch();
      }

      const node = getNode(id)!;
      node.lastSeen = now();
      if (m.type === "heartbeat") {
        node.cpu = clamp(Math.round(Number(m.cpu) || 0), 0, 100);
        node.ramUsedGb = clamp(Math.round((Number(m.ramUsedGb) || 0) * 10) / 10, 0, 4096);
        return emit("node.updated", node);
      }
      if (m.type === "file.received") {
        const p = pending.get(String(m.deliveryId));
        if (!p || p.d.toNodeId !== id) return;
        // Delivered only when the worker says so AND the hash of what it saved matches ours.
        const ok = m.ok === true && m.sha256 === p.sha256;
        const error = m.ok === true ? "The saved file's hash did not match" : clip(String(m.error ?? "The laptop refused the file"), 300);
        return settle(p.d.id, ok, typeof m.savedAs === "string" ? sanitizeName(m.savedAs) : undefined, error);
      }
      // A task that ended on the MC side (cancelled, timed out, or cleared by a reset) keeps its machine
      // busy until the worker confirms the process tree is gone. This is that confirmation.
      if ((m.type === "done" || m.type === "failed") && typeof m.taskId === "string" && node.currentTaskId === m.taskId) {
        const t = tasks.find((x) => x.id === m.taskId);
        if (!t || t.status !== "running") {
          release(id, m.taskId);
          return dispatch();
        }
      }
      // A worker may only report on a task assigned to it.
      const task = tasks.find((t) => t.id === m.taskId && t.nodeId === id);
      if (!task || task.status !== "running" || node.currentTaskId !== task.id) return;
      if (m.type === "log") addLog(task, String(m.line ?? ""));
      else if (m.type === "done") void finish(task, true, String(m.result ?? ""));
      else if (m.type === "failed") void finish(task, false, String(m.error ?? "Unknown error"));
    };

    ws.on("message", (raw) => {
      try {
        handle(raw);
      } catch (e) {
        log("Ignored a bad worker message:", (e as Error).message);
      }
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      if (!id || workers.get(id) !== ws) return;
      workers.delete(id);
      const node = getNode(id)!;
      const current = tasks.find((t) => t.id === node.currentTaskId);
      Object.assign(node, { status: "offline", cpu: 0, ramUsedGb: 0, currentTaskId: null });
      log(`${node.name} disconnected`);
      emit("node.updated", node);
      for (const [did, p] of pending) if (p.d.toNodeId === id) settle(did, false, undefined, `${node.name} disconnected before confirming`);
      // Interrupted work fails. It is never rerun silently.
      if (current?.status === "running") void finish(current, false, `${node.name} disconnected during the task. It was not rerun.`);
      dispatch();
    });
  }

  // Workers that go silent (sleeping laptop, lost Wi-Fi) are dropped. Pings keep idle browser sockets open through the tunnel.
  const sweep = setInterval(() => {
    for (const [id, ws] of workers)
      if (Date.now() - Date.parse(getNode(id)!.lastSeen) > silentMs) {
        ws.close(WORKER_CLOSE.silent, "no heartbeat");
        setTimeout(() => ws.terminate(), 1000).unref();
      }
  }, Math.min(3000, Math.max(50, silentMs / 4)));
  const pinger = setInterval(() => {
    for (const c of clients) if (c.readyState === WebSocket.OPEN) c.ping();
  }, 25_000);
  sweep.unref();
  pinger.unref();

  function close() {
    clearInterval(sweep);
    clearInterval(pinger);
    for (const p of pending.values()) clearTimeout(p.timer);
    for (const t of deadlines.values()) clearTimeout(t);
    for (const ws of [...workers.values(), ...clients]) ws.terminate();
    return new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  return { app, server, close, nodes, tasks };
}
