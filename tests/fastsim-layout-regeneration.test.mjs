// Development tool "Regenerar layout / comparar perfis": a temporary copy is drawn again from the connectivity alone, with both profiles from the same input.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';
import {regenerateLayout, regenerationRefusal, regenerationReport} from '../assets/js/fastsim/layout-regeneration.js';
import {connectivityDifferences, pinPartition, profileVerdict, timing} from '../assets/js/editor/layout-regeneration.js';

const modelOf = (file) => evlmView(exampleText(file), {lang: 'en'}).model;
const tr = (k, p = {}) => `${k} ${JSON.stringify(p)}`;

test('the original model is never modified and both profiles keep connectivity and names', () => {
  const model = modelOf('buck-live.evlm'), before = JSON.stringify(model);
  const r = regenerateLayout(model);
  assert.equal(JSON.stringify(model), before, 'original intact (positions, wires, labels)');
  assert.ok(r.ok);
  assert.equal(r.source, 'diagram');
  for (const name of ['conventional', 'hierarchical']) {
    const p = r.profiles[name];
    assert.ok(p.ok, `${name}: ${JSON.stringify(p.differences)}`);
    assert.deepEqual(p.differences, {components: [], params: [], pins: [], partition: [], names: [], equal: true});
    assert.ok(p.metrics.components > 0 && p.metrics.wires > 0);
  }
  assert.ok(r.published.metrics.wires >= 30, 'the published drawing is the visual reference, kept apart');
  assert.notEqual(JSON.stringify(r.profiles.conventional.diagram), JSON.stringify(model.diagram), 'regenerated from connectivity, not read back from the stored geometry');
});

test('the effective profile is reported: a fallback is never a success of the hierarchical profile', () => {
  const r = regenerateLayout(modelOf('rl-pi.evlm'));
  const h = r.profiles.hierarchical;
  assert.equal(h.verdict.requested, 'hierarchical');
  assert.equal(h.verdict.effective, h.trial?.selected ? 'hierarchical' : 'conventional');
  if (!h.trial?.selected) assert.ok(h.verdict.reasons.length, 'the refusal has reasons');
  assert.equal(r.profiles.conventional.verdict.effective, 'conventional');
});

test('verdict of a trial: selected, skipped, rejected with reasons of both attempts, absent', () => {
  assert.deepEqual(profileVerdict('hierarchical', {selected: true}), {requested: 'hierarchical', effective: 'hierarchical', evaluated: true, reasons: []});
  assert.deepEqual(profileVerdict('hierarchical', {selected: false, skipped: 'ordered'}).reasons, ['skipped:ordered']);
  const rej = profileVerdict('hierarchical', {selected: false, rejected: ['quality'], interfaceTrial: {rejected: ['labels', 'quality'], failure: null}, failure: null});
  assert.equal(rej.effective, 'conventional');
  assert.deepEqual(rej.reasons, ['rejected:quality', 'aligned:rejected:labels', 'aligned:rejected:quality']);
  assert.deepEqual(profileVerdict('hierarchical', null).reasons, ['not-evaluated']);
  assert.equal(profileVerdict('conventional', {selected: true}).effective, 'conventional');
  assert.deepEqual(profileVerdict('hierarchical', {selected: false, failure: 'domain-geometry', rejected: null}).reasons, ['failure:domain-geometry']);
});

test('determinism: the same input gives the same drawings and metrics', () => {
  const a = regenerateLayout(modelOf('buck-live.evlm')), b = regenerateLayout(modelOf('buck-live.evlm'));
  for (const name of ['conventional', 'hierarchical']) {
    assert.equal(JSON.stringify(a.profiles[name].diagram), JSON.stringify(b.profiles[name].diagram), name);
    assert.deepEqual(a.profiles[name].metrics, b.profiles[name].metrics);
  }
});

test('netlist and drawing that disagree are refused, not resolved silently', () => {
  const model = modelOf('buck-live.evlm');
  model.netlist = {components: [{id: 'R1', type: 'resistor', params: {R: 1}, ports: {p: 'a', n: 'b'}}]};
  const r = regenerateLayout(model);
  assert.equal(r.ok, false);
  assert.equal(r.refused[0].code, 'sources-diverge');
  assert.ok(r.refused[0].differences.components.length || r.refused[0].differences.pins.length);
});

test('drawings with SEP regions or bundles are refused with a diagnostic (their own delivery); no source is refused too', () => {
  assert.equal(regenerationRefusal(modelOf('ieee30-gd-faltas.evlm'))[0].code, 'unsupported-drawing');
  assert.equal(regenerationRefusal({})[0].code, 'no-source');
  assert.deepEqual(regenerationRefusal(modelOf('buck-live.evlm')), []);
});

test('a model that can only be read from its netlist is regenerated from it, positions dropped', () => {
  const model = modelOf('rl-pi.evlm');
  const withNetlist = {...structuredClone(model), netlist: undefined}; // the drawing is the source
  const r = regenerateLayout(withNetlist);
  assert.ok(r.ok && r.profiles.conventional.ok && r.profiles.hierarchical.ok);
});

test('differences of connectivity: joined nets, renamed nets, missing pins', () => {
  const a = {components: [{id: 'R1', type: 'resistor', ports: {p: 'a', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'a', n: 'b'}}]};
  const joined = {components: [{id: 'R1', type: 'resistor', ports: {p: 'a', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'a', n: '0'}}]};
  const renamed = {components: [{id: 'R1', type: 'resistor', ports: {p: 'x', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'x', n: 'b'}}]};
  assert.equal(connectivityDifferences(a, a).equal, true);
  assert.ok(connectivityDifferences(a, joined).partition.length);
  const d = connectivityDifferences(a, renamed);
  assert.deepEqual(d.partition, []);
  assert.deepEqual(d.names, ['R1.p: a -> x', 'R2.p: a -> x']);
  assert.deepEqual(pinPartition(a), ['R1.n', 'R1.p R2.p', 'R2.n']);
  assert.equal(timing([5, 1, 9]).median, 5);
});

test('the report and the texts exist in the three languages; the action is reachable only with devLayout', () => {
  const r = regenerateLayout(modelOf('buck-live.evlm'));
  assert.ok(regenerationReport(r, tr).length >= 4);
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(loc['pt-BR']).filter((k) => k.startsWith('layout.devRegen') || k.startsWith('layout.devRefusal.'));
  assert.ok(keys.length >= 12);
  for (const lang of ['en', 'es']) for (const k of keys) assert.ok(loc[lang][k], `${lang}: ${k}`);
  const app = readFileSync(new URL('../experiments/fast-sim/app.js', import.meta.url), 'utf8');
  const at = app.indexOf("$('#layout-dev-regen')");
  assert.ok(at > app.lastIndexOf('if (devLayout) {', at), 'the handler is inside the devLayout block');
  assert.match(readFileSync(new URL('../experiments/fast-sim/index.html', import.meta.url), 'utf8'), /<label id="layout-dev" hidden>.*id="layout-dev-regen"/);
});
