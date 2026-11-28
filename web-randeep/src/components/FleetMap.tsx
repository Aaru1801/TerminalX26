import { useLayoutEffect, useRef, useState } from 'react';
import { SquareTerminal } from 'lucide-react';
import type { Node, NodeId, Task } from '../conduit/types';
import { SIZE_WORD } from '../conduit/types';
import type { Dispatch } from '../conduit/useConduit';
import { clock, nodeState, since, takesWords, useNow } from './format';
import { Pill } from './ui';

function Bar({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="bar">
      <span className="bar-label">{label}</span>
      <span className="bar-track" aria-hidden="true">
        <span className="bar-fill" style={{ transform: `scaleX(${Math.min(1, Math.max(0, value / 100))})` }} />
      </span>
      <span className="bar-value mono">{text}</span>
    </div>
  );
}

function MachineCard({ node, tasks, now, cardRef }: {
  node: Node;
  tasks: Task[];
  now: number;
  cardRef: (el: HTMLElement | null) => void;
}) {
  const st = nodeState(node);
  const current = node.currentTaskId ? tasks.find((t) => t.id === node.currentTaskId) : undefined;
  const queued = tasks
    .filter((t) => t.status === 'queued' && (node.role === 'mc' || t.nodeId === node.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const last = current?.logs[current.logs.length - 1];

  return (
    <article ref={cardRef} className={`machine card is-${node.status} ${node.role === 'mc' ? 'is-mc' : ''}`} aria-label={`${node.name}, ${st.word}`}>
      <header className="machine-head">
        <div>
          <h3 className="machine-name">{node.name}</h3>
          <p className="machine-sub">
            <span className="mono">{node.role === 'mc' ? 'MC' : `Sub ${node.rank}`}</span> {takesWords(node)}
          </p>
        </div>
        <Pill tone={st.tone}>{st.word}</Pill>
      </header>

      {current ? (
        <div className="doing">
          <p className="doing-text">{current.text}</p>
          <p className="doing-meta">
            <span className="mono">{clock(current.startedAt, now)}</span>
            <span>{SIZE_WORD[current.size]} task</span>
          </p>
          {last && (
            <p className="doing-log">
              <SquareTerminal size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{last}</span>
            </p>
          )}
        </div>
      ) : node.status === 'offline' ? (
        <p className="machine-idle">Last heard from {since(node.lastSeen, now)}.</p>
      ) : (
        <p className="machine-idle">{node.role === 'mc' ? 'Ready for your next request.' : 'Idle'}</p>
      )}

      {queued.length > 0 && (
        <p className="machine-next">
          {node.role === 'mc' ? 'Holding' : 'Next'}: <span>{queued[0].text}</span>
          {queued.length > 1 && <em> and {queued.length - 1} more</em>}
        </p>
      )}

      {node.status !== 'offline' && (
        <div className="bars">
          <Bar label="CPU" value={node.cpu} text={`${Math.round(node.cpu)}%`} />
          <Bar label="RAM" value={(node.ramUsedGb / node.ramTotalGb) * 100} text={`${Math.round(node.ramUsedGb)}/${node.ramTotalGb} GB`} />
        </div>
      )}
    </article>
  );
}

interface Link {
  id: NodeId;
  d: string;
  busy: boolean;
}

export function FleetMap({ nodes, tasks, dispatch }: { nodes: Node[]; tasks: Task[]; dispatch: Dispatch | null }) {
  const now = useNow(1000);
  const wrap = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<NodeId, HTMLElement>());
  const pulse = useRef<HTMLSpanElement>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const mc = nodes.find((n) => n.role === 'mc');
  const subs = nodes.filter((n) => n.role === 'sub');
  const busyKey = subs.map((s) => s.status).join();

  // Draw a line from the MC to every sub, side by side on wide screens and as a trunk on phones.
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const m = cards.current.get('mc')?.getBoundingClientRect();
      if (!m) return;
      const next: Link[] = [];
      for (const s of subs) {
        const r = cards.current.get(s.id)?.getBoundingClientRect();
        if (!r) continue;
        const sideBySide = r.left > m.right;
        let d: string;
        if (sideBySide) {
          const x0 = m.right - box.left, y0 = m.top + m.height / 2 - box.top;
          const x1 = r.left - box.left, y1 = r.top + Math.min(44, r.height / 2) - box.top;
          const mid = (x0 + x1) / 2;
          d = `M${x0},${y0} C${mid},${y0} ${mid},${y1} ${x1},${y1}`;
        } else {
          const x = m.left + 22 - box.left, y0 = m.bottom - box.top;
          const x1 = r.left - box.left, y1 = r.top + 30 - box.top;
          d = `M${x},${y0} L${x},${y1 - 10} Q${x},${y1} ${x + 10},${y1} L${x1},${y1}`;
        }
        next.push({ id: s.id, d, busy: s.status === 'busy' });
      }
      setLinks(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes.length, busyKey]);

  // The handoff: a dot runs along the line to the machine that took the task.
  useLayoutEffect(() => {
    if (!dispatch || !pulse.current) return;
    const link = links.find((l) => l.id === dispatch.nodeId);
    const target = cards.current.get(dispatch.nodeId);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ping = () =>
      target?.animate(
        [{ boxShadow: '0 0 0 0 color-mix(in srgb, var(--accent) 45%, transparent)' }, { boxShadow: '0 0 0 10px transparent' }],
        { duration: 800, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    if (!link || reduced) {
      ping();
      return;
    }
    const p = pulse.current;
    p.style.offsetPath = `path('${link.d}')`;
    const a = p.animate(
      [
        { offsetDistance: '0%', opacity: 0 },
        { offsetDistance: '8%', opacity: 1 },
        { offsetDistance: '92%', opacity: 1 },
        { offsetDistance: '100%', opacity: 0 },
      ],
      { duration: 900, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' },
    );
    a.onfinish = ping;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const setRef = (id: NodeId) => (el: HTMLElement | null) => {
    if (el) cards.current.set(id, el);
    else cards.current.delete(id);
  };

  return (
    <div className="fleet" ref={wrap}>
      <svg className="links" aria-hidden="true">
        {links.map((l) => (
          <path key={l.id} d={l.d} className={l.busy ? 'is-busy' : ''} />
        ))}
      </svg>
      <span className="handoff" ref={pulse} aria-hidden="true" />
      <div className="fleet-mc">{mc && <MachineCard node={mc} tasks={tasks} now={now} cardRef={setRef(mc.id)} />}</div>
      <div className="fleet-subs">
        {subs.map((n) => (
          <MachineCard key={n.id} node={n} tasks={tasks} now={now} cardRef={setRef(n.id)} />
        ))}
      </div>
    </div>
  );
}
