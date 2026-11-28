import { useEffect, useState } from 'react';
import type { Node, Task } from '../conduit/types';

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

export function clock(fromIso: string | null, to: number | string | null = Date.now()) {
  if (!fromIso) return '0:00';
  const end = typeof to === 'string' ? Date.parse(to) : to ?? Date.now();
  const s = Math.max(0, Math.round((end - Date.parse(fromIso)) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function since(iso: string, now = Date.now()) {
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const word = (n: number) => WORDS[n] ?? String(n);

function list(names: string[]) {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

/** One plain sentence about the whole fleet, e.g. "Young is working. Three machines are free." */
export function fleetSentence(nodes: Node[], tasks: Task[]) {
  const subs = nodes.filter((n) => n.role === 'sub');
  if (!subs.length) return 'Connecting to your machines…';
  const busy = subs.filter((n) => n.status === 'busy').map((n) => n.name);
  const free = subs.filter((n) => n.status === 'online').length;
  const off = subs.filter((n) => n.status === 'offline').length;
  const waiting = tasks.filter((t) => t.status === 'queued').length;
  const parts: string[] = [];
  if (busy.length) parts.push(`${list(busy)} ${busy.length === 1 ? 'is' : 'are'} working.`);
  if (!busy.length && free === subs.length) parts.push(`All ${word(free).toLowerCase()} machines are free.`);
  else if (free) parts.push(`${word(free)} ${free === 1 ? 'machine is' : 'machines are'} free.`);
  else parts.push('Nothing is free right now.');
  if (off) parts.push(`${word(off)} offline.`);
  if (waiting) parts.push(`${word(waiting)} ${waiting === 1 ? 'task is' : 'tasks are'} waiting.`);
  return parts.join(' ');
}

export function nodeState(n: Node) {
  if (n.status === 'offline') return { tone: 'bad' as const, word: 'Offline' };
  if (n.status === 'busy') return { tone: 'maybe' as const, word: 'Working' };
  return { tone: 'good' as const, word: n.role === 'mc' ? 'Listening' : 'Free' };
}

export const TASK_STATE = {
  queued: { tone: 'neutral' as const, word: 'Waiting' },
  running: { tone: 'maybe' as const, word: 'Running' },
  done: { tone: 'good' as const, word: 'Done' },
  failed: { tone: 'bad' as const, word: 'Failed' },
  cancelled: { tone: 'neutral' as const, word: 'Cancelled' },
};

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Working late.' : h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
}

export function takesWords(n: Node) {
  if (n.role === 'mc') return 'Sizes each task and hands it out';
  return `Takes ${n.handles.map((s) => ({ BT: 'big', MT: 'medium', ST: 'small' })[s]).join(' and ')} tasks`;
}
