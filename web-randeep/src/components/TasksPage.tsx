import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, X } from 'lucide-react';
import { downloadFile } from '../conduit/live';
import type { Node, NodeId, Task } from '../conduit/types';
import { TaskRowCells } from './Overview';
import { ResetDemo } from './ResetDemo';
import { useNow } from './format';
import { Button, Segmented } from './ui';

type Filter = 'all' | 'running' | 'queued' | 'done';

const MATCH: Record<Filter, (t: Task) => boolean> = {
  all: () => true,
  running: (t) => t.status === 'running',
  queued: (t) => t.status === 'queued',
  done: (t) => t.status === 'done' || t.status === 'failed' || t.status === 'cancelled',
};

function Detail({ task, onCancel }: { task: Task; onCancel: (id: string) => void }) {
  const log = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [task.logs.length]);
  const open = task.status === 'queued' || task.status === 'running';
  const [fileErr, setFileErr] = useState('');
  const files = task.outputFiles ?? [];
  return (
    <div className="t-detail">
      <p><span className="label">Why this machine</span>{task.reason || 'Not placed yet.'}</p>
      {task.result && <p><span className="label">Result</span>{task.result}</p>}
      {files.length > 0 && (
        <div>
          <span className="label">Files</span>
          {files.map((f) => (
            <Button
              key={f.id}
              size="sm"
              aria-label={`Download ${f.name}`}
              onClick={() => downloadFile(f.id, f.name).then(() => setFileErr(''), (e: Error) => setFileErr(e.message))}
            >
              <Download size={14} aria-hidden /> {f.name}
            </Button>
          ))}
          {fileErr && <p role="alert">{fileErr}</p>}
        </div>
      )}
      {task.logs.length > 0 && (
        <pre className="log mono" ref={log}>{task.logs.join('\n')}</pre>
      )}
      {open && (
        <Button size="sm" onClick={() => onCancel(task.id)}>
          {task.status === 'queued' ? 'Remove from queue' : 'Stop this task'}
        </Button>
      )}
    </div>
  );
}

export function TasksPage({ nodes, tasks, machine, setMachine, openId, setOpenId, onCancel, onReset, canReset }: {
  nodes: Node[];
  tasks: Task[];
  machine: NodeId | null;
  setMachine: (id: NodeId | null) => void;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onCancel: (id: string) => void;
  onReset: () => Promise<void>;
  canReset: boolean;
}) {
  const now = useNow(1000);
  const [filter, setFilter] = useState<Filter>('all');
  const shown = tasks.filter((t) => MATCH[filter](t) && (!machine || t.nodeId === machine));
  const count = (f: Filter) => tasks.filter((t) => MATCH[f](t) && (!machine || t.nodeId === machine)).length;
  const machineName = nodes.find((n) => n.id === machine)?.name;

  return (
    <div className="tasks-page">
      <h1 className="headline">
        Tasks. <span className="muted">Everything you've asked for, and where it went.</span>
      </h1>

      <div className="filters">
        <Segmented<Filter>
          label="Show tasks"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: <>All <small>{count('all')}</small></> },
            { value: 'running', label: <>Running <small>{count('running')}</small></> },
            { value: 'queued', label: <>Waiting <small>{count('queued')}</small></> },
            { value: 'done', label: <>Finished <small>{count('done')}</small></> },
          ]}
        />
        {machineName && (
          <button className="chip is-on" onClick={() => setMachine(null)} aria-label={`Showing ${machineName} only. Show every machine.`}>
            {machineName} <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        <ResetDemo onReset={onReset} disabled={!canReset} />
      </div>

      <div className="table card">
        <div className="t-row t-head" aria-hidden="true">
          <span className="t-text">Task</span>
          <span className="t-size">Size</span>
          <span className="t-node">Machine</span>
          <span className="t-state">Status</span>
          <span className="t-time">Time</span>
        </div>
        {shown.map((t) => {
          const open = openId === t.id;
          return (
            <div key={t.id} className={`t-item ${open ? 'is-open' : ''}`}>
              <button className="t-row" aria-expanded={open} onClick={() => setOpenId(open ? null : t.id)}>
                <TaskRowCells task={t} nodes={nodes} now={now} />
                <ChevronDown className="t-chev" size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {open && <Detail task={t} onCancel={onCancel} />}
            </div>
          );
        })}
        {!shown.length && <p className="empty">No tasks here.</p>}
      </div>
    </div>
  );
}
