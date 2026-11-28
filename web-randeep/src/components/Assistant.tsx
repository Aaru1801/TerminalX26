import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, Volume2, VolumeX } from 'lucide-react';
import type { NewTask, Node, NodeId, Size, Task } from '../conduit/types';
import { SIZE_WORD } from '../conduit/types';
import type { Dispatch } from '../conduit/useConduit';
import { Notice } from '../conduit/live';
import { useListen } from '../conduit/voice';
import { Sphere } from './Sphere';
import { Button } from './ui';

const CHIPS = [
  "Summarize yesterday's commits",
  'Arnav, write tests for utils.js',
  'Build a pricing page',
  'Check disk space on every machine',
];

function reply(t: Task, nodes: Node[]) {
  const who = nodes.find((n) => n.id === t.nodeId)?.name;
  switch (t.status) {
    case 'queued':
      return t.reason || 'Every machine that can take this is busy, so it is waiting its turn.';
    case 'running':
      return `${t.reason || `${who} has it.`} Working on it.`;
    case 'done':
      return t.spokenSummary || t.result || `${who} finished it.`;
    case 'failed':
      return `${who ?? 'The machine'} couldn't finish this. ${t.result ?? 'Open it in Tasks to see the log.'}`;
    case 'cancelled':
      return 'Cancelled.';
  }
}

export function Assistant({ nodes, tasks, dispatch, onSend, speak, setSpeak, disabled }: {
  nodes: Node[];
  tasks: Task[];
  dispatch: Dispatch | null;
  onSend: (t: NewTask) => Promise<Task>;
  speak: boolean;
  setSpeak: (v: boolean) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState('');
  const [size, setSize] = useState<Size | ''>('');
  const [nodeId, setNodeId] = useState<NodeId | ''>('');
  const [err, setErr] = useState('');
  // The MC's answer when a sentence was not a task, e.g. "Sent report.md to Arnav." Not an error.
  const [note, setNote] = useState('');
  const scroller = useRef<HTMLDivElement>(null);

  const send = async (value: string, source: 'voice' | 'text') => {
    const v = value.trim();
    if (!v || disabled) return;
    setErr('');
    setNote('');
    try {
      await onSend({ text: v, source, ...(size && { size }), ...(nodeId && { nodeId }) });
      setText('');
    } catch (e) {
      if (e instanceof Notice) {
        setText('');
        setNote(e.message);
        return;
      }
      setText(v);
      setErr(e instanceof Error ? `Couldn't send that: ${e.message}` : "Couldn't send that. Try again.");
    }
  };

  const mic = useListen((heard) => send(heard, 'voice'));
  const convo = tasks.slice(0, 10).reverse();
  // Any bubble can grow when its task finishes, so watch every status, not just the newest.
  const convoKey = convo.map((t) => `${t.id}:${t.status}`).join();

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [convoKey]);

  const subs = nodes.filter((n) => n.role === 'sub');
  const status = mic.listening ? mic.heard || 'Listening…' : mic.error || err || note;

  return (
    <aside className="assistant" aria-label="Talk to Conduit">
      <div className="assistant-top">
        <Sphere listening={mic.listening} flash={dispatch?.key ?? 0} />
        <button
          type="button"
          className="icon-btn speak"
          onClick={() => setSpeak(!speak)}
          aria-pressed={speak}
          aria-label={speak ? 'Read results aloud: on' : 'Read results aloud: off'}
          title={speak ? 'Results are read aloud' : 'Results are not read aloud'}
        >
          {speak ? <Volume2 size={17} strokeWidth={1.75} /> : <VolumeX size={17} strokeWidth={1.75} />}
        </button>
        <p className="assistant-hint">{mic.listening ? 'Listening' : 'Ask in plain words. The MC picks the machine.'}</p>
      </div>

      <div className="chat" ref={scroller} aria-live="polite">
        {!convo.length && (
          <div className="bubble from-conduit">
            Hi. Tell me what you need, by voice or by typing, and I'll send it to the right machine.
          </div>
        )}
        {convo.map((t) => (
          <div className="turn" key={t.id}>
            <div className="bubble from-you">
              {t.source === 'voice' && <Mic size={13} strokeWidth={2} aria-label="Spoken" />}
              {t.text}
            </div>
            <div className={`bubble from-conduit is-${t.status}`}>{reply(t, nodes)}</div>
          </div>
        ))}
      </div>

      <div className="chips" aria-label="Try one">
        {CHIPS.map((c) => (
          <button key={c} className="chip" onClick={() => send(c, 'text')} disabled={disabled}>
            {c}
          </button>
        ))}
      </div>

      <form
        className="composer card"
        onSubmit={(e) => {
          e.preventDefault();
          send(text, 'text');
        }}
      >
        <label className="sr-only" htmlFor="ask">What should Conduit do?</label>
        <div className="composer-top">
        <textarea
          id="ask"
          rows={2}
          value={mic.listening ? mic.heard : text}
          placeholder="Ask for anything…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(text, 'text');
            }
          }}
          readOnly={mic.listening}
        />
          <button
            type="button"
            className={`mic ${mic.listening ? 'is-on' : ''}`}
            onClick={mic.listening ? mic.stop : mic.start}
            disabled={!mic.supported || disabled}
            aria-label={mic.listening ? 'Stop listening' : 'Speak a task'}
            title={mic.supported ? undefined : "This browser can't listen. Try Chrome, or type."}
          >
            {mic.listening ? <Square size={15} strokeWidth={2.25} /> : mic.supported ? <Mic size={18} strokeWidth={2} /> : <MicOff size={18} strokeWidth={2} />}
          </button>
        </div>
        <div className="composer-row">
          <label className="pick">
            <span className="sr-only">Task size</span>
            <select value={size} onChange={(e) => setSize(e.target.value as Size | '')}>
              <option value="">Any size</option>
              {(['BT', 'MT', 'ST'] as Size[]).map((s) => (
                <option key={s} value={s}>{SIZE_WORD[s]}</option>
              ))}
            </select>
          </label>
          <label className="pick">
            <span className="sr-only">Machine</span>
            <select value={nodeId} onChange={(e) => setNodeId(e.target.value as NodeId | '')}>
              <option value="">Any machine</option>
              {subs.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
          </label>
          <span className="grow" />
          <Button type="submit" variant="primary" size="sm" arrow disabled={disabled || !text.trim() || mic.listening}>
            Send
          </Button>
        </div>
      </form>
      <p className={`status-line ${mic.error || err ? 'is-bad' : ''}`} role="status">{status}</p>
    </aside>
  );
}
