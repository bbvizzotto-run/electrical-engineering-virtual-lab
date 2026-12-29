// Visualization widgets in the FastSim (assets/js/editor/domains/fastsim-widgets.js): editor types, engine recording under the component id, no effect on the run.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {WIDGET_SINKS, BLOCKS} from '../assets/js/fastsim/blocks.js';
import {fastsimDomain, FASTSIM_CATEGORIES, getSpec} from '../assets/js/editor/domains/fastsim.js';
import {FASTSIM_WIDGET_TYPES, FASTSIM_SINK_TYPES, FASTSIM_SOURCE_TYPES, contractTypeOf, fastSimWidgetSpec, contractParams, widgetParamsOf, isFastSimWidget} from '../assets/js/editor/domains/fastsim-widgets.js';
import {WIDGET_TYPES, widgetSize, initialValue} from '../assets/js/editor/widgets/contract.js';
import {sinkState, lastFinite} from '../assets/js/editor/widgets/sink-feed.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {validateEvlm} from '../assets/js/evlm/run.js';
import {createRunState} from '../assets/js/editor/widgets/run-state.js';
import {createInstruments} from '../assets/js/fastsim/instruments.js';
import {scopeInstruments} from '../assets/js/editor/domains/fastsim-widgets.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsw-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const model = (components, simulation) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, simulation: {tStop: 0.01, dt: 1e-4, decimation: 1, ...simulation}});
const run = (m) => runModel(m, {}, {loader});

test('a run tells the values of the widget parameters before its first step, and a face takes them where the document has an expression', async () => {
  const seen = [], m = {...model([C('S', 'cmd_selector', {y: 'a'}, {options: 'A=10, B=20, C=30', initial: 'K', caption: 'mode'}), C('L', 'cmd_slider', {y: 'b'}, {min: '0', max: '4*N', initial: 'N+4', step: 1}), C('D', 'display', {u: 'a'}, {}), C('E', 'gauge', {u: 'b'}, {max: '4*N'})]), parameters: {N: {value: 2}}, scripts: {init: 'K = N;'}};
  const r = await runModel(m, {}, {loader, onWidgetParams: (p) => seen.push(p)});
  assert.equal(seen.length, 1); assert.deepEqual(Object.keys(seen[0]).sort(), ['D', 'E', 'L', 'S']);
  assert.deepEqual(seen[0].S, {initial: 2}, 'texts stay in the document'); assert.equal(seen[0].L.max, 8); assert.equal(seen[0].E.max, 8); assert.equal(r.inputLog?.length ?? 0, 0, 'not a command');
  const [S, L] = m.netlist.components, st = createRunState(); let told = [];
  st.subscribe((ids) => { told = ids; }); st.setParams(seen[0]); assert.deepEqual(told.sort(), ['D', 'E', 'L', 'S']);
  assert.equal(initialValue('selector', widgetParamsOf(S, st.paramsOf('S'))), 20); assert.equal(lastFinite(r.signals.D), 20);
  assert.equal(initialValue('slider', widgetParamsOf(L, st.paramsOf('L'))), 6); assert.equal(lastFinite(r.signals.E), 6);
  assert.equal(widgetParamsOf({...L, params: {...L.params, max: '7'}}, st.paramsOf('L')).max, 7, 'a number in the document wins over an older run');
  st.clear(); assert.equal(st.paramsOf('S'), null);
  const q = widgetParamsOf({type: 'cmd_slider', params: {min: '5', max: 'N'}}); assert.ok(q.min === 5 && q.max > q.min, 'before a run the scale can still be drawn');
});
test('a numeric parameter of a widget may be an expression in the text of the model: the diagram is still drawn', () => {
  for (const [c, k] of [['cmd_slider(y=x, max=4*K)', 'max'], ['cmd_knob(y=x, initial=K)', 'initial'], ['cmd_selector(y=x, initial=K)', 'initial']]) {
    const v = createEvlmDocument(`evlm 1\nmodel a\n  netlist\n    S = ${c}\n    G = gauge(u=x, max=4*K)\n  end\n  simulation = transient(tStop=1, dt=1e-3)\n  \`\`\`evls init\n  K = 2;\n  \`\`\`\nend\n`, {lang: 'en'}).view;
    assert.equal(v.mode, 'generated', c); assert.match(String(v.model.diagram.components.find((x) => x.id === 'S').params[k]), /K/, c);
  }
});
test('limits, step and initial value that do not agree are refused by the Inspector, the .evlm and the engine, also when they come from expressions', async () => {
  const cases = [
    ['cmd_xy', {xmin: 5, xmax: 1, x0: 2}, /xmax/], ['cmd_xy', {ymin: 1, ymax: 1, y0: 1}, /ymax/], ['cmd_xy', {xmin: 0, xmax: 10, ymin: 0, ymax: 1, step: 2}, /step/], ['cmd_xy', {xmin: 0, xmax: 1, x0: 3}, /x0/], ['cmd_xy', {ymin: 0, ymax: 1, y0: -1}, /y0/], ['cmd_xy', {step: -1}, /step/],
    ['cmd_slider', {min: 5, max: 1, initial: 2}, /max/], ['cmd_knob', {min: 0, max: 1, initial: 3}, /initial/], ['cmd_numeric', {min: 0, max: 1, step: 2}, /step/],
  ];
  const outs = (t) => (t === 'cmd_xy' ? {x: 'a', y: 'b'} : {y: 'a'}), sinks = (t) => (t === 'cmd_xy' ? [C('E', 'display', {u: 'b'}, {})] : []);
  for (const [type, params, word] of cases) {
    const m = (p, extra = {}) => ({...model([C('W', type, outs(type), p), C('D', 'display', {u: 'a'}, {}), ...sinks(type)]), ...extra}), names = Object.keys(params);
    assert.match(fastsimDomain.types[type].check(params)?.param ?? '', word);
    await assert.rejects(run(m(params)), (e) => /W/.test(e.message) && word.test(e.message), `${type} ${JSON.stringify(params)}`);
    // the same values from the parameters of the model: known only after they are evaluated
    await assert.rejects(run(m(Object.fromEntries(names.map((k) => [k, `P_${k}+0`])), {parameters: Object.fromEntries(names.map((k) => [`P_${k}`, {value: params[k]}]))})), (e) => /W/.test(e.message) && word.test(e.message), `${type} by expression`);
    for (const lang of ['pt-BR', 'en', 'es']) {
      const v = validateEvlm(`evlm 1\nmodel a\n  netlist\n    W = ${type}(${type === 'cmd_xy' ? 'x=a, y=b' : 'y=a'}, ${names.map((k) => `${k}=${params[k]}`).join(', ')})\n    D = display(u=a)\n  end\n  simulation = transient(tStop=1, dt=1e-3)\nend\n`, {lang}), e = v.problems.find((q) => q.code === 'E123');
      assert.match(e?.message ?? '', word); assert.equal(v.canSimulate, false);
    }
  }
  // what is not known yet is not judged, and is never replaced by a default to judge the rest
  assert.equal(fastsimDomain.types.cmd_slider.check({min: '5', max: 'N', initial: '6'}), null);
  assert.equal(validateEvlm('evlm 1\nmodel a\n  netlist\n    W = cmd_slider(y=a, min=5, max=Top, initial=6)\n    D = display(u=a)\n  end\n  simulation = transient(tStop=1, dt=1e-3)\n  ```evls init\n  Top = 9;\n  ```\nend\n', {lang: 'en'}).problems.some((q) => q.code === 'E123'), false);
});
test('a parameter evaluated to something that is not a finite real number is refused, while an expression not evaluated yet is not', async () => {
  const fields = {cmd_slider: ['min', 'max', 'step', 'initial'], cmd_knob: ['min', 'max', 'step', 'initial'], cmd_numeric: ['min', 'max', 'step', 'initial'], cmd_selector: ['initial'], cmd_xy: ['xmin', 'xmax', 'x0', 'ymin', 'ymax', 'y0', 'step']};
  for (const [type, names] of Object.entries(fields)) for (const k of names) {
    const xy = type === 'cmd_xy';
    for (const bad of [NaN, Infinity, [1, 2]]) assert.throws(() => BLOCKS[type].init({[k]: bad}, {id: 'W'}), new RegExp(`W: ${k} `), `${type}.${k} = ${bad}`);
    const m = {...model([C('W', type, xy ? {x: 'a', y: 'b'} : {y: 'a'}, {[k]: 'Bad'}), C('D', 'display', {u: 'a'}, {}), ...(xy ? [C('E', 'display', {u: 'b'}, {})] : [])]), scripts: {init: 'Bad = 0/0;'}};
    assert.equal(fastsimDomain.types[type].check({[k]: 'Bad'}), null); await assert.rejects(run(m), new RegExp(`W.*${k}`), `${type}.${k} by expression`);
  }
});
test('the scope keeps its instrument in the model: the settings reach the acquisition evaluated, and settings that do not agree are refused', async () => {
  const pwm = [C('M', 'constant', {y: 'm'}, {value: 0.3}), C('CR', 'carrier', {y: 'c'}, {f: 1000, min: 0, max: 1, phase: 0}), C('PW', 'pwm', {m: 'm', c: 'c', g: 'g', gn: 'gn'}, {deadTime: 0}), C('G', 'gain', {u: 'g', y: 'v'}, {K: 5}), C('X', 'mux', {u1: 'v', u2: 'g', y: 'x'}, {n: 2})];
  const scoped = (p) => ({...model([...pwm, C('O', 'scope', {u: 'x'}, p)], {tStop: 0.02, dt: 1e-6, decimation: 100}), parameters: {Lv: {value: 2.5}}});
  const ins = createInstruments(scopeInstruments); await runModel(scoped({window: 2e-3, trigMode: 'normal', trigLevel: 'Lv', trigPos: 25, depth: '4e-3', trigEdge: 'falling'}), {}, {loader, instruments: ins});
  const r = ins.all().O; assert.deepEqual(r.channels, ['O(1)', 'O(2)']); assert.ok(Math.abs(r.capture.trigger - r.capture.t0 - 0.5e-3) < 1e-9); assert.ok(r.stored.t.at(-1) - r.stored.t[0] >= 4e-3 - 2e-6);
  const k = r.capture.t.findIndex((t) => t >= r.capture.trigger - 1e-12); assert.ok(r.capture.y[0][k - 1] === 5 && r.capture.y[0][k] === 0, 'falling edge');
  await assert.rejects(runModel(scoped({window: 2e-3, trigMode: 'normal', trigChannel: 3}), {}, {loader, instruments: createInstruments(scopeInstruments)}), /O.*source/);
  // free run: a channel (or a position) of the hidden trigger that no longer fits the signal does not stop the run, and the model keeps it for when the trigger is back
  const hidden = {window: 2e-3, trigChannel: 3, trigPos: 150, trigMode: 'free'}, free = createInstruments(scopeInstruments); await runModel(scoped(hidden), {}, {loader, instruments: free});
  assert.ok(free.report()[0].rolling.traces.length >= 1); assert.equal(contractParams(hidden).trigChannel, 3);
  assert.equal(scopeInstruments([{id: 'O', type: 'scope', params: {...hidden, trigMode: 'auto'}}])[0].settings.source, 2);
  const check = fastsimDomain.types.scope.check;
  assert.equal(check({}), null); assert.equal(check({window: 1, depth: 0.5})?.param, 'depth'); assert.equal(check({window: 1, savePeriod: 1})?.param, 'savePeriod'); assert.equal(check({trigMode: 'auto', trigPos: 101})?.param, 'trigPos'); assert.equal(check({window: 1, depth: 0, savePeriod: 0.1}), null);
});
test('the XY scope reads x and y of the same step, records them under its id and refuses a vector', async () => {
  const src = [C('A', 'sine', {y: 'a'}, {amp: 2, f: 50}), C('B', 'sine', {y: 'b'}, {amp: 1, f: 100, phase: 90})], m = model([...src, C('O', 'xyscope', {x: 'a', y: 'b'}, {window: 0.02, xlabel: 'i', ylabel: 'v'})], {tStop: 0.05, dt: 1e-5, decimation: 50});
  const ins = createInstruments(scopeInstruments), r = await runModel(m, {}, {loader, instruments: ins}), {channels, stored} = ins.all().O, [x, y] = stored.y;
  assert.deepEqual(channels, ['O.x', 'O.y']); assert.ok(r.signals['O.x'] && r.signals['O.y'] && !r.signals.O); assert.ok(stored.t.length >= 2000);
  for (let i = 0; i < x.length; i++) assert.ok(Math.abs(y[i] - (1 - x[i] ** 2 / 2)) < 1e-9, 'a parabola: the pairs are of the same instant');
  const {traces: [p, q]} = ins.report()[0].rolling; assert.deepEqual(p.t, q.t); assert.ok(p.t.length <= 1200 && p.y.every((v, i) => Math.abs(q.y[i] - (1 - v ** 2 / 2)) < 1e-9)); assert.ok(Math.abs(p.t.at(-1) - 0.05) < 1e-9);
  const bad = model([...src, C('X', 'mux', {u1: 'a', u2: 'b', y: 'ab'}, {n: 2}), C('O', 'xyscope', {x: 'ab', y: 'b'}, {})]);
  await assert.rejects(runModel(bad, {}, {loader, instruments: createInstruments(scopeInstruments)}), /XY O.*escalares/);
});
test('the visualization widgets are FastSim types in their own palette category, sinks with one signal input on the grid', () => {
  assert.deepEqual([...FASTSIM_SINK_TYPES], ['display', 'led', 'scope', 'gauge', 'bar', 'xyscope']);
  assert.deepEqual([...WIDGET_SINKS], [...FASTSIM_SINK_TYPES]);
  assert.deepEqual([...FASTSIM_CATEGORIES.find((c) => c.id === 'widgets').types].sort(), [...FASTSIM_WIDGET_TYPES].sort());
  for (const type of FASTSIM_SINK_TYPES) {
    const d = fastsimDomain.types[type], s = getSpec(type), {w, h} = widgetSize(type);
    assert.ok(d, type); assert.equal(s.W, w); assert.equal(s.H, h);
    assert.deepEqual(d.ports.map((p) => [p.id, p.kind, p.domain, p.offset.x, p.offset.y]), type === 'xyscope' ? [['x', 'signal-in', 'signal', 0, 40], ['y', 'signal-in', 'signal', 0, 120]] : [['u', 'signal-in', 'signal', 0, h / 2]]);
    assert.equal(d.ports[0].offset.y % 10, 0);
    assert.equal(BLOCKS[type], BLOCKS.probe, 'the engine block is the recording of a probe');
    assert.ok(isFastSimWidget(type));
  }
  assert.equal(isFastSimWidget('probe'), false); assert.equal(isFastSimWidget('slider'), false);
  assert.throws(() => fastSimWidgetSpec('slider'), RangeError);
  assert.throws(() => fastSimWidgetSpec('switch'), RangeError, 'the power switch is not a widget');
});
test('the parameters are the ones of the shared contract, with `label` named `caption` (a name of a component is not a label)', () => {
  for (const type of FASTSIM_WIDGET_TYPES) {
    const spec = fastSimWidgetSpec(type), contract = Object.keys(WIDGET_TYPES[contractTypeOf(type)].params).filter((k) => !(type === 'cmd_slider' && k === 'orientation')).map((k) => (k === 'label' ? 'caption' : k)).sort();
    assert.deepEqual(Object.keys(spec.params).sort(), contract, type);
    assert.deepEqual(Object.keys(fastsimDomain.types[type].params).sort(), contract, type);
  }
  assert.deepEqual(contractParams({caption: 'y', unit: 'V', decimals: 2}), {label: 'y', unit: 'V', decimals: 2});
  assert.equal(widgetParamsOf({type: 'display', params: {caption: 'y = 2x'}}).label, 'y = 2x'); assert.equal(widgetParamsOf({type: 'display', params: {}}).decimals, 3);
});
test('a run records the signal of each widget under its id, without changing the other signals', async () => {
  const base = [C('K', 'constant', {y: 'x'}, {value: 3}), C('G', 'gain', {u: 'x', y: 'y'}, {K: 2})];
  const plain = await run(model([...base, C('P', 'probe', {u: 'y'}, {name: 'p'})]));
  const withW = await run(model([...base, C('P', 'probe', {u: 'y'}, {name: 'p'}), C('D1', 'display', {u: 'y'}, {caption: 'y', unit: 'V', decimals: 2}), C('L1', 'led', {u: 'y'}, {threshold: 5}), C('S1', 'scope', {u: 'y'}, {window: 0.01}), C('GA', 'gauge', {u: 'y'}, {max: 10}), C('BA', 'bar', {u: 'y'}, {max: 10})]));
  for (const id of ['D1', 'L1', 'S1', 'GA', 'BA']) { assert.ok(withW.signals[id], `${id} recorded`); assert.equal(lastFinite(withW.signals[id]), 6); assert.equal(withW.signals[id].length, withW.t.length); }
  assert.deepEqual(withW.t, plain.t, 'same time base');
  assert.deepEqual(withW.signals.p, plain.signals.p, 'the other signals are identical');
  assert.deepEqual(withW.signals.y, plain.signals.y);
  assert.equal(withW.stats.steps, plain.stats.steps, 'the widgets add no step');
});
test('a widget reads a boolean signal too, and an unconnected input is the usual model error', async () => {
  const r = await run(model([C('K', 'constant', {y: 'x'}, {value: 1}), C('T', 'constant', {y: 'th'}, {value: 0.5}), C('C', 'compare', {a: 'x', b: 'th', y: 'b'}, {op: '>'}), C('L', 'led', {u: 'b'}, {})]));
  assert.equal(lastFinite(r.signals.L), 1);
  await assert.rejects(run(model([C('K', 'constant', {y: 'x'}, {value: 1}), C('D', 'display', {}, {})])), /não conectada/);
});
test('the state of a sink widget comes from the last finite sample; a scope also keeps the series; a missing series is not a number', () => {
  assert.equal(lastFinite([1, 2, NaN]), 2); assert.ok(Number.isNaN(lastFinite([NaN]))); assert.ok(Number.isNaN(lastFinite(undefined)));
  assert.deepEqual(sinkState('display', {t: [0, 1], y: [1, 5]}), {value: 5});
  assert.deepEqual(sinkState('scope', {t: [0, 1], y: [1, 5]}), {value: 5, series: {t: [0, 1], y: [1, 5]}});
  assert.ok(Number.isNaN(sinkState('led', null).value)); assert.equal(sinkState('scope', null).series, null);
});
test('the run state store tells its listeners once per update, forgets on clear and stops after unsubscribe', () => {
  const st = createRunState(), seen = [];
  const off = st.subscribe((ids) => seen.push(ids));
  st.setMany({a: {value: 1}, b: {value: 2}}); st.setMany({}); assert.deepEqual(seen, [['a', 'b']]); assert.deepEqual(st.get('a'), {value: 1}); assert.equal(st.get('zz'), null);
  st.clear(); assert.equal(st.size, 0); assert.deepEqual(seen.at(-1).sort(), ['a', 'b']);
  off(); st.setMany({a: {}}); assert.equal(seen.length, 2);
});

test('the command widgets are `cmd_*` types with one signal output on the grid, and run as the `input` block', async () => {
  assert.deepEqual([...FASTSIM_SOURCE_TYPES], ['cmd_slider', 'cmd_numeric', 'cmd_switch', 'cmd_button', 'cmd_knob', 'cmd_selector', 'cmd_xy']);
  assert.equal(contractTypeOf('cmd_switch'), 'switch'); assert.equal(contractTypeOf('display'), 'display');
  for (const type of FASTSIM_SOURCE_TYPES) {
    const d = fastsimDomain.types[type], {w, h} = widgetSize(contractTypeOf(type));
    assert.ok(d, type);
    assert.deepEqual(d.ports.map((p) => [p.id, p.kind, p.offset.x, p.offset.y]), type === 'cmd_xy' ? [['x', 'signal-out', w, 40], ['y', 'signal-out', w, 80]] : [['y', 'signal-out', w, h / 2]]);
    assert.equal(BLOCKS[type].isInput, true); if (type !== 'cmd_xy') assert.equal(BLOCKS[type].output, BLOCKS.input.output);
    assert.ok(isFastSimWidget(type));
  }
  assert.ok(fastsimDomain.types.switch && !isFastSimWidget('switch'), 'the power switch is untouched');
  // the initial value reaches the run, and the component id is the channel
  const r = await run(model([C('S1', 'cmd_slider', {y: 'x'}, {initial: 3, max: 10, step: 1}), C('G', 'gain', {u: 'x', y: 'y'}, {K: 2}), C('D1', 'display', {u: 'y'})]));
  assert.ok(r.signals.D1.every((v) => v === 6));
  const q = await run(model([C('K1', 'cmd_knob', {y: 'k'}, {initial: 4, max: 10, step: 1}), C('M1', 'cmd_selector', {y: 'm'}, {options: 'Low=0.5, High=2', initial: 2}), C('X', 'product', {u1: 'k', u2: 'm', y: 'y'}), C('D1', 'display', {u: 'y'})]));
  assert.ok(q.signals.D1.every((v) => v === 8));
});

test('the live buffer keeps the last RAW value, also past the decimation (a display or LED never shows a bucket extreme instead)', async () => {
  const {createLiveBuffer} = await import('../assets/js/fastsim/live-buffer.js');
  const buf = createLiveBuffer({maxPoints: 100, windowSec: 0});
  const n = 5000, t = Float64Array.from({length: n}, (_, i) => i * 1e-3), y = Float64Array.from({length: n}, (_, i) => (i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 0.5));   // the last bucket is [0, 1, 0.5]
  buf.append(t, {s: y});
  assert.equal(buf.snapshot().series.s.length < n, true, 'it was decimated');
  assert.equal(buf.lastValue('s'), y[n - 1]);
  assert.ok(Number.isNaN(buf.lastValue('absent')));
  buf.append(Float64Array.of(10), {s: Float64Array.of(NaN)});
  assert.equal(buf.lastValue('s'), y[n - 1], 'a NaN does not replace the last finite value');
  // a window that trims the old points does not lose it either
  const w = createLiveBuffer({maxPoints: 100, windowSec: 0.5});
  w.append(Float64Array.of(0, 10), {s: Float64Array.of(7, 9)});
  assert.equal(w.lastValue('s'), 9);
});


test('before the first command the engine holds the value the face shows (snapped to min, max and step), in a normal run too', async () => {
  const {initialCommandValue} = await import('../assets/js/editor/domains/fastsim-widgets.js');
  const p = {min: 0, max: 1, step: 0.3, initial: 0.5};
  assert.equal(initialCommandValue('cmd_slider', p), 0.6);
  assert.equal(initialCommandValue('cmd_switch', {initial: true}), 1); assert.equal(initialCommandValue('cmd_button', {}), 0);
  const r = await run(model([C('S1', 'cmd_slider', {y: 'x'}, p), C('D1', 'display', {u: 'x'})]));
  assert.ok(r.signals.D1.every((v) => Math.abs(v - 0.6) < 1e-12), 'the display sees 0.6, as the slider shows');
});
test('the vertical slider is not offered until the Canvas resizes the box and the pin: the box stays 160 x 40 and the parameter is not in the editor', () => {
  assert.equal('orientation' in fastSimWidgetSpec('cmd_slider').params, false);
  assert.equal('orientation' in fastsimDomain.types.cmd_slider.params, false);
  assert.equal(widgetParamsOf({type: 'cmd_slider', params: {orientation: 'vertical'}}).orientation, 'horizontal');
  const s = getSpec('cmd_slider'); assert.equal(s.W, 160); assert.equal(s.H, 40);
});

test('a selector that is not valid never runs: the Inspector, the text and the run refuse it, a value known only at the init included', async () => {
  const {runEvlm} = await import('../assets/js/evlm/run.js');
  const check = fastsimDomain.types.cmd_selector.check, sel = (p, extra = {}) => ({...model([C('M', 'cmd_selector', {y: 'm'}, p), C('D', 'display', {u: 'm'})]), ...extra});
  const text = (args, head = '') => `evlm 1\nmodel t\n${head}  netlist\n    M1 = cmd_selector(y=m, ${args})\n    D1 = display(u=m)\n  end\n  simulation = transient(tStop=0.001, dt=1e-4)\nend\n`;
  for (const [options, initial, param, word] of [['Modo=abc', 1, 'options', /Modo=abc/], ['Baixo=5, Alto=5', 2, 'options', /Alto=5/], ['A=1, B=2', 3, 'initial', /initial/], ['A=1, B=2', 0, 'initial', /initial/]]) {
    assert.equal(check({options, initial: String(initial)})?.param, param, options);
    await assert.rejects(run(sel({options, initial})), word);
    for (const lang of ['pt-BR', 'en', 'es']) { const v = validateEvlm(text(`options='${options}', initial=${initial}`), {lang}), e = v.problems.find((q) => q.code === 'E123'); assert.equal(v.canSimulate, false); assert.match(e?.message ?? '', word); assert.equal(e.line, 4); }
    let ran = false; await runEvlm(text(`options='${options}', initial=${initial}`), {run: () => { ran = true; }}); assert.equal(ran, false, 'nothing ran');
  }
  // the position as an expression: valid in the Inspector, judged when its value is known
  assert.equal(check({options: 'A=1, B=2', initial: 'N'}), null); assert.equal(check({options: 'A=x', initial: 'N'})?.param, 'options');
  assert.equal(lastFinite((await run(sel({options: 'A=1, B=2', initial: 'N'}, {parameters: {N: {value: 2}}}))).signals.D), 2);
  await assert.rejects(run(sel({options: 'A=1, B=2', initial: 'N'}, {parameters: {N: {value: 5}}})), /initial/);
  // the other widgets: the same rule of the shared contract in the Inspector, with text, numbers or expressions
  const other = (t, p) => fastsimDomain.types[t].check(p);
  assert.equal(other('cmd_slider', {min: '5', max: '1', step: '1', initial: '1'})?.param, 'max'); assert.equal(other('cmd_slider', {min: '0', max: 'Vmax', step: '1', initial: '9'}), null); assert.equal(other('scope', {autoscale: '1', window: '0.1'}), null); assert.equal(other('gauge', {min: 0, max: 0})?.param, 'max');
  for (const t of FASTSIM_WIDGET_TYPES) assert.equal(other(t, Object.fromEntries(Object.entries(getSpec(t).params).map(([k, q]) => [k, q.default]))), null, `${t}: its defaults are valid`);
});

test('an XY control gives its initial point, takes a command per axis at the same step, and is replayed and renamed by its two channels', async () => {
  const {createCommandQueue} = await import('../assets/js/editor/widgets/command-queue.js'), {scenarioCommands} = await import('../assets/js/editor/domains/fastsim-widgets.js'), {followNames} = await import('../assets/js/fastsim/scenarios.js');
  const m = model([C('XY1', 'cmd_xy', {x: 'a', y: 'b'}, {xmin: -10, xmax: 10, x0: 2, ymin: -10, ymax: 10, y0: -3, step: 1}), C('DA', 'display', {u: 'a'}), C('DB', 'display', {u: 'b'})]);
  const plain = await run(m); assert.ok(plain.signals.DA.every((v) => v === 2) && plain.signals.DB.every((v) => v === -3));
  const queue = createCommandQueue(); queue.level('XY1.x', 5); queue.level('XY1.y', 6);
  const live = await runModel(m, {}, {loader, commands: queue}); assert.deepEqual(live.inputLog.map((e) => [e.id, e.value]), [['XY1.x', 5], ['XY1.y', 6]]); assert.equal(live.inputLog[0].step, live.inputLog[1].step); assert.equal(live.inputRefused, 0);
  const rows = [[0.002, 'XY1.x', 7], [0.004, 'XY1.y', 8], [0.005, 'XY1', 1]], {commands, missing} = scenarioCommands(rows, m.netlist.components); assert.deepEqual(missing, ['XY1']);
  const again = await runModel(m, {}, {loader, commands}), at = (s, t) => again.signals[s][again.t.findIndex((q) => q >= t - 1e-9)];
  assert.deepEqual([at('DA', 0.001), at('DB', 0.001), at('DA', 0.003), at('DB', 0.003), at('DA', 0.009), at('DB', 0.009)], [2, -3, 7, -3, 7, 8]);
  const draw = (id) => ({components: [{id, type: 'cmd_xy', position: {x: 0, y: 0}}]});
  assert.deepEqual(followNames([{name: 'a', values: {}, commands: rows.slice(0, 2)}], draw('XY1'), draw('PAD'))[0].commands, [[0.002, 'PAD.x', 7], [0.004, 'PAD.y', 8]]);
});
test('a scale that only has its values in the run is judged there: finite and in order when it is in use', async () => {
  const S = C('A', 'sine', {y: 'a'}, {amp: 1, f: 50}), sim = {tStop: 1e-3, dt: 1e-5};
  const go = (type, params, N) => runModel({...model([S, C('W', type, type === 'xyscope' ? {x: 'a', y: 'a'} : {u: 'a'}, params)], sim), scripts: {init: `N = ${N};`}}, {}, {loader});
  const xy = {autoscale: false, xmin: 'N', xmax: '2', ymin: '-1', ymax: '1'};
  assert.equal(fastsimDomain.types.xyscope.check(xy), null, 'not known in the Inspector');
  await go('xyscope', xy, 1); await assert.rejects(go('xyscope', xy, 2), /W: xmax deve ser maior/); await assert.rejects(go('xyscope', xy, 3), /W: xmax/); await assert.rejects(go('xyscope', {...xy, xmin: '0', ymin: 'N'}, 1), /W: ymax/); await assert.rejects(go('xyscope', xy, 'Inf'), /W: xm/);
  await go('xyscope', {...xy, autoscale: true}, 2);   // the fixed limits are not in use
  await assert.rejects(go('scope', {autoscale: false, ymin: 'N', ymax: '1'}, 1), /W: ymax/); await go('scope', {autoscale: false, ymin: 'N', ymax: '1'}, 0);
  for (const type of ['gauge', 'bar']) { await assert.rejects(go(type, {min: 'N', max: '1'}, 1), /W: max/); await go(type, {min: 'N', max: '1'}, 0); }
});
