// The fleet, in one file. To re-rank the team or change who takes what, edit only this file.
// The order is the team's choice, not a benchmark. RAM here is a placeholder: the real figure
// arrives from each worker when it connects.
import type { NodeId, Size } from "./types.js";

export interface FleetMember {
  id: NodeId;
  /** Name shown in the UI and spoken in summaries. */
  name: string;
  person: string;
  hardware: string;
  role: "mc" | "sub";
  rank: number;
  handles: Size[];
  ramTotalGb: number;
  /** Spellings speech-to-text may produce. A bare "Aarav" is ambiguous, so it is never an alias. */
  aliases: string[];
}

export const FLEET: FleetMember[] = [
  {
    id: "mc", name: "Aarav B", person: "Aarav Bhargava", hardware: "M3 Pro MacBook, 36 GB",
    role: "mc", rank: 0, handles: [], ramTotalGb: 36,
    aliases: ["aarav b", "aarav bee", "aarav bhargava", "the main computer", "the mc"],
  },
  {
    id: "sub1", name: "Young", person: "Young", hardware: "Core 9 270H, 32 GB, RTX 5060 laptop",
    role: "sub", rank: 1, handles: ["BT"], ramTotalGb: 32,
    aliases: ["young"],
  },
  {
    id: "sub2", name: "Arnav", person: "Arnav", hardware: "Core Ultra 7 256V, 16 GB",
    role: "sub", rank: 2, handles: ["MT"], ramTotalGb: 16,
    aliases: ["arnav", "arnab"],
  },
  {
    id: "sub3", name: "Randeep", person: "Randeep", hardware: "Ryzen 7 7735HS, RTX 4050 laptop",
    role: "sub", rank: 3, handles: ["ST"], ramTotalGb: 0,
    aliases: ["randeep", "ran deep", "randip"],
  },
  {
    id: "sub4", name: "Aarav D", person: "Aarav Dhamija", hardware: "M5, 24 GB",
    role: "sub", rank: 4, handles: ["ST"], ramTotalGb: 24,
    aliases: ["aarav d", "aarav dee", "aarav dhamija"],
  },
];

/** A first name shared by two machines. Addressing it alone pins nothing. */
export const AMBIGUOUS_NAMES = ["aarav"];

/**
 * Routing order by size. Only idle, online machines are used.
 * BT and MT walk their list in order. ST alternates between `alternate`, then spills down `spill`.
 * The MC is in no list: it takes a task only when named, and only while it runs a worker.
 */
export const ROUTES: {
  BT: NodeId[];
  MT: NodeId[];
  ST: { alternate: [NodeId, NodeId]; spill: NodeId[] };
} = {
  BT: ["sub1", "sub2"],
  MT: ["sub2", "sub1", "sub3"],
  ST: { alternate: ["sub3", "sub4"], spill: ["sub2", "sub1"] },
};

export const NODE_IDS: NodeId[] = FLEET.map((m) => m.id);

export const SIZE_LABEL: Record<Size, string> = {
  BT: "Big task",
  MT: "Medium task",
  ST: "Small task",
};
