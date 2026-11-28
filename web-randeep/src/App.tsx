import { useCallback, useEffect, useState } from 'react';
import { useConduit } from './conduit/useConduit';
import { say } from './conduit/voice';
import type { NodeId, Task } from './conduit/types';
import { Assistant } from './components/Assistant';
import { KeyGate } from './components/KeyGate';
import { Overview } from './components/Overview';
import { linkWords, Logo, Sidebar } from './components/Sidebar';
import { TasksPage } from './components/TasksPage';
import { Pill, Segmented } from './components/ui';

type Page = 'talk' | 'overview' | 'tasks';
type Theme = 'light' | 'dark';

const PHONE = '(max-width: 760px)';

function useMedia(q: string) {
  const [match, setMatch] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return match;
}

export default function App() {
  const phone = useMedia(PHONE);
  const [page, setPage] = useState<Page>(() => (window.matchMedia(PHONE).matches ? 'talk' : 'overview'));
  const [speak, setSpeak] = useState(true);
  const [machine, setMachine] = useState<NodeId | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));

  const onFinished = useCallback((t: Task) => speak && t.spokenSummary && say(t.spokenSummary), [speak]);
  const c = useConduit({ onFinished });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.dataset.theme = 'dark';
    else delete root.dataset.theme;
    try {
      localStorage.setItem('conduit-theme', theme);
    } catch {
      /* private mode */
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1a1814' : '#efe9dd');
  }, [theme]);

  // Talk is its own page only on phones; on wider screens the assistant is always beside you.
  const shown: Page = !phone && page === 'talk' ? 'overview' : page;

  const markSeen = (id: string) => setSeen((s) => (s.has(id) ? s : new Set(s).add(id)));
  const openTask = (id: string) => {
    markSeen(id);
    setMachine(null);
    setOpenId(id);
    setPage('tasks');
  };
  const showMachine = (id: NodeId) => {
    if (id === 'mc') return setPage('overview');
    setOpenId(null);
    setMachine(id);
    setPage('tasks');
  };
  const toggleTask = (id: string | null) => {
    if (id) markSeen(id);
    setOpenId(id);
  };

  const needsYou = c.tasks.filter((t) => (t.status === 'failed' || t.status === 'done') && !seen.has(t.id)).slice(0, 5);
  const link = linkWords(c.mode, c.linkUp);

  const nav = [
    ...(phone ? [{ value: 'talk' as Page, label: 'Talk' }] : []),
    { value: 'overview' as Page, label: phone ? 'Fleet' : 'Overview' },
    { value: 'tasks' as Page, label: 'Tasks' },
  ];

  return (
    <div className={`app page-${shown}`}>
      <header className="topbar">
        <a className="brand" href="#/" aria-label="Conduit home">
          <Logo />
          <span>Conduit</span>
        </a>
        <Segmented<Page> label="Pages" value={shown} onChange={setPage} options={nav} className="nav" />
        <div className="top-right">
          <Pill tone={link.tone}>
            <span className={`dot tone-${link.tone}`} aria-hidden="true" />
            {link.text}
          </Pill>
        </div>
      </header>

      <div className="layout">
        <Sidebar
          nodes={c.nodes}
          needsYou={needsYou}
          mode={c.mode}
          linkUp={c.linkUp}
          practiceWhy={c.practiceWhy}
          onMachine={showMachine}
          onOpenTask={openTask}
          theme={theme}
          setTheme={setTheme}
        />

        <main className="main" id="main">
          {shown === 'overview' && (
            <Overview
              nodes={c.nodes}
              tasks={c.tasks}
              dispatch={c.dispatch}
              mode={c.mode}
              onSeeTasks={() => {
                setMachine(null);
                setPage('tasks');
              }}
              onOpenTask={openTask}
            />
          )}
          {shown === 'tasks' && (
            <TasksPage
              nodes={c.nodes}
              tasks={c.tasks}
              machine={machine}
              setMachine={setMachine}
              openId={openId}
              setOpenId={toggleTask}
              onCancel={c.cancel}
              onReset={async () => {
                await c.reset();
                setOpenId(null);
                setSeen(new Set());
              }}
              canReset={c.mode === 'live' || c.mode === 'practice'}
            />
          )}
        </main>

        <Assistant
          nodes={c.nodes}
          tasks={c.tasks}
          dispatch={c.dispatch}
          onSend={c.submit}
          speak={speak}
          setSpeak={setSpeak}
          disabled={c.mode === 'connecting' || c.mode === 'locked'}
        />
      </div>

      {c.mode === 'locked' && <KeyGate problem={c.keyProblem} onKey={c.unlock} onPractice={c.practiceInstead} />}
    </div>
  );
}
