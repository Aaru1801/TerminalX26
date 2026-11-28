// Voice command engine for the web app. Questions, navigation and cancel are answered here; tasks and
// file commands go to the master computer's /api/commands. voiceOS uses the team integration in conduit/voiceos.
import type { AppCtx } from "./App";
import { go } from "./router";
import type { Node, NodeId, Size, Task } from "./types";

export type CommandResult = { reply: string; task?: Task; intent: string };

const WORD: Record<Size, string> = { BT: "big", MT: "medium", ST: "small" };
const NAMES = "young|arnav|randeep|aarav\\s*d|aarav\\s*b|master";

function machineByName(raw: string, nodes: Node[]): Node | undefined {
  const n = raw.toLowerCase().replace(/['’]s\b/, "").trim();
  if (/^master$/.test(n)) return nodes.find((x) => x.id === "mc");
  return nodes.find((x) => x.name.toLowerCase().replace(/\s/g, "") === n.replace(/\s/g, ""));
}

function findTask(tasks: Task[], hint: string | undefined, statuses: Task["status"][]) {
  const pool = tasks.filter((t) => statuses.includes(t.status));
  if (!hint) return pool[0];
  const h = hint.toLowerCase().trim();
  return pool.find((t) => t.text.toLowerCase().includes(h)) ?? pool.find((t) => h.split(/\s+/).some((w) => w.length > 3 && t.text.toLowerCase().includes(w)));
}

export async function runCommand(raw: string, ctx: AppCtx, opts: { source: "voice" | "text"; toggleSpeak?: (on?: boolean) => void }): Promise<CommandResult> {
  const text = raw.trim().replace(/[.!?]+$/, "");
  const t = text.toLowerCase().replace(/^(hey |ok |okay )?conduit[, ]*/, "");
  const nodes = ctx.nodes;
  const subs = nodes.filter((n) => n.role === "sub");

  // --- navigation: "open Young", "go to overview", "show the timeline"
  const nav = t.match(new RegExp(`^(open|show( me)?|go to|switch to)\\s+(${NAMES}|overview|home|dashboard|connect|settings)(['’]s)?( machine| page)?$`));
  if (nav) {
    const target = nav[3];
    if (/overview|home|dashboard/.test(target)) return go({ page: "home" }), { intent: "navigate", reply: "Here's the overview." };
    if (/connect|settings/.test(target)) return go({ page: "connect" }), { intent: "navigate", reply: "Here's how to connect a machine." };
    const n = machineByName(target, nodes);
    if (n) return go({ page: "machine", id: n.id }), { intent: "navigate", reply: `Opening ${n.name}.` };
  }

  // --- status questions
  if (/^(who('| i)?s|which machines? (is|are)) (free|idle|available)/.test(t) || /anyone free/.test(t)) {
    const idle = subs.filter((n) => n.status === "online").map((n) => n.name);
    return { intent: "free", reply: idle.length ? `${idle.join(", ")} ${idle.length === 1 ? "is" : "are"} free.` : "Nobody is free. New tasks will queue." };
  }
  if (/^(what('| i)?s (running|happening|going on)|status|fleet status|how('| i)?s the fleet)/.test(t)) {
    const running = ctx.tasks.filter((x) => x.status === "running");
    const queued = ctx.tasks.filter((x) => x.status === "queued").length;
    const online = subs.filter((n) => n.status !== "offline").length;
    const parts = running.map((x) => `${nodes.find((n) => n.id === x.nodeId)?.name} is on "${x.text}"`);
    return {
      intent: "status",
      reply: `${online} of ${subs.length} online. ${parts.length ? parts.join(", ") + "." : "Nothing running."}${queued ? ` ${queued} waiting.` : ""}`,
    };
  }
  const doing = t.match(new RegExp(`^what('| i)?s (${NAMES}) (doing|working on|up to)`));
  if (doing) {
    const n = machineByName(doing[2], nodes);
    const cur = n && ctx.tasks.find((x) => x.id === n.currentTaskId);
    return { intent: "status", reply: !n ? "I don't know that machine." : n.status === "offline" ? `${n.name} is offline.` : cur ? `${n.name} is working on "${cur.text}".` : `${n.name} is idle.` };
  }

  // --- results: "read me the result", "what did Randeep find", "is the build done"
  const result = t.match(/^(read( me)? (the )?(last )?result|what did (\w+( \w)?) (find|say|do)|is (the )?(.+) done|result( of| for)? (.+))/);
  if (result) {
    const hint = result[9] ?? result[12];
    const who = result[5] ? machineByName(result[5], nodes) : undefined;
    const pool = ctx.tasks.filter((x) => !who || x.nodeId === who.id);
    const tk = findTask(pool, hint, hint ? ["done", "failed", "running", "queued"] : ["done", "failed"]);
    if (!tk) return { intent: "result", reply: "No finished task yet." };
    if (tk.status === "running" || tk.status === "queued") return { intent: "result", reply: `"${tk.text}" is still ${tk.status}.` };
    return { intent: "result", reply: tk.spokenSummary ?? tk.result ?? `"${tk.text}" ${tk.status}.` };
  }

  // --- cancel: "cancel that", "stop the build", "cancel Young's task"
  const cancel = t.match(new RegExp(`^(cancel|stop|kill|abort)( that| it| the last( task)?| everything| (${NAMES})(['’]s)? task| the (.+))?$`));
  if (cancel) {
    if (cancel[2]?.trim() === "everything") {
      const live = ctx.tasks.filter((x) => x.status === "running" || x.status === "queued");
      live.forEach((x) => ctx.cancel(x.id));
      return { intent: "cancel", reply: live.length ? `Cancelled ${live.length} task${live.length > 1 ? "s" : ""}.` : "Nothing to cancel." };
    }
    const who = cancel[4] ? machineByName(cancel[4], nodes) : undefined;
    const tk = who ? ctx.tasks.find((x) => x.id === who.currentTaskId) : findTask(ctx.tasks, cancel[7], ["running", "queued"]);
    if (!tk) return { intent: "cancel", reply: who ? `${who.name} isn't running anything.` : "There's nothing running to cancel." };
    ctx.cancel(tk.id);
    return { intent: "cancel", reply: `Cancelled "${tk.text}".` };
  }

  // --- demo controls: "take Arnav offline", "bring Arnav back"
  const off = t.match(new RegExp(`^(take|put|knock) (${NAMES}) offline$|^bring (${NAMES}) (back|online)( online)?$`));
  if (off && ctx.backend?.toggleOffline) {
    const n = machineByName(off[2] ?? off[3], nodes);
    if (n && n.role === "sub") {
      const wantOff = !!off[2];
      if ((n.status === "offline") !== wantOff) ctx.backend.toggleOffline(n.id);
      return { intent: "offline", reply: wantOff ? `${n.name} is offline. Its work will reroute.` : `${n.name} is back online.` };
    }
  }

  // --- spoken replies on/off
  if (/^(mute|be quiet|stop talking|silence)/.test(t)) return opts.toggleSpeak?.(false), { intent: "speak", reply: "Okay, I'll stay quiet." };
  if (/^(unmute|talk to me|speak( up)?|turn (on )?voice)/.test(t)) return opts.toggleSpeak?.(true), { intent: "speak", reply: "Voice replies are on." };

  // --- file commands: "send Young's report to Arnav". The master finds the file and delivers it, so pass the
  // sentence unchanged: taking "to Arnav" as the target machine below would turn it into a task for Arnav.
  if (new RegExp(`^(?:please\\s+)?(?:send|share|forward|deliver|copy|give)\\s+(?!(?:this|it|that)\\s+to\\b).+\\s+(?:over\\s+)?to\\s+(${NAMES})(?:['’]s (?:laptop|machine|computer))?$`, "i").test(text)) {
    const created = await ctx.send({ text, source: opts.source });
    if (!created) return { intent: "file", reply: "I couldn't reach the master computer." };
    if (typeof created === "string") return { intent: "file", reply: created }; // "Sent report.md to Arnav."
    const who = nodes.find((n) => n.id === created.nodeId)?.name;
    return { intent: "task", task: created, reply: created.status === "queued" ? `Queued. ${created.reason}` : `Sending that to ${who}.` };
  }

  // --- otherwise: it's a task. Pull out an explicit machine and size.
  let task = text;
  let nodeId: NodeId | undefined;
  let size: Size | undefined;
  const lead = task.match(new RegExp(`^(?:(?:send|give|assign)(?: (?:this|it))? to|have|ask|tell|get)\\s+(${NAMES})(?:['’]s machine)?\\s*(?:to\\s+|[,:]\\s*)?`, "i"))
    ?? task.match(new RegExp(`^(${NAMES})\\s*[,:]\\s*`, "i"));
  if (lead) {
    nodeId = machineByName(lead[1], nodes)?.id;
    task = task.slice(lead[0].length);
  }
  const trail = task.match(new RegExp(`\\s+(?:on|to)\\s+(${NAMES})(?:['’]s machine)?$`, "i"));
  if (!nodeId && trail) {
    nodeId = machineByName(trail[1], nodes)?.id;
    task = task.slice(0, trail.index);
  }
  const sz = task.match(/^(big|large|heavy|medium|small|quick|tiny) task\s*[:,-]?\s*/i);
  if (sz) {
    size = /big|large|heavy/i.test(sz[1]) ? "BT" : /medium/i.test(sz[1]) ? "MT" : "ST";
    task = task.slice(sz[0].length);
  }
  task = task.charAt(0).toUpperCase() + task.slice(1);
  if (!task) return { intent: "none", reply: "What should the fleet do?" };

  const created = await ctx.send({ text: task, source: opts.source, ...(nodeId ? { nodeId } : {}), ...(size ? { size } : {}) });
  if (!created) return { intent: "task", reply: "I couldn't reach the master computer." };
  // The master answered with text instead of a task, such as a sent file.
  if (typeof created === "string") return { intent: "task", reply: created };
  const who = nodes.find((n) => n.id === created.nodeId)?.name;
  return {
    intent: "task",
    task: created,
    reply: created.status === "queued" ? `Queued as a ${WORD[created.size]} task. ${created.reason}` : `Sending that to ${who} as a ${WORD[created.size]} task.`,
  };
}

export const EXAMPLE_COMMANDS = [
  "Have Young build a landing page",
  "Small task: summarize the README",
  "What's running?",
  "Who's free?",
  "Open Arnav",
  "Cancel that",
  "Read me the last result",
  "Take Arnav offline",
];
