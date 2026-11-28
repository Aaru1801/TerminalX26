// WebSockets: /ws streams live events to frontends, /worker is where subs dial in (TEAM_PROMPT.md §6).

import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { clientIp, isLocal, keyMatches, refusal, sameSecret } from './access.js';
import type { Engine, Executor } from './engine.js';
import { label } from './fleet.js';
import { SimulatedWorker } from './sim.js';
import { NODE_IDS, type NodeId, type Task } from './types.js';

const HELLO_TIMEOUT_MS = 5000;
const SILENCE_LIMIT_MS = 12000; // workers heartbeat every 3s

const PING_MS = 30_000; // Cloudflare drops a WebSocket after ~100s with no traffic

class WorkerConnection implements Executor {
  readonly kind = 'worker' as const;
  constructor(private ws: WebSocket) {}
  run(task: Task) {
    this.send({ type: 'run', task });
  }
  cancel(taskId: string) {
    this.send({ type: 'cancel', taskId });
  }
  send(msg: unknown) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

export function attachSockets(server: Server, engine: Engine, opts: { token: string | undefined; apiKey: string | undefined; simulate: boolean }) {
  const clients = new WebSocketServer({ noServer: true });
  const workers = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  // ---- practice workers fill every sub with no real worker
  const sims = new Map<NodeId, SimulatedWorker>();
  const simFor = (id: NodeId) => {
    if (!opts.simulate || id === 'mc') return undefined;
    sims.get(id)?.dispose();
    const sim = new SimulatedWorker(engine, id);
    sims.set(id, sim);
    return sim;
  };
  for (const id of NODE_IDS) {
    const sim = simFor(id);
    if (sim) engine.attach(id, sim);
  }

  // ---- frontends. Browsers can't set headers on a WebSocket, so a remote one sends { type: "auth", key } first.
  const viewers = new Set<WebSocket>();
  engine.bus.on('event', (e) => {
    const frame = JSON.stringify(e);
    for (const ws of viewers) if (ws.readyState === WebSocket.OPEN) ws.send(frame);
  });

  clients.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const alive = { yes: true };
    ws.on('pong', () => (alive.yes = true));
    const ping = setInterval(() => {
      if (!alive.yes) return ws.terminate();
      alive.yes = false;
      ws.ping();
    }, PING_MS);
    ws.on('close', () => {
      clearInterval(ping);
      viewers.delete(ws);
    });
    ws.on('error', () => ws.terminate());

    if (isLocal(req)) return void viewers.add(ws);
    const wait = setTimeout(() => ws.close(4001, 'Send { type: "auth", key } first'), HELLO_TIMEOUT_MS);
    ws.once('message', (raw) => {
      clearTimeout(wait);
      let msg: Record<string, unknown> = {};
      try {
        msg = JSON.parse(String(raw));
      } catch {
        /* not JSON */
      }
      if (msg.type === 'auth' && keyMatches(msg.key, opts.apiKey)) return void viewers.add(ws);
      console.warn(`[ws] turned away a viewer from ${clientIp(req)}`);
      ws.close(4001, refusal(req, msg.key, opts.apiKey)?.slice(0, 120) ?? 'Not allowed');
    });
  });

  // ---- workers
  workers.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const from = clientIp(req);
    let nodeId: NodeId | null = null;
    let conn: WorkerConnection | null = null;
    let silence: NodeJS.Timeout;
    const resetSilence = () => {
      clearTimeout(silence);
      silence = setTimeout(() => ws.terminate(), nodeId ? SILENCE_LIMIT_MS : HELLO_TIMEOUT_MS);
    };
    resetSilence();

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      resetSilence();

      if (!conn) {
        if (msg.type !== 'hello') return ws.close(4000, 'Send hello first');
        if (!opts.token) return ws.close(4001, 'CONDUIT_TOKEN is not set on the MC');
        if (typeof msg.token !== 'string' || !sameSecret(msg.token, opts.token)) {
          console.warn(`[worker] rejected a worker from ${from}: wrong token`);
          return ws.close(4001, 'Wrong token');
        }
        if (typeof msg.nodeId !== 'string' || !NODE_IDS.includes(msg.nodeId as NodeId)) return ws.close(4002, 'Unknown nodeId');
        nodeId = msg.nodeId as NodeId;
        conn = new WorkerConnection(ws);
        const specs = (msg.specs ?? {}) as { ramTotalGb?: number };
        sims.get(nodeId)?.dispose();
        sims.delete(nodeId);
        engine.attach(nodeId, conn, { ramTotalGb: Number(specs.ramTotalGb) || undefined });
        conn.send({ type: 'welcome', nodeId });
        console.log(`[worker] ${label(nodeId)} connected from ${from}`);
        return;
      }

      const id = nodeId!;
      const taskId = String(msg.taskId ?? '');
      switch (msg.type) {
        case 'heartbeat':
          engine.heartbeat(id, { cpu: Number(msg.cpu), ramUsedGb: Number(msg.ramUsedGb), ramTotalGb: Number(msg.ramTotalGb) || undefined });
          break;
        case 'log':
          if (engine.getTask(taskId)?.nodeId === id) engine.log(taskId, String(msg.line ?? ''));
          break;
        case 'done':
          if (engine.getTask(taskId)?.nodeId === id) engine.finish(taskId, String(msg.result ?? ''));
          break;
        case 'failed':
          if (engine.getTask(taskId)?.nodeId === id) engine.fail(taskId, String(msg.error ?? 'The worker reported a failure.'));
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(silence);
      if (nodeId && conn) {
        console.log(`[worker] ${label(nodeId)} disconnected`);
        engine.detach(nodeId, conn, () => simFor(nodeId!));
      }
    });
    ws.on('error', () => ws.terminate());
  });

  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const wss = path === '/ws' ? clients : path === '/worker' ? workers : null;
    if (!wss) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
}
