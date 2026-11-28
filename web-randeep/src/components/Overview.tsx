import type { Node, Task } from '../conduit/types';
import { SIZE_WORD } from '../conduit/types';
import type { Dispatch, Mode } from '../conduit/useConduit';
import { FleetMap } from './FleetMap';
import { clock, fleetSentence, greeting, since, TASK_STATE, useNow } from './format';
import { Button, Pill } from './ui';

export function TaskRowCells({ task, nodes, now }: { task: Task; nodes: Node[]; now: number }) {
  const who = nodes.find((n) => n.id === task.nodeId)?.name ?? 'Not yet';
  const st = TASK_STATE[task.status];
  return (
    <>
      <span className="t-text">{task.text}</span>
      <span className="t-size">{SIZE_WORD[task.size]}</span>
      <span className="t-node">{who}</span>
      <span className="t-state"><Pill tone={st.tone}>{st.word}</Pill></span>
      <span className="t-time mono">
        {task.status === 'running' ? clock(task.startedAt, now) : task.finishedAt ? since(task.finishedAt, now) : since(task.createdAt, now)}
      </span>
    </>
  );
}

export function Overview({ nodes, tasks, dispatch, mode, onSeeTasks, onOpenTask }: {
  nodes: Node[];
  tasks: Task[];
  dispatch: Dispatch | null;
  mode: Mode;
  onSeeTasks: () => void;
  onOpenTask: (id: string) => void;
}) {
  const now = useNow(1000);
  const online = nodes.filter((n) => n.status !== 'offline').length;
  const working = tasks.filter((t) => t.status === 'running').length;
  const waiting = tasks.filter((t) => t.status === 'queued').length;
  const done = tasks.filter((t) => t.status === 'done').length;

  const stats = [
    { label: 'Machines online', value: nodes.length ? `${online}` : '–', of: nodes.length ? `of ${nodes.length}` : '' },
    { label: 'Working now', value: `${working}`, of: working === 1 ? 'task' : 'tasks' },
    { label: 'Waiting', value: `${waiting}`, of: waiting === 1 ? 'task' : 'tasks' },
    { label: 'Done', value: `${done}`, of: 'this session' },
  ];

  return (
    <div className="overview">
      <h1 className="headline" aria-live="polite">
        {greeting()} <span className="muted">{fleetSentence(nodes, tasks)}</span>
      </h1>

      <section className="stats card" aria-label="Fleet numbers">
        {stats.map((s) => (
          <div className="stat" key={s.label}>
            <span className="stat-label">{s.label}</span>
            <span className="stat-value">
              {s.value} <small>{s.of}</small>
            </span>
          </div>
        ))}
      </section>

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Your machines</h2>
            <p className="label">The MC sizes each request and hands it to the right machine.</p>
          </div>
        </header>
        <FleetMap nodes={nodes} tasks={tasks} dispatch={dispatch} />
      </section>

      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Latest tasks</h2>
            <p className="label">Newest first. Open one to see its log and result.</p>
          </div>
          <Button size="sm" onClick={onSeeTasks}>See all tasks</Button>
        </header>
        <div className="table card" role="list">
          {tasks.slice(0, 5).map((t) => (
            <button key={t.id} className="t-row" role="listitem" onClick={() => onOpenTask(t.id)}>
              <TaskRowCells task={t} nodes={nodes} now={now} />
            </button>
          ))}
          {!tasks.length && <p className="empty">Nothing yet. Ask for something on the right.</p>}
        </div>
      </section>

      {mode === 'practice' && (
        <p className="fine">
          Practice data: the machines, load and tasks here are examples running in your browser until Conduit is
          connected to the MC.
        </p>
      )}
    </div>
  );
}
