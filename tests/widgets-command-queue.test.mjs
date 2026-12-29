// Commands of the widgets between the user and the simulation step: levels keep the latest value, events keep every transition, one edge per id per step,
// the log records what was really applied, and a replay equals the live run (assets/js/editor/widgets/command-queue.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommandQueue, createReplay} from '../assets/js/editor/widgets/command-queue.js';

test('a level command keeps only the latest value before the next step', () => {
  const q = createCommandQueue();
  q.level('x', 1); q.level('x', 2); q.level('x', 3); q.level('y', 9);
  const got = q.take(0, 0);
  assert.deepEqual(got.map((c) => [c.id, c.kind, c.value]), [['x', 'level', 3], ['y', 'level', 9]]);
  assert.deepEqual(q.take(1, 0.1), []);
});
test('press and release that arrive together become two consecutive steps: the pulse lasts one step, never zero', () => {
  const q = createCommandQueue();
  q.edge('b', 1); q.edge('b', 0);
  assert.equal(q.pending(), 2);
  assert.deepEqual(q.take(10, 1).map((c) => [c.step, c.value]), [[10, 1]]);
  assert.deepEqual(q.take(11, 1.1).map((c) => [c.step, c.value]), [[11, 0]]);
  assert.equal(q.pending(), 0);
});
test('a burst of clicks keeps every transition in order, one per step', () => {
  const q = createCommandQueue(), seen = [];
  for (let i = 0; i < 3; i++) { q.edge('b', 1); q.edge('b', 0); }
  for (let s = 0; s < 8; s++) for (const c of q.take(s, s)) seen.push([s, c.value]);
  assert.deepEqual(seen, [[0, 1], [1, 0], [2, 1], [3, 0], [4, 1], [5, 0]]);
});
test('edges of different ids are applied in the same step, ordered by arrival; levels and edges share the step', () => {
  const q = createCommandQueue();
  q.edge('b1', 1); q.level('x', 4); q.edge('b2', 1); q.edge('b1', 0);
  const first = q.take(0, 0);
  assert.deepEqual(first.map((c) => `${c.id}:${c.kind}:${c.value}`), ['b1:event:1', 'x:level:4', 'b2:event:1']);
  assert.deepEqual(q.take(1, 0).map((c) => `${c.id}:${c.value}`), ['b1:0']);
});
test('the queue never merges or drops an edge silently: a press without room for its release is refused and counted', () => {
  const q = createCommandQueue({maxEdges: 4});
  assert.ok(q.edge('b', 1)); assert.ok(q.edge('b', 0)); assert.ok(q.edge('b', 1)); assert.ok(q.edge('b', 0));
  assert.equal(q.edge('b', 1), 0); assert.equal(q.refused, 1);
  assert.equal(q.pending(), 4);
  assert.ok(q.edge('other', 1));
});
test('invalid commands are refused with an error', () => {
  const q = createCommandQueue();
  assert.throws(() => q.level('', 1), TypeError); assert.throws(() => q.level('x', NaN), TypeError); assert.throws(() => q.edge('x', Infinity), TypeError); assert.throws(() => q.edge('x', '1'), TypeError);
});
test('the log records the step and instant the engine really applied, in order, and reset forgets everything', () => {
  const q = createCommandQueue();
  q.level('x', 1); q.edge('b', 1); q.edge('b', 0);
  q.take(5, 0.25); q.take(6, 0.3);
  const log = q.log();
  assert.deepEqual(log.map((c) => [c.seq, c.step, c.t, c.id, c.kind, c.value]), [[1, 5, 0.25, 'x', 'level', 1], [2, 5, 0.25, 'b', 'event', 1], [3, 6, 0.3, 'b', 'event', 0]]);
  log[0].value = 99; assert.equal(q.log()[0].value, 1, 'the log is a copy');
  q.edge('b', 1); q.reset();
  assert.equal(q.pending(), 0); assert.deepEqual(q.log(), []); assert.equal(q.refused, 0);
});
test('a replay of the log gives the same commands at the same steps as the live run, including the pulse of a button pressed and released together', () => {
  const live = createCommandQueue(), liveSeen = [];
  const script = {0: () => live.level('x', 1), 2: () => { live.edge('b', 1); live.edge('b', 0); live.level('x', 2); }, 3: () => live.level('x', 3), 7: () => { live.edge('b', 1); }, 8: () => live.edge('b', 0)};
  for (let s = 0; s < 12; s++) { script[s]?.(); for (const c of live.take(s, s * 0.1)) liveSeen.push([s, c.id, c.kind, c.value]); }
  const replay = createReplay(live.log()), replaySeen = [];
  for (let s = 0; s < 12; s++) for (const c of replay.take(s)) replaySeen.push([s, c.id, c.kind, c.value]);
  assert.deepEqual(replaySeen, liveSeen);
  assert.ok(replay.done);
  const pulse = liveSeen.filter((c) => c[1] === 'b');
  assert.deepEqual(pulse, [[2, 'b', 'event', 1], [3, 'b', 'event', 0], [7, 'b', 'event', 1], [8, 'b', 'event', 0]]);
  assert.throws(() => { const r = createReplay(live.log()); r.take(5); r.take(4); }, RangeError);
});
