// Stage B0 of docs/BARRAMENTOS-PLANO.md: the measured starting point of the drawing of rails, returns and busbars, BEFORE any recognition exists.
// Nothing here changes behavior. The numbers are what the current layout produces; later stages (B2-B4) may only lower the SOFT ceilings and must keep the
// exact fields (component count, effective profile) unless the change is deliberate and this table is updated in the same PR.
import test from 'node:test';
import assert from 'node:assert/strict';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {modelOf} from './helpers/dcdc-fixtures.mjs';
import {POSITIVE, NEGATIVE, SPICE_POSITIVE} from './helpers/rails-fixtures.mjs';
import {spice, spiceReport, counts} from './helpers/editor-wire-quality-metrics.mjs';

// Per positive fixture and profile: components (exact), effective profile (exact), and SOFT ceilings {crossings, bends, length, powerLabels, wires} that only go down.
// `crossings` are the forbidden-crossing ceiling of the fixture: 0 wherever the layout has none today. The K3,3 of the two series rectifier bridges is NOT a general limit.
const BASE = {
  'dcdc-buck': {c: {components: 12, effective: 'conventional', wires: 13, crossings: 0, bends: 6, length: 1550, powerLabels: 0}, h: {components: 13, effective: 'hierarchical', wires: 18, crossings: 0, bends: 3, length: 1190, powerLabels: 0}},
  'dcdc-buckSync': {c: {components: 14, effective: 'conventional', wires: 15, crossings: 0, bends: 4, length: 1570, powerLabels: 0}, h: {components: 14, effective: 'conventional', wires: 15, crossings: 0, bends: 4, length: 1570, powerLabels: 0}},
  'dcdc-boost': {c: {components: 12, effective: 'conventional', wires: 13, crossings: 0, bends: 4, length: 1160, powerLabels: 0}, h: {components: 13, effective: 'hierarchical', wires: 18, crossings: 0, bends: 3, length: 1230, powerLabels: 0}},
  'dcdc-boostSync': {c: {components: 16, effective: 'conventional', wires: 16, crossings: 0, bends: 1, length: 1150, powerLabels: 0}, h: {components: 16, effective: 'conventional', wires: 16, crossings: 0, bends: 1, length: 1150, powerLabels: 0}},
  'dcdc-buckBoost': {c: {components: 14, effective: 'conventional', wires: 14, crossings: 0, bends: 8, length: 1130, powerLabels: 0}, h: {components: 13, effective: 'hierarchical', wires: 18, crossings: 0, bends: 3, length: 1190, powerLabels: 0}},
  'dcdc-buckBoostNI': {c: {components: 23, effective: 'conventional', wires: 26, crossings: 0, bends: 7, length: 2240, powerLabels: 0}, h: {components: 23, effective: 'hierarchical', wires: 29, crossings: 0, bends: 4, length: 1910, powerLabels: 0}},
  'buck-live': {c: {components: 37, effective: 'conventional', wires: 33, crossings: 0, bends: 9, length: 2970, powerLabels: 0}, h: {components: 36, effective: 'hierarchical', wires: 37, crossings: 0, bends: 3, length: 2350, powerLabels: 0}},
  'dab-battery': {c: {components: 89, effective: 'conventional', wires: 114, crossings: 2, bends: 29, length: 8000, powerLabels: 0}, h: {components: 89, effective: 'conventional', wires: 114, crossings: 2, bends: 29, length: 8000, powerLabels: 0}},
  'inverter-motor': {c: {components: 98, effective: 'conventional', wires: 81, crossings: 1, bends: 20, length: 7450, powerLabels: 18}, h: {components: 98, effective: 'conventional', wires: 81, crossings: 1, bends: 20, length: 7450, powerLabels: 18}},
  'rectifier-12-pulse': {c: {components: 28, effective: 'conventional', wires: 49, crossings: 6, bends: 18, length: 5770, powerLabels: 0}, h: {components: 28, effective: 'conventional', wires: 49, crossings: 6, bends: 18, length: 5770, powerLabels: 0}},
};
// Fixtures that regeneration refuses today: B4 must decide what it does with them (the stored SEP drawing is never redrawn).
const REFUSED = {'distribution-feeder': 'unsupported-drawing'};
// Spice examples (the heuristic is shared between editors): totals of the stored/parsed drawing.
const SPICE_BASE = {rectifier: {components: 7, wires: 6, bends: 0, length: 160}, 'zener-regulator': {components: 8, wires: 7, bends: 0, length: 200}, switch: {components: 13, wires: 12, bends: 3, length: 420}, transformer: {components: 8, wires: 7, bends: 0, length: 180}};

// Layout of the negative/ambiguous fixtures (stage B2 measurement): wires, crossings, bends, length, both profiles identical today. Ceilings that only go down.
const NEGATIVE_BASE = {'floating-h-bridge': {wires: 25, crossings: 1, bends: 10, length: 2050}, 'isolated-converter': {wires: 13, crossings: 0, bends: 5, length: 1790}, 'dual-supply': {wires: 11, crossings: 0, bends: 1, length: 810}, 'switched-node': {wires: 16, crossings: 0, bends: 6, length: 2080}, 'filter-node': {wires: 11, crossings: 0, bends: 2, length: 810}, 'distinct-islands': {wires: 4, crossings: 0, bends: 16, length: 1240}, 'no-ground': {wires: 3, crossings: 0, bends: 3, length: 680}};

const measured = (p) => ({components: p.metrics.components, effective: p.verdict.effective, wires: p.metrics.wires, crossings: p.metrics.crossings, bends: p.metrics.bends, length: p.metrics.length, powerLabels: p.metrics.byClass.labels.power});
const fixtures = POSITIVE.filter((f) => !REFUSED[f.id]);

for (const f of fixtures) {
  test(`baseline of ${f.id}: both profiles keep the circuit and stay within the recorded ceilings`, () => {
    const r = regenerateLayout(f.build());
    assert.ok(r.ok && r.valid, `${f.id}: ${JSON.stringify(r.refused ?? '')}`);
    for (const [key, name] of [['c', 'conventional'], ['h', 'hierarchical']]) {
      const p = r.profiles[name], want = BASE[f.id][key];
      assert.ok(p.ok, `${f.id} ${name}: ${JSON.stringify(p.differences)}`);
      const m = measured(p);
      assert.equal(m.components, want.components, `${f.id} ${name} components`);
      assert.equal(m.effective, want.effective, `${f.id} ${name} effective profile (a deliberate change updates this table)`);
      for (const k of ['wires', 'crossings', 'bends', 'length', 'powerLabels']) assert.ok(m[k] <= want[k], `${f.id} ${name} ${k}: ${m[k]} > ceiling ${want[k]}`);
      assert.equal(p.metrics.pinsOnWire, 0, `${f.id} ${name} pins on a wire`);
    }
  });
}

test('the baseline is deterministic: the same input gives the same geometry, names and metrics twice', () => {
  for (const id of ['dcdc-buck', 'dcdc-buckBoost', 'buck-live']) {
    const f = POSITIVE.find((x) => x.id === id), a = regenerateLayout(f.build()), b = regenerateLayout(f.build());
    for (const name of ['conventional', 'hierarchical']) {
      assert.equal(JSON.stringify(a.profiles[name].diagram), JSON.stringify(b.profiles[name].diagram), `${id} ${name} diagram`);
      assert.equal(a.profiles[name].expansions, b.profiles[name].expansions, `${id} ${name} expansion budget`);
    }
  }
});

test('the rejected candidate is recorded with its reasons: a fallback is never read as success of the hierarchical profile', () => {
  for (const [id, want] of Object.entries({'dcdc-buckSync': 'conventional', 'dcdc-boostSync': 'conventional', 'dab-battery': 'conventional'})) {
    const r = regenerateLayout(POSITIVE.find((x) => x.id === id).build()), v = r.profiles.hierarchical.verdict;
    assert.equal(v.requested, 'hierarchical');
    assert.equal(v.effective, want, id);
    assert.ok(v.reasons.length || r.profiles.hierarchical.trial?.selected === false || r.profiles.hierarchical.trial == null, `${id}: the fallback has a recorded reason or trial`);
  }
});

test('fixtures that regeneration refuses today are recorded, not hidden', () => {
  for (const [id, code] of Object.entries(REFUSED)) {
    const r = regenerateLayout(POSITIVE.find((x) => x.id === id).build());
    assert.equal(r.ok, false, id);
    assert.equal(r.refused[0].code, code, id);
  }
});

for (const id of SPICE_POSITIVE) {
  test(`Spice baseline of ${id}`, () => {
    const s = spice(id), c = counts(spiceReport(s)), want = SPICE_BASE[id];
    assert.equal(s.components.length, want.components);
    assert.ok(s.wires.length <= want.wires && c.bends <= want.bends && c.length <= want.length, `${id}: ${JSON.stringify({wires: s.wires.length, ...c})}`);
    for (const k of ['throughBody', 'pinsOnWire', 'overlaps', 'crossingsNearPin', 'crossings']) assert.equal(c[k], 0, `${id} ${k}`);
  });
}

test('negative and ambiguous fixtures: regenerable, and their expectations are well formed for the recognition of B1', () => {
  assert.ok(NEGATIVE.length >= 7);
  const ids = new Set();
  for (const f of NEGATIVE) {
    assert.ok(!ids.has(f.id), `duplicate ${f.id}`); ids.add(f.id);
    const nl = f.build(), nets = new Set(nl.flatMap((c) => Object.values(c.ports)));
    const {rails, unknown, notGroupable, notRails = []} = f.expect;
    for (const n of [...rails, ...unknown, ...notRails, ...notGroupable.flat()]) assert.ok(nets.has(n), `${f.id}: net ${n} does not exist`);
    assert.equal(new Set([...rails, ...unknown]).size, rails.length + unknown.length, `${f.id}: a net is both rail and unknown`);
    for (const n of notRails) assert.ok(!rails.includes(n), `${f.id}: ${n} cannot be a rail and not a rail`);
    for (const g of notGroupable) assert.equal(g.length, 2, `${f.id}: groups are pairs`);
    const r = regenerateLayout(modelOf(nl));
    assert.ok(r.ok && r.valid, `${f.id}: ${JSON.stringify(r.refused ?? r.profiles?.conventional?.differences)}`);
  }
  // a local rail needs no reference to ground, and independent networks never share a return
  assert.deepEqual(NEGATIVE.find((f) => f.id === 'floating-h-bridge').expect.rails, ['dcp', 'dcn']);
  assert.deepEqual(NEGATIVE.find((f) => f.id === 'distinct-islands').expect.notGroupable, [['g1', 'g2'], ['a1', 'a2']]);
});

test('layout baseline of the negative/ambiguous fixtures: the drawing the ladder does not cover, with no power label and no pin on a wire', () => {
  for (const f of NEGATIVE) {
    const r = regenerateLayout(modelOf(f.build())), want = NEGATIVE_BASE[f.id];
    for (const name of ['conventional', 'hierarchical']) {
      const m = r.profiles[name].metrics;
      assert.equal(m.pinsOnWire, 0, `${f.id} ${name}`);
      assert.equal(m.byClass.labels.power ?? 0, 0, `${f.id} ${name} power labels`);
      for (const k of ['wires', 'crossings', 'bends', 'length']) assert.ok(m[k] <= want[k], `${f.id} ${name} ${k}: ${m[k]} > ${want[k]}`);
    }
  }
});

test('recorded: why the topology candidate does not draw the inverter-motor bridge (stage B3 finding)', () => {
  const r = regenerateLayout(POSITIVE.find((x) => x.id === 'inverter-motor').build(), {profiles: ['conventional']});
  const t = r.profiles.conventional.topologyTrial;
  assert.equal(t.groups, 1);
  assert.equal(t.selected, false);
  assert.match(t.error, /cruzamento proibido \(thermal\/power/, 'a thermal wire of the IGBT crossing a power wire; update this record when the candidate is accepted');
});
