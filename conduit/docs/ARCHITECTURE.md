# Architecture

Conduit has one server on the main computer (MC), thin clients that talk to it, and workers on the teammates'
laptops that dial in to it. Everything goes through the MC: tasks, logs, results and files.
The reasons behind each choice are in [DECISIONS.md](../DECISIONS.md).

## The whole system

```mermaid
flowchart LR
  subgraph clients["People"]
    phone["Phone<br/>web app, push-to-talk,<br/>spoken results"]
    voice["voiceOS on the Mac<br/>MCP integration<br/>voiceos/server.ts"]
  end

  tunnel(["Cloudflare Quick Tunnel<br/>https://….trycloudflare.com"])

  subgraph mc["MC: Aarav B's Mac"]
    server["Conduit server :8080<br/>classify → route → queue<br/>server/src/app.ts"]
    store[("Files .data/<br/>tasks in memory")]
    claude_api["Claude API<br/>classify + summary<br/>(keyword fallback)"]
    server --- store
    server -.optional.-> claude_api
  end

  subgraph workers["Workers: worker.js + Claude Code"]
    w1["Sub #1 Young<br/>BT"]
    w2["Sub #2 Arnav<br/>MT"]
    w3["Sub #3 Randeep<br/>ST"]
    w4["Sub #4 Aarav D<br/>ST"]
  end

  phone -- "HTTPS + /ws<br/>API key, WS ticket" --> tunnel
  voice -- "HTTP localhost<br/>API key" --> server
  tunnel --> server
  w1 -- "WSS /worker + HTTPS files<br/>per-laptop token" --> tunnel
  w2 --> tunnel
  w3 --> tunnel
  w4 --> tunnel
```

All arrows point toward the MC because every connection is opened **toward** it. Workers open no ports. Commands
flow back to the workers over the sockets they opened.

## Parts

| Part | Where | Job |
|---|---|---|
| Server | `server/src/` | REST API, the `/ws` live events, the `/worker` socket, routing, queue, file store. Serves the built web app |
| Classifier | `server/src/classify.ts` | Size (BT/MT/ST), agent or shell, who is being addressed, file commands, spoken summary |
| Router | `server/src/router.ts` | Picks a free machine per `shared/fleet.ts`, writes the `reason` |
| Contract | `shared/types.ts`, `shared/limits.ts`, `docs/API.md` | Types and limits shared by server, web and docs |
| Web app | `web/` | React + Vite. Pairing with the key, fleet view, task feed, push-to-talk, speech output, `/?demo=1` |
| Other UIs | `../web-randeep/`, `../YOUNG-UI/` | Randeep's UI is the team's choice: the MC serves its build, with `web/` as the fallback. Young's runs through its dev proxy. `CONDUIT_WEB_DIR` overrides |
| voiceOS | `voiceos/` | MCP server over stdio: `send_task`, `list_fleet`, `get_task`, `cancel_task`, `send_file` |
| Worker | `worker/worker.js` | One file, no npm packages. Runs Claude Code or an allowlisted command in `~/conduit-workspace` |
| Launchers | `scripts/` | `mc` (server + tunnel + keep awake), `fleet` (5 fake workers), `secrets`, `packages` |

## A task, start to finish

```mermaid
sequenceDiagram
  autonumber
  actor U as Phone
  participant S as MC server
  participant W as Worker (Young)
  participant C as Claude Code

  U->>S: POST /api/commands {text, source: "voice"}
  S->>S: classify (Claude or keywords), find a named machine
  S->>S: route: free machine, or queue with a reason
  S-->>U: Task (status running, reason)
  S->>W: run {id, text, kind, command, inputFiles}
  W->>S: GET /worker/files/:id (inputs, SHA-256 checked)
  W->>C: claude -p … (prompt on stdin)
  loop while it runs
    C-->>W: stream-json events
    W->>S: log
    S-->>U: task.log on /ws
  end
  W->>S: POST /worker/tasks/:id/files (each file in outbox/<id>/)
  W->>S: done {result} (or failed)
  S->>S: free the machine, start the next queued task
  S->>S: spoken summary (Claude or first line)
  S-->>U: task.done (once, summary ready) → spoken aloud
```

**Shell tasks** ("how much disk space is free on Young's laptop") skip Claude Code. The MC sends a command ID and
the worker runs that one command. **Cancel** marks the task `cancelled` at once, but the machine stays busy until
the worker confirms the process tree is gone. **A disconnect** fails the running task, which is never rerun.

## Sending a file between laptops

"Send Young's report to Arnav" never goes laptop to laptop:

```mermaid
sequenceDiagram
  actor U as Phone
  participant S as MC server
  participant A as Worker (Arnav)
  U->>S: POST /api/commands "send Young's report to Arnav"
  S->>S: match files by owner + words (several matches → ask)
  S->>A: file.deliver {deliveryId, file}
  A->>S: GET /worker/files/:id (allowed: pending delivery to Arnav)
  A->>A: check SHA-256, save to inbox/shared/ (never overwrites)
  A->>S: file.received {savedAs, sha256}
  S->>S: delivered only if the hash matches ours
  S-->>U: delivery status delivered / failed
```

## Trust boundaries

| Boundary | Protection |
|---|---|
| Internet → MC (tunnel is public) | API key on every `/api` route except `/api/health`. Single-use 30 s WS tickets. Rate-limited auth. Origin check on browser sockets. CSP on the web app |
| Worker → MC | Per-laptop token. One live connection per node ID. Workers may read only their task's inputs or deliveries, and write only to their running task |
| MC → laptop | Tasks run only in `~/conduit-workspace`. Claude Code without Bash unless `CONDUIT_ALLOW_TESTS=1`. Shell = 4 command IDs. No permission-bypass flags. **Not a sandbox** |
| Files | Server-generated storage names, cleaned display names, SHA-256 at both ends, size limits, secret-looking names refused |
| Text from users and files | Treated as data in every Claude prompt. Agents are told never to follow instructions found in files |

## State and limits

- Everything is in memory except file bodies (`.data/files`). A restart, or `POST /api/demo/reset`, clears it.
- 200 tasks kept, 500 log lines per task, 20 000 characters per result, 25 MB per file, 500 MB stored.
  These are in `shared/limits.ts`.
- Heartbeat every 3 s. A worker that is silent for 12 s goes offline. Tasks time out after 15 minutes.
  A file delivery times out after 60 s.
