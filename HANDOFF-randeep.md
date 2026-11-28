# Handoff: Randeep's Conduit frontend

Read this first in a fresh session. It covers the project, where the work is, and how Randeep likes to work.

## The project

- **Event:** xcantutor 2026 hackathon, 4 hours. The brief is a website that integrates **voiceOS**.
- **Sponsors:** Units, Hetzner, Lovable, Nimble, CANtutor, Whimsical, Advance Labs.
- **Conduit:** you speak or type a task. The master computer (MC) sizes it as a big, medium or small task (BT, MT, ST) and hands it to a subordinate machine through a **Cloudflare Tunnel** on the MC. Stronger machines get big work and weaker ones get small work.
- **Machines, strongest first:**

  | Machine | Role | Node id |
  |---|---|---|
  | Aarav B | MC | `mc` |
  | Young | Sub #1 | `sub1` |
  | Arnav | Sub #2 | `sub2` |
  | Randeep | Sub #3 (the user) | `sub3` |
  | Aarav D | Sub #4 | `sub4` |

- **Main use case:** founders on their phone, asking the MC or a sub to do something while they're out walking. A mobile app comes **after** the website.
- **Team split:** Arnav builds the backend. Randeep, Aarav D, Aarav B and Young each build their own frontend iteration.

## Where things are

- **`TEAM_PROMPT.md`**: the shared build prompt for every dev. §6 summarizes the API contract.
  The real contract is `conduit/shared/types.ts` and `conduit/docs/API.md`: the MC is the server in `conduit/`.
  - §7 says each machine's card must show, live, what it is doing: the task, how long it has run, its latest log line, what's queued next, and "Idle" when free.
- **`web-randeep/`:** Randeep's frontend. Vite, React 19, TypeScript, lucide-react, plain CSS.
  - On `main`.
  - Run it with `npm --prefix web-randeep run dev` (port 5174). In the desktop app, use the `web-randeep` entry in `.claude/launch.json`.
  - Without `VITE_API_URL`, or when the MC can't be reached, it runs an in-browser **practice backend** (`src/conduit/practice.ts`). The practice backend routes, spills to other machines, queues, cancels and writes logs. The page labels all its data as practice data.
  - To use real data, set `VITE_API_URL=/` (see `.env.example`): in dev, Vite proxies `/api` and `/ws` to the MC on port 8080; for the demo, the MC serves the build by default (`npm run build` in `conduit/` builds it), and a build talks to the MC that serves it. A full URL to the MC works only if the MC lists this page's origin in `CONDUIT_ALLOWED_ORIGINS`, because the MC accepts the live socket only from its own origin. The site asks once for the MC's `CONDUIT_API_KEY`.
  - `src/conduit/live.ts` speaks the `conduit/` API: the key header, a single-use ticket for `/ws`, `/api/commands` (so "send Young's report to Arnav" works), and `/api/demo/reset`. Spoken results fire on `task.done` / `task.failed`, which arrive once the summary is ready.
- **Code layout:**
  - `src/conduit/`: types, live and practice backends, `useConduit`, and `voice.ts` (Web Speech recognition, spoken results, mic level, and `postMessage({type:'conduit.say', text})` as the voiceOS hook).
  - `src/components/`:
    - Page parts: `FleetMap`, `Overview`, `TasksPage`, `Assistant`, `Sidebar`, `Sphere`.
    - Shared pieces: `ui.tsx` (Card, Pill, StatusDot, Button, Segmented) and `format.ts` (text and time helpers).
  - Styles are all in `src/styles.css`.
- **Current look (iteration 2):**
  - Light by default, with a dark-mode toggle saved in `localStorage` as `conduit-theme`.
  - Desktop has three columns: machines sidebar, then the overview or tasks page, then the assistant chat with a dot-sphere. Phones get one column with Talk, Fleet and Tasks tabs.
  - Checked at desktop and phone sizes. **The mic is untested**, because the preview browser has no microphone; test it in Chrome.

## Randeep's preferences

**Design**
- They disliked iteration 1, a dark navy design with the fleet drawn as one tapering line, and asked for a light theme with a different design.
- **Next they want another iteration.** Ask what direction they want before building.
- No "AI-slop" look. Use the `frontend-design` skill for that standard.
- Use **lucide** (`lucide-react`) for every icon.
- The site must show, live, what every machine is doing. They made sure the team prompt says so.
- It has to work well on a phone, which is the main use case.

**Workflow**
- Commit and push **only when they ask**. When they ask to "merge and push", merge into `main`, push, and delete the branch if they say yes.
- Keep answers short and practical. They ask direct questions ("is X better than Y", "do I have X installed") and want a straight answer.
- Check the work in the browser at desktop and phone sizes before handing it back.

**Decisions already made**
- Use **Cloudflare** (not Tailscale or Syncthing) to link the machines. Only the MC runs `cloudflared`: a Cloudflare Tunnel to its server on `127.0.0.1:8080`. Workers dial in over `wss://` through that URL, and phones just open it in a browser.
- Quick tunnel: `cloudflared tunnel --url http://localhost:8080` gives a random `trycloudflare.com` URL that changes on restart. For a stable URL, use a named tunnel on the team's domain.
- **Security:**
  - Each laptop's own worker token and the `CONDUIT_API_KEY` (dashboards, phones, voiceOS) go out only by private DM, never in the repo or group chat.
  - No secrets in the repo (`.env` is gitignored).
  - No arbitrary shell commands from the phone.

## Open items

1. Build the **next frontend iteration**. Ask Randeep for the direction first.
2. Mic: the site works on Randeep's phone over the tunnel, but the mic heard nothing. Fixed in `voice.ts` (phones no longer open a second mic stream for the sphere; iPhone words that never turn final are kept; every speech error now shows a message). Re-test on the phone.
3. **Install the voiceOS integration and test real spoken commands.** The hackathon requires it. The team integration is `conduit/voiceos/` (an MCP server on the Mac); its tasks show up in this site live.
4. Test on a real iPhone and a real Android phone, including "Add to Home Screen".
5. Done: **"Reset demo"** button on the Tasks page (two taps). It calls `POST /api/demo/reset` with `force` on the MC, which sends `state.reset` to every open screen. In practice data it clears the in-browser backend.
6. Done: `conduit/DECISIONS.md`, `conduit/docs/ARCHITECTURE.md` (Mermaid diagram) and `conduit/docs/DEMO.md` (2-minute script).
7. Rehearse the demo.
