// Channel of commands of the widgets in the engine (W2): `input` block, commands applied at a step boundary, log with the effective step and instant, replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runModel} from '../assets/js/fastsim/runner.js';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeLoader} from './helpers/harness.mjs';
import {createCommandQueue, createReplay} from '../assets/js/editor/widgets/command-queue.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsi-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const model = (extra = []) => ({
  format: 'eevl-fastsim-model', version: 1, name: 'inputs',
  simulation: {tStop: 0.01, dt: 1e-4, decimation: 1},
  netlist: {components: [
    {id: 'IN1', type: 'input', params: {initial: 1}, ports: {y: 'x'}},
    {id: 'G', type: 'gain', params: {K: 2}, ports: {u: 'x', y: 'y'}},
    {id: 'P', type: 'probe', params: {name: 'y'}, ports: {u: 'y'}},
    {id: 'PX', type: 'probe', params: {name: 'x'}, ports: {u: 'x'}},
    ...extra]},
});
// a queue that, as the Worker does, receives its commands only at the first step boundary (the run is synchronous here)
const first = (cmds) => { const q = createCommandQueue(); for (const [id, v] of cmds) q.level(id, v); return q; };
const at = (r, t) => r.signals.y[Math.round(t / 1e-4)];

test('without commands the input block holds its initial value', async () => {
  const r = await runModel(model(), {}, {loader, keepResult: true});
  assert.ok(r.signals.y.every((v) => v === 2), 'y = 2 · 1');
  assert.equal(r.inputLog, undefined, 'no log without commands');
});

test('a level command is applied at a step and the log names that step and instant', async () => {
  const q = first([['IN1', 3]]);
  const r = await runModel(model(), {}, {loader, keepResult: true, commands: q});
  assert.equal(r.inputLog.length, 1);
  const [e] = r.inputLog;
  assert.equal(e.id, 'IN1'); assert.equal(e.kind, 'level'); assert.equal(e.value, 3); assert.equal(e.step, 0);
  assert.equal(at(r, 0), 6, 'from the first step on: 2 · 3');
  assert.equal(r.inputRefused, 0);
});

test('a command to an id that is not an input block is refused, not applied', async () => {
  const q = first([['nope', 5]]);
  const r = await runModel(model(), {}, {loader, keepResult: true, commands: q});
  assert.equal(r.inputLog.length, 0);
  assert.equal(r.inputRefused, 1);
  assert.ok(r.signals.y.every((v) => v === 2));
});

test('replay of the log gives the same run as the live one, step by step', async () => {
  const live = createCommandQueue(); live.level('IN1', 4); live.edge('IN1', 7); live.edge('IN1', 0);
  const a = await runModel(model(), {}, {loader, keepResult: true, commands: live});
  // edges: one per step, press and release in two consecutive steps
  const edges = a.inputLog.filter((e) => e.kind === 'event');
  assert.equal(edges.length, 2);
  assert.equal(edges[1].step, edges[0].step + 1, 'two consecutive steps');
  const b = await runModel(model(), {}, {loader, keepResult: true, commands: createReplay(a.inputLog)});
  assert.deepEqual(Array.from(b.signals.y), Array.from(a.signals.y));
  assert.deepEqual(b.inputLog.map(({seq, ...e}) => e), a.inputLog.map(({seq, ...e}) => e));
});

test('the commands do not change the simulation step', async () => {
  const plain = await runModel(model(), {}, {loader, keepResult: true});
  const cmd = await runModel(model(), {}, {loader, keepResult: true, commands: first([['IN1', 1]])});
  assert.equal(cmd.stats.steps, plain.stats.steps);
  assert.deepEqual(Array.from(cmd.t), Array.from(plain.t));
});

test('edges taken in different effective steps of ONE grid step keep two log entries, and the replay is point to point (clock cuts)', async () => {
  const m = model([{id: 'Z', type: 'zoh', params: {Ts: 1.5e-4}, ports: {u: 'y', y: 'z'}}, {id: 'PZ', type: 'probe', params: {name: 'z'}, ports: {u: 'z'}}]);
  m.simulation = {tStop: 0.01, dt: 1e-4, decimation: 1, switchingEvents: true};
  const live = createCommandQueue(); live.edge('IN1', 3); live.edge('IN1', 0);
  const a = await runModel(m, {}, {loader, keepResult: true, commands: live});
  const ev = a.inputLog;
  assert.equal(ev.length, 2);
  assert.ok(ev[1].step > ev[0].step, `steps ${ev[0].step}, ${ev[1].step}`);
  const b = await runModel(m, {}, {loader, keepResult: true, commands: createReplay(ev)});
  for (const k of ['y', 'z', 'x']) assert.deepEqual(Array.from(b.signals[k]), Array.from(a.signals[k]), k);
  assert.deepEqual(b.inputLog.map(({seq, ...e}) => e), ev.map(({seq, ...e}) => e));
});

test('a full queue refuses a press that has no room for its release (counted), drops the release of a refused press, and stays bounded over many cycles', () => {
  const q = createCommandQueue({maxEdges: 4});
  assert.ok(q.edge('B', 1) > 0); assert.ok(q.edge('B', 0) > 0); assert.ok(q.edge('B', 1) > 0); assert.ok(q.edge('B', 0) > 0);
  assert.equal(q.edge('B', 1), 0, 'full: the press is refused'); assert.equal(q.refused, 1);
  assert.equal(q.edge('B', 0), 0, 'its release is dropped'); assert.equal(q.refused, 1, 'not counted twice');
  assert.equal(q.pending(), 4);
  for (let i = 0; i < 1000; i++) { q.edge('B', 1); q.edge('B', 0); }
  assert.equal(q.pending(), 4, 'bounded by maxEdges');
  assert.deepEqual([0, 1, 2, 3].map((s) => q.take(s)[0].value), [1, 0, 1, 0], 'the alternation is kept');
  assert.ok(q.edge('B', 1) > 0 && q.edge('B', 0) > 0, 'room again');
});

test('commands still waiting when the run ends are reported as discarded, never silently lost', async () => {
  const q = createCommandQueue({maxEdges: 1000});
  for (let i = 0; i < 150; i++) q.edge('IN1', i % 2 ? 0 : 1);   // one edge per step: a 100-step run cannot take them all
  const r = await runModel(model(), {}, {loader, keepResult: true, commands: q});
  assert.equal(r.inputLog.length, 101); assert.equal(r.inputDiscarded, 49);
});

test('a command widget (`cmd_slider`) is an input channel under its component id', async () => {
  const m = model(); m.netlist.components[0] = {id: 'S1', type: 'cmd_slider', params: {initial: 1}, ports: {y: 'x'}};
  const q = first([['S1', 5]]);
  const r = await runModel(m, {}, {loader, keepResult: true, commands: q});
  assert.equal(r.inputLog.length, 1); assert.equal(r.inputLog[0].id, 'S1');
  assert.equal(at(r, 0.005), 10);
});
