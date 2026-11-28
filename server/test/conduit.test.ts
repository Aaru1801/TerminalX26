import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keywordSize, namedNode, spokenSize, classify } from '../src/classify.js';
import { Engine, type Executor } from '../src/engine.js';
import { Router } from '../src/router.js';
import type { ConduitEvent, NodeId, Task } from '../src/types.js';

process.env.CONDUIT_LLM = 'off';

const fleet = (free: NodeId[], online: NodeId[] = free) => ({
  isFree: (id: NodeId) => free.includes(id),
  isOnline: (id: NodeId) => online.includes(id) || free.includes(id),
});
const ALL: NodeId[] = ['sub1', 'sub2', 'sub3', 'sub4'];

test('keywords size the demo-script tasks', () => {
  assert.equal(keywordSize('Summarize the README'), 'ST');
  assert.equal(keywordSize('Write unit tests for the utils file'), 'MT');
  assert.equal(keywordSize('Build a landing page for Conduit'), 'BT');
  assert.equal(keywordSize('refactor the auth module and run the tests'), 'BT');
  assert.equal(keywordSize("what's the disk usage"), 'ST');
});

test('a spoken size and a named machine win', async () => {
  assert.equal(spokenSize('Small task: summarize yesterday’s commits'), 'ST');
  assert.equal(namedNode('Have Young refactor the auth module'), 'sub1');
  assert.equal(namedNode('send to Aarav D please'), 'sub4');
  assert.equal(namedNode('the younger branch'), null);
  const c = await classify({ text: 'Big task: Randeep, list the TODOs', source: 'voice' });
  assert.deepEqual(c, { size: 'BT', sizeSource: 'user', kind: 'agent', nodeId: 'sub3' });
});

test('an allowlisted command becomes a shell task', async () => {
  const c = await classify({ text: '  git   status ', source: 'text' });
  assert.equal(c.kind, 'shell');
  assert.equal(c.size, 'ST');
});

test('BT goes to Young, spills to Arnav, then queues', () => {
  const r = new Router();
  assert.equal(r.decide('BT', null, fleet(ALL)).assign, 'sub1');
  const spill = r.decide('BT', null, fleet(['sub2', 'sub3', 'sub4'], ALL));
  assert.equal(spill.assign, 'sub2');
  assert.match(spill.reason, /Young is busy/);
  const q = r.decide('BT', null, fleet(['sub3', 'sub4'], ALL));
  assert.equal(q.assign, null);
  assert.equal(q.nodeId, 'sub1');
});

test('MT spills #2 → #1 → #3 and never to #4', () => {
  const r = new Router();
  assert.equal(r.decide('MT', null, fleet(['sub1', 'sub3', 'sub4'], ALL)).assign, 'sub1');
  assert.equal(r.decide('MT', null, fleet(['sub3', 'sub4'], ALL)).assign, 'sub3');
  assert.equal(r.decide('MT', null, fleet(['sub4'], ALL)).assign, null);
});

test('ST takes turns between #3 and #4, then spills weakest first', () => {
  const r = new Router();
  const a = r.decide('ST', null, fleet(ALL)).assign;
  const b = r.decide('ST', null, fleet(ALL)).assign;
  assert.deepEqual([a, b].sort(), ['sub3', 'sub4']);
  assert.equal(r.decide('ST', null, fleet(['sub1', 'sub2'], ALL)).assign, 'sub2');
});

test('a named machine overrides size and waits for that machine', () => {
  const r = new Router();
  assert.equal(r.decide('ST', 'sub1', fleet(ALL)).assign, 'sub1');
  const q = r.decide('ST', 'sub1', fleet(['sub3'], ['sub3']));
  assert.equal(q.assign, null);
  assert.match(q.reason, /Young is offline/);
});

class FakeWorker implements Executor {
  kind = 'worker' as const;
  ran: Task[] = [];
  cancelled: string[] = [];
  run(t: Task) {
    this.ran.push(t);
  }
  cancel(id: string) {
    this.cancelled.push(id);
  }
}

test('engine: dispatch, logs, queue drain, cancel, offline', async () => {
  const engine = new Engine();
  const events: ConduitEvent[] = [];
  engine.bus.on('event', (e) => events.push(e));
  const young = new FakeWorker();
  engine.attach('sub1', young);

  const first = await engine.submit({ text: 'Build a landing page', source: 'voice' });
  assert.equal(first.status, 'running');
  assert.equal(first.nodeId, 'sub1');
  assert.equal(young.ran.length, 1);

  // Second BT: Arnav is offline, so it queues for Young.
  const second = await engine.submit({ text: 'Refactor the auth module', source: 'text' });
  assert.equal(second.status, 'queued');

  engine.log(first.id, 'Creating files');
  assert.deepEqual(engine.getTask(first.id)!.logs, ['Creating files']);

  engine.finish(first.id, 'Made index.html.\nAll good.');
  await new Promise((r) => setImmediate(r));
  const done = engine.getTask(first.id)!;
  assert.equal(done.status, 'done');
  assert.equal(done.spokenSummary, 'Young finished. Made index.html.');
  assert.ok(events.some((e) => e.type === 'task.done'));

  // The queued task started on Young as soon as Young was free.
  assert.equal(engine.getTask(second.id)!.status, 'running');
  assert.equal(young.ran.at(-1)!.id, second.id);

  engine.cancel(second.id);
  assert.equal(engine.getTask(second.id)!.status, 'cancelled');
  assert.deepEqual(young.cancelled, [second.id]);
  engine.finish(second.id, 'late'); // ignored after cancel
  assert.equal(engine.getTask(second.id)!.status, 'cancelled');

  const third = await engine.submit({ text: 'Build the docs site', source: 'text' });
  engine.detach('sub1', young);
  await new Promise((r) => setImmediate(r));
  assert.equal(engine.getTask(third.id)!.status, 'failed');
  assert.equal(engine.listNodes().find((n) => n.id === 'sub1')!.status, 'offline');
  engine.stop();
});

test('engine: reset stops running work and clears every task', async () => {
  const engine = new Engine();
  const events: ConduitEvent[] = [];
  engine.bus.on('event', (e) => events.push(e));
  const young = new FakeWorker();
  engine.attach('sub1', young);
  const running = await engine.submit({ text: 'Build a landing page', source: 'voice' });
  await engine.submit({ text: 'Refactor the auth module', source: 'text' }); // queued behind it

  engine.reset();
  assert.deepEqual(young.cancelled, [running.id]);
  assert.equal(engine.listTasks().length, 0);
  const sub1 = engine.listNodes().find((n) => n.id === 'sub1')!;
  assert.equal(sub1.status, 'online');
  assert.equal(sub1.currentTaskId, null);
  assert.equal(engine.listNodes().find((n) => n.id === 'sub2')!.status, 'offline');
  const last = events.at(-1)!;
  assert.equal(last.type, 'fleet.reset');

  engine.finish(running.id, 'late'); // a late message from the worker is ignored
  await new Promise((r) => setImmediate(r));
  assert.equal(engine.listTasks().length, 0);

  // The machine takes new work straight away.
  assert.equal((await engine.submit({ text: 'Build the docs site', source: 'text' })).status, 'running');
  engine.stop();
});
