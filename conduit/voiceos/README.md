# Conduit for VoiceOS

Say a task to VoiceOS on the Mac and Conduit sends it to a teammate's laptop.
This folder is the whole integration: a manifest (`voiceos.integration.json`) and a small
MCP server (`server.ts`) that calls the Conduit API on this Mac.

**It runs on the Mac only.** VoiceOS is a Mac app and its docs describe no phone support, so on
a phone use the Conduit web app and its microphone button instead.

## What it adds

| Tool | What it does | Asks first? |
|---|---|---|
| `send_task` | Sends a task. Conduit sizes it and picks a laptop, or uses the teammate you name | Yes |
| `list_fleet` | Who is idle, busy or offline, with CPU, RAM and the running task | No |
| `get_task` | Status, routing reason, result and output files of a task (the newest by default) | No |
| `cancel_task` | Cancels a queued or running task (the newest by default) | Yes |
| `send_file` | Sends a file Conduit holds to a teammate's laptop. If several match, it asks which | Yes |

Every task it creates is marked `source: "voice"`.

## Install

1. Start Conduit on this Mac (`npm start` in the `conduit` folder) so there is something to talk to.
2. In this folder, install the two dependencies once:

   ```bash
   bun install
   ```

3. Check it:

   ```bash
   bun verify.ts
   ```

4. Open **VoiceOS → Settings → Agent Mode → Integrations → Install from folder** and pick this
   `voiceos` folder. Approve the consent sheet. It lists the five tools and the network permission.
5. The first time you use it, VoiceOS shows a setup card:
   - **Conduit API key**: paste the value of the `CONDUIT_API_KEY` line in `conduit/.env`.
   - **Conduit address**: leave `http://localhost:8080`, or paste the tunnel address.

   VoiceOS stores the key encrypted and passes it to the server as an environment variable.
   The key is never written into this folder or the manifest.
6. After you edit anything here, press **Reload** on the integration's page.

## Try it

- "Ask Conduit who is online."
- "Have Young refactor the auth module and run the tests." Approve the card that appears.
- "How is that task going?"
- "Send Young's report to Arnav."

## If something fails

| You see | Do this |
|---|---|
| "CONDUIT_API_KEY is not configured" | Open the integration's **Configure** and paste the key |
| "CONDUIT_API_KEY was rejected (401)" | The key is wrong or was regenerated. Paste the current one from `conduit/.env` |
| "Conduit is not running at …" | Start Conduit, or fix the address in **Configure** |
| "'Aarav' is ambiguous" | Say "Aarav B" (the main computer) or "Aarav D" |
| The install sheet reports a manifest error | Read the `path: message` line. If it names `permissions.0.domains`, remove the entry it names and reload |

The server's log (in the integration's log view) shows one line per action and never prints the key.

## Notes for whoever edits this

- The teammate names in `server.ts` (`FLEET`) mirror `shared/fleet.ts`. The folder is standalone on
  purpose, because VoiceOS installs the folder as a unit. If the fleet changes, update both.
- Tool titles and descriptions are read from the manifest at startup, so edit them there.
- `voiceos.integration.preview.json` has fixtures for the two read-only tools only. Fixtures really
  run, so the three tools that change the fleet have none.
- The official SDK (`@voiceos/integration-sdk`) was not on npm when this was written, so
  `verify.ts` is hand-written. It checks the documented manifest rules, not the SDK's validator.
