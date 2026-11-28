# Remaining work, in 3 parts

State when this was written: the server, worker, web app and voiceOS folder exist and work end to end on one Mac
with five **fake** workers (routing, queueing, cancel, output-file upload, "send Young's report to Arnav",
auth, upload filters). The server type-checks and the web build passes. See the README for how to run it.

Rules for everyone: the contract is [shared/types.ts](../shared/types.ts) and [docs/API.md](API.md). If you change it,
change every caller and the docs in the same commit. Never commit `.env` or any token. Work in your own folders
(listed per part) to avoid merge conflicts, and pull before you push.

---

## Part 1: Real machines, tunnel, onboarding  (folders: `scripts/`, `worker/`, `sample-project/`, `docs/TEAM_SETUP.md`)

**Status (2026-11-28):** items 4, 5 and 6 are done. Items 1 to 3 were tested on Linux against a local MC
(no tunnel): `--doctor` passes, a real Claude Code task streams logs and returns an outbox file, a task that needs
a shell shows as failed, cancel kills the Claude Code process, and "fix the young-user bug" goes to the named laptop
and makes `npm test` pass. Found and fixed: the agent took "Ask Randeep to …" literally and reported BLOCKED;
the worker prompt now says names only did the routing. `npm run mc` now checks setup first, explains a busy port
and a missing `cloudflared`, verifies the tunnel answers, and restarts the tunnel instead of stopping the server.
**Still to do on the real machines:** the real tunnel on the Mac, each laptop's `--doctor`, and the Windows
PowerShell checks (cancel kills the tree, disk usage). Follow [TEAM_SETUP.md](TEAM_SETUP.md) section 4.

1. On the MC: stop any old server on port 8080, then `npm run setup && npm run build && npm run mc`.
   Confirm the `https://….trycloudflare.com` address prints, the web app loads through it, live updates
   arrive, and a file upload + download works through the tunnel. (`scripts/mc.mjs` is written but untested.)
2. Each teammate: copy `worker/`, make `worker/.env` with `CONDUIT_NODE_ID` + `CONDUIT_WORKER_TOKEN`
   (sent privately by Aarav B), run `node worker.js --mc <address> --doctor`, then without `--doctor`.
   Test on **Windows PowerShell** at least once (cancel must kill the process tree; disk usage must work).
3. Run one **real** Claude Code task on a worker (not `--fake`) in the sample project. Check: logs stream,
   a file put in `outbox/<taskId>/` comes back, a blocked/denied task shows as failed, not done.
4. Write `scripts/make-packages.mjs` (referenced by `npm run packages`, missing): one zip per node with
   `worker.js`, `worker/package.json`, a short guide and a `.env` holding only that node's two lines, into
   `packages/` (gitignored).
5. Fill `sample-project/` (no secrets): README, `utils.js`, a few TODOs, an `auth.js` module, tests, and a
   script that copies it into `~/conduit-workspace/sample-project` **without overwriting** anything.
6. Write `docs/TEAM_SETUP.md`: exact macOS Terminal and Windows PowerShell steps, and how to change `--mc`
   when the tunnel address changes.

## Part 2: Automated tests and security review  (folders: `server/test/`, small fixes in `server/src/`)

**Status (2026-11-28): done** (PR #1, merged). 89 tests pass with `npm test`; a teardown hang in `worker.test.ts`
on Linux was fixed afterwards. `npm run dev` exists.

1. Add `server/test/*.test.ts` (run with `npm test`, uses `node:test` via tsx). Start the app with
   `createConduit(cfg)` from `server/src/app.ts` on a random port with throwaway secrets. Cover:
   routing and spill order, name matching ("fix the young-user bug" is not Young, bare "Aarav" pins nothing),
   queue order (oldest first, a blocked pinned task doesn't block others), classifier keyword fallback,
   every auth failure (no key, wrong key, wrong worker token, worker claiming another node's ID, second
   connection with a live ID, used/expired WS ticket), input limits, worker lifecycle, cancel (node stays busy
   until the worker confirms), disconnect (task fails, not rerun), timeout, file hash integrity, path traversal
   and blocked names, and cross-node file access (`/worker/files/:id` refused for a file not assigned to that node).
2. Add `scripts/dev.mjs` (referenced by `npm run dev`, missing): server in watch mode + `vite` on 5173.
3. Do a security + API-contract review of `server/src/app.ts`, `worker/worker.js` and `voiceos/server.ts`
   against the README's Safety section. Fix real problems; never weaken a test to make it pass.

## Part 3: voiceOS, phone, demo  (folders: `voiceos/`, `web/`, `docs/`)

**Status (2026-11-28):** item 4 is done. `web-randeep` has a Reset demo button; `web/` does not yet (item 3).
All three UIs (`web/`, `web-randeep/`, `YOUNG-UI/`) were tested in a browser against a real MC with fake workers,
at desktop and phone size: key, routing, spoken results, file send, cancel, no sideways scrolling, no console errors.
Still to do: items 1, 2 and 5 need the real Mac, voiceOS and phones.

1. voiceOS (required by the hackathon): `cd voiceos && bun install && bun verify.ts`, then VoiceOS →
   Settings → Agent Mode → Integrations → Install from folder → `voiceos/`. Paste `CONDUIT_API_KEY` in the setup
   card. Try "Ask Conduit to summarize the README", "What's the fleet doing?", "Send Young's report to Arnav".
   If install rejects `localhost` in `permissions.domains`, remove those entries and Reload.
   Don't claim it works from the phone: the docs only describe the Mac.
2. Phone: open the tunnel address on an iPhone and an Android phone. Pair with the key, test push-to-talk,
   spoken results, reconnect after the phone sleeps, and "Add to Home Screen" (speech recognition may not work
   in the installed iPhone app; the text box must still work).
3. Add a "Reset demo" button in the web app that calls `POST /api/demo/reset` (API exists, no UI yet).
4. **Done:** [DECISIONS.md](../DECISIONS.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DEMO.md](DEMO.md). Was: write `DECISIONS.md`, `docs/ARCHITECTURE.md` (with a Mermaid diagram: phone/voiceOS → MC → tunnel →
   workers, files through the MC) and `docs/DEMO.md` (2-minute script from the brief + recovery steps:
   if the network fails, `npm run fleet` on the MC or open `/?demo=1`).
5. Rehearse the demo twice end to end.

---

## Already known

- `npm run fleet` starts five local fake workers against the MC (use as the network-failure backup).
- Tasks, files and queues live in memory; restarting the server clears them.
- Without `ANTHROPIC_API_KEY` the classifier uses keywords and summaries use the first line of output.
