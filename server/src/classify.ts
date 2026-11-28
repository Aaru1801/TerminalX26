// Sizes a task as BT / MT / ST. Order: a size the user gave > the LLM (Claude) > keywords.
// Also finds a machine named in the text ("Young, refactor…") and spots allowlisted shell commands.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { isAllowedShell } from './allowlist.js';
import { MEMBERS } from './fleet.js';
import type { NewTask, NodeId, Size } from './types.js';

export interface Classification {
  size: Size;
  sizeSource: 'llm' | 'keywords' | 'user';
  kind: 'agent' | 'shell';
  nodeId: NodeId | null;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The machine the text addresses, if any. The earliest mention wins. */
export function namedNode(text: string): NodeId | null {
  const t = text.toLowerCase();
  let best: { id: NodeId; at: number } | null = null;
  for (const m of MEMBERS) {
    for (const alias of m.aliases) {
      const hit = new RegExp(`\\b${escape(alias)}\\b`).exec(t);
      if (hit && (!best || hit.index < best.at)) best = { id: m.id, at: hit.index };
    }
  }
  return best?.id ?? null;
}

/** "Small task: …", "this is a big job" → the size the user said out loud. */
export function spokenSize(text: string): Size | null {
  const t = text.toLowerCase();
  if (/\b(big|large|heavy|huge)\s+(task|job)\b/.test(t)) return 'BT';
  if (/\b(medium|mid-?size[d]?|normal)\s+(task|job)\b/.test(t)) return 'MT';
  if (/\b(small|quick|tiny|little|light)\s+(task|job)\b/.test(t)) return 'ST';
  return null;
}

const BT_WORDS = /\b(build|refactor|deploy|migrate|implement|scaffold|redesign|rewrite|set ?up|landing page|end[- ]to[- ]end)\b/;
const MT_WORDS = /\b(fix|debug|test|tests|unit tests?|write|add|update|review|bug|change|rename|improve|optimi[sz]e|document)\b/;
const ST_WORDS = /\b(summari[sz]e|summary|list|check|status|show|count|disk|version|read|what'?s|what is|how many|tell me|explain|find|look up|todo'?s?)\b/;

export function keywordSize(text: string): Size {
  const t = text.toLowerCase();
  if (BT_WORDS.test(t)) return 'BT';
  if (MT_WORDS.test(t)) return 'MT';
  if (ST_WORDS.test(t)) return 'ST';
  return t.split(/\s+/).length <= 8 ? 'ST' : 'MT';
}

// ---- LLM sizing (Claude). Off when no API credentials are set, or with CONDUIT_LLM=off.

const llmEnabled = () =>
  process.env.CONDUIT_LLM !== 'off' && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client: Anthropic | null = null;
export function claude(): Anthropic | null {
  if (!llmEnabled()) return null;
  // Voice needs a fast answer: give up after 6s and fall back to keywords instead of retrying.
  client ??= new Anthropic({ timeout: 6000, maxRetries: 0 });
  return client;
}

export const MODEL = process.env.CONDUIT_MODEL || 'claude-haiku-5-5';

const SizeAnswer = z.object({ size: z.enum(['BT', 'MT', 'ST']) });

const SIZE_PROMPT = `You size tasks for Conduit, which sends work to a fleet of computers that each run an AI coding agent.
Pick one size:
- BT (big): multi-step or heavy work, such as building a page or app, refactoring a module and running the tests, long builds, deployments.
- MT (medium): one focused job, such as writing unit tests for one file or fixing one bug.
- ST (small): quick, light work, such as summarizing a README, listing TODOs, checking disk usage or git status, answering a question.
When unsure between two sizes, pick the smaller one.`;

async function llmSize(text: string): Promise<Size | null> {
  const c = claude();
  if (!c) return null;
  try {
    const res = await c.messages.parse({
      model: MODEL,
      max_tokens: 2000,
      system: SIZE_PROMPT,
      messages: [{ role: 'user', content: `Task: ${text}` }],
      output_config: { effort: 'low', format: zodOutputFormat(SizeAnswer) },
    });
    if (res.stop_reason === 'refusal') return null;
    return res.parsed_output?.size ?? null;
  } catch (err) {
    if (err instanceof Anthropic.APIError) console.warn(`[classify] Claude returned ${err.status}; using keywords.`);
    else console.warn(`[classify] Claude call failed (${(err as Error).message}); using keywords.`);
    return null;
  }
}

export async function classify(input: NewTask): Promise<Classification> {
  const kind: 'agent' | 'shell' = input.kind ?? (isAllowedShell(input.text) ? 'shell' : 'agent');
  const nodeId = input.nodeId ?? namedNode(input.text);

  const userSize = input.size ?? spokenSize(input.text);
  if (userSize) return { size: userSize, sizeSource: 'user', kind, nodeId };
  if (kind === 'shell') return { size: 'ST', sizeSource: 'keywords', kind, nodeId };

  const fromLlm = await llmSize(input.text);
  if (fromLlm) return { size: fromLlm, sizeSource: 'llm', kind, nodeId };
  return { size: keywordSize(input.text), sizeSource: 'keywords', kind, nodeId };
}
