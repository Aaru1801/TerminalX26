# YOUNG-UI

> **This is Young's UI iteration for Conduit. It is NOT the team's actual UI.**
> The real project lives in [`/conduit`](../conduit). This folder is a separate, self-contained frontend
> you can run and borrow from. Nothing here is wired into the main app.

A black-themed web app for Conduit: a one-page landing site, a demo sign-in, and a control room for the fleet,
plus voice control through VoiceOS.

## Run it

```
cd YOUNG-UI
npm install
npm run dev
```

Open http://localhost:5173

- `#/`: landing page (rotating 3D fleet, live routing demo, features, FAQ)
- `#/login`: demo sign-in (name only, no password)
- `#/app`: control room (overview, machine pages, connect a machine)

With no backend it runs on **built-in sample data** (mock mode), so it works on its own.

## Connect it to a master computer

Set the MC address in `.env.live` (default `http://localhost:8080`), then:

```
npm run voice:server   # optional stand-in MC that follows the team API contract
npm run dev:live       # UI talking to that MC over REST + WebSocket
```

Point `.env.live` at the real MC (e.g. `http://aarav-b:8080`) when it's up.

## Voice

- **In the app:** hold **Space** anywhere, use the **Ask Conduit** panel, or press **Ctrl/⌘ + K**.
  It understands tasks ("have Young build a landing page"), questions ("what's running?", "who's free?"),
  navigation ("open Arnav"), "cancel that", "read me the last result".
- **VoiceOS:** an MCP server in `voiceos/` lets VoiceOS assign and check tasks by voice.
  Setup is in [`voiceos/README.md`](voiceos/README.md).

## What's inside

| Path | What |
|---|---|
| `src/pages/` | Landing, Login, Home (overview), Machine, Connect |
| `src/components/` | Sidebar, Ask Conduit panel, ⌘K palette, voice dock, 3D fleet (three.js), buttons |
| `src/commands.ts` | Voice/text command engine |
| `src/mock.ts` | Mock MC with the team's routing / spill / queue rules |
| `src/types.ts` | Types copied from the team API contract (TEAM_PROMPT §6) |
| `voiceos/` | VoiceOS MCP server, stand-in MC server, smoke test |
| `DESIGN.md` | Design notes and the reference sites studied |

Stack: React 18, Vite, Tailwind CSS v4, three.js, TypeScript.
