/**
 * Conduit: a VoiceOS integration server (standard MCP over stdio).
 *
 * VoiceOS starts this file with `bun server.ts` on the Mac and injects the setup fields as
 * environment variables: CONDUIT_URL and CONDUIT_API_KEY. Every tool calls the Conduit HTTP API.
 * The folder is standalone on purpose (VoiceOS installs the folder as a unit), so the few types
 * and names it needs are inlined instead of imported from ../shared.
 *
 * stdout carries the MCP protocol. Diagnostics go to stderr only, and never include the key.
 */
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ---------------------------------------------------------------- contract (mirrors shared/types.ts)

type NodeId = "mc" | "sub1" | "sub2" | "sub3" | "sub4";
type Size = "BT" | "MT" | "ST";
type TaskStatus = "queued" | "running" | "done" | "failed" | "cancelled";

interface FleetNode {
  id: NodeId; name: string; role: "mc" | "sub"; rank: number; handles: Size[];
  status: "online" | "busy" | "offline";
  cpu: number; ramUsedGb: number; ramTotalGb: number;
  currentTaskId: string | null; lastSeen: string;
}
interface FileRef {
  id: string; name: string; sizeBytes: number; sha256: string;
  fromNodeId: NodeId | null; taskId: string | null; createdAt: string;
}
interface Task {
  id: string; text: string; source: "voice" | "text"; kind: "agent" | "shell";
  size: Size; sizeSource: "llm" | "keywords" | "user";
  status: TaskStatus; nodeId: NodeId | null; reason: string;
  logs: string[]; result: string | null; spokenSummary: string | null;
  inputFileIds: string[]; outputFiles: FileRef[];
  createdAt: string; startedAt: string | null; finishedAt: string | null;
}
interface FileDelivery {
  id: string; fileId: string; fileName: string; toNodeId: NodeId;
  status: "pending" | "delivered" | "failed";
  savedAs: string | null; error: string | null; createdAt: string; finishedAt: string | null;
}

// ---------------------------------------------------------------- fleet names (mirrors shared/fleet.ts)

const FLEET: Record<NodeId, { name: string; aliases: string[] }> = {
  mc: { name: "Aarav B", aliases: ["aarav b", "aarav bee", "aarav bhargava", "main computer", "the main computer", "the mc"] },
  sub1: { name: "Young", aliases: ["young"] },
  sub2: { name: "Arnav", aliases: ["arnav", "arnab"] },
  sub3: { name: "Randeep", aliases: ["randeep", "ran deep", "randip"] },
  sub4: { name: "Aarav D", aliases: ["aarav d", "aarav dee", "aarav dhamija"] },
};
const TEAM = "Young, Arnav, Randeep, Aarav B or Aarav D";
const SIZE_LABEL: Record<Size, string> = { BT: "Big task", MT: "Medium task", ST: "Small task" };
const STATUS_LABEL: Record<TaskStatus, string> = {
  queued: "Queued", running: "Running", done: "Done", failed: "Failed", cancelled: "Cancelled",
};
const NO_MACHINE = new Set(["auto", "automatic", "any", "anyone", "whoever", "none", "default", "conduit", "fleet", "the fleet"]);

const nameOf = (id: NodeId | null | undefined) => (id && FLEET[id]?.name) || "Not assigned yet";

/** Turns "Young", "young's laptop" or "sub1" into a node id. Returns null for "auto" or nothing. */
function resolveMachine(input: string | null | undefined): NodeId | null {
  if (!input) return null;
  const raw = input.toLowerCase().replace(/[’']s\b/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!raw || NO_MACHINE.has(raw)) return null;
  const stripped = raw.replace(/\b(the|laptop|machine|computer|pc|mac|macbook|node)\b/g, " ").replace(/\s+/g, " ").trim();
  for (const candidate of [raw, stripped]) {
    if (candidate === "aarav") {
      throw new Error("'Aarav' is ambiguous. Ask the user which one: Aarav B (the main computer) or Aarav D.");
    }
    for (const [id, member] of Object.entries(FLEET)) {
      if (id === candidate || member.name.toLowerCase() === candidate || member.aliases.includes(candidate)) {
        return id as NodeId;
      }
    }
  }
  throw new Error(`Unknown machine "${input}". Use one of: ${TEAM}.`);
}

// ---------------------------------------------------------------- Conduit HTTP client

function baseUrl(): string {
  const value = (process.env.CONDUIT_URL || "http://localhost:8080").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(value)) {
    throw new Error(`CONDUIT_URL "${value}" is not a web address. Open Configure and set it to http://localhost:8080 or the tunnel address.`);
  }
  // The API key goes in every request: plain http only to this Mac or the local network.
  const host = new URL(value).hostname;
  const local = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local)$/i;
  if (/^http:/i.test(value) && !local.test(host)) {
    throw new Error(`CONDUIT_URL uses plain http to ${host}, which would send the API key unencrypted. Use the https:// tunnel address in Configure.`);
  }
  return value;
}

function apiKey(): string {
  const key = (process.env.CONDUIT_API_KEY || "").trim();
  if (!key) {
    throw new Error("CONDUIT_API_KEY is not configured. Open Configure on the Conduit integration and paste the CONDUIT_API_KEY line from conduit/.env on the main computer.");
  }
  return key;
}

async function api<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
  const base = baseUrl();
  const headers: Record<string, string> = { "x-conduit-key": apiKey() };
  if (body !== undefined) headers["content-type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = (error as Error)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new Error(`Conduit did not answer within ${Math.round(timeoutMs / 1000)} seconds at ${base}. Check that it is running.`);
    }
    throw new Error(`Conduit is not running at ${base}. Start it with npm start on the main computer, or fix the address in Configure.`);
  }

  if (res.status === 401) throw new Error("CONDUIT_API_KEY was rejected (401). Check the key in Configure.");
  if (res.status === 429) throw new Error("Conduit is rate limiting requests (429). Wait a moment and try again.");

  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON: handled below */ }

  if (!res.ok) {
    const detail = (data as { error?: unknown } | null)?.error;
    throw new Error(`Conduit refused the request (${res.status}): ${typeof detail === "string" ? detail : text.slice(0, 200) || res.statusText}`);
  }
  if (data === null) throw new Error(`Conduit answered ${method} ${path} with something that is not JSON. Is ${base} really Conduit?`);
  return data as T;
}

// ---------------------------------------------------------------- result helpers

type GlanceBlock = Record<string, unknown> & { type: string };

/** The card the user sees. VoiceOS strips it before the model reads the result. */
function glance(blocks: GlanceBlock[]) {
  if (blocks.length === 0 || blocks.length > 3) throw new Error("glance: pass 1-3 blocks");
  return { _voiceos_glance: { blocks } };
}

/** Every glance string must be non-empty and inside its cap, or the renderer drops the block. */
function clip(value: unknown, max: number, fallback = "-"): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim() || fallback;
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

const jsonResult = (payload: Record<string, unknown>) => ({
  content: [{ type: "text" as const, text: JSON.stringify(payload) }],
});

const cleanId = (value: string | null | undefined): string | null => {
  const id = (value ?? "").trim();
  if (!id || ["latest", "last", "newest", "recent", "current"].includes(id.toLowerCase())) return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`"${id}" is not a Conduit id. Leave it empty to use the most recent one.`);
  return id;
};

const sizeText = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// ---------------------------------------------------------------- tools

// Titles and descriptions come from the manifest, so the two can never drift apart.
const manifest = JSON.parse(readFileSync(new URL("./voiceos.integration.json", import.meta.url), "utf8")) as {
  version: string;
  tools: { name: string; title?: string; description: string }[];
};
function spec(name: string) {
  const tool = manifest.tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Tool ${name} is missing from voiceos.integration.json`);
  return { title: tool.title ?? name, description: tool.description };
}

const server = new McpServer({ name: "conduit", version: manifest.version });

server.registerTool(
  "send_task",
  {
    ...spec("send_task"),
    inputSchema: {
      task: z.string().describe("The task in the user's own words, without the teammate's name."),
      machine: z.string().nullish().describe(`The teammate whose laptop must run it: ${TEAM}. Omit to let Conduit choose.`),
      size: z.enum(["BT", "MT", "ST"]).nullish().describe("Optional size override: BT big, MT medium, ST small."),
    },
  },
  async ({ task, machine, size }) => {
    const text = task.trim();
    if (!text) throw new Error("The task is empty. Say what the machine should do.");
    if (text.length > 4000) throw new Error("The task is longer than 4000 characters. Shorten it.");
    const nodeId = resolveMachine(machine);

    const created = await api<Task>("POST", "/api/tasks", {
      text,
      source: "voice",
      ...(nodeId ? { nodeId } : {}),
      ...(size ? { size } : {}),
    });
    console.error(`[conduit] send_task -> ${created.id} ${created.status} on ${created.nodeId ?? "nobody yet"}`);

    const machineName = nameOf(created.nodeId);
    const queued = created.status === "queued";
    return jsonResult({
      taskId: created.id,
      status: created.status,
      machine: machineName,
      size: created.size,
      reason: created.reason,
      say: queued ? `Queued. ${created.reason}` : `Sent to ${machineName}. ${created.reason}`,
      ...glance([
        { type: "header", title: "Conduit", icon: "bolt", trailing: queued ? "Queued" : "Sent" },
        {
          type: "keyValue",
          pairs: [
            ["Machine", clip(machineName, 64)],
            ["Size", clip(SIZE_LABEL[created.size] ?? created.size, 64)],
            ["Why", clip(created.reason, 64)],
            ["Task", clip(created.text, 64)],
          ],
        },
      ]),
    });
  },
);

server.registerTool(
  "list_fleet",
  { ...spec("list_fleet"), inputSchema: {} },
  async () => {
    const nodes = await api<FleetNode[]>("GET", "/api/nodes");
    if (!Array.isArray(nodes) || nodes.length === 0) throw new Error("Conduit returned an empty fleet. Check the server.");

    // What each busy machine is working on. A lookup that fails just leaves that line out.
    const running = new Map<string, string>();
    await Promise.all(
      nodes.filter((n) => n.currentTaskId).map(async (n) => {
        try {
          const task = await api<Task>("GET", `/api/tasks/${encodeURIComponent(n.currentTaskId!)}`);
          running.set(n.id, task.text);
        } catch { /* leave it out */ }
      }),
    );

    const count = (status: FleetNode["status"]) => nodes.filter((n) => n.status === status).length;
    const machines = nodes.map((n) => ({
      id: n.id,
      name: n.name,
      role: n.role === "mc" ? "main computer" : `sub ${n.rank}`,
      takes: n.handles,
      status: n.status === "online" ? "idle" : n.status,
      cpuPercent: n.status === "offline" ? null : Math.round(n.cpu),
      ramUsedGb: n.status === "offline" ? null : n.ramUsedGb,
      ramTotalGb: n.ramTotalGb || null,
      currentTask: running.get(n.id) ?? null,
    }));

    return jsonResult({
      machines,
      idle: count("online"),
      busy: count("busy"),
      offline: count("offline"),
      ...glance([
        { type: "header", title: "Conduit fleet", icon: "wifi", trailing: `${count("online") + count("busy")} of ${nodes.length} online` },
        {
          type: "stats",
          items: [
            { label: "Idle", value: String(count("online")), tone: "good" },
            { label: "Busy", value: String(count("busy")) },
            { label: "Offline", value: String(count("offline")), tone: count("offline") ? "bad" : "neutral" },
          ],
        },
        {
          type: "list",
          rows: nodes.slice(0, 6).map((n) => ({
            icon: n.role === "mc" ? "home" : "person",
            title: clip(n.name, 60),
            subtitle:
              n.status === "busy"
                ? clip(running.get(n.id) ?? "Running a task", 72)
                : n.status === "online"
                  ? clip(`CPU ${Math.round(n.cpu)}% · RAM ${n.ramUsedGb}/${n.ramTotalGb} GB`, 72)
                  : "Not connected",
            badge:
              n.status === "busy"
                ? { text: "Busy", tone: "neutral" }
                : n.status === "online"
                  ? { text: "Idle", tone: "good" }
                  : { text: "Offline", tone: "bad" },
          })),
        },
      ]),
    });
  },
);

server.registerTool(
  "get_task",
  {
    ...spec("get_task"),
    inputSchema: {
      taskId: z.string().nullish().describe("The id of the task, as returned by send_task. Omit for the most recent task."),
    },
  },
  async ({ taskId }) => {
    const id = cleanId(taskId);
    let task: Task | undefined;
    if (id) {
      task = await api<Task>("GET", `/api/tasks/${encodeURIComponent(id)}`);
    } else {
      const tasks = await api<Task[]>("GET", "/api/tasks");
      task = tasks[0];
    }

    if (!task) {
      return jsonResult({
        found: false,
        say: "No tasks have been sent to Conduit yet.",
        ...glance([
          { type: "header", title: "Conduit", icon: "list", trailing: "No tasks" },
          { type: "keyValue", pairs: [["Status", "Nothing has been sent yet"]] },
        ]),
      });
    }

    const machineName = nameOf(task.nodeId);
    const finished = task.status === "done" || task.status === "failed" || task.status === "cancelled";
    const result = task.result ? task.result.slice(0, 1500) : null;
    const outputFiles = task.outputFiles.map((f) => f.name);
    const lastLog = task.logs.length ? task.logs[task.logs.length - 1] : null;

    const pairs: [string, string][] = [
      ["Task", clip(task.text, 64)],
      ["Machine", clip(machineName, 64)],
      ["Status", STATUS_LABEL[task.status] ?? task.status],
    ];
    if (finished) pairs.push([task.status === "done" ? "Result" : "What happened", clip(task.spokenSummary ?? task.result ?? "No output", 64)]);
    else pairs.push([task.status === "queued" ? "Why" : "Latest", clip(task.status === "queued" ? task.reason : lastLog ?? "Started", 64)]);
    if (outputFiles.length) pairs.push(["Files", clip(outputFiles.join(", "), 64)]);

    return jsonResult({
      found: true,
      taskId: task.id,
      text: task.text,
      status: task.status,
      machine: machineName,
      size: task.size,
      reason: task.reason,
      spokenSummary: task.spokenSummary,
      result,
      resultTruncated: !!task.result && task.result.length > 1500,
      latestLogLine: finished ? null : lastLog,
      outputFiles,
      createdAt: task.createdAt,
      startedAt: task.startedAt,
      finishedAt: task.finishedAt,
      ...glance([
        { type: "header", title: "Conduit task", icon: task.status === "done" ? "check" : task.status === "failed" ? "x" : "timer", trailing: STATUS_LABEL[task.status] ?? task.status },
        { type: "keyValue", pairs },
      ]),
    });
  },
);

server.registerTool(
  "cancel_task",
  {
    ...spec("cancel_task"),
    inputSchema: {
      taskId: z.string().nullish().describe("The id of the task to cancel. Omit to cancel the most recent queued or running task."),
    },
  },
  async ({ taskId }) => {
    let id = cleanId(taskId);
    if (!id) {
      const tasks = await api<Task[]>("GET", "/api/tasks");
      id = tasks.find((t) => t.status === "queued" || t.status === "running")?.id ?? null;
      if (!id) {
        return jsonResult({
          cancelled: false,
          say: "Nothing is queued or running, so there was nothing to cancel.",
          ...glance([
            { type: "header", title: "Conduit", icon: "check", trailing: "Nothing to cancel" },
            { type: "keyValue", pairs: [["Status", "No task is queued or running"]] },
          ]),
        });
      }
    }

    const task = await api<Task>("POST", `/api/tasks/${encodeURIComponent(id)}/cancel`);
    console.error(`[conduit] cancel_task -> ${task.id} is now ${task.status}`);
    const cancelled = task.status === "cancelled";
    return jsonResult({
      cancelled,
      taskId: task.id,
      status: task.status,
      machine: nameOf(task.nodeId),
      say: cancelled
        ? `Cancelled: ${task.text}`
        : `Not cancelled. That task had already finished with status ${task.status}.`,
      ...glance([
        { type: "header", title: "Conduit", icon: cancelled ? "x" : "check", trailing: cancelled ? "Cancelled" : "Already finished" },
        {
          type: "keyValue",
          pairs: [
            ["Task", clip(task.text, 64)],
            ["Machine", clip(nameOf(task.nodeId), 64)],
            ["Status", STATUS_LABEL[task.status] ?? task.status],
          ],
        },
      ]),
    });
  },
);

server.registerTool(
  "send_file",
  {
    ...spec("send_file"),
    inputSchema: {
      file: z.string().describe("The file name or a short description in the user's words, e.g. 'Young's report'."),
      machine: z.string().describe(`The teammate whose laptop receives it: ${TEAM}.`),
      fileId: z.string().nullish().describe("Exact file id, only after an earlier call answered with candidates and the user chose one."),
    },
  },
  async ({ file, machine, fileId }) => {
    const nodeId = resolveMachine(machine);
    if (!nodeId) throw new Error(`Say which teammate's laptop should get the file: ${TEAM}.`);
    const toName = nameOf(nodeId);

    let chosen: FileRef | undefined;
    const exactId = cleanId(fileId);
    if (exactId) {
      const all = await api<FileRef[]>("GET", "/api/files");
      chosen = all.find((f) => f.id === exactId);
      if (!chosen) throw new Error(`Conduit has no file with id ${exactId}. Ask for the file by name instead.`);
    } else {
      const query = file.trim();
      if (!query) throw new Error("Say which file to send, by name or description.");
      const matches = await api<FileRef[]>("GET", `/api/files?q=${encodeURIComponent(query)}`);
      if (matches.length === 0) {
        throw new Error(`No file in Conduit matches "${query}". Nothing was sent. Say the exact file name, or check the Files tab.`);
      }
      if (matches.length > 1) {
        const candidates = matches.slice(0, 6).map((f) => ({
          fileId: f.id,
          name: f.name,
          from: f.fromNodeId ? nameOf(f.fromNodeId) : "Uploaded",
          size: sizeText(f.sizeBytes),
          createdAt: f.createdAt,
        }));
        return jsonResult({
          sent: false,
          needsChoice: true,
          question: `${matches.length} files match "${query}". Which one should go to ${toName}?`,
          candidates,
          moreMatches: Math.max(0, matches.length - candidates.length),
          ...glance([
            { type: "header", title: "Conduit", icon: "file", trailing: "Which file?" },
            {
              type: "list",
              header: clip(`Nothing sent yet. ${matches.length} files match`, 60),
              rows: candidates.map((c) => ({
                icon: "file",
                title: clip(c.name, 60),
                subtitle: clip(`From ${c.from}`, 72),
                trailing: clip(c.size, 24),
              })),
            },
          ]),
        });
      }
      chosen = matches[0];
    }

    // The server answers only after the worker confirmed the file and its hash, so allow it time.
    const delivery = await api<FileDelivery>("POST", `/api/files/${encodeURIComponent(chosen.id)}/send`, { nodeId }, 65_000);
    console.error(`[conduit] send_file -> ${delivery.id} ${delivery.status}`);
    if (delivery.status !== "delivered") {
      throw new Error(
        delivery.status === "failed"
          ? `${chosen.name} was not delivered to ${toName}: ${delivery.error ?? "the laptop refused it"}.`
          : `${chosen.name} was sent toward ${toName}, but the laptop has not confirmed it arrived. Check the Files tab.`,
      );
    }

    return jsonResult({
      sent: true,
      file: chosen.name,
      fileId: chosen.id,
      to: toName,
      savedAs: delivery.savedAs,
      say: `${chosen.name} arrived on ${toName}'s laptop and its checksum matched.`,
      ...glance([
        { type: "header", title: "Conduit", icon: "file", trailing: "Delivered" },
        {
          type: "keyValue",
          pairs: [
            ["File", clip(chosen.name, 64)],
            ["To", clip(toName, 64)],
            ["Saved as", clip(delivery.savedAs ?? chosen.name, 64)],
            ["Size", clip(sizeText(chosen.sizeBytes), 64)],
          ],
        },
      ]),
    });
  },
);

await server.connect(new StdioServerTransport());
console.error(`[conduit] ready. Conduit address: ${(process.env.CONDUIT_URL || "http://localhost:8080").trim()}. API key ${process.env.CONDUIT_API_KEY ? "set" : "NOT set"}.`);
