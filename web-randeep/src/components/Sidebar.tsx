import { Moon, Sun } from 'lucide-react';
import type { Node, NodeId, Task } from '../conduit/types';
import type { Mode } from '../conduit/useConduit';
import { nodeState } from './format';
import { StatusDot } from './ui';

/** The Conduit mark: an inked swirl on a lime coin, the path a spoken task travels. */
export function Swirl({ className = 'logo' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="#c6f24e" stroke="#1f1c17" strokeWidth="2" />
      <path d="M8 19c3-7 9-9 11-5s-4 6-5 2 5-8 10-5" fill="none" stroke="#1f1c17" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export const Logo = () => <Swirl />;

export function linkWords(mode: Mode, linkUp: boolean) {
  if (mode === 'live') return linkUp ? { tone: 'good' as const, text: 'Live through Cloudflare' } : { tone: 'bad' as const, text: 'Reconnecting to the MC' };
  if (mode === 'practice') return { tone: 'neutral' as const, text: 'Practice data' };
  return { tone: 'neutral' as const, text: 'Connecting' };
}

export function Sidebar({ nodes, needsYou, mode, linkUp, practiceWhy, onMachine, onOpenTask, theme, setTheme }: {
  nodes: Node[];
  needsYou: Task[];
  mode: Mode;
  linkUp: boolean;
  practiceWhy: string;
  onMachine: (id: NodeId) => void;
  onOpenTask: (id: string) => void;
  theme: 'light' | 'dark';
  setTheme: (t: 'light' | 'dark') => void;
}) {
  const link = linkWords(mode, linkUp);
  return (
    <nav className="sidebar" aria-label="Fleet">
      <div className="workspace">
        <Logo />
        <div>
          <strong>Your fleet</strong>
          <span className="label" title={mode === 'practice' ? practiceWhy : undefined}>
            <StatusDot tone={link.tone} /> {nodes.length ? `${nodes.length} machines` : 'Connecting'}
            {mode === 'practice' && ', practice'}
          </span>
        </div>
      </div>

      <h2 className="side-title">Machines</h2>
      <ul className="side-list">
        {nodes.map((n) => {
          const st = nodeState(n);
          return (
            <li key={n.id}>
              <button className="side-item" onClick={() => onMachine(n.id)}>
                <StatusDot tone={st.tone} label={st.word} />
                <span className="side-name">{n.name}</span>
                <span className="side-meta mono">{n.role === 'mc' ? 'MC' : `#${n.rank}`}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <h2 className="side-title">Needs you</h2>
      {needsYou.length ? (
        <ul className="side-list">
          {needsYou.map((t) => (
            <li key={t.id}>
              <button className="side-item" onClick={() => onOpenTask(t.id)}>
                <StatusDot tone={t.status === 'failed' ? 'bad' : 'accent'} label={t.status === 'failed' ? 'Failed' : 'New result'} />
                <span className="side-name">{t.text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="side-empty">You're all caught up.</p>
      )}

      <button className="side-item theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
        {theme === 'light' ? <Moon size={16} strokeWidth={1.75} aria-hidden="true" /> : <Sun size={16} strokeWidth={1.75} aria-hidden="true" />}
        <span className="side-name">{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
      </button>
    </nav>
  );
}
