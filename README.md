# TerminalX26: Conduit

**Your computers keep working while you walk.** Say a task on your phone; the main computer (MC) sizes it, picks a
teammate's laptop, runs it there with Claude Code, streams the logs, returns any files, and reads the result aloud.
Built for the xcantutor 2026 hackathon (a website that integrates voiceOS).

| Folder | What it is |
|---|---|
| [`conduit/`](conduit/README.md) | **The product.** MC server, worker, voiceOS integration, the original web app (fallback), tests and docs |
| [`web-randeep/`](web-randeep/) | **The web app the MC serves** (Randeep's UI, the team's choice). `conduit/web` is the fallback |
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
| `web-randeep` (built) | `npm run build` in `conduit/`; the MC serves it | http://localhost:8080/#/app |
| `web-randeep` (dev) | `cd web-randeep && npm install && VITE_API_URL=/ npm run dev` | http://localhost:5174/#/app |
| `conduit/web` | `npm --prefix conduit/web run dev` | http://localhost:5173 |
| `YOUNG-UI` | `cd YOUNG-UI && npm install && npm run dev:live` | http://localhost:5175/#/app |

In dev, without `VITE_API_URL` (or with `npm run dev` in `YOUNG-UI`) the iterations run on built-in sample data.
`CONDUIT_WEB_DIR=web/dist npm run mc` in `conduit/` makes the MC serve `conduit/web` instead.
