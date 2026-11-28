/**
 * Smoke test: launches conduit-mcp.ts over stdio (exactly like VoiceOS does) and calls each tool.
 *   npx tsx voiceos/test-mcp.ts [--api http://localhost:8080]
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf("--api");
const api = i > -1 ? process.argv[i + 1] : "http://localhost:8080";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(here, "../node_modules/tsx/dist/cli.mjs"), path.join(here, "conduit-mcp.ts"), "--api", api],
});
const client = new Client({ name: "conduit-smoke", version: "1.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }> };
  console.log(`\n> ${name} ${JSON.stringify(args)}\n  ${r.content[0].text}`);
};

await call("fleet_status");
await call("who_is_free");
await call("assign_task", { task: "build a landing page for Conduit", machine: "Young" });
await call("assign_task", { task: "summarize the README" });
await call("assign_task", { task: "refactor the auth module", difficulty: "big" });
await call("fleet_status", { machine: "young's machine" });
await call("cancel_task", { task: "auth" });
await new Promise((r) => setTimeout(r, 4500));
await call("task_result", { task: "readme" });
await call("list_recent_tasks", { count: 3 });
await call("assign_task", { task: "check disk usage", machine: "Bob" });

await client.close();
