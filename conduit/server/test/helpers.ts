// Test harness: a real Conduit server on a random port with throwaway secrets, plus scripted workers.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import { NODE_IDS } from "../../shared/fleet.js";
import type { NodeId, Task } from "../../shared/types.js";
import { createConduit } from "../src/app.js";
import type { Config } from "../src/config.js";

const secret = () => randomBytes(24).toString("base64url");

export interface Harness {
  cfg: Config;
  base: string;
  wsBase: string;
  conduit: ReturnType<typeof createConduit>;
  /** Fetch with the API key. Pass `key: null` for no key, or any string for a wrong one. */
  api: (method: string, p: string, opts?: { body?: unknown; raw?: Buffer | string; headers?: Record<string, string>; key?: string | null }) => Promise<{ status: number; json: any; headers: Headers; buf: Buffer }>;
  worker: (id: NodeId, opts?: { token?: string; claim?: string; ip?: string }) => Promise<FakeWorker>;
  close: () => Promise<void>;
}

let ipSeq = 0;
/** A unique fake client address, so one test's auth failures never rate-limit another's. */
export const freshIp = () => `198.51.100.${++ipSeq}-${process.pid}`;

export async function startConduit(overrides: Partial<Config> = {}): Promise<Harness> {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "conduit-test-"));
  const workerTokens = Object.fromEntries(NODE_IDS.map((id) => [id, secret()])) as Record<NodeId, string>;
  const cfg: Config = {
    port: 0, host: "127.0.0.1", apiKey: secret(), workerTokens, dataDir,
    webDir: path.join(dataDir, "no-web"), allowedOrigins: [], maxStorageBytes: 50 * 1024 * 1024,
    anthropicApiKey: null, anthropicBaseUrl: null, classifierModel: "none", quiet: true,
    ...overrides,
  };
  const conduit = createConduit(cfg);
  await new Promise<void>((r) => conduit.server.listen(0, "127.0.0.1", () => r()));
  const port = (conduit.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}`;
  const open: FakeWorker[] = [];

  const h: Harness = {
    cfg, base, wsBase, conduit,
    async api(method, p, opts = {}) {
      const headers: Record<string, string> = { "cf-connecting-ip": "203.0.113.1", ...(opts.headers ?? {}) };
      const key = opts.key === undefined ? cfg.apiKey : opts.key;
      if (key !== null) headers["x-conduit-key"] = key;
      let body: BodyInit | undefined;
      if (opts.raw !== undefined) body = opts.raw as BodyInit;
      else if (opts.body !== undefined) {
        body = JSON.stringify(opts.body);
        headers["content-type"] = "application/json";
      }
      const res = await fetch(base + p, { method, headers, body });
      const buf = Buffer.from(await res.arrayBuffer());
      let json: any = null;
      try { json = JSON.parse(buf.toString("utf8")); } catch {}
      return { status: res.status, json, headers: res.headers, buf };
    },
    async worker(id, opts = {}) {
      const w = await FakeWorker.connect(wsBase, (opts.claim ?? id) as NodeId, opts.token ?? workerTokens[id], opts.ip ?? freshIp());
      open.push(w);
      return w;
    },
    async close() {
      for (const w of open) w.ws.terminate();
      await conduit.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
  return h;
}

/** A scripted worker that speaks the /worker protocol. */
export class FakeWorker {
  messages: any[] = [];
  private waiters: { pred: (m: any) => boolean; resolve: (m: any) => void }[] = [];
  closed: Promise<{ code: number; reason: string }>;
  welcomed = false;

  constructor(public ws: WebSocket, public nodeId: NodeId) {
    this.closed = new Promise((resolve) => ws.on("close", (code, reason) => resolve({ code, reason: reason.toString() })));
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === "welcome") this.welcomed = true;
      const i = this.waiters.findIndex((w) => w.pred(m));
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(m);
      else this.messages.push(m);
    });
    ws.on("error", () => {});
  }

  /** Connects and says hello. Resolves after `welcome` or after the server closes the socket. */
  static connect(wsBase: string, nodeId: NodeId, token: string, ip: string): Promise<FakeWorker> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/worker`, { headers: { "cf-connecting-ip": ip } });
      const w = new FakeWorker(ws, nodeId);
      ws.on("open", () => ws.send(JSON.stringify({ type: "hello", nodeId, token, specs: { cpuCores: 8, ramTotalGb: 16 }, fake: true })));
      w.next("welcome", undefined, 3000).then(() => resolve(w), () => {});
      w.closed.then(() => resolve(w));
      ws.on("error", reject);
    });
  }

  /** The next message of a type (already received or still to come). */
  next(type: string, pred: (m: any) => boolean = () => true, timeoutMs = 3000): Promise<any> {
    const match = (m: any) => m.type === type && pred(m);
    const i = this.messages.findIndex(match);
    if (i >= 0) return Promise.resolve(this.messages.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { pred: match, resolve: (m: any) => { clearTimeout(t); resolve(m); } };
      const t = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        reject(new Error(`${this.nodeId}: no "${type}" message within ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /** Whether a message of this type arrives within `ms`. */
  async receives(type: string, ms = 300): Promise<boolean> {
    try { await this.next(type, undefined, ms); return true; } catch { return false; }
  }

  send(m: unknown) { this.ws.send(JSON.stringify(m)); }
  done(taskId: string, result = "ok") { this.send({ type: "done", taskId, result }); }
  failed(taskId: string, error = "boom") { this.send({ type: "failed", taskId, error }); }
  heartbeat() { this.send({ type: "heartbeat", cpu: 5, ramUsedGb: 2 }); }
}

/** Polls until `check` returns something truthy. */
export async function until<T>(check: () => T | Promise<T>, what: string, timeoutMs = 3000): Promise<NonNullable<T>> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await check();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function createTask(h: Harness, body: Record<string, unknown>): Promise<Task> {
  const r = await h.api("POST", "/api/tasks", { body: { source: "text", ...body } });
  if (r.status !== 200) throw new Error(`create task failed: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

export async function getTask(h: Harness, id: string): Promise<Task> {
  return (await h.api("GET", `/api/tasks/${id}`)).json;
}

export const nodeOf = (h: Harness, id: NodeId) => h.conduit.nodes.find((n) => n.id === id)!;
