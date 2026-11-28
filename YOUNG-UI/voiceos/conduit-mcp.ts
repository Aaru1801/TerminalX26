/**
 * Conduit MCP server for VoiceOS.
 *
 * VoiceOS calls these tools when you speak ("have Young build a landing page", "what's running?").
 * Each tool talks to the master computer's REST API (TEAM_PROMPT §6) and returns a short sentence
 * that VoiceOS reads back.
 *
 * VoiceOS: Settings → Integrations → Custom Integrations → Add, launch command (use full paths):
 *   <node> <YOUNG-UI>/node_modules/tsx/dist/cli.mjs <YOUNG-UI>/voiceos/conduit-mcp.ts --api http://aarav-b:8080
 *
 * stdio transport: never write to stdout except through the MCP transport (use console.error for logs).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { Node, NodeId, Size, Task } from "../src/types";

const argApi = process.argv.indexOf("--api");
const API = (argApi > -1 ? process.argv[argApi + 1] : process.env.CONDUIT_API_URL ?? "http://localhost:8080").replace(/\/$/, "");

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(API + path, { ...init, signal: ctrl.signal, headers: { "Content-Type": "application/json" } });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const SIZE_FROM_WORD: Record<string, Size> = { big: "BT", medium: "MT", small: "ST" };
const WORD: Record<Size, string> = { BT: "big", MT: "medium", ST: "small" };

/** "aarav d", "Aarav-D", "young's machine", "sub 2", "the master" → node id */
function resolveMachine(name: string | undefined, nodes: Node[]): Node | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase().replace(/['’]s\b|machine|computer|laptop|the\b/g, "").replace(/[^a-z0-9 ]/g, " ").trim();
  if (/^(master|mc|main)$/.test(n)) return nodes.find((x) => x.id === "mc");
  const sub = n.match(/sub\s*(\d)/);
  if (sub) return nodes.find((x) => x.id === (`sub${sub[1]}` as NodeId));
  const exact = nodes.find((x) => x.name.toLowerCase() === n || x.name.toLowerCase().replace(/\s/g, "") === n.replace(/\s/g, ""));
  if (exact) return exact;
  if (/^aarav$/.test(n)) return undefined; // ambiguous between Aarav B and Aarav D
  return nodes.find((x) => x.name.toLowerCase().startsWith(n) || n.startsWith(x.name.toLowerCase().split(" ")[0]));
}

function findTask(tasks: Task[], hint?: string, statuses?: Task["status"][]) {
  const pool = statuses ? tasks.filter((t) => statuses.includes(t.status)) : tasks;
  if (!hint) return pool[0]; // newest first
  const h = hint.toLowerCase();
  return pool.find((t) => t.text.toLowerCase().includes(h)) ?? pool.find((t) => h.split(/\s+/).some((w) => w.length > 3 && t.text.toLowerCase().includes(w)));
}

const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });
const fail = (e: unknown) =>
  text(`I couldn't reach the Conduit master at ${API}. Is it running? (${e instanceof Error ? e.message : String(e)})`);

const server = new McpServer({ name: "conduit", version: "1.0.0" });

server.tool(
  "assign_task",
  "Give the Conduit fleet a task to run on one of the team's computers. Use this whenever the user asks a machine (or 'the fleet') to do something, e.g. 'have Young build a landing page', 'small task: summarize the README', 'send to Randeep: check disk usage'. Conduit picks the right machine unless one is named.",
  {
    task: z.string().describe("What to do, in the user's words, without the machine name. e.g. 'build a landing page for Conduit'"),
    machine: z.string().optional().describe("Machine to send it to if the user named one: Young, Arnav, Randeep, Aarav D, or Aarav B (master)"),
    difficulty: z.enum(["big", "medium", "small"]).optional().describe("Only if the user said how big the task is"),
  },
  async ({ task, machine, difficulty }) => {
    try {
      const nodes = await api<Node[]>("/api/nodes");
      const target = resolveMachine(machine, nodes);
      if (machine && !target) return text(`I don't know a machine called "${machine}". The fleet is ${nodes.map((n) => n.name).join(", ")}.`);
      const t = await api<Task>("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ text: task, source: "voice", ...(target ? { nodeId: target.id } : {}), ...(difficulty ? { size: SIZE_FROM_WORD[difficulty] } : {}) }),
      });
      const who = nodes.find((n) => n.id === t.nodeId)?.name;
      return text(
        t.status === "queued"
          ? `Queued as a ${WORD[t.size]} task. ${t.reason}`
          : `Sent to ${who} as a ${WORD[t.size]} task. I'll have the result when it's done.`,
      );
    } catch (e) {
      return fail(e);
    }
  },
);

server.tool(
  "fleet_status",
  "Say how the Conduit fleet is doing: which machines are online, busy or offline, and what each busy one is working on. Use for 'how's the fleet', 'status', 'what's Young doing'.",
  { machine: z.string().optional().describe("Only report this machine, if the user named one") },
  async ({ machine }) => {
    try {
      const [nodes, tasks] = await Promise.all([api<Node[]>("/api/nodes"), api<Task[]>("/api/tasks")]);
      const describe = (n: Node) => {
        const cur = tasks.find((t) => t.id === n.currentTaskId);
        if (n.status === "offline") return `${n.name} is offline.`;
        if (cur) return `${n.name} is working on "${cur.text}".`;
        return `${n.name} is idle.`;
      };
      if (machine) {
        const n = resolveMachine(machine, nodes);
        return text(n ? `${describe(n)} CPU at ${n.cpu} percent.` : `I don't know a machine called "${machine}".`);
      }
      const subs = nodes.filter((n) => n.role === "sub");
      const online = subs.filter((n) => n.status !== "offline").length;
      const queued = tasks.filter((t) => t.status === "queued").length;
      return text(`${online} of ${subs.length} machines online. ${subs.map(describe).join(" ")}${queued ? ` ${queued} task${queued > 1 ? "s" : ""} waiting.` : ""}`);
    } catch (e) {
      return fail(e);
    }
  },
);

server.tool(
  "who_is_free",
  "List which Conduit machines are idle right now and could take a task.",
  {},
  async () => {
    try {
      const nodes = await api<Node[]>("/api/nodes");
      const idle = nodes.filter((n) => n.role === "sub" && n.status === "online");
      return text(idle.length ? `${idle.map((n) => `${n.name} (${n.handles.map((s) => WORD[s]).join("/")} tasks)`).join(", ")} ${idle.length === 1 ? "is" : "are"} free.` : "Nobody is free right now. New tasks will queue.");
    } catch (e) {
      return fail(e);
    }
  },
);

server.tool(
  "task_result",
  "Read back the result of a Conduit task. Without a hint, uses the most recently finished task. Use for 'what did Young find', 'is the build done', 'read me the result'.",
  { task: z.string().optional().describe("A few words from the task, e.g. 'readme' or 'landing page'") },
  async ({ task }) => {
    try {
      const tasks = await api<Task[]>("/api/tasks");
      const t = findTask(tasks, task, task ? undefined : ["done", "failed"]);
      if (!t) return text(task ? `I couldn't find a task about "${task}".` : "No task has finished yet.");
      if (t.status === "running") return text(`"${t.text}" is still running.`);
      if (t.status === "queued") return text(`"${t.text}" is still waiting for a machine.`);
      return text(t.spokenSummary ?? t.result ?? `"${t.text}" ${t.status}.`);
    } catch (e) {
      return fail(e);
    }
  },
);

server.tool(
  "cancel_task",
  "Cancel a running or queued Conduit task. Without a hint, cancels the most recent one.",
  { task: z.string().optional().describe("A few words from the task to cancel") },
  async ({ task }) => {
    try {
      const tasks = await api<Task[]>("/api/tasks");
      const t = findTask(tasks, task, ["running", "queued"]);
      if (!t) return text("There's nothing running to cancel.");
      await api<Task>(`/api/tasks/${t.id}/cancel`, { method: "POST" });
      return text(`Cancelled "${t.text}".`);
    } catch (e) {
      return fail(e);
    }
  },
);

server.tool(
  "list_recent_tasks",
  "List the last few Conduit tasks with where they ran and their status.",
  { count: z.number().int().min(1).max(10).optional().describe("How many, default 3") },
  async ({ count }) => {
    try {
      const [nodes, tasks] = await Promise.all([api<Node[]>("/api/nodes"), api<Task[]>("/api/tasks")]);
      const items = tasks.slice(0, count ?? 3).map((t) => `"${t.text}" on ${nodes.find((n) => n.id === t.nodeId)?.name ?? "no machine yet"}, ${t.status}`);
      return text(items.length ? items.join(". ") + "." : "No tasks yet.");
    } catch (e) {
      return fail(e);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`[conduit-mcp] ready, master at ${API}`);
