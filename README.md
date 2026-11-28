# TerminalX26: Conduit

**Your computers keep working while you walk.** Say a task on your phone; the main computer (MC) sizes it, picks a
teammate's laptop, runs it there with Claude Code, streams the logs, returns any files, and reads the result aloud.
Built for the xcantutor 2026 hackathon (a website that integrates voiceOS).

| Folder | What it is |
|---|---|
| [`conduit/`](conduit/README.md) | **The product.** MC server, worker, voiceOS integration, the main web app, tests and docs |
| [`web-randeep/`](web-randeep/) | Randeep's UI iteration. Same API; the MC can serve it instead of `conduit/web` |
| [`YOUNG-UI/`](YOUNG-UI/README.md) | Young's UI iteration. Same API; runs against the MC through its dev proxy |
| [`TEAM_PROMPT.md`](TEAM_PROMPT.md) | The shared brief to paste into AI tools |
| [`HANDOFF-randeep.md`](HANDOFF-randeep.md) | Randeep's working notes for their frontend |

## Start here

- Run it: [`conduit/README.md`](conduit/README.md) (MC: `npm run setup && npm run build && npm run mc`).
- Set up a laptop as a worker: [`conduit/docs/TEAM_SETUP.md`](conduit/docs/TEAM_SETUP.md).
- What is left to do: [`conduit/docs/TEAM_TASKS.md`](conduit/docs/TEAM_TASKS.md).
- How it fits together and why: [`conduit/docs/ARCHITECTURE.md`](conduit/docs/ARCHITECTURE.md), [`conduit/DECISIONS.md`](conduit/DECISIONS.md).
- The 2-minute demo: [`conduit/docs/DEMO.md`](conduit/docs/DEMO.md).

The API contract every UI and tool follows: [`conduit/shared/types.ts`](conduit/shared/types.ts) and
[`conduit/docs/API.md`](conduit/docs/API.md).

## Trying the UIs

All three talk to the same MC (`npm start` in `conduit/`, port 8080) and ask once for its `CONDUIT_API_KEY`.

| UI | Command | Address |
|---|---|---|
| `conduit/web` | served by the MC | http://localhost:8080 |
| `web-randeep` | `cd web-randeep && npm install && VITE_API_URL=/ npm run dev` | http://localhost:5174/#/app |
| `YOUNG-UI` | `cd YOUNG-UI && npm install && npm run dev:live` | http://localhost:5175/#/app |

Without `VITE_API_URL` (or with `npm run dev` in `YOUNG-UI`) the two iterations run on built-in sample data.
To serve another UI from the MC for the demo: `npm run build` in its folder, then in `conduit/`
`CONDUIT_WEB_DIR=../web-randeep/dist npm run mc`.
