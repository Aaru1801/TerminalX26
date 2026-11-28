# Remaining work, in 3 parts

## Done and verified (on Aarav B's Mac)

- Server, worker, web app, voiceOS integration, sample project, worker packages, docs.
- Teammates' Part 1 run (Linux, local MC): `--doctor` passes, a real task streams logs and returns an outbox file,
  a task needing a shell shows as failed, cancel kills Claude Code, and the agent no longer reports BLOCKED on
  "Ask Randeep to …" (the prompt says names only did the routing).
- `npm test`: 104 tests pass: the Part 2 suite from PR #1 (auth, files, tasks, unit, the real `worker.js` in fake
  mode) plus `api.test.ts` and `silent.test.ts` (routing, names, queue, auth failures, limits, lifecycle, cancel,
  disconnect, silent worker, files, traversal, cross-node access, delivery, file commands). Type-check and builds pass.
- All three UIs (`web-randeep`, `web/`, `YOUNG-UI`) driven in a browser against a real MC with fake workers, at
  desktop and phone size: key, routing, spoken summary, file send, cancel freeing the laptop, Reset demo
  (`web-randeep`), no sideways scrolling, no console errors.
- Through the real Cloudflare tunnel: health and auth, four workers connected over the tunnel, upload/download
  byte-identical, delivery confirmed by hash, the demo routing flow, "send Young's landing page to Arnav".
- One real Claude Code task on the MC: it read the README, wrote `summary.md` to the outbox, the file came back,
  `CONDUIT_STATUS: DONE`.
- Worker paths tested live: input files with hash check, delivery without overwrite (`name (1).ext`), git status/log,
  cancel kills the whole process tree, timeout, npm test disabled by default, reconnect after a server restart.
- voiceOS: all five tools driven over real MCP against the real server (tasks carry `source: "voice"`, ambiguous file
  asks which one, cancel works). `bun verify.ts` passes.
- Fresh security review done; the important findings are fixed (lockout no longer blocks correct keys, stuck node
  after reset, storage race, trailing-dot secret names, last status line wins, outbox symlink/hardlink, loopback bind,
  WebSocket CSP).

**Important:** the MC currently runs four *fake* workers for sub1–sub4 so the phone demo works. Before a teammate
connects their real laptop, stop them on the MC: `pkill -f scripts/fleet.mjs` (otherwise the real worker gets
"4002 already connected").

---

## Part 1: Young + Arnav: real laptops  (folder: `worker/`)

1. Get your package from Aarav B privately (`packages/conduit-worker-<id>.zip`); unzip; follow its README
   (macOS or Windows PowerShell). `node worker.js --doctor` must be all PASS, then `node worker.js`.
2. At least one of you on **Windows**: run a real agent task, cancel one mid-run (the process tree must die),
   and "check disk usage".
3. Copy the sample project in (`node sample-project/install.mjs`) and run "Write unit tests for the utils file" for real.
4. If the tunnel address changes: `node worker.js --mc <new address>`.

## Part 2: Randeep + Aarav D: phone and demo  (folders: `web/`, `docs/DEMO.md`)

1. Open the tunnel address on an iPhone and an Android phone, pair with the key, test push-to-talk, spoken results,
   reconnect after the phone sleeps, Add to Home Screen (speech may not work in the installed iPhone app; typing must).
2. Rehearse [DEMO.md](DEMO.md) twice end to end with the real laptops. Note anything that breaks.
3. Small open web items: the ⋯ menu doesn't close on outside click; the 409 "Force reset" path is untested.

## Part 3: Aarav B: voiceOS + MC  (folders: `voiceos/`, `server/`)

1. VoiceOS → Settings → Agent Mode → Integrations → Install from folder → `voiceos/`. Paste `CONDUIT_API_KEY`
   when asked. Say: "Ask Conduit what the fleet is doing", "Have Young build a landing page", "Send Young's landing
   page to Arnav". Confirm the cards appear and `send_file` shows as a background job.
2. Keep `npm run mc` running; after any restart, send the new address to the team.
3. Remaining minor review items (optional): environment allowlist for agent processes (today only `CONDUIT_*` is
   stripped, so other secrets in a worker's shell reach Claude Code), caps on pending deliveries and unauthenticated
   worker sockets, unconfirmed-stop after 10 s releases the node.
