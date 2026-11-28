# Conduit — shared build prompt (xcantutor 2026)

> Paste this whole file into your AI coding tool (Claude Code, Lovable, Cursor…) before you start.
> It is the single source of truth for the team. If you change the API contract, change it HERE first and tell the team.

## 1. What we're building

**Conduit** is a voice-controlled control room for a small fleet of computers.
You **say** a task. The **master computer (MC)** works out how big it is and hands it over **Cloudflare** (a Cloudflare Tunnel) to the right **subordinate computer (sub)**. Big jobs go to strong machines and small jobs go to weak ones. You watch it run live, and Conduit speaks the result back to you.

**Who it's for:** founders and small teams who want their machines working while they're away from the desk. The best use case is the **phone**: walking to the park, you say *"Have Young refactor the auth module and run the tests"* or *"Small task: summarize yesterday's commits"*. Conduit routes it and reads the result back to you.

**Hackathon prompt:** a website that integrates **voiceOS**. We build the **website first**, then turn it into a **mobile app**.

**Time budget: 4 hours total.** Scope is tight. A working demo beats a pretty mockup, and a pretty demo beats a broken feature.

## 2. The fleet (order = strength, strongest first)

| Node | Person | Role | Takes |
|---|---|---|---|
| MC | **Aarav B** | Master: runs the backend, classifies and routes tasks. Does not take tasks unless addressed by name | (orchestrator) |
| Sub #1 | **Young** | Strongest worker | **BT** (big tasks) |
| Sub #2 | **Arnav** | Strong worker | **MT** (medium tasks) |
| Sub #3 | **Randeep** | Lighter worker | **ST** (small tasks) |
| Sub #4 | **Aarav D** | Lightest worker | **ST** (small tasks) |

**Task sizes**
- **BT (big task):** multi-step or heavy work, e.g. "build a landing page", "refactor module X and run the tests", long builds.
- **MT (medium task):** a focused single job, e.g. "write unit tests for utils.js", "fix this bug".
- **ST (small task):** quick, light work, e.g. "summarize the README", "list open TODOs", "what's the disk usage".

**Routing rules (MC):**
1. If the user names a machine ("Young, …" / "send to Randeep"), it goes there. This overrides the size.
2. Otherwise: BT → Sub #1. MT → Sub #2. ST → Sub #3 or Sub #4, whichever is idle (round-robin).
3. If the target is busy or offline, **spill**. BT/MT can go to the next *stronger-or-equal* free node (BT: #1→#2; MT: #2→#1→#3). ST can go to any free sub, weakest first (#4→#3→#2→#1).
4. If nothing is free, queue it. Every routing decision stores a one-line `reason` that the UI shows (e.g. "MT → Arnav (Sub #2). Sub #2 is idle").

## 3. What a sub actually does with a task

> **Team call (change it if you disagree):** a sub runs the task as an **AI coding agent job** in a sandbox folder, with a small allowlist of shell commands for quick system tasks.

- `kind: "agent"` (default) runs a headless AI agent in the worker's workspace folder (`~/conduit-workspace`), e.g. `claude -p "<task text>" --output-format stream-json` (or Codex). stdout is streamed back as logs and the final message becomes `result`.
- `kind: "shell"` runs **only** commands on the worker's allowlist (e.g. `git log --oneline -10`, `df -h`, `npm test`). No arbitrary shell from the phone.
- Never run anything outside the workspace folder. Never put secrets in task text.

## 4. Architecture

```
 Phone / Browser (frontend, voice in + spoken replies)
        │  HTTPS / WSS  (the MC's Cloudflare Tunnel URL, same link for the team, phones and judges)
        ▼
   MC backend (Aarav B's machine)  ── classify (LLM + keyword fallback) ── route ── queue
        │  WSS through the same Cloudflare Tunnel (workers dial IN to the MC)
   ┌────┼──────────┬──────────┐
 Sub#1 Young   Sub#2 Arnav  Sub#3 Randeep  Sub#4 Aarav D   ← each runs `conduit-worker`
```

- Only the **MC** (Aarav B) installs **`cloudflared`** and runs a **Cloudflare Tunnel** to its local server on port 8080. Nobody else installs anything for networking.
  - **Quick start:** `cloudflared tunnel --url http://localhost:8080` prints a public `https://<random-words>.trycloudflare.com` URL. No account needed, but the URL changes every time it restarts, so post the new one in the team chat.
  - **Stable URL (do this once it works):** a named tunnel on a domain in the team's Cloudflare account, e.g. `cloudflared tunnel create conduit`, then `cloudflared tunnel route dns conduit conduit.<our-domain>` and `cloudflared tunnel run --url http://localhost:8080 conduit`. The URL then stays the same all hackathon.
- **Workers dial in to the MC** over `wss://<mc-url>/worker`, so only the MC's tunnel URL needs to be known. No port forwarding, no VPN, works from any network.
- **Phone access:** just open the tunnel URL in the phone's browser. No app needed, and the same link works for judges.
- The MC server listens on `127.0.0.1:8080` only; `cloudflared` on the same machine is the one way in.
- **The URL is public**, so guard it:
  - Workers send `CONDUIT_TOKEN` in their hello.
  - Dashboards, phones and voiceOS send the MC's `CONDUIT_API_KEY` (see §6). Until it is set, the MC only answers on its own machine.
  - Both secrets go out by private DM only. Never post the URL anywhere public. If there's time, put **Cloudflare Access** in front too.
- Optional: set `CONDUIT_WEB_DIR` on the MC to serve the chosen frontend's build, so one Cloudflare URL gives both the site and the API.

## 5. Voice (voiceOS)

- **Primary:** the voiceOS integration. Spoken text arrives at the frontend or MC and becomes `POST /api/tasks` with `source: "voice"`. *(Whoever confirms how voiceOS hooks in, e.g. desktop app → our endpoint or its SDK, updates this section.)*
- **Fallback, which must always work for the demo:** the browser **Web Speech API** (`SpeechRecognition`) behind a big push-to-talk mic button.
- **Spoken replies:** when a task finishes, read a one-to-two sentence summary aloud with `speechSynthesis` (e.g. "Young finished the refactor. All 14 tests pass."). This is what makes the phone use case work.

## 6. API contract (backend ↔ all frontends) — DO NOT drift from this

Base URL: the MC's Cloudflare Tunnel URL, e.g. `https://conduit.<our-domain>` (or the current `trycloudflare.com` one). Locally on the MC it is `http://localhost:8080`. Frontends read it from `VITE_API_URL`. All JSON.

**Key:** through Cloudflare, every REST request carries `X-Conduit-Key: <CONDUIT_API_KEY>`, and the first message on `/ws` is `{ "type": "auth", "key": "<CONDUIT_API_KEY>" }`. A missing or wrong key gets 401 (REST) or close code 4001 (WebSocket). Frontends ask for the key once and keep it in the browser; never build it into the site. Requests from the MC's own machine need no key.

### Types
```ts
type NodeId = "mc" | "sub1" | "sub2" | "sub3" | "sub4";
type Size = "BT" | "MT" | "ST";
type TaskStatus = "queued" | "running" | "done" | "failed" | "cancelled";

interface Node {
  id: NodeId;
  name: string;            // "Young"
  role: "mc" | "sub";
  rank: number;            // 0 = MC, 1..4 = sub order (strongest first)
  handles: Size[];         // sub1 ["BT"], sub2 ["MT"], sub3/sub4 ["ST"]
  status: "online" | "busy" | "offline";
  cpu: number;             // 0..100 (%)
  ramUsedGb: number;
  ramTotalGb: number;
  currentTaskId: string | null;
  lastSeen: string;        // ISO time
}

interface Task {
  id: string;
  text: string;                  // what the user said / typed
  source: "voice" | "text";
  kind: "agent" | "shell";
  size: Size;
  sizeSource: "llm" | "keywords" | "user";
  status: TaskStatus;
  nodeId: NodeId | null;         // who it's assigned to
  reason: string;                // routing explanation shown in the UI
  logs: string[];                // streamed lines
  result: string | null;         // final answer / output
  spokenSummary: string | null;  // 1–2 sentences for text-to-speech
  createdAt: string; startedAt: string | null; finishedAt: string | null;
}
```

### REST
| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/health` | – (no key needed) | `{ ok: true, keyRequired }`: `keyRequired` is true when this caller must send the key |
| GET | `/api/nodes` | – | `Node[]` |
| GET | `/api/tasks` | – | `Task[]` (newest first) |
| GET | `/api/tasks/:id` | – | `Task` |
| POST | `/api/tasks` | `{ text, source, kind?, size?, nodeId? }` | `Task` (already classified and routed) |
| POST | `/api/tasks/:id/cancel` | – | `Task` |
| POST | `/api/reset` | – | `{ ok: true, nodes: Node[] }`. Reset demo: stops running tasks, clears every task, frees every machine |

### Live events: WebSocket `wss://<mc-url>/ws`
Every message is `{ type, data }`:
- `node.updated` → `Node`
- `task.created` / `task.updated` / `task.done` / `task.failed` → `Task`
- `task.log` → `{ taskId, line }`
- `fleet.reset` → `{ nodes: Node[] }`: the demo was reset. Drop every task you hold and use these nodes.

### Worker protocol: WebSocket `wss://<mc-url>/worker` (backend only)
- Worker → MC on connect: `{ type: "hello", nodeId, token, specs: { cpuCores, ramTotalGb } }`
- Worker → MC every 3s: `{ type: "heartbeat", cpu, ramUsedGb }`
- MC → Worker: `{ type: "run", task }`, `{ type: "cancel", taskId }`
- Worker → MC: `{ type: "log", taskId, line }`, `{ type: "done", taskId, result }`, `{ type: "failed", taskId, error }`
- `token` is a shared secret from `.env` (`CONDUIT_TOKEN`). The MC rejects workers without it.

## 7. Who does what

### Arnav — Backend (MC server + worker)
Stack: **Node.js + TypeScript, Express + `ws`**, in-memory store (no database needed for the demo).
1. **(First 30 min, top priority)** Stand up `/api/health`, `/api/nodes`, `/api/tasks` returning **mock data** with exactly the shapes above, plus `/ws` emitting fake events. Push it, so frontends can build against something real.
2. Worker script `worker/` (one file, `node worker.js --node sub2`): connects, heartbeats with real CPU/RAM (`os` module), runs `agent`/`shell` tasks, streams logs.
3. Classifier: an LLM call (Claude, e.g. `claude-haiku-5-5`) that returns `{ size, kind, spokenSummaryStyle }`, with a **keyword fallback** if there's no API key or the call fails (e.g. "build/refactor/deploy" → BT, "fix/write tests" → MT, "summarize/list/check/status" → ST). Honour a name in the text ("Young, …") → `nodeId`.
4. Router with the spill/queue rules in §2. Always fill in `reason`.
5. `spokenSummary`: when a task finishes, make a 1–2 sentence summary (LLM, or the first line of the result as a fallback).
6. Run on Aarav B's machine (MC). Help each sub start its worker.

### Randeep, Aarav D, Aarav B, Young — Frontend iterations (one each)
Each of you builds **your own take** on the same app against the API above. At the **2h30 checkpoint** we pick the best one (or merge the best parts) and everyone polishes it for the demo. Lovable is a sponsor, so building there is encouraged (React + Vite + Tailwind).

**Every iteration must have:**
1. **Mic button**: push-to-talk voice input (voiceOS, falling back to Web Speech API) plus a text box fallback. Show the live transcript.
2. **Fleet view**: the MC plus 4 subs in rank order, each with name, role, BT/MT/ST badge, online/busy/offline, CPU/RAM bars, and current task. It should *feel* like a network (lines from MC → subs, with a pulse along the line when a task is dispatched).
   - **Each machine's card shows, live, what it's doing right now:** the task text, how long it has been running, its latest log line, and what's queued for it next. An idle machine says "Idle". This uses data the API already provides (`Node.currentTaskId`, `Task.startedAt`, `task.log` events, queued tasks with that `nodeId`), so it needs no backend change.
3. **Task feed**: each task shows text, size badge (BT/MT/ST), assigned node, the routing `reason`, status, live logs (collapsible), and result.
4. **Spoken result**: reads `spokenSummary` aloud when a task finishes (toggleable).
5. **Manual override**: pick the size or the target machine before sending.
6. **Mobile-first layout**: it must work one-handed on a phone. That's the main use case.
7. **Mock mode**: if `VITE_API_URL` is unset or unreachable, use local fake data and fake events so you are **never blocked on the backend**.

Pick a different angle each, so the iterations actually differ. Suggestions, not rules: walkie-talkie / voice-first minimal screen; mission-control network map; chat-style conversation with your fleet; dashboard / ops console.

## 8. Mobile app (after the website works)
- Step 1: make the chosen frontend an installable **PWA** (manifest, icons, `display: standalone`, mic permission prompt).
- Step 2: if time allows, wrap it with **Capacitor** for iOS/Android, reusing the same React code. Don't start a separate native codebase.
- The phone reaches the MC through its Cloudflare Tunnel URL. Nothing to install on the phone.

## 9. Timeline (4h)
| Time | Milestone |
|---|---|
| 0:00–0:20 | Aarav B starts the Cloudflare Tunnel and posts the URL. Repo cloned. Read this file. Arnav pushes the mock API. |
| 0:20–1:30 | Arnav: real routing + worker. Frontends: core screens on mock data. |
| 1:30–2:30 | Workers running on all 4 subs. Frontends switch to the live API. First end-to-end voice → sub → spoken result. |
| **2:30** | **Pick the frontend.** Merge the best parts. |
| 2:30–3:15 | PWA / mobile. Polish. Stable Cloudflare Tunnel URL on our domain. |
| 3:15–3:45 | Demo rehearsal from a phone. Architecture diagram (Whimsical). |
| 3:45–4:00 | Buffer. Submit. |

## 10. Demo script (rehearse it)
1. Open Conduit on a phone. Show the fleet: 4 subs online.
2. Say: *"Summarize the README."* → ST → lands on Aarav D or Randeep → spoken summary.
3. Say: *"Write unit tests for the utils file."* → MT → Arnav.
4. Say: *"Build a landing page for Conduit."* → BT → Young. Watch the logs stream.
5. While Young is busy, send another BT → it **spills or queues** and the UI explains why.
6. Pitch line: *"Your computers keep working while you walk."*

## 11. Sponsors
Lovable (frontend builds), Hetzner (optional: an always-on box for the MC if a laptop can't stay up), Whimsical (architecture diagram for the pitch). Units, Nimble, CANtutor and Advance Labs: check what each one offers on the hackathon page and use it where it fits naturally. Don't force it.

## 12. Ground rules
- The API contract in §6 is law. Change it here first.
- Mock mode always. Nobody waits on anybody.
- Commit small and often. Each frontend iteration lives in its own folder: `web-randeep/`, `web-aaravd/`, `web-aaravb/`, `web-young/`. The backend lives in `server/` and `worker/`.
- No secrets in the repo (`.env` is gitignored). No arbitrary shell execution.
