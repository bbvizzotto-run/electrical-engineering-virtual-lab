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

test('a command widget (`cmd_slider`) is an input channel under its component id', async () => {
  const m = model(); m.netlist.components[0] = {id: 'S1', type: 'cmd_slider', params: {initial: 1}, ports: {y: 'x'}};
  const q = first([['S1', 5]]);
  const r = await runModel(m, {}, {loader, keepResult: true, commands: q});
  assert.equal(r.inputLog.length, 1); assert.equal(r.inputLog[0].id, 'S1');
  assert.equal(at(r, 0.005), 10);
});
