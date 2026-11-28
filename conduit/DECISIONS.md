# Decisions

The choices that shape Conduit, why we made them, and what each one costs. Where the build differs from
the original brief (`TEAM_PROMPT.md` at the repo root), the entry says so. Code paths are relative to `conduit/`.

## Network

### 1. A Cloudflare Quick Tunnel, not Tailscale

**Brief:** everyone joins a Tailscale tailnet; Funnel or a Hetzner relay for a public link.
**Built:** `npm run mc` starts `cloudflared tunnel --url http://localhost:8080` and prints a public
`https://….trycloudflare.com` address (`scripts/mc.mjs`).

- **Why:** nothing to install or sign in to on four laptops and the phones, and judges can open the
  same link. One process on the MC gives both the phone link and the worker address.
- **Cost:** the address changes on every restart, so every worker has to be restarted with the new `--mc`
  (`docs/TEAM_SETUP.md` says how). The address is public, so every route except `/api/health` needs a secret
  (decision 4). If Cloudflare is down, the backup is `npm run fleet` on the MC.

### 2. Workers dial in to the MC

Each worker opens an outbound WebSocket to `/worker`. No laptop opens a port or needs a known address. Only the
MC's address is shared. The MC drops a worker after 12 s without a heartbeat (close code `4003`), which covers
a laptop that sleeps or loses Wi-Fi.

## Security

### 3. One token per laptop, not one shared token

**Brief:** a single `CONDUIT_TOKEN`. **Built:** `CONDUIT_WORKER_TOKEN_MC`, `_SUB1` … `_SUB4`, made by
`npm run secrets` and never printed.

- A leaked token exposes one laptop's identity, not the whole fleet.
- A worker can't claim another node's ID. A second connection with a node ID that is already live is refused (`4002`).
- A worker can only download files for its own running task or a pending delivery to it, and can only upload to its
  own running task.
- `npm run packages` gives each person a zip containing only their own two lines.

### 4. An API key for people, and single-use tickets for the browser socket

Every `/api` route needs `x-conduit-key`. Browsers can't set headers on a WebSocket, so the web app exchanges
the key for a ticket (`POST /api/ws-ticket`) that works once and expires after 30 s. The key never appears in
a URL, so it doesn't end up in tunnel logs or browser history. Failed auth is rate limited. The server
refuses to start if any secret is missing, a placeholder, shorter than 24 characters, or the same as another.

### 5. Claude Code runs with fixed safety flags, and no permission bypass

The worker runs `claude -p --output-format stream-json --permission-mode acceptEdits --strict-mcp-config`
and adds `--permission-prompts none`, `--restricted`, `--safe-mode` and `--tools Read,Glob,Grep,Edit,Write`
when the installed version supports them (`worker/worker.js`, `claudeArgs`). Bash is off by default.
`CONDUIT_ALLOW_TESTS=1` on a laptop adds only `npm test`.

- **Why:** a voice command from a phone shouldn't be able to run arbitrary code on a teammate's laptop.
- **Honest limit:** `~/conduit-workspace` is not a sandbox. Claude Code still runs as that user. The README's
  Safety section says so.

### 6. Shell tasks are four named commands, checked on both ends

**Brief:** an allowlist of shell commands. **Built:** the MC maps exact phrases to one of `disk-usage`,
`git-log`, `git-status` or `npm-test` (`server/src/classify.ts`, `shellCommandFor`) and sends the worker the
**ID**, never the text. The worker has its own closed list and refuses anything else. `disk-usage` is computed
in Node (`statfs`), so it works the same on Windows. A compound request ("… and then …") goes to the agent instead.

### 7. Files never go laptop to laptop

Files go through the MC: upload, store, then the receiving worker downloads them.

- They're stored under names the server generates. The original name is cleaned and kept for display only.
- SHA-256 is checked on download, and again on the receiving laptop before the MC reports the file delivered.
- Limits: 25 MB a file, 20 a task, 500 MB in total.
- Names that look like secrets (`.env*`, keys, credentials) are refused, and so are files that start with a private-key
  header. Name filtering cannot catch every secret, and the docs say so.

## Routing

### 8. The fleet order lives in one file

`shared/fleet.ts` holds names, aliases, ranks and routes. The order is the team's choice, not a benchmark.

| Size | Order | Brief said |
|---|---|---|
| BT | Young → Arnav | same |
| MT | Arnav → Young → Randeep | same |
| ST | alternate Randeep / Aarav D, then spill to Arnav → Young | round-robin #3/#4, spill weakest first |
| MC | only when named, and only while a worker runs on it | same |

Every decision stores a one-line `reason` the UI shows, for example "BT → Arnav (Sub #2). Young (Sub #1) is busy, spilled".

### 9. A name pins a task only when someone is addressing that machine

"Young, …", "have Young …", "send to Young" and "on Young's laptop" all pin the task. "Fix the young-user bug"
does not (`namedNode`). Two machines share the name "Aarav", so a bare "Aarav" pins nothing: the task is routed
by size, and the reason says why. voiceOS asks which Aarav before it sends.

### 10. Queue: oldest first, and a stuck task doesn't hold up the rest

The task list is the queue. `dispatch()` walks it oldest first and starts every task that has a free machine.
A task pinned to a busy laptop waits without blocking tasks behind it that could run elsewhere.

### 11. Interrupted work fails. It is never rerun.

If a worker disconnects mid-task, the task becomes `failed` ("… disconnected during the task. It was not rerun.").
- **Why:** an agent may already have edited files. Running it again silently could do the work twice, or on a different laptop.
- **Cost:** the user has to resend it.

### 12. Cancel isn't finished until the worker confirms it

A cancelled task shows `cancelled` at once. The laptop stays **busy** until the worker reports that the whole
process tree is gone: `taskkill /T /F` on Windows, a process-group kill elsewhere. Without that, a new task could
start next to a half-killed one. Tasks also time out after 15 minutes on the worker.

### 13. "Done" means the agent says it is done

The worker tells Claude Code to end with `CONDUIT_STATUS: DONE` or `CONDUIT_STATUS: BLOCKED: <why>`.
- `BLOCKED`, a permission denial without `DONE`, a non-zero exit or not being logged in all count as **failed**,
  never done.
- The prompt also says that names in the request did the routing. Without that line, a real run of
  "Ask Randeep to summarize the README" reported BLOCKED because it had no way to contact Randeep.

## Intelligence

### 14. Claude classifies and summarizes, and keywords are the fallback

With `ANTHROPIC_API_KEY`, one short call to `claude-haiku-5-5` (8 s timeout, no retries) sizes the task, and
another writes the 1–2 sentence spoken summary. Both prompts treat the task and output as data. The summary may
state only what the output shows, including failure. Without a key, or on any error, a keyword classifier and
a "who finished, plus the first line of output" summary take over. The demo works either way.

## Voice and clients

### 15. voiceOS on the Mac, the web app's microphone on the phone

voiceOS is a Mac app, and its docs describe no phone support. So the voiceOS integration is a small MCP
server (`voiceos/server.ts`) on the MC that calls the same API. It has five tools, and the three that change
anything ask first. On the phone, the web app uses the browser's speech recognition behind push-to-talk, and the
text box always works. That matters because speech recognition may not work in an iPhone home-screen app.

### 16. Results are spoken once, from live events

The server sends `task.done` / `task.failed` once, after the summary is ready. The web app speaks only live
events, so a reconnect or refetch never repeats an old result.

### 17. Demo data only when asked for, and labelled

`/?demo=1`, or the button on the pairing screen, uses a local mock backend with a "Demo data" banner. The app
never falls back to fake data silently, so nobody presents fake results as real.

### 18. Every UI speaks the same API, and only from the MC's origin

The team built three UIs: `web-randeep/` (the team's choice, served by the MC by default), `conduit/web` (the
fallback) and `YOUNG-UI/`. All three use the contract in `shared/types.ts`: the key header, a single-use socket ticket, `/api/commands` for anything the user
says, and speaking on `task.done` / `task.failed`. A browser socket is accepted only from the MC's own origin (or one
in `CONDUIT_ALLOWED_ORIGINS`), so a UI runs either served by the MC (`CONDUIT_WEB_DIR`) or through Vite's dev proxy.

- UIs never call a protected route before the user has entered the key. The MC counts every refused request as a
  failed login, and after 10 it answers 429 to that address for up to 5 minutes (the right key always passes, since
  many people share one venue IP). A key-less probe on each page load would put a phone there for no reason.
- The MC's Content-Security-Policy keeps scripts, fonts, images and sockets on its own host. So Randeep's UI
  self-hosts its fonts and keeps its theme script in a file. `YOUNG-UI` loads Google Fonts and picsum.photos images,
  so it runs through its dev proxy rather than from the MC.

## Operations

### 19. State lives in memory

Tasks, files and queues live in memory and in `.data/` for file bodies. Restarting the MC clears them.
`POST /api/demo/reset` clears them without a restart. That's enough for a 4-hour build and a demo. A database
would be the first change for real use.

### 20. The worker is one file with no npm packages

`worker/worker.js` uses only Node 22 built-ins, including `WebSocket` and `fetch`. Setting up a laptop means
copying a folder and running `node worker.js`, the same on macOS and Windows. `--doctor` checks each requirement
and prints the fix.

### 21. One command runs the MC

`npm run mc` checks setup first, starts the server, keeps the Mac awake (`caffeinate`) and starts the tunnel.
It waits until the tunnel address answers before saying it is ready. If the tunnel drops, it restarts the
tunnel and the server keeps running.

### 22. One backend

A second MC server and worker were built in parallel at the repo root from the original brief. It was removed in
favour of `conduit/` because the root version:
- had one shared worker token, so any laptop could take another's name;
- freed a laptop on cancel before the process had stopped, so in a real run the next queued task failed with
  "already running a task";
- counted a blocked agent run as done;
- had no file transfer, and shell commands (`df -h`, `ls`) that don't exist on Windows.

Its UI (`web-randeep`) was moved to the `conduit/` API instead. The removed code is in git history (commit 469e60c).
