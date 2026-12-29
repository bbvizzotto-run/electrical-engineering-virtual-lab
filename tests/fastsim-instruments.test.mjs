// Oscilloscopes of a FastSim run (assets/js/fastsim/instruments.js): they read every step, before any decimation, and change nothing in the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createInstruments} from '../assets/js/fastsim/instruments.js';
import {createAcquisition} from '../assets/js/editor/widgets/acquisition.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-inst-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
/** RC driven by a PWM: the voltage of the capacitor, the gate and a sampled copy of the voltage. */
const model = (simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation: {tStop: 0.02, dt: 1e-6, decimation: 50, ...simulation}, netlist: {components: [
  C('D', 'constant', {y: 'd'}, {value: 0.3}), C('CR', 'carrier', {y: 'cr'}, {f: 1000, min: 0, max: 1, phase: 0}), C('PWM', 'pwm', {m: 'd', c: 'cr', g: 'g', gn: 'gn'}, {deadTime: 0}), C('PG', 'probe', {u: 'g'}, {name: 'gate'}),
  C('G', 'gain', {u: 'g', y: 'v'}, {K: 10}), C('F', 'tf', {u: 'v', y: 'vc'}, {num: '[1]', den: '[1e-3 1]'}), C('PC', 'probe', {u: 'vc'}, {name: 'vc'}),
  C('Z', 'sampler', {u: 'vc', y: 'vs'}, {Ts: 1e-4}), C('PS', 'probe', {u: 'vs'}, {name: 'vs'}),
]}});
const run = (m, o = {}) => runModel(m, {}, {loader, ...o});

test('a run with instruments gives exactly the same results as one without', async () => {
  for (const sim of [{}, {switchingEvents: true}]) {
    const a = await run(model(sim)), ins = createInstruments([{id: 'S', signals: ['vc', 'gate', 'vs'], settings: {window: 2e-3, source: 1, level: 0.5}}]), b = await run(model(sim), {instruments: ins});
    assert.deepEqual(b.t, a.t); assert.deepEqual(b.signals, a.signals); assert.deepEqual(b.times, a.times); assert.equal(b.stats.steps, a.stats.steps);
    assert.ok(ins.all().S.capture);
  }
});
test('the raw rows are the values of the engine at every step, though the run records one step in 50', async () => {
  const ins = createInstruments([{id: 'S', signals: ['vc', 'gate', 'vs'], settings: {window: 1e-3, depth: 5e-3, mode: 'normal', source: 1, level: 0.5, position: 0.2}}]);
  await run(model(), {instruments: ins});
  const full = await run(model({decimation: 1})), {stored, capture, channels, memory} = ins.all().S, n = stored.t.length, k0 = full.t.length - n;
  assert.deepEqual(channels, ['vc', 'gate', 'vs']); assert.ok(n >= 5000 && n <= 5003, `${n}`); assert.equal(memory.limitedBy, null);
  assert.deepEqual(stored.t, full.t.slice(k0)); assert.deepEqual(stored.y[0], full.signals.vc.slice(k0)); assert.deepEqual(stored.y[1], full.signals.gate.slice(k0));
  // the discrete signal is held between its own samples, in the same rows
  const {vs} = full.signals, tv = full.times.vs; for (const i of [0, 777, n - 1]) { let j = tv.length - 1; while (tv[j] > stored.t[i] + 1e-12) j--; assert.equal(stored.y[2][i], vs[j]); }
  // the edge of the PWM is at the position asked for
  const edge = capture.t.findIndex((t, i) => i > 0 && capture.y[1][i - 1] < 0.5 && capture.y[1][i] >= 0.5);
  assert.ok(Math.abs(capture.t[edge] - (capture.t0 + 0.2e-3)) <= 1e-6 + 1e-12); assert.equal(capture.partial, false);
});
test('the report has reduced traces and only new captures; the raw rows are given when asked', async () => {
  const ins = createInstruments([{id: 'S', signals: ['vc'], settings: {window: 5e-3, mode: 'normal', level: 2.9}}, {id: 'W', signals: ['vc'], settings: {window: 5e-3, mode: 'normal', level: 99}}], {maxPoints: 200});
  await run(model(), {instruments: ins});
  const [s, w] = ins.report(); assert.ok(s.capture.traces[0].t.length <= 200); assert.equal(s.rolling, undefined);
  assert.equal(w.capture, undefined); assert.equal(w.state, 'waiting'); assert.ok(w.rolling.traces[0].t.length > 100, 'no trigger yet: the last window is shown');
  assert.equal(ins.report()[0].capture, undefined, 'already sent');
  assert.deepEqual(ins.report({last: true})[0].capture, s.capture, 'at Stop it comes again');
  const raw = ins.control('S', 'capture').rows; assert.ok(raw.t.length >= 5000); const lo = Math.min(...raw.y[0]), hi = Math.max(...raw.y[0]);
  assert.equal(Math.min(...s.capture.traces[0].y), lo); assert.equal(Math.max(...s.capture.traces[0].y), hi);
  assert.deepEqual(ins.control('S', 'configure', {window: -1}), {error: 'settings', param: 'window', rule: 'range'}); assert.deepEqual(ins.control('S', 'arm'), {ok: true});
  assert.equal(ins.control('X', 'arm').error, 'unknown-instrument'); assert.equal(ins.control('S', 'x').error, 'unknown-action');
});
test('the reduced traces reach both ends of the raw capture: constant signal, PWM and a window whose sides fall between steps', async () => {
  const m = model(); m.netlist.components.push(C('K', 'constant', {y: 'k'}, {value: 1}), C('PK', 'probe', {u: 'k'}, {name: 'k'}));
  const at = {window: 5.0000007e-3, mode: 'normal', level: 0.5, position: 0.3333, source: 0}, ins = createInstruments([{id: 'S', signals: ['gate', 'k', 'vc'], settings: at}], {maxPoints: 200}); await run(m, {instruments: ins});
  const c = ins.report()[0].capture, raw = ins.control('S', 'capture').rows; assert.ok(raw.t.length > 2000);
  for (const [j, tr] of c.traces.entries()) {
    assert.ok(tr.t.length <= 200); assert.equal(tr.t[0], raw.t[0]); assert.equal(tr.t.at(-1), raw.t.at(-1)); assert.equal(tr.t[1], raw.t[1]); assert.equal(tr.t.at(-2), raw.t.at(-2)); assert.equal(tr.y.at(-1), raw.y[j].at(-1));
    assert.ok(tr.t[0] <= c.t0 + 1e-12 && tr.t.at(-1) >= c.t1 - 1e-12, `the window is covered: ${tr.t[0]} ${c.t0} ${tr.t.at(-1)} ${c.t1}`);
  }
});
test('a vector signal gives one channel per element; an external trigger is not a channel; a wrong signal or setting is refused with the instrument named', async () => {
  const m = model({tStop: 5e-3}); m.netlist.components.push(C('M', 'mux', {u1: 'vc', u2: 'g', y: 'mx'}, {n: 2}), C('PM', 'probe', {u: 'mx'}, {name: 'mx'}));
  const ins = createInstruments([{id: 'S', signals: ['mx'], ext: 'gate', settings: {window: 1e-3, source: 'ext', level: 0.5, mode: 'normal'}}]); await run(m, {instruments: ins});
  const r = ins.all().S; assert.deepEqual(r.channels, ['mx(1)', 'mx(2)']); assert.equal(r.stored.y.length, 2); assert.ok(r.capture.trigger > 0);
  await assert.rejects(run(model(), {instruments: createInstruments([{id: 'S1', signals: ['nope'], settings: {window: 1}}])}), /S1.*nope/);
  await assert.rejects(run(model(), {instruments: createInstruments([{id: 'S1', signals: ['vc'], settings: {window: 0}}])}), /S1.*window/);
});
test('new settings during the run keep the samples already stored; the limits of the buffer are fixed', () => {
  const q = createAcquisition({window: 1, depth: 3, mode: 'single', level: 5}), wave = (t) => [Math.sin(2 * Math.PI * t - 1)];
  for (let k = 0; k < 2500; k++) q.step(k * 1e-3, wave(k * 1e-3)); assert.equal(q.capture, null, 'the level is never reached');
  assert.equal(q.configure({level: 0, window: 0.5}), null); assert.equal(q.stored().t.length, 2500);
  for (let k = 2500; k < 5000; k++) q.step(k * 1e-3, wave(k * 1e-3));
  assert.ok(Math.abs(q.capture.t1 - q.capture.t0 - 0.5) < 1e-12); assert.equal(q.capture.partial, false); assert.equal(q.state, 'stopped');
  assert.deepEqual(q.configure({maxSamples: 10}), {param: 'maxSamples', rule: 'fixed'}); assert.equal(q.configure({window: 9})?.param, 'depth'); assert.equal(q.settings.window, 0.5, 'nothing changed'); assert.equal(q.state, 'stopped');
});
test('the Worker reports during the run, answers while it runs and gives the raw buffer at the end', async () => {
  const sent = [], waiters = []; globalThis.self = {postMessage: (m) => { sent.push(m); for (const w of waiters.splice(0)) w(); }};
  const until = async (f) => { for (;;) { const m = sent.find(f); if (m) return m; const e = sent.find((x) => x.type === 'error'); if (e) throw new Error(e.message); await new Promise((r) => waiters.push(r)); } };
  const createUrl = URL.createObjectURL, NodeBlob = globalThis.Blob;   // Node imports no blob: address: the generated code goes as data:
  globalThis.Blob = class { constructor(parts) { this.code = parts.join(''); } }; URL.createObjectURL = (b) => `data:text/javascript,${encodeURIComponent(b.code)}`;
  try {
    await import('../assets/js/fastsim/sim-worker.js'); const post = (data) => globalThis.self.onmessage({data});
    const done = post({type: 'run', engine: 'js', model: model({tStop: 1.5}), instrumentMs: 20, instruments: [{id: 'S', signals: ['vc', 'gate'], settings: {window: 2e-3, depth: 0.01, mode: 'single', source: 1, level: 0.5}}]});
    const first = await until((m) => m.type === 'instruments'); assert.equal(first.list[0].id, 'S');
    await post({type: 'instrument', id: 'S', action: 'arm', request: 7}); assert.equal((await until((m) => m.type === 'instrumentReply')).request, 7);
    await post({type: 'instrument', id: 'S', action: 'stored', request: 8}); const r = await until((m) => m.request === 8); assert.ok(r.rows.t.length > 1000 && r.rows.y.length === 2);
    await post({type: 'instrument', id: 'S', action: 'all', request: 9}); const w = (await until((m) => m.request === 9)).data; assert.deepEqual(w.channels, r.channels); assert.ok(w.stored.t.length > 1000 && w.capture.n >= 1);
    await done; const end = await until((m) => m.type === 'result'); const k = end.instruments.S; assert.ok(Math.abs(k.stored.t.at(-1) - 1.5) < 1e-9); assert.ok(k.stored.t.length >= 10000); assert.ok(k.capture.n >= 1);
    assert.ok(sent.filter((m) => m.type === 'instruments').length >= 2);
    // stop: the Worker waits and gives the samples; the page then ends it (here, it goes on so that the test ends)
    sent.length = 0; const again = post({type: 'run', engine: 'js', model: model({tStop: 1.5}), instrumentMs: 20, instruments: [{id: 'S', signals: ['vc'], settings: {window: 2e-3, depth: 0.01, mode: 'free'}}]});
    await until((m) => m.type === 'instruments'); await post({type: 'collect'}); const last = await until((m) => m.type === 'collected'), kept = last.instruments.S; assert.equal(last.list[0].id, 'S');
    assert.ok(kept.stored.t.length > 1000 && kept.stored.t.at(-1) < 1.5); await post({type: 'resume'}); await again;
  } finally { delete globalThis.self; globalThis.Blob = NodeBlob; URL.createObjectURL = createUrl; }
});
