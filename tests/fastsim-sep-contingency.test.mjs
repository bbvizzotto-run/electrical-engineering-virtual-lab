import test from 'node:test';
import assert from 'node:assert/strict';
import {offKey} from '../assets/js/fastsim/scenarios.js';
import {summarizeFlow, contingencyTable, rankByUnserved, voltageProfile, contingencyCsv, openedBy} from '../assets/js/fastsim/sep-contingency.js';

const bus = (name, V, Vnom = 1000) => ({id: name, pins: [`${name}.a`], live: V !== null, V, Vnom: V === null ? null : Vnom});
const flow = (buses, P, Q, loss) => ({ok: true, buses, iterations: 3, totals: {load: {P, Q}, loss: {P: loss, Q: 0}, source: {P: P + loss, Q}}});
const base = flow([bus('B1', 1000), bus('B2', 950), bus('B3', 900)], 3000, 1000, 50);
const cut = flow([bus('B1', 1000), bus('B2', 980), bus('B3', null)], 2000, 600, 10);
const dead = flow([bus('B1', 1000), bus('B2', null), bus('B3', null)], 0, 0, 0);

test('summarizeFlow: pu only among energized buses, interrupted = baseline - served, kW', () => {
  const r = summarizeFlow(cut, {P: 3000, Q: 1000});
  assert.equal(r.energized, 2); assert.equal(r.deenergized, 1);
  assert.equal(r.unservedP, 1); assert.equal(r.unservedQ, 0.4);   // kW and kvar
  assert.equal(r.vmin, 0.98); assert.equal(r.vmax, 1); assert.equal(r.lossP, 0.01);
});
test('a case with a single energized source bus has no served load, not a missing one', () => {
  const r = summarizeFlow(dead, {P: 3000, Q: 1000});
  assert.equal(r.servedP, 0); assert.equal(r.unservedP, 3); assert.equal(r.vmin, 1);
});
test('unavailable values are null, never zero: failed flow, no baseline, no energized bus', () => {
  const failed = summarizeFlow({ok: false, buses: [], diagnostics: []}, {P: 1, Q: 1});
  assert.equal(failed.ok, false); for (const k of ['servedP', 'unservedP', 'vmin', 'vmax', 'lossP', 'energized']) assert.equal(failed[k], null, k);
  assert.equal(summarizeFlow(cut, null).unservedP, null);
  assert.equal(summarizeFlow(flow([bus('B1', null)], 0, 0, 0), {P: 1, Q: 1}).vmin, null);
  assert.equal(summarizeFlow(null).ok, false);
});
test('table, ranking and CSV: the base case failing leaves every interrupted value unavailable; ties keep a stable order', () => {
  const entries = [{name: 'base', label: 'Base', open: [], result: base, ms: 2}, {name: 'a', label: 'A', open: ['L1'], result: cut}, {name: 'b', label: 'B', open: ['L2'], result: dead}, {name: 'c', label: 'C', open: ['L3'], result: null}, {name: 'd', label: 'D', open: ['L4'], result: cut}];
  const rows = contingencyTable(entries);
  assert.deepEqual(rankByUnserved(rows).map((r) => r.name), ['b', 'a', 'd', 'c']);
  const csv = contingencyCsv(rows).trim().split('\n');
  assert.equal(csv.length, 6); assert.match(csv[0], /^scenario,label,open,converged/);
  const c = csv[4].split(','); assert.equal(c[0], 'c'); assert.equal(c.at(-1), ''); assert.ok(c.slice(7, 14).every((x) => x === '' || x === 'false'), csv[4]);
  assert.ok(contingencyTable([{...entries[0], result: {ok: false, buses: []}}, entries[1]]).every((r) => r.unservedP === null));
});
test('voltage profile follows the number at the end of the bus name and keeps de-energized buses as null', () => {
  const p = voltageProfile(flow([bus('B10', 900), bus('B2', 950), bus('B3', null)], 0, 0, 0));
  assert.deepEqual(p.map((x) => x.label), ['B2', 'B3', 'B10']); assert.equal(p[1].pu, null); assert.equal(p[2].pu, 0.9);
});
test('openedBy: only what the scenario takes out beyond the reference', () => {
  const ref = {values: {[offKey('T1')]: true}}, s = {values: {[offKey('T1')]: true, [offKey('L2')]: true, [offKey('L1')]: true, [offKey('L3')]: false, x: 1}};
  assert.deepEqual(openedBy(s, ref), ['L1', 'L2']); assert.deepEqual(openedBy(ref, null), ['T1']);
});

import {studyOf} from '../assets/js/fastsim/sep-contingency.js';
const reg = (id, result) => ({...result, region: id});
test('studyOf: a batch that only varies the load is not an N-1 study; served above the reference is unavailable, never negative', () => {
  const small = flow([bus('B1', 1000), bus('B2', 950)], 100e3, 0, 1), big = flow([bus('B1', 1000), bus('B2', 950)], 200e3, 0, 2);
  const load = [{name: 'base', label: 'Base', open: [], results: [reg('R1', small)]}, {name: 'dobro', label: 'x2', open: [], results: [reg('R1', big)]}];
  assert.equal(studyOf(load), null, 'two cases with no opening: nothing to rank');
  const mixed = studyOf([...load, {name: 'out', label: 'out', open: ['L1'], results: [reg('R1', big)]}]);
  assert.deepEqual(mixed.excluded, ['dobro']);
  const rows = contingencyTable(mixed.entries, mixed.reference);
  assert.equal(rows.find((r) => r.name === 'out').unservedP, null, 'more load served than the reference is not an outage');
  assert.ok(rankByUnserved(rows).every((r) => r.unservedP === null || r.unservedP >= 0));
});
test('studyOf: failed time-domain scenarios are not passed in; a failed flow stays a row without values; several regions are explicit', () => {
  assert.equal(studyOf([{name: 'a', label: 'a', open: [], results: null, failed: false}, {name: 'b', label: 'b', open: ['x'], results: null, failed: false}]), null);
  const ok = flow([bus('B1', 1000)], 10e3, 0, 0);
  const s = studyOf([{name: 'base', label: 'Base', open: [], results: [reg('R1', ok), reg('R2', ok)]}, {name: 'o1', label: 'o1', open: ['L'], results: null, failed: true}, {name: 'o2', label: 'o2', open: ['M'], results: [reg('R1', ok)]}], 'R2');
  assert.deepEqual(s.regions, ['R1', 'R2']); assert.equal(s.region, 'R2');
  const rows = contingencyTable(s.entries, s.reference);
  assert.equal(rows.find((r) => r.name === 'o1').ok, false); assert.equal(rows.find((r) => r.name === 'o2').ok, false, 'the outage has no result in the chosen region: unavailable');
  assert.equal(studyOf([{name: 'base', open: [], results: [reg('R1', ok)]}, {name: 'o', open: ['L'], results: [reg('R1', ok)]}], 'nada').region, 'R1');
});

test('studyOf: the reference is the project\'s base even when it was not run; its interruptions are unavailable, and no outage becomes the reference', () => {
  const all = flow([bus('B1', 1000), bus('B2', 950), bus('B3', 900)], 3000e3, 0, 1), cut1 = flow([bus('B1', 1000), bus('B2', null)], 0, 0, 0), cut2 = flow([bus('B1', 1000), bus('B2', 950), bus('B3', null)], 460e3, 0, 1);
  const items = [{name: 'base', label: 'Base', open: [], results: null}, {name: 'o1', label: 'o1', open: ['L1'], results: [reg('R1', cut1)]}, {name: 'o2', label: 'o2', open: ['L2'], results: [reg('R1', cut2)]}];
  const s = studyOf(items);
  assert.equal(s.reference, 'base'); assert.equal(s.referenceSolved, false);
  const rows = contingencyTable(s.entries, s.reference);
  assert.deepEqual(rows.map((r) => r.name), ['o1', 'o2'], 'both outages stay, none is the reference'); assert.ok(rows.every((r) => !r.base && r.unservedP === null));
  const withBase = studyOf([{...items[0], results: [reg('R1', all)]}, items[1], items[2]]), t = contingencyTable(withBase.entries, withBase.reference);
  assert.equal(t.find((r) => r.name === 'o2').unservedP, 2540); assert.equal(t.find((r) => r.name === 'o1').unservedP, 3000);
  assert.equal(studyOf([items[0], items[1]]), null, 'one outage alone and no base is nothing to compare');
});
test('studyOf: an outage that also changes values (the load) has its interruption unavailable, listed in the panel', () => {
  const all = flow([bus('B1', 1000), bus('B2', 950)], 100e3, 0, 1), less = flow([bus('B1', 1000), bus('B2', null)], 40e3, 0, 0);
  const s = studyOf([{name: 'base', label: 'Base', open: [], results: [reg('R1', all)]}, {name: 'o', label: 'o', open: ['L'], changed: true, results: [reg('R1', less)]}]);
  assert.deepEqual(s.changedValues, ['o']);
  const r = contingencyTable(s.entries, s.reference).find((x) => x.name === 'o');
  assert.equal(r.unservedP, null); assert.equal(r.valuesChanged, true); assert.equal(r.servedP, 40);
});
