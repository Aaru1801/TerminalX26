/**
 * Smoke test for the Conduit VoiceOS integration. Run after every change:  bun verify.ts
 *
 * It speaks real MCP over stdio to server.ts, the way VoiceOS does, and checks the manifest
 * against what the server registers. It passes without a running Conduit server. When Conduit
 * is reachable and CONDUIT_API_KEY is in the environment, it also calls the read-only tools
 * from the preview fixture. It never calls a tool that changes the fleet.
 */
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (name: string) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));

let failures = 0;
const pass = (label: string) => console.log(`✓ ${label}`);
const fail = (label: string, detail = "") => { failures++; console.log(`✗ ${label}${detail ? ` — ${detail}` : ""}`); };
const check = (ok: boolean, label: string, detail = "") => (ok ? pass(label) : fail(label, detail));
const skip = (label: string) => console.log(`- skipped: ${label}`);

const ACTING = ["send_task", "cancel_task", "send_file"];
const READING = ["list_fleet", "get_task"];

// ---------------------------------------------------------------- manifest, on its own

const manifest = read("voiceos.integration.json");
const preview = read("voiceos.integration.preview.json");
const tools: any[] = Array.isArray(manifest.tools) ? manifest.tools : [];
const names: string[] = tools.map((t) => t.name);

check(manifest.schemaVersion === 1, "manifest schema version is v1");
check(preview.schemaVersion === 1, "preview fixture schema version is v1");
check(/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(manifest.id ?? ""), "id is reverse-DNS", String(manifest.id));
check(/^\d+\.\d+\.\d+$/.test(manifest.version ?? ""), "version is semver", String(manifest.version));
check(typeof manifest.summary === "string" && manifest.summary.length >= 1 && manifest.summary.length <= 140 && !manifest.summary.includes("\n"),
  "summary is one line of 1-140 chars", `${manifest.summary?.length} chars`);
check(!!manifest.publisher?.id && !!manifest.publisher?.name, "publisher has id and name");
check(manifest.runtime?.kind === "local-mcp" && manifest.runtime?.command === "bun", "runtime is local-mcp with bun");
check(tools.length >= 1 && new Set(names).size === names.length && names.every((n) => /^[a-z][a-z0-9_]*$/.test(n)),
  "tool names are unique snake_case", names.join(", "));
check([...ACTING, ...READING].every((n) => names.includes(n)) && names.length === ACTING.length + READING.length,
  "the five expected tools are declared", names.join(", "));

// Setup fields: the key is asked for, never stored here.
const prefs: any[] = manifest.preferences ?? [];
const keyPref = prefs.find((p) => p.name === "CONDUIT_API_KEY");
check(!!keyPref && keyPref.type === "password" && keyPref.required === true && keyPref.default === undefined,
  "CONDUIT_API_KEY is a required password field with no default");
check(!!prefs.find((p) => p.name === "CONDUIT_URL" && typeof p.default === "string"), "CONDUIT_URL has a default");
check(!/[0-9a-f]{32,}/i.test(JSON.stringify(manifest)), "no key-like value in the manifest");
const authNames = new Set<string>((manifest.auth?.fields ?? []).map((f: any) => f.key));
check(prefs.every((p) => !authNames.has(p.name)), "no setup field is declared twice");
check((manifest.permissions ?? []).every((p: any) => p.kind !== "network" || (Array.isArray(p.domains) && p.domains.length > 0)),
  "network permission lists its domains");
const vocab: string[] = manifest.asr?.vocabulary ?? [];
check(vocab.length <= 50 && vocab.every((v) => v.trim().length >= 1 && v.length <= 80 && !/[,\u0000-\u001f]/.test(v)), "asr vocabulary is within limits");

// Confirmations: acting tools have one, read tools must not, bindings name real inputs.
const walk = (block: any, visit: (b: any) => void) => {
  if (!block || typeof block !== "object") return;
  visit(block);
  for (const key of ["children", "footer", "items"]) for (const child of block[key] ?? []) walk(child, visit);
};
for (const tool of tools) {
  check(typeof tool.description === "string" && tool.description.length >= 40 && /use when/i.test(tool.description),
    `${tool.name} has a description that says when to use it`);
  check(tool.inputSchema?.type === "object" && typeof tool.inputSchema.properties === "object", `${tool.name} has an object input schema`);
  const props = Object.keys(tool.inputSchema?.properties ?? {});
  check(props.every((p) => typeof tool.inputSchema.properties[p].description === "string"), `${tool.name} describes every input`);
  check((tool.inputSchema?.required ?? []).every((r: string) => props.includes(r)), `${tool.name} required inputs exist`);

  if (READING.includes(tool.name)) {
    check(tool.confirmation === undefined, `${tool.name} is read-only and has no confirmation`);
    continue;
  }
  const view = tool.confirmation;
  check(!!view && view.schemaVersion === 1 && view.root?.type === "card", `${tool.name} acts and declares a confirmation card`);
  if (!view) continue;
  const bindings = new Set<string>();
  const roles: string[] = [];
  const types: string[] = [];
  walk(view.root, (b) => {
    if (b.type) types.push(b.type);
    if (b.role) roles.push(b.role);
    for (const value of [b.bind, b.text, b.visibleIf, b.title, b.label]) {
      if (typeof value !== "string") continue;
      for (const m of value.matchAll(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g)) bindings.add(m[1].split(".")[0]);
    }
  });
  const unknown = [...bindings].filter((b) => !props.includes(b));
  check(unknown.length === 0, `${tool.name} confirmation bindings name real inputs`, unknown.join(", "));
  check(roles.filter((r) => r === "confirm").length === 1 && roles.filter((r) => r === "cancel").length === 1,
    `${tool.name} confirmation has exactly one confirm and one cancel`, roles.join(", "));
  check(!roles.includes("custom") && !types.includes("canvas"), `${tool.name} confirmation uses no reserved block`);
}

// Fixtures really run, so they may only name read-only tools.
const fixtureNames = Object.keys(preview.tools ?? {});
check(fixtureNames.every((n) => READING.includes(n)), "preview fixtures cover read-only tools only", fixtureNames.join(", "));

// ---------------------------------------------------------------- the server, over real MCP

function cleanEnv(overrides: Record<string, string | undefined>) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (typeof v === "string") env[k] = v;
  for (const [k, v] of Object.entries(overrides)) { if (v === undefined) delete env[k]; else env[k] = v; }
  return env;
}

async function connect(overrides: Record<string, string | undefined>) {
  const transport = new StdioClientTransport({ command: "bun", args: ["server.ts"], cwd: here, env: cleanEnv(overrides), stderr: "pipe" });
  const client = new Client({ name: "conduit-verify", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

const textOf = (result: any): string => (result?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");

try {
  // 1. Handshake and tool list. No Conduit server is needed for this.
  const client = await connect({});
  pass("initialize handshake");
  const listed = (await client.listTools()).tools;
  const served = listed.map((t) => t.name).sort();
  const missing = names.filter((n) => !served.includes(n));
  const extra = served.filter((n) => !names.includes(n));
  check(missing.length === 0 && extra.length === 0, `tools match voiceos.integration.json — ${served.join(", ")}`,
    [missing.length ? `not served: ${missing.join(", ")}` : "", extra.length ? `not in manifest: ${extra.join(", ")}` : ""].filter(Boolean).join("; "));
  for (const tool of listed) {
    const declared = tools.find((t) => t.name === tool.name);
    if (!declared) continue;
    check(typeof tool.description === "string" && tool.description === declared.description, `${tool.name} serves the manifest's description`);
    const servedProps = Object.keys((tool.inputSchema as any)?.properties ?? {}).sort();
    const declaredProps = Object.keys(declared.inputSchema?.properties ?? {}).sort();
    check(servedProps.join(",") === declaredProps.join(","), `${tool.name} inputs match the manifest`, `served [${servedProps}] vs manifest [${declaredProps}]`);
  }
  await client.close();

  // 2. Unhappy paths that need no server: a missing key, then a dead address.
  const noKey = await connect({ CONDUIT_API_KEY: undefined, CONDUIT_URL: "http://127.0.0.1:1" });
  const withoutKey: any = await noKey.callTool({ name: "list_fleet", arguments: {} });
  check(withoutKey.isError === true && /CONDUIT_API_KEY is not configured/.test(textOf(withoutKey)), "a missing key fails with where to set it");
  await noKey.close();

  const dead = await connect({ CONDUIT_API_KEY: "verify-placeholder-not-a-real-key", CONDUIT_URL: "http://127.0.0.1:1" });
  const refused: any = await dead.callTool({ name: "list_fleet", arguments: {} });
  check(refused.isError === true && /not running at http:\/\/127\.0\.0\.1:1/.test(textOf(refused)), "an unreachable Conduit fails with how to start it");
  const ambiguous: any = await dead.callTool({ name: "send_task", arguments: { task: "summarize the README", machine: "Aarav" } });
  check(ambiguous.isError === true && /ambiguous/i.test(textOf(ambiguous)), "a bare 'Aarav' is refused as ambiguous before anything is sent");
  const unknown: any = await dead.callTool({ name: "send_file", arguments: { file: "report.md", machine: "Zelda" } });
  check(unknown.isError === true && /Unknown machine/.test(textOf(unknown)), "an unknown machine name is refused");
  await dead.close();

  // 3. Live read-only calls, only when a real Conduit is reachable and a key is in the environment.
  const base = (process.env.CONDUIT_URL || "http://localhost:8080").trim().replace(/\/+$/, "");
  let reachable = false;
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    reachable = res.ok && (await res.json())?.ok === true;
  } catch { /* not running */ }

  if (!reachable) skip(`live calls — Conduit is not running at ${base}`);
  else if (!process.env.CONDUIT_API_KEY) skip("live calls — set CONDUIT_API_KEY in the environment to run them");
  else {
    const live = await connect({});
    for (const [name, fixture] of Object.entries<any>(preview.tools ?? {})) {
      const result: any = await live.callTool({ name, arguments: fixture.args ?? {} });
      const text = textOf(result);
      check(result.isError !== true && text.length > 0, `${name} preview call returns text`, text.slice(0, 160));
      let blocks: unknown[] = [];
      try { blocks = JSON.parse(text)?._voiceos_glance?.blocks ?? []; } catch { /* reported above */ }
      check(blocks.length >= 1 && blocks.length <= 3, `${name} preview call returns 1-3 glance blocks`, `${blocks.length} blocks`);
      if (typeof fixture.expectedGlanceBlocks === "number") {
        check(blocks.length === fixture.expectedGlanceBlocks, `${name} returns the expected ${fixture.expectedGlanceBlocks} glance blocks`, `${blocks.length} blocks`);
      }
    }
    await live.close();
  }
} catch (error) {
  fail("talking MCP to server.ts", (error as Error).message);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
