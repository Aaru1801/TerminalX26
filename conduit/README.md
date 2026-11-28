# Conduit

**Your computers keep working while you walk.** Say a task on your phone; the main computer (MC) sizes it,
picks a teammate's laptop, runs it there with Claude Code, streams the logs, returns any files, and reads the result aloud.

## Start (MC, Aarav B's Mac)

```bash
npm run setup      # installs server + web, writes .env with fresh secrets (never printed)
npm run build      # builds Randeep's UI (../web-randeep) that the MC serves on port 8080
npm run mc         # server + Cloudflare Quick Tunnel + keeps the Mac awake; prints the https address
```

Without the tunnel: `npm start`. Five local fake workers for a demo or a network-failure backup: `npm run fleet`.
The MC serves Randeep's UI from `../web-randeep` (the original `conduit/web` is the fallback). Without an MC,
`npm --prefix ../web-randeep run dev` shows clearly labelled practice data.

Open the printed `https://….trycloudflare.com` on the phone and type the `CONDUIT_API_KEY` from `.env` once.

## Each teammate (worker)

Needs Node 22+ and Claude Code signed in (`claude` once). Copy the `worker/` folder, then create
`worker/.env` with only your own two lines (Aarav B sends them privately):

```
CONDUIT_NODE_ID=sub1
CONDUIT_WORKER_TOKEN=<your token from the MC's .env, CONDUIT_WORKER_TOKEN_SUB1>
```

macOS Terminal and Windows PowerShell are the same command:

```bash
node worker.js --mc https://<address-from-npm-run-mc> --doctor   # checks everything
node worker.js --mc https://<address-from-npm-run-mc>            # run it
```

Step-by-step for macOS Terminal and Windows PowerShell: [docs/TEAM_SETUP.md](docs/TEAM_SETUP.md).
`npm run packages` on the MC makes one zip per laptop (with its `.env`) in `packages/`, to send privately.
Practice project with a planted bug: `node sample-project/install.mjs`.

When the tunnel address changes, rerun with the new `--mc`. Add `--fake` to test without Claude Code.
Tasks run in `~/conduit-workspace` (Windows: `%USERPROFILE%\conduit-workspace`).

## Other UIs

`conduit/web` (the original UI, served when Randeep's isn't built) and `YOUNG-UI/` (Young's iteration) use the same
API; the root README says how to run each. `CONDUIT_WEB_DIR` makes the MC serve another build, e.g.
`CONDUIT_WEB_DIR=web/dist npm run mc` (paths are relative to this folder).

## voiceOS

See [voiceos/README.md](voiceos/README.md): VoiceOS → Settings → Agent Mode → Integrations → Install from folder → `voiceos/`.

## Safety, honestly

- The workspace folder is **not a sandbox**. Agents may only read/edit files there (Claude Code `--restricted`, no shell),
  but Claude Code is still running as your user.
- Running tests runs project code, so it is off by default; `CONDUIT_ALLOW_TESTS=1` in a worker's `.env` allows it
  (also for the `npm test` shell task). No permission-bypass flags are ever used.
- Secret-looking files (`.env*`, keys, credentials) are refused, but name filtering cannot catch every secret.
- The Quick Tunnel address is public: every route except `/api/health` needs the API key or a worker token.

Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Why it is built this way: [DECISIONS.md](DECISIONS.md).
Demo script and recovery steps: [docs/DEMO.md](docs/DEMO.md).

API: [docs/API.md](docs/API.md). Contract types: [shared/types.ts](shared/types.ts).
