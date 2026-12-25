// The official examples give what their reference says (data/reference-examples.json, scripts/reference-examples.mjs; docs/FAST-SIM.md, "Exemplos de referência").
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../experiments/fast-sim/examples.js';
import { sha256Text } from '../assets/js/evlm/sha256.js';
import { compareExample, exampleText, measureExample, numbers, readReference, rmsRegionOf } from '../scripts/reference-examples.mjs';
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
