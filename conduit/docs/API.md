# Conduit API

The server listens on `127.0.0.1` only (set `HOST=0.0.0.0` to open it to the LAN over plain HTTP). One origin serves everything: `http://localhost:8080` on the MC, or the tunnel's `https://….trycloudflare.com`.
The types live in [`shared/types.ts`](../shared/types.ts). JSON everywhere except file bodies.

## Authentication

| Who | How |
|---|---|
| Users, the web app, voiceOS | Header `x-conduit-key: <CONDUIT_API_KEY>` (or `Authorization: Bearer <key>`) on every `/api` route except `/api/health` |
| Browser live events | `POST /api/ws-ticket` (with the key) returns `{ ticket, expiresInMs }`. Connect to `/ws?ticket=<ticket>`. A ticket works once and expires after 30 s. The API key never goes in a URL. |
| Workers | Their own per-laptop token, in the `hello` message on `/worker` and as `Authorization: Bearer <token>` plus `x-conduit-node: <nodeId>` on `/worker/...` HTTP routes |

Errors are `{ "error": "message" }` with a matching status: `400` bad input, `401` missing or wrong key,
`403` a worker asked for a file or task that isn't its own, `404` not found, `409` conflict (for example the laptop is offline), `413` too large, `429` rate limited or more than 100 tasks already waiting
(with `Retry-After`), `507` storage full.

## REST

| Method and path | Body | Returns |
|---|---|---|
| `GET /api/health` | | `{ ok: true }` (no key needed) |
| `GET /api/nodes` | | `Node[]` in rank order |
| `GET /api/tasks` | | `Task[]`, newest first |
| `GET /api/tasks/:id` | | `Task` |
| `POST /api/tasks` | `{ text, source, kind?, size?, nodeId?, inputFileIds? }` | The classified, routed `Task` |
| `POST /api/tasks/:id/cancel` | | `Task` |
| `POST /api/commands` | Same body as `POST /api/tasks` | `CommandResult`: a task, a file send, a question, or an error |
| `GET /api/files` | Optional `?q=young's report` to match by words | `FileRef[]`, newest first |
| `POST /api/files` | The raw file bytes. Name in header `x-file-name` (URL-encoded) or `?name=` | `FileRef` |
| `GET /api/files/:id` | | The file, always as an attachment |
| `POST /api/files/:id/send` | `{ nodeId }` | `FileDelivery` once the worker has answered |
| `GET /api/deliveries` | | `FileDelivery[]`, newest first |
| `POST /api/ws-ticket` | | `{ ticket, expiresInMs }` |
| `POST /api/demo/reset` | | `{ ok: true }`. Clears tasks, files and queues. Refused while a task is running unless `{ "force": true }` |

Notes:

- `POST /api/tasks` always creates a task. `POST /api/commands` first checks for a file command such as
  "send Young's report to Arnav". One match sends it. Several matches return `kind: "clarify"` with the
  candidates; the client asks the user and then calls `POST /api/files/:id/send`.
- `POST /api/files/:id/send` answers `200` with `status: "delivered"` only after that worker confirmed the
  file arrived and its SHA-256 matched. A refused or timed-out delivery answers `200` with
  `status: "failed"` and an `error`. An offline laptop answers `409`.
- `POST /api/commands` answers `200` with `kind: "error"` (not `409`) when the target laptop is offline. It counts toward the task rate limit (30 a minute).
- Upload limits: 25 MB per file, 20 input files and 20 output files per task, 500 MB in total (`CONDUIT_MAX_STORAGE_MB` changes it). An oversized upload may be refused by closing the connection before the body is read, so clients should treat a reset upload as refused. Names such as `.env`, private keys
  and credential files are refused. Name filtering cannot catch every secret.

## Live events on `/ws`

Each message is `{ type, data }`:

| Type | Data |
|---|---|
| `node.updated` | `Node` |
| `task.created`, `task.updated` | `Task` |
| `task.done`, `task.failed` | `Task`. Sent once, after `spokenSummary` is ready. Speak on these. |
| `task.log` | `{ taskId, line }` |
| `file.created` | `FileRef` |
| `file.delivery` | `FileDelivery` |
| `state.reset` | `{}`. Demo state was reset: drop local state and refetch. |

The socket is one-way. Anything a client sends is ignored. After a reconnect, refetch
`/api/nodes`, `/api/tasks`, `/api/files` and `/api/deliveries`.

## Worker socket on `/worker`

Worker to MC: `hello`, `heartbeat` (every 3 s), `log`, `done`, `failed`, `file.received`.
MC to worker: `welcome`, `run`, `cancel`, `file.deliver`. Exact payloads: `WorkerToMc` and `McToWorker`
in `shared/types.ts`.

Close codes: `4001` rejected (unknown node or wrong token), `4002` that node ID is already connected,
`4003` no heartbeat for 12 s.

Worker file transfer is plain authenticated HTTP:

| Method and path | Allowed when |
|---|---|
| `GET /worker/files/:id` | The file is an input of that worker's running task, or has a pending delivery to it |
| `POST /worker/tasks/:taskId/files` (raw bytes, name in `x-file-name`) | `taskId` is that worker's running task |
