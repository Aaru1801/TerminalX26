# Conduit × VoiceOS

Talk to VoiceOS and it drives the Conduit fleet. VoiceOS connects to apps through **MCP servers**: you register a
launch command, and VoiceOS calls the server's tools when you speak.

```
You ──voice──▶ VoiceOS ──MCP (stdio)──▶ conduit-mcp.ts ──REST──▶ Master computer (MC) ──Tailscale──▶ subs
                                                                        │
                                                    web app (live) ◀────┘ WebSocket
```

## Tools VoiceOS can call

| Tool | Say something like |
|---|---|
| `assign_task` | "Have Young build a landing page", "Small task: summarize the README", "Send to Randeep: check disk usage" |
| `fleet_status` | "How's the fleet?", "What's Young doing?" |
| `who_is_free` | "Who's free right now?" |
| `task_result` | "Read me the result", "Is the landing page done?" |
| `cancel_task` | "Cancel the auth refactor", "Stop that" |
| `list_recent_tasks` | "What were the last three tasks?" |

Every tool answers with one short sentence for VoiceOS to read back.

## 1. Start a master computer

Either Arnav's real MC server, or the stand-in that follows the same API contract:

```
cd YOUNG-UI
npm install
npm run voice:server          # http://localhost:8080
npm run dev:live              # web app wired to it (tasks from VoiceOS appear live)
```

## 2. Add the integration in VoiceOS

VoiceOS → **Settings → Integrations → Custom Integrations → Add**. Name it `Conduit` and use **full paths** in the
launch command. GUI apps don't get your terminal's PATH, so a bare `node` or `npx` often fails with
"process exited before it finished starting".

**Windows (Young's PC):**
```
"C:\Users\young\AppData\Local\Programs\nodejs\node.exe" "C:\Users\young\TerminalX26\YOUNG-UI\node_modules\tsx\dist\cli.mjs" "C:\Users\young\TerminalX26\YOUNG-UI\voiceos\conduit-mcp.ts" --api http://localhost:8080
```

**macOS:** find node with `which node`, then:
```
/opt/homebrew/bin/node /Users/<you>/TerminalX26/YOUNG-UI/node_modules/tsx/dist/cli.mjs /Users/<you>/TerminalX26/YOUNG-UI/voiceos/conduit-mcp.ts --api http://aarav-b:8080
```

Swap `--api` for the MC's Tailscale name (e.g. `http://aarav-b:8080`) once the real server is up.

## 3. Check it works without VoiceOS

```
npm run voice:test            # launches the MCP server over stdio and calls every tool
```

## Troubleshooting

- **"The integration's process exited before it finished starting"**: the launch command can't find a program.
  Use absolute paths, as above. VoiceOS's *bundled* integrations (Claude Code, Google Docs) launch with `bun server.ts`,
  so they fail like this if [Bun](https://bun.sh) isn't installed. Conduit runs on Node and doesn't need Bun.
- On Windows, VoiceOS keeps custom servers in `%APPDATA%\VoiceOS\config.json` under `customMcpServers`
  (`command`, `args`, `cwd`, `transport: "stdio"`) and logs connection results to `%APPDATA%\VoiceOS\logs\main.log`
  (search for `McpClientManager`).
- **"I couldn't reach the Conduit master at …"**: the MC isn't running, or `--api` points to the wrong address.
- Logs go to stderr (stdout carries the MCP protocol), so check VoiceOS's integration log panel.

## Voice inside the web app too

The web app understands the same commands without VoiceOS: **hold Space** anywhere in the app (or use the Ask
Conduit panel / ⌘K). See `src/commands.ts`.
