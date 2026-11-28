# YOUNG-UI

> **Young's UI iteration for Conduit.** The product lives in [`/conduit`](../conduit): its server, workers,
> voiceOS integration and its own web app. This folder is an alternative frontend for the same Conduit MC.

A black-themed web app for Conduit: a one-page landing site, a demo sign-in, and a control room for the fleet.

## Run it on sample data

```bash
cd YOUNG-UI
npm install
npm run dev
```

Open http://localhost:5175

- `#/`: landing page (rotating 3D fleet, live routing demo, features, FAQ)
- `#/login`: demo sign-in (name only, no password)
- `#/app`: control room (overview, machine pages, connect a machine)

Without a master computer it runs on **built-in sample data**, labelled "Sample data" in the sidebar.

## Use the real master computer

Start the Conduit MC first (`npm start` or `npm run mc` in `conduit/`, port 8080), then:

```bash
npm run dev:live
```

`.env.live` sets `VITE_API_URL=/`, and Vite proxies `/api` and `/ws` to `http://localhost:8080`
(`CONDUIT_DEV_API=http://localhost:8090 npm run dev:live` for another port). The first time, the app asks for the
**Conduit key**: `CONDUIT_API_KEY` in `conduit/.env`. It is kept in this browser only.
"Use sample data instead" on that screen switches to sample data.

The MC only accepts its own origin for the live socket, so a full URL to the MC in `VITE_API_URL` works only if
the MC lists this page's origin in `CONDUIT_ALLOWED_ORIGINS`. Simpler: use the proxy, or have the MC serve the build: `npm run build`, then on the MC
`CONDUIT_WEB_DIR=../YOUNG-UI/dist npm run mc`. When the MC serves it, its security policy blocks the
picsum.photos images (Google Fonts are allowed), so bundle the photos first if this becomes the team's UI.

Typed or spoken sentences go to the MC's `/api/commands`, so "send Young's report to Arnav" works here too.

## Voice

- **In the app:** hold **Space** anywhere, use the **Ask Conduit** panel, or press **Ctrl/⌘ + K**.
  It understands tasks ("have Young build a landing page"), questions ("what's running?", "who's free?"),
  navigation ("open Arnav"), "cancel that", "read me the last result".
- **voiceOS:** use the team integration in [`conduit/voiceos`](../conduit/voiceos/README.md). It talks to the
  same MC, so its tasks show up here live.

## What's inside

| Path | What |
|---|---|
| `src/pages/` | Landing, Login, Home (overview), Machine, Connect |
| `src/components/` | Sidebar, Ask Conduit panel, ⌘K palette, voice dock, 3D fleet (three.js), key prompt, buttons |
| `src/api.ts` | Live backend for the Conduit MC (key, single-use socket ticket, `/api/commands`) and sample-data fallback |
| `src/commands.ts` | Voice/text command engine |
| `src/mock.ts` | Sample backend with the team's routing / spill / queue rules |
| `src/types.ts` | The parts of `conduit/shared/types.ts` this UI uses |
| `DESIGN.md` | Design notes and the reference sites studied |

Stack: React 18, Vite, Tailwind CSS v4, three.js, TypeScript.
