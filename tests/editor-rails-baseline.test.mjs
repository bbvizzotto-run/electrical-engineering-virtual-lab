// Stage B0 of docs/BARRAMENTOS-PLANO.md: the measured starting point of the drawing of rails, returns and busbars. Nothing here changes behavior.
// The numbers live in tests/fixtures/rails-baseline.json (regenerate deliberately with `UPDATE_RAILS_BASELINE=1 node --test tests/editor-rails-baseline.test.mjs`
// and review the diff). Three kinds of check, kept apart on purpose:
//   HARD (always zero, no tolerance): forbidden crossings and other domain violations, wires through bodies, body overlaps, pins on a wire, overlapping wires,
//        wires parallel to a busbar closer than 20 px. They are measured on the EFFECTIVE geometry of each profile.
//   SOFT (ceilings that only go down): total crossings, crossings next to a pin (still present in the bridge drawings, as in the FastSim ceilings of editor-wire-quality), (some are allowed and inevitable: the K3,3 of two series rectifier bridges is NOT a general limit), U-turns,
//        bends, length, wires, labels by every class and the routing budget (`expansions`).
//   CANDIDATE: the hierarchical trial is recorded apart from the fallback: whether it was evaluated, selected, skipped or rejected, why, and the metrics of the
//        candidate itself, so that B2/B3 can be measured on the cases that are refused today. A deliberate promotion (effective profile changes) is allowed
//        as long as the hard checks and the soft ceilings hold; the recorded status is then updated in the same PR.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {modelOf} from './helpers/dcdc-fixtures.mjs';
import {POSITIVE, NEGATIVE, SPICE_POSITIVE} from './helpers/rails-fixtures.mjs';
import {profileReport, drawingReport} from './helpers/rails-measure.mjs';
import {spice, spiceReport, counts} from './helpers/editor-wire-quality-metrics.mjs';

const FILE = new URL('./fixtures/rails-baseline.json', import.meta.url), UPDATE = process.env.UPDATE_RAILS_BASELINE === '1';
const HARD = ['domainViolations', 'throughBody', 'bodyOverlaps', 'pinsOnWire', 'overlaps', 'barParallelClose'];
const SOFT = ['wires', 'crossingsTotal', 'crossingsNearPin', 'uTurns', 'bends', 'length', 'expansions'];
const REFUSED = {'distribution-feeder': 'unsupported-drawing'};   // regeneration refuses busbars and SEP regions today (stage B4); the stored drawing is measured instead

const statusOf = (r) => (!r.evaluated ? (r.reasons.includes('not-evaluated') || r.requested === 'conventional' ? 'not-evaluated' : `skipped:${r.trial?.skipped ?? '?'}`) : r.trial?.selected ? 'selected' : r.trial?.skipped ? `skipped:${r.trial.skipped}` : 'rejected');
const record = (r) => ({components: r.components, effective: r.effective, status: statusOf(r), rejected: r.trial?.rejected ?? [], candidate: r.trial && r.trial.candidateCrossings !== undefined ? {crossings: r.trial.candidateCrossings, bends: r.trial.candidateBends, labels: r.trial.candidateLabels ?? null, quality: r.trial.candidateQuality ?? null,
    interface: r.trial.interfaceTrial ? {selected: !!r.trial.interfaceTrial.selected, crossings: r.trial.interfaceTrial.candidateCrossings ?? null, bends: r.trial.interfaceTrial.candidateBends ?? null, labels: r.trial.interfaceTrial.candidateLabels ?? null} : null} : null,
  topology: r.topologyTrial ? {groups: r.topologyTrial.groups, selected: !!r.topologyTrial.selected, error: r.topologyTrial.error ?? null} : null,
  labels: r.labels, ...Object.fromEntries(SOFT.map((k) => [k, r[k]]))});
const measure = (model, profiles = ['conventional', 'hierarchical']) => {
  const r = regenerateLayout(model);
  assert.ok(r.ok && r.valid, JSON.stringify(r.refused ?? ''));
  return Object.fromEntries(profiles.map((k) => { assert.ok(r.profiles[k].ok, `${k}: ${JSON.stringify(r.profiles[k].differences)}`); return [k, profileReport(r.profiles[k], model.submodels ?? {})]; }));
};

const stored = JSON.parse(existsSync(FILE) ? readFileSync(FILE, 'utf8') : '{}'), fresh = {positive: {}, negative: {}, refused: {}};
const fixtures = POSITIVE.filter((f) => !REFUSED[f.id]);

for (const f of fixtures) {
  test(`baseline of ${f.id}: hard checks at zero, soft ceilings, candidate recorded apart from the fallback`, () => {
    const m = f.build(), reports = measure(m);
    fresh.positive[f.id] = Object.fromEntries(Object.entries(reports).map(([k, r]) => [k, record(r)]));
    if (UPDATE) return;
    const want = stored.positive?.[f.id];
    assert.ok(want, `${f.id}: no baseline recorded (run with UPDATE_RAILS_BASELINE=1)`);
    for (const [k, r] of Object.entries(reports)) {
      for (const h of HARD) assert.equal(r[h], 0, `${f.id} ${k}: ${h}`);
      const w = want[k];
      for (const s of SOFT) { assert.ok(Number.isFinite(r[s]), `${f.id} ${k} ${s} is not available (null passes any ceiling)`); assert.ok(r[s] <= w[s], `${f.id} ${k} ${s}: ${r[s]} > ceiling ${w[s]}`); }
      for (const [cls, n] of Object.entries(r.labels)) assert.ok(n <= (w.labels[cls] ?? 0), `${f.id} ${k} labels ${cls}: ${n} > ${w.labels[cls] ?? 0}`);
      assert.ok(['conventional', 'hierarchical'].includes(r.effective));
      const got = record(r);
      assert.equal(got.status, w.status, `${f.id} ${k} candidate status (a deliberate change updates the baseline)`);
      assert.deepEqual(got.rejected, w.rejected, `${f.id} ${k} rejection reasons`);
      assert.deepEqual(got.topology, w.topology, `${f.id} ${k} topology trial`);
      if (w.candidate) {
        assert.ok(got.candidate, `${f.id} ${k} candidate metrics`);
        for (const x of ['crossings', 'bends']) assert.ok(got.candidate[x] <= w.candidate[x], `${f.id} ${k} candidate ${x}: ${got.candidate[x]} > ${w.candidate[x]}`);
        for (const [cls, n] of Object.entries(got.candidate.labels ?? {})) assert.ok(n <= (w.candidate.labels?.[cls] ?? 0), `${f.id} ${k} candidate labels ${cls}: ${n}`);
      }
    }
    assert.equal(reports.conventional.components, want.conventional.components, `${f.id} components`);
  });
}

test('the rejected hierarchical candidates are recorded with their own measures: inverter-motor, and the fallbacks of the synchronous converters', () => {
  if (UPDATE) return;
  const want = stored.positive;
  assert.ok(want['inverter-motor'].hierarchical.candidate.labels && want['inverter-motor'].hierarchical.candidate.quality, 'the candidate keeps its labels and quality');
  assert.equal(want['inverter-motor'].hierarchical.candidate.interface.selected, false, 'and the outcome of its interface trial');
  assert.equal(want['inverter-motor'].hierarchical.status, 'rejected');
  assert.ok(want['inverter-motor'].hierarchical.candidate.bends > want['inverter-motor'].conventional.bends, 'the rejected candidate is worse than the fallback, and that is why');
  assert.equal(want['dcdc-buckSync'].hierarchical.status, 'rejected');
  assert.equal(want['dab-battery'].hierarchical.status, 'skipped:ordered');
  assert.equal(want['dcdc-buck'].hierarchical.status, 'selected');
  assert.equal(want['dcdc-buck'].conventional.status, 'not-evaluated');
  assert.match(want['inverter-motor'].conventional.topology.error, /cruzamento proibido \(thermal\/power/, 'the topology candidate of the bridge is refused (stage B3 finding)');
});

test('the baseline is deterministic: the same input gives the same geometry, names and budget twice', () => {
  for (const id of ['dcdc-buck', 'dcdc-buckBoost', 'buck-live']) {
    const f = POSITIVE.find((x) => x.id === id), a = regenerateLayout(f.build()), b = regenerateLayout(f.build());
    for (const name of ['conventional', 'hierarchical']) {
      assert.equal(JSON.stringify(a.profiles[name].diagram), JSON.stringify(b.profiles[name].diagram), `${id} ${name} diagram`);
      assert.equal(a.profiles[name].expansions, b.profiles[name].expansions, `${id} ${name} expansion budget`);
    }
  }
});

test('fixtures that regeneration refuses today are recorded, and their STORED drawing is measured (clearance included), without redrawing anything', () => {
  for (const [id, code] of Object.entries(REFUSED)) {
    const f = POSITIVE.find((x) => x.id === id), m = f.build(), r = regenerateLayout(m);
    assert.equal(r.ok, false, id);
    assert.equal(r.refused[0].code, code, id);
    const d = drawingReport(m.diagram, m.submodels ?? {});
    fresh.refused[id] = d;
    if (UPDATE) continue;
    for (const h of HARD) assert.equal(d[h] <= stored.refused[id][h], true, `${id} stored drawing ${h}: ${d[h]} > ${stored.refused[id][h]}`);
    for (const s of ['crossingsTotal', 'crossingsNearPin', 'uTurns', 'bends', 'length']) assert.ok(d[s] <= stored.refused[id][s], `${id} stored ${s}`);
  }
});

const SPICE_BASE = {rectifier: {components: 7, wires: 6, bends: 0, length: 160}, 'zener-regulator': {components: 8, wires: 7, bends: 0, length: 200}, switch: {components: 13, wires: 12, bends: 3, length: 420}, transformer: {components: 8, wires: 7, bends: 0, length: 180}};
for (const id of SPICE_POSITIVE) {
  test(`Spice baseline of ${id} (stored/parsed drawing: Spice has no regeneration on a copy)`, () => {
    const s = spice(id), c = counts(spiceReport(s)), want = SPICE_BASE[id];
    assert.equal(s.components.length, want.components);
    assert.ok(s.wires.length <= want.wires && c.bends <= want.bends && c.length <= want.length, `${id}: ${JSON.stringify({wires: s.wires.length, ...c})}`);
    for (const k of ['throughBody', 'pinsOnWire', 'overlaps', 'crossingsNearPin', 'crossings']) assert.equal(c[k], 0, `${id} ${k}`);
  });
}

test('negative and ambiguous fixtures: regenerable, layout measured, expectations consistent for the recognition of B1', () => {
  assert.ok(NEGATIVE.length >= 7);
  const ids = new Set();
  for (const f of NEGATIVE) {
    assert.ok(!ids.has(f.id), `duplicate ${f.id}`); ids.add(f.id);
    const nl = f.build(), nets = new Set(nl.flatMap((c) => Object.values(c.ports)));
    const {rails, unknown, notGroupable, notRails = []} = f.expect;
    for (const n of [...rails, ...unknown, ...notRails, ...notGroupable.flat()]) assert.ok(nets.has(n), `${f.id}: net ${n} does not exist`);
    assert.equal(new Set([...rails, ...unknown]).size, rails.length + unknown.length, `${f.id}: a net is both rail and unknown`);
    // consistency: `notRails` are nets that must NOT be classified as rails, so they are reported `unknown` (never rails); a rail is never in `notRails`
    for (const n of notRails) assert.ok(unknown.includes(n) && !rails.includes(n), `${f.id}: ${n} must be unknown and not a rail`);
    for (const g of notGroupable) assert.equal(g.length, 2, `${f.id}: groups are pairs`);
    const reports = measure(modelOf(nl));
    fresh.negative[f.id] = Object.fromEntries(Object.entries(reports).map(([k, r]) => [k, record(r)]));
    if (UPDATE) continue;
    for (const [k, r] of Object.entries(reports)) {
      for (const h of HARD) assert.equal(r[h], 0, `${f.id} ${k}: ${h}`);
      for (const s of SOFT) { assert.ok(Number.isFinite(r[s]), `${f.id} ${k} ${s} is not available`); assert.ok(r[s] <= stored.negative[f.id][k][s], `${f.id} ${k} ${s}: ${r[s]} > ${stored.negative[f.id][k][s]}`); }
      for (const [cls, n] of Object.entries(r.labels)) assert.ok(n <= (stored.negative[f.id][k].labels[cls] ?? 0), `${f.id} ${k} labels ${cls}: ${n}`);
      assert.equal(r.labels.power ?? 0, 0, `${f.id} ${k} power labels`);
    }
  }
  assert.deepEqual(NEGATIVE.find((f) => f.id === 'floating-h-bridge').expect.rails, ['dcp', 'dcn']);
  assert.deepEqual(NEGATIVE.find((f) => f.id === 'distinct-islands').expect.notGroupable, [['g1', 'g2'], ['a1', 'a2']]);
});

test('role expectations of the positive fixtures exist for B1 (nets that do exist), and the pending ones name their stage', () => {
  for (const f of POSITIVE) {
    if (!f.roles) continue;
    const nets = new Set(f.build().netlist.components.flatMap((c) => Object.values(c.ports)));
    for (const [n, role] of Object.entries(f.roles)) { assert.ok(nets.has(n), `${f.id}: net ${n}`); assert.match(role, /^(supply|return|reference|unknown)(\/(positive|negative))?$/, `${f.id} ${n}`); }
    for (const [n, why] of Object.entries(f.pending ?? {})) { assert.ok(nets.has(n), `${f.id}: pending net ${n}`); assert.match(why, /\(B\d\)|B\d/, `${f.id}: pending names its stage`); }
  }
  assert.ok(POSITIVE.some((f) => f.id === 'inverter-2l') && POSITIVE.some((f) => f.id === 'inverter-npc'));
});

test('the stored baseline is complete and only rewritten on request', () => {
  if (UPDATE) { writeFileSync(FILE, `${JSON.stringify(fresh, null, 1)}\n`); return; }
  for (const f of fixtures) assert.ok(stored.positive?.[f.id], f.id);
  for (const f of NEGATIVE) assert.ok(stored.negative?.[f.id], f.id);
  for (const id of Object.keys(REFUSED)) assert.ok(stored.refused?.[id], id);
});

test('recorded: why the topology candidate does not draw the inverter-motor bridge (stage B3 finding)', () => {
  const r = regenerateLayout(POSITIVE.find((x) => x.id === 'inverter-motor').build(), {profiles: ['conventional']});
  const t = r.profiles.conventional.topologyTrial;
  assert.equal(t.groups, 1);
  assert.equal(t.selected, false);
  assert.match(t.error, /cruzamento proibido \(thermal\/power/, 'a thermal wire of the IGBT crossing a power wire; update this record when the candidate is accepted');
});
