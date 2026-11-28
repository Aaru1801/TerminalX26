// The 1–2 sentences read aloud when a task ends. Claude when available, otherwise the first line of the result.

import { claude, MODEL } from './classify.js';
import { member } from './fleet.js';
import type { Task } from './types.js';

const firstLine = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s`]+/, '').trim())
    .find(Boolean) ?? '';

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

export function fallbackSummary(task: Task): string {
  const who = task.nodeId ? member(task.nodeId).name : 'Conduit';
  if (task.status === 'failed') {
    const err = firstLine(task.result ?? '');
    return clip(`${who} couldn't finish "${clip(task.text, 60)}".${err ? ` ${err}` : ''}`, 220);
  }
  const line = firstLine(task.result ?? '');
  return clip(line ? `${who} finished. ${line}` : `${who} finished "${clip(task.text, 80)}".`, 220);
}

const PROMPT = `You write what a voice assistant says out loud when a computer finishes a task.
Write one or two short spoken sentences, at most 35 words. Start with the machine's name.
Say the outcome a listener cares about (numbers, pass or fail, what was made). No markdown, no lists, no file paths unless essential, no code.`;

export async function spokenSummary(task: Task): Promise<string> {
  const c = claude();
  if (!c || !task.result) return fallbackSummary(task);
  const who = task.nodeId ? member(task.nodeId).name : 'Conduit';
  try {
    const res = await c.messages.create({
      model: MODEL,
      max_tokens: 2000,
      system: PROMPT,
      output_config: { effort: 'low' },
      messages: [
        {
          role: 'user',
          content: `Machine: ${who}\nTask: ${task.text}\nStatus: ${task.status}\nOutput (may be cut short):\n${task.result.slice(-6000)}`,
        },
      ],
    });
    if (res.stop_reason === 'refusal') return fallbackSummary(task);
    const text = res.content
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join(' ')
      .trim();
    return text ? clip(text, 300) : fallbackSummary(task);
  } catch {
    return fallbackSummary(task);
  }
}
