// Test harness for api.test.ts and silent.test.ts (the other suites use helpers.ts).
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { WebSocket } from "ws";
import { NODE_IDS } from "../../shared/fleet.js";
import type { NodeId } from "../../shared/types.js";
import { createConduit } from "../src/app.js";
import { loadConfig, workerTokenVar } from "../src/config.js";

export const secret = () => randomBytes(24).toString("hex");
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

export function testEnv(dataDir: string): Record<string, string> {
  const env: Record<string, string> = {
    CONDUIT_API_KEY: secret(),
    CONDUIT_QUIET: "1",
    CONDUIT_DATA_DIR: dataDir,
    CONDUIT_WEB_DIR: path.join(dataDir, "no-web"),
    PORT: "0",
    HOST: "127.0.0.1",
  };
  for (const id of NODE_IDS) env[workerTokenVar(id)] = secret();
  return env;
}

export async function start() {
  const dir = await mkdtemp(path.join(tmpdir(), "conduit-test-"));
  const cfg = loadConfig(testEnv(dir));
  const c = createConduit(cfg);
  await new Promise<void>((r) => c.server.listen(0, "127.0.0.1", () => r()));
  const port = (c.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const wsBase = `ws://127.0.0.1:${port}`;
  const api = (p: string, init: RequestInit = {}) =>
    fetch(base + p, { ...init, headers: { "x-conduit-key": cfg.apiKey, ...(init.headers ?? {}) } });
  const post = (p: string, body: unknown) =>
    api(p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const task = async (text: string, extra: Record<string, unknown> = {}) => {
    const r = await post("/api/tasks", { text, source: "text", ...extra });
    if (r.status !== 200) throw new Error(`task create ${r.status}: ${await r.text()}`);
    return r.json();
  };
  const getTask = async (id: string) => (await api(`/api/tasks/${id}`)).json();
  const node = async (id: NodeId) => ((await (await api("/api/nodes")).json()) as any[]).find((n) => n.id === id);
  return { cfg, conduit: c, base, wsBase, api, post, task, getTask, node, close: () => c.close() };
}
export type Env = Awaited<ReturnType<typeof start>>;

/** A message stream with "wait for the next message matching X". */
function inbox(ws: WebSocket) {
  const msgs: any[] = [];
  const waiters: { pred: (m: any) => boolean; resolve: (m: any) => void }[] = [];
  ws.on("message", (raw) => {
    let m: any;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(m);
    }
  });
  /** Resolves with the first message (already seen or future) matching pred. */
  const next = (pred: (m: any) => boolean, ms = 3000) =>
    new Promise<any>((resolve, reject) => {
      const seen = msgs.find(pred);
      if (seen) return resolve(seen);
      const t = setTimeout(() => reject(new Error("timed out waiting for a message")), ms);
      waiters.push({ pred, resolve: (m) => (clearTimeout(t), resolve(m)) });
    });
  return { msgs, next };
}

export function closed(ws: WebSocket) {
  return new Promise<number>((r) => ws.on("close", (code) => r(code)));
}

/** A fake worker that speaks the real protocol. Resolves after welcome, or with the close code. */
export async function worker(env: Env, nodeId: NodeId, opts: { token?: string; helloAs?: NodeId; autoReceive?: "ok" | "badhash" } = {}) {
  const ws = new WebSocket(env.wsBase + "/worker");
  const box = inbox(ws);
  const closeCode = closed(ws);
  ws.on("error", () => {});
  await new Promise<void>((r, j) => {
    ws.once("open", () => r());
    ws.once("error", j);
  });
  const token = opts.token ?? env.cfg.workerTokens[nodeId];
  ws.send(JSON.stringify({ type: "hello", nodeId: opts.helloAs ?? nodeId, token, specs: { cpuCores: 8, ramTotalGb: 16 }, fake: true }));
  const send = (m: unknown) => ws.send(typeof m === "string" ? m : JSON.stringify(m));
  const auth = { authorization: `Bearer ${token}`, "x-conduit-node": nodeId };
  if (opts.autoReceive)
    ws.on("message", async (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type !== "file.deliver") return;
      const r = await fetch(`${env.base}/worker/files/${m.file.id}`, { headers: auth });
      const bytes = Buffer.from(await r.arrayBuffer());
      const hash = opts.autoReceive === "ok" ? sha(bytes) : "0".repeat(64);
      send({ type: "file.received", deliveryId: m.deliveryId, ok: r.ok, savedAs: m.file.name, sha256: hash });
    });
  const first = await Promise.race([box.next((m) => m.type === "welcome").then(() => 0), closeCode]);
  return { ws, ...box, send, auth, closeCode, rejectedWith: first || null, close: () => ws.close() };
}

/** A browser-style /ws listener (gets a ticket first). */
export async function events(env: Env) {
  const { ticket } = await (await env.api("/api/ws-ticket", { method: "POST" })).json();
  const ws = new WebSocket(`${env.wsBase}/ws?ticket=${ticket}`);
  const box = inbox(ws);
  await new Promise<void>((r, j) => {
    ws.once("open", () => r());
    ws.once("error", j);
  });
  return { ws, ...box, close: () => ws.close() };
}

/** Tries a /ws upgrade. Resolves with "open" or the HTTP status of the refusal. */
export function tryWs(url: string): Promise<"open" | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    ws.on("open", () => {
      ws.close();
      resolve("open");
    });
    ws.on("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.on("error", () => resolve(-1));
  });
}

export async function until(fn: () => Promise<boolean> | boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await sleep(25);
  }
  throw new Error("condition not met in time");
}
