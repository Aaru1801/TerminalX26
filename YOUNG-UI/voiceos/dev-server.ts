/**
 * Stand-in master computer (MC) that speaks the team API contract (TEAM_PROMPT §6):
 *   REST  /api/health, /api/nodes, /api/tasks, /api/tasks/:id, POST /api/tasks, POST /api/tasks/:id/cancel
 *   WS    /ws  -> { type, data } events
 * It reuses the frontend's mock engine (same routing / spill / queue rules), so VoiceOS -> MCP -> API -> web app
 * works end to end before Arnav's real server is up. Swap it out by pointing CONDUIT_API_URL at the real MC.
 *
 *   npx tsx voiceos/dev-server.ts            (port 8080, or PORT=...)
 */
import http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { MockBackend } from "../src/mock";
import type { NewTask } from "../src/types";

const PORT = Number(process.env.PORT ?? 8080);
const mc = new MockBackend();
const sockets = new Set<WebSocket>();

mc.subscribe((e) => {
  const msg = JSON.stringify(e);
  for (const s of sockets) if (s.readyState === s.OPEN) s.send(msg);
});

function send(res: http.ServerResponse, code: number, body: unknown) {
  res.writeHead(code, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname;
  try {
    if (req.method === "OPTIONS") return send(res, 204, null);
    if (req.method === "GET" && p === "/api/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && p === "/api/nodes") return send(res, 200, await mc.getNodes());
    if (req.method === "GET" && p === "/api/tasks") return send(res, 200, await mc.getTasks());
    const one = p.match(/^\/api\/tasks\/([\w-]+)$/);
    if (req.method === "GET" && one) {
      const t = (await mc.getTasks()).find((x) => x.id === one[1]);
      return t ? send(res, 200, t) : send(res, 404, { error: "not found" });
    }
    if (req.method === "POST" && p === "/api/tasks") {
      const body = (await readJson(req)) as NewTask;
      if (!body?.text || typeof body.text !== "string") return send(res, 400, { error: "text is required" });
      return send(res, 200, await mc.createTask({ ...body, source: body.source ?? "text" }));
    }
    const cancel = p.match(/^\/api\/tasks\/([\w-]+)\/cancel$/);
    if (req.method === "POST" && cancel) return send(res, 200, await mc.cancelTask(cancel[1]));
    // demo-only helper so voice can knock a machine offline
    const off = p.match(/^\/api\/nodes\/(\w+)\/toggle-offline$/);
    if (req.method === "POST" && off) {
      mc.toggleOffline(off[1] as any);
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 500, { error: String(e) });
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  if (new URL(req.url ?? "/", "http://x").pathname !== "/ws") return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
  });
});

server.listen(PORT, () => console.log(`[conduit dev MC] http://localhost:${PORT}  (ws /ws)`));
