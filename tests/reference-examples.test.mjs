// The official examples give what their reference says (data/reference-examples.json, scripts/reference-examples.mjs; docs/FAST-SIM.md, "Exemplos de referência").
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { compareExample, exampleText, measureExample, numbers, readReference, rmsRegionOf, flowSignals } from '../scripts/reference-examples.mjs';
import { needsColdStartNotice, onlyFlowRegionsOf } from '../assets/js/editor/region-flow-model.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';

const { examples } = readReference(), how = (id) => `Um exemplo de referência não muda para esconder uma regressão. Se a mudança é de propósito: node scripts/reference-examples.mjs --update ${id} --reason "..."`;

test('every example has a reference, with a version for each content and why it changed', () => {
  assert.deepEqual(Object.keys(examples), EXAMPLES.map((e) => e.id));
  for (const [id, r] of Object.entries(examples)) {
    assert.deepEqual(r.history.map((h) => h.version), r.history.map((_, i) => i + 1), id); assert.equal(r.version, r.history.length, id); assert.equal(r.sha256, r.history.at(-1).sha256, id);
    for (const h of r.history) { assert.ok(h.reason.trim(), id); assert.match(h.date, /^\d{4}-\d\d-\d\d$/); assert.match(h.sha256, /^[0-9a-f]{64}$/); } assert.ok(r.tolerance > 0 && r.tolerance <= 1e-3, id);
  }
});

for (const ex of EXAMPLES) test(`${ex.id}: the file and the numbers of the reference`, async () => {
  const r = examples[ex.id]; assert.equal(sha256Text(exampleText(ex)), r.sha256, how(ex.id)); assert.ok(Object.keys(r.signals).length);
  assert.deepEqual(compareExample(r, await measureExample(ex)), [], how(ex.id));
});

test('a difference above the tolerance, a signal that left and a new one are said', () => {
  const s = { min: -1, max: 2, mean: 0, rms: 1, last: 0 }, r = { points: 3, tolerance: 1e-3, signals: { a: s, b: s } };
  assert.deepEqual(compareExample(r, { points: 3, signals: { a: { ...s, mean: 1.9e-3 }, b: s } }), []);
  assert.deepEqual(compareExample(r, { points: 4, signals: { a: { ...s, mean: 2.1e-3 }, c: s } }), ['4 points, 3 in the reference', 'a, mean: 0.0021, 0 in the reference', 'b: missing', 'c: new']);
  assert.equal(compareExample(r, { points: 3, signals: { a: { ...s, last: NaN }, b: s } }).length, 1);
});

test('the same values at other instants are another result', () => {
  const v = Array.from({ length: 800 }, (_, i) => Math.sin(i / 40)), late = [v[0], ...v.slice(101, 799), ...v.slice(1, 101), v[799]], of = (x) => ({ points: x.length, tolerance: 1e-3, signals: { a: numbers(x) } }), five = ({ windows, ...n }) => { void windows; return Object.values(n); };
  five(numbers(v)).forEach((x, i) => assert.ok(Math.abs(x - five(numbers(late))[i]) < 1e-9, 'the five numbers do not tell them apart'));
  assert.deepEqual(compareExample(of(v), of(v)), []); assert.ok(compareExample(of(v), of(late)).some((t) => /window/.test(t)));
  for (const r of Object.values(examples)) for (const s of Object.values(r.signals)) assert.equal(s.windows.length, 8);
});

test('the IEEE 30-bus example is referenced by the solution of its region (power flow and fault), by id, not by a cold start in time', () => {
  const s = examples['ieee30-gd-faltas'].signals;
  assert.deepEqual(Object.keys(s).filter((k) => /^(GS|DG|JG)/.test(k)), [], 'no machine trace of the run in time, which depends on the step');
  assert.ok(s['flow.Vpu'] && s['flow.angle'] && s['flow.loss.P'], 'bus voltages, angles and losses');
  assert.equal(examples['ieee30-gd-faltas'].points, 30, 'the 30 buses');
  assert.equal(Object.keys(s['flow.Vpu'].values).length, 30); assert.equal(Object.keys(s['flow.angle'].values).length, 30);
  assert.ok(Object.keys(s['flow.loss.P'].values).length > 30, 'the losses are by element id, with their own size');
  // each phase of the fault by its own: the same current and the 120 degrees between them
  const I = ['a', 'b', 'c'].map((p) => s[`fault.FLT12.I.${p}`]), A = ['a', 'b', 'c'].map((p) => s[`fault.FLT12.angle.${p}`]);
  for (const [i, p] of I.entries()) { assert.deepEqual(Object.keys(p.values), [`FLT12.LN12_14.a.${'abc'[i]}`]); assert.ok(Math.abs(Object.values(p.values)[0] - 10389.59) < 0.5, `phase ${'abc'[i]}`); }
  const ang = A.map((p) => Object.values(p.values)[0]), wrap = (x) => ((x + 540) % 360) - 180;
  assert.ok(Math.abs(wrap(ang[1] - ang[0] - 240)) < 1e-6 && Math.abs(wrap(ang[2] - ang[0] - 120)) < 1e-6, `the phases of the fault: ${ang}`);
});

test('two buses with their values swapped keep the five numbers and the windows, and the reference by id notices', () => {
  const ref = examples['ieee30-gd-faltas'], ids = Object.keys(ref.signals['flow.Vpu'].values), [i0, i1] = ids.filter((id) => ref.signals['flow.Vpu'].values[id] < 1).slice(0, 2);
  const swapped = structuredClone(ref); [swapped.signals['flow.Vpu'].values[i0], swapped.signals['flow.Vpu'].values[i1]] = [ref.signals['flow.Vpu'].values[i1], ref.signals['flow.Vpu'].values[i0]];
  assert.notEqual(ref.signals['flow.Vpu'].values[i0], ref.signals['flow.Vpu'].values[i1]);
  const {values: _a, ...statsOnly} = swapped.signals['flow.Vpu'], {values: _b, ...refStats} = ref.signals['flow.Vpu']; assert.deepEqual(statsOnly, refStats, 'a swap does not change the numbers by themselves');
  const said = compareExample(ref, swapped); assert.ok(said.some((t) => t.includes(i0)) && said.some((t) => t.includes(i1)), said.join('; '));
  const gone = structuredClone(ref); delete gone.signals['flow.Vpu'].values[i0]; assert.ok(compareExample(ref, gone).some((t) => t.includes(i0)), 'a bus that left');
  assert.deepEqual(compareExample(ref, structuredClone(ref)), []);
});

test('the notice of a cold start follows the settings in effect and the kind of drawing', () => {
  const on = { picked: true, onlyFlow: true, faultStudy: true };
  assert.equal(needsColdStartNotice(on, { steadyStart: { applied: false, reason: 'x' } }), true, 'the steady start was refused');
  assert.equal(needsColdStartNotice(on, {}), true, 'not requested');
  assert.equal(needsColdStartNotice(on, { steadyStart: { applied: true } }), false, 'a steady start applied: no cold start');
  assert.equal(needsColdStartNotice({ ...on, picked: false }, {}), false, 'the type was not chosen by the person');
  assert.equal(needsColdStartNotice({ ...on, onlyFlow: false }, {}), false, 'a drawing with parts to simulate in time');
  assert.equal(needsColdStartNotice({ ...on, faultStudy: false }, {}), false, 'a power flow region is not generalized');
});

test('the drawing that is only flow regions is the one of the app: drawings and notes outside are ignored, a plain component outside is not', () => {
  const region = { mode: 'steady', analysis: 'short-circuit', members: ['L1', 'G1'] };
  assert.equal(onlyFlowRegionsOf([{ id: 'L1', type: 'line' }, { id: 'G1', type: 'wfsm' }, { id: 'R', type: 'sep_region' }], [region]), true);
  assert.equal(onlyFlowRegionsOf([{ id: 'L1', type: 'line' }, { id: 'G1', type: 'wfsm' }, { id: 'N1', type: 'note' }], [region]), true, 'a note outside the region');
  assert.equal(onlyFlowRegionsOf([{ id: 'L1', type: 'line' }, { id: 'G1', type: 'wfsm' }, { id: 'X', type: 'resistor3ph' }], [region]), false);
  assert.equal(onlyFlowRegionsOf([{ id: 'X', type: 'line' }], [{ ...region, members: [] }]), false, 'no members');
  assert.equal(onlyFlowRegionsOf([{ id: 'L1', type: 'line' }], [{ ...region, mode: 'emt' }]), false, 'not a flow region');
});

test('the RMS references are the RMS result of the region: the motor in the sag has its slip and its minimum', () => {
  const m = examples['motor-afundamento-rms'].signals, g = examples['maquina-rede-falta-rms'].signals;
  assert.ok(m['M.speed'] && m['M.Vt'] && !m['M.theta'], 'the RMS run of the motor has slip (M.speed), not the angle of the run in time');
  assert.ok(Math.abs(m['M.speed'].min - -0.0304) < 5e-4, 'minimum slip in the sag (-3.04 %, the same of the scenario test)');
  assert.ok(m['M.Vt'].max > 370 && m['M.Vt'].min < 250, 'the voltage starts at the rated value and falls in the fault');
  assert.ok(g['M.delta'] && g['M.Vt'] && !g['M.theta'], 'the RMS run of the machine has the load angle');
});

test('the RMS reference refuses an example that is not of one region only, by either way of choosing the RMS path', () => {
  const stateOf = (id) => { const ex = EXAMPLES.find((e) => e.id === id), r = checkModel(createEvlmDocument(exampleText(ex)).view.model); assert.ok(r.ok, id); return structuredClone(r.model.diagram ?? r.model.netlist); };
  const state = stateOf('motor-afundamento-rms'), region = state.components.find((c) => c.type === 'sep_region');
  assert.equal(rmsRegionOf(state, 'ok')?.mode, 'rms', 'one region in the RMS mode');
  const two = structuredClone(state); two.components.push({ ...structuredClone(region), id: 'SEP2', params: { ...region.params, label: 'outra' } });
  assert.throws(() => rmsRegionOf(two, 'duas'), /uma única região \(2 regiões\)/, 'two regions, one in the RMS mode');
  const phasor = stateOf('ieee30-gd-faltas'); assert.equal(rmsRegionOf(phasor, 'fluxo'), null, 'a region of power flow is not an RMS example');
  phasor.components.push({ id: 'PM1', type: 'sep_phasor_meter', params: {} });
  assert.equal(rmsRegionOf(phasor, 'medidor')?.mode, 'steady', 'a phasor meter and one region: that region');
  const twoMeter = structuredClone(phasor); twoMeter.components.push({ ...structuredClone(twoMeter.components.find((c) => c.type === 'sep_region')), id: 'SEP2' });
  assert.throws(() => rmsRegionOf(twoMeter, 'medidor e duas'), /2 regiões/, 'a phasor meter and two regions (the way that did not check)');
  assert.throws(() => rmsRegionOf({ components: [{ id: 'PM1', type: 'sep_phasor_meter', params: {} }] }, 'nenhuma'), /0 regiões/, 'a phasor meter and no region');
});

test('the algebraic reference accepts a fault on a partial branch (absent phase is not a zero current) and a region with no element in a vector', () => {
  const out = { buses: [{ id: 'B1', live: true, V: 1000, Vnom: 1000, angle: 0 }, { id: 'B2', live: true, V: 990, Vnom: 1000, angle: -1 }], elements: [{ id: 'L1', live: true, loss: { P: 5 } }, { id: 'L2', live: true }],
    faults: [{ id: 'F1', bus: 'B2', phases: [{ I: 120, angle: -80 }, null, { I: 118, angle: 40 }] }] };
  const s = flowSignals(out);
  assert.deepEqual(Object.keys(s).sort(), ['fault.F1.I.a', 'fault.F1.I.c', 'fault.F1.angle.a', 'fault.F1.angle.c', 'flow.Vpu', 'flow.angle', 'flow.loss.P']);
  assert.equal(s['fault.F1.I.c'].values['F1.B2.c'], 118, 'the phase c keeps its index and its identity');
  assert.ok(!('fault.F1.I.b' in s), 'phase b absent: not recorded as zero');
  const none = flowSignals({ ...out, elements: [{ id: 'L2', live: true }], faults: [] });
  assert.ok(!('flow.loss.P' in none), 'no element with loss: the signal is left out, with no NaN or Infinity');
  for (const sig of Object.values(none)) for (const v of Object.values(sig)) assert.ok(typeof v !== 'number' || Number.isFinite(v));
  assert.deepEqual(compareExample({ points: 2, tolerance: 1e-6, signals: none }, { points: 2, signals: structuredClone(none) }), [], 'compares with no loss vector');
  assert.ok(compareExample({ points: 2, tolerance: 1e-6, signals: s }, { points: 2, signals: none }).some((t) => /flow.loss.P: missing/.test(t)), 'a signal that left is said');
});
