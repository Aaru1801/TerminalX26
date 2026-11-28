// REST API (TEAM_PROMPT.md §6) plus /api/voice, the plain-text endpoint for voiceOS and other voice front ends.

import express, { type NextFunction, type Request, type Response } from 'express';
import { isLocal, refusal } from './access.js';
import { isAllowedShell, SHELL_ALLOWLIST } from './allowlist.js';
import type { Engine } from './engine.js';
import { member } from './fleet.js';
import { NODE_IDS, SIZES, SIZE_WORD, type NewTask, type NodeId, type Size, type Task } from './types.js';

class BadRequest extends Error {}

function parseNewTask(body: unknown, defaultSource: 'voice' | 'text'): NewTask {
  const b = (body ?? {}) as Record<string, unknown>;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) throw new BadRequest('"text" is required.');
  if (text.length > 4000) throw new BadRequest('"text" is longer than 4000 characters.');
  const source = b.source ?? defaultSource;
  if (source !== 'voice' && source !== 'text') throw new BadRequest('"source" must be "voice" or "text".');
  const out: NewTask = { text, source };
  if (b.kind != null) {
    if (b.kind !== 'agent' && b.kind !== 'shell') throw new BadRequest('"kind" must be "agent" or "shell".');
    out.kind = b.kind;
  }
  if (out.kind === 'shell' && !isAllowedShell(text)) {
    throw new BadRequest(`That shell command is not on the allowlist. Allowed: ${SHELL_ALLOWLIST.join(', ')}`);
  }
  if (b.size != null) {
    if (!SIZES.includes(b.size as Size)) throw new BadRequest('"size" must be "BT", "MT" or "ST".');
    out.size = b.size as Size;
  }
  if (b.nodeId != null) {
    if (!NODE_IDS.includes(b.nodeId as NodeId)) throw new BadRequest(`"nodeId" must be one of ${NODE_IDS.join(', ')}.`);
    out.nodeId = b.nodeId as NodeId;
  }
  return out;
}

// ---- what the voice endpoint says back

function ack(task: Task): string {
  const who = task.nodeId ? member(task.nodeId).name : 'the fleet';
  const size = SIZE_WORD[task.size];
  return task.status === 'running' ? `Got it. Sending a ${size} task to ${who}.` : `Got it. Everyone who can take it is busy, so it's queued for ${who}.`;
}

function fleetStatus(engine: Engine): string {
  const tasks = engine.listTasks();
  const lines = engine
    .listNodes()
    .filter((n) => n.role === 'sub')
    .map((n) => {
      if (n.status === 'offline') return `${n.name} is offline`;
      const t = tasks.find((x) => x.id === n.currentTaskId);
      return t ? `${n.name} is working on "${t.text.slice(0, 50)}"` : `${n.name} is idle`;
    });
  const queued = tasks.filter((t) => t.status === 'queued').length;
  return `${lines.join('. ')}.${queued ? ` ${queued} ${queued === 1 ? 'task is' : 'tasks are'} queued.` : ''}`;
}

const STATUS_Q = /^(what('?s| is)|how('?s| is| are)|who('?s| is)|status|fleet status)\b.*\b(everyone|everybody|fleet|machines?|computers?|status|doing|busy|up to)\b|^status\??$/i;
const CANCEL_Q = /^(cancel|stop|abort|kill)\b.*\b(last|that|latest|current|it)\b|^(cancel|stop)( it| that)?[.!]?$/i;
const RESULT_Q = /^(what (happened|did .+ (say|find|do))|(read|tell me) (the )?(last |latest )?results?|any (news|updates|results))\b/i;

export function createApi(engine: Engine, opts: { apiKey?: string; webDir?: string }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // The frontends run on other ports (and phones on other hosts), so allow cross-origin calls.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Conduit-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') return void res.sendStatus(204);
    next();
  });

  // /api/health is open, so a frontend can find out whether it needs the key. Everything else
  // needs X-Conduit-Key unless the request was made on the MC machine itself (see access.ts).
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, keyRequired: !isLocal(req) });
  });

  app.use('/api', (req, res, next) => {
    const why = refusal(req, req.get('x-conduit-key'), opts.apiKey);
    if (!why) return next();
    res.status(opts.apiKey ? 401 : 403).json({ error: why });
  });

  app.get('/api/nodes', (_req, res) => {
    res.json(engine.listNodes());
  });

  app.get('/api/tasks', (_req, res) => {
    res.json(engine.listTasks());
  });

  app.get('/api/tasks/:id', (req, res) => {
    const task = engine.getTask(String(req.params.id));
    if (!task) return void res.status(404).json({ error: 'No task with that id.' });
    res.json(task);
  });

  app.post('/api/tasks', async (req, res) => {
    res.status(201).json(await engine.submit(parseNewTask(req.body, 'text')));
  });

  app.post('/api/tasks/:id/cancel', (req, res) => {
    const task = engine.cancel(String(req.params.id));
    if (!task) return void res.status(404).json({ error: 'No task with that id.' });
    res.json(task);
  });

  // Reset demo: clears every task and frees every machine. Viewers get a `fleet.reset` event.
  app.post('/api/reset', (_req, res) => {
    engine.reset();
    res.json({ ok: true, nodes: engine.listNodes() });
  });

  // ---- voice: { text } in, { reply, task } out. `reply` is ready to be spoken.
  app.post('/api/voice', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return void res.status(400).json({ error: '"text" is required.' });

    if (STATUS_Q.test(text)) return void res.json({ reply: fleetStatus(engine), task: null });

    if (CANCEL_Q.test(text)) {
      const target = engine.listTasks().find((t) => t.status === 'running' || t.status === 'queued');
      if (!target) return void res.json({ reply: 'Nothing is running right now.', task: null });
      const task = engine.cancel(target.id)!;
      return void res.json({ reply: `Cancelled "${task.text.slice(0, 60)}".`, task });
    }

    if (RESULT_Q.test(text)) {
      const last = engine.listTasks().find((t) => t.status === 'done' || t.status === 'failed');
      return void res.json({ reply: last?.spokenSummary ?? 'Nothing has finished yet.', task: last ?? null });
    }

    const task = await engine.submit(parseNewTask({ ...req.body, text, source: 'voice' }, 'voice'));
    res.status(201).json({ reply: ack(task), task });
  });

  // Spoken results since a time, for voice clients that poll instead of holding the WebSocket open.
  app.get('/api/voice/updates', (req, res) => {
    const since = Date.parse(String(req.query.since ?? '')) || 0;
    const items = engine
      .listTasks()
      .filter((t) => t.finishedAt && t.spokenSummary && Date.parse(t.finishedAt) > since)
      .reverse()
      .map((t) => ({ taskId: t.id, status: t.status, say: t.spokenSummary, finishedAt: t.finishedAt }));
    res.json({ now: new Date().toISOString(), items });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // Optional: serve a built frontend, so one Cloudflare URL gives phones both the site and the API.
  if (opts.webDir) app.use(express.static(opts.webDir));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof BadRequest) return void res.status(400).json({ error: err.message });
    if (err instanceof SyntaxError) return void res.status(400).json({ error: 'Body is not valid JSON.' });
    console.error('[api]', err);
    res.status(500).json({ error: 'Something went wrong on the MC.' });
  });

  return app;
}
