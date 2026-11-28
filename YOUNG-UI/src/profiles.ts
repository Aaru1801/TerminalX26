// Frontend-only machine profiles: the "why this machine" content on each machine page.
// The API's Node type has no hardware details, so fill in each person's real specs here.
import type { NodeId } from "./types";

export interface Profile {
  role: string;
  tagline: string;
  specs: Array<[string, string]>;
  why: string[];
  bestFor: string[];
}

export const PROFILES: Record<NodeId, Profile> = {
  mc: {
    role: "Master computer",
    tagline: "Hears every request, sizes it, and routes it to the right machine.",
    specs: [
      ["Device", "Laptop (edit in profiles.ts)"],
      ["Runs", "MC server, classifier, router, queue"],
      ["Network", "Cloudflare tunnel, workers dial in"],
    ],
    why: [
      "Stays free of heavy work so routing decisions are instant.",
      "Single source of truth: every worker connects to it, no port forwarding.",
      "Explains every routing decision so you always know why a task landed where it did.",
    ],
    bestFor: ["Classifying tasks", "Routing and spill rules", "Queueing when the fleet is busy"],
  },
  sub1: {
    role: "Strongest worker",
    tagline: "The heavy lifter. Multi-step builds and refactors go here.",
    specs: [
      ["Device", "High-end laptop (edit in profiles.ts)"],
      ["CPU", "Most cores in the fleet"],
      ["Memory", "32 GB"],
    ],
    why: [
      "Most CPU and memory in the fleet, so long agent runs and builds finish fastest.",
      "Can hold a full project, dev server and test suite in memory at once.",
      "Keeping big tasks here stops them from blocking quick requests on lighter machines.",
    ],
    bestFor: ["Building features and pages", "Refactor + run the test suite", "Long builds"],
  },
  sub2: {
    role: "Strong worker",
    tagline: "Focused, single-job work: tests, bug fixes, small features.",
    specs: [
      ["Device", "Laptop (edit in profiles.ts)"],
      ["CPU", "Mid-to-high core count"],
      ["Memory", "16 GB"],
    ],
    why: [
      "Plenty of power for one focused job without tying up the strongest machine.",
      "Backup for big tasks: BT spills here when Young is busy.",
      "Fast turnaround on the work you ask for most often.",
    ],
    bestFor: ["Writing unit tests", "Fixing a specific bug", "Small, scoped changes"],
  },
  sub3: {
    role: "Lighter worker",
    tagline: "Quick answers: summaries, lookups, status checks.",
    specs: [
      ["Device", "Laptop (edit in profiles.ts)"],
      ["CPU", "Everyday laptop"],
      ["Memory", "8 GB"],
    ],
    why: [
      "Small tasks don't need big hardware, so this keeps strong machines free.",
      "Shares small tasks round-robin with Aarav D, so quick requests never wait.",
      "Low power draw for jobs that finish in seconds.",
    ],
    bestFor: ["Summarize a file or commits", "List TODOs", "Disk / status checks"],
  },
  sub4: {
    role: "Lightest worker",
    tagline: "First stop for small tasks when the fleet is busy.",
    specs: [
      ["Device", "Laptop (edit in profiles.ts)"],
      ["CPU", "Everyday laptop"],
      ["Memory", "8 GB"],
    ],
    why: [
      "Takes the lightest jobs so every other machine stays available.",
      "First in line when small tasks spill, so they never land on the strongest machine.",
      "Shares small tasks round-robin with Randeep.",
    ],
    bestFor: ["Quick lookups", "Reading and summarizing", "Shell status commands"],
  },
};

export const NODE_ORDER: NodeId[] = ["mc", "sub1", "sub2", "sub3", "sub4"];
