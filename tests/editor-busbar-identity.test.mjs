// Identity of busbars (editor/busbar-identity.js): connectivity, conductors and attachments survive a repositioning; a changed connection is reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {busbarSignature, busbarIdentityDiff} from '../assets/js/editor/busbar-identity.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';

const reg = createFastSimRegistry();
const at = (c, p) => ({componentId: c, portId: p});
function scene() {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const b1 = st.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {length: 160}}), b2 = st.addComponent({type: 'busbar', position: {x: 200, y: 400}, params: {length: 160}});
  const load = (x, y) => st.addComponent({type: 'demux', position: {x, y}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const a = load(100, 100), b = load(400, 100), c = load(100, 500);
  const w1 = st.addWire({from: at(b1, 'U4b'), to: at(a, 'u'), vertices: []}), w2 = st.addWire({from: at(b1, 'U12t'), to: at(b, 'u'), vertices: []}), w3 = st.addWire({from: at(b2, 'U4t'), to: at(c, 'u'), vertices: []});
  return {doc, st, b1, b2, a, b, c, w1, w2, w3};
}
const sig = (s) => busbarSignature(s.doc.state, reg);

test('signature: one entry per bar, with its conductors, attachments and terminals', () => {
  const s = scene(), g = sig(s);
  assert.deepEqual(g.map((e) => e.id), [s.b1, s.b2].sort());
  const e1 = g.find((e) => e.id === s.b1);
  assert.equal(e1.conductors, 'ABC');
  assert.deepEqual(e1.attached, [`U12t>${s.b}.u`, `U4b>${s.a}.u`].sort());
  assert.deepEqual(e1.net, [`${s.a}.u`, `${s.b}.u`].sort());
  assert.deepEqual(busbarSignature(createDocument({registry: reg, domain: 'fastsim'}).state, reg), []);
});

test('moving the bar or the loads, or changing the route of a wire, does not change the identity', () => {
  const s = scene(), before = sig(s);
  s.st.moveComponents([s.b1], 30, 10);
  s.st.moveComponents([s.a, s.c], -5, 12);
  assert.notDeepEqual(s.doc.state.components.find((c) => c.id === s.b1).position, {x: 200, y: 200}, 'the bar did move');
  assert.deepEqual(busbarIdentityDiff(before, sig(s)), []);
});

test('a terminal moved to another hidden pin is an identity change, tolerated only as a move along the bar', () => {
  const s = scene(), before = sig(s);
  s.st.removeWire(s.w1);
  s.st.addWire({from: at(s.b1, 'U8b'), to: at(s.a, 'u'), vertices: []});
  const after = sig(s);
  assert.deepEqual(busbarIdentityDiff(before, after), [`${s.b1}: attachment to the hidden pins changed`]);
  assert.deepEqual(busbarIdentityDiff(before, after, {allowPinMove: true}), []);
});

test('a terminal moved to another bar, and two bars merged, are reported', () => {
  const s = scene(), before = sig(s);
  s.st.removeWire(s.w3);
  s.st.addWire({from: at(s.b1, 'U8t'), to: at(s.c, 'u'), vertices: []});
  const d = busbarIdentityDiff(before, sig(s));
  assert.ok(d.some((x) => x.startsWith(s.b1)) && d.some((x) => x.startsWith(s.b2)), JSON.stringify(d));
  // merge: a wire between the two bars joins their nets: each bar gains the terminals of the other
  const m = scene(), b0 = sig(m);
  m.st.addWire({from: at(m.b1, 'U8b'), to: at(m.b2, 'U8b'), vertices: []});
  assert.equal(busbarIdentityDiff(b0, sig(m)).filter((x) => x.includes('terminals on the bar changed')).length, 2);
});

test('a changed conductor set, a vanished bar and a new bar are reported', () => {
  const s = scene(), before = sig(s);
  const changed = before.map((e) => (e.id === s.b1 ? {...e, conductors: 'ABCN'} : e));
  assert.deepEqual(busbarIdentityDiff(before, changed), [`${s.b1}: conductors ABC -> ABCN`]);
  assert.deepEqual(busbarIdentityDiff(before, before.slice(1)), [`${before[0].id}: missing`]);
  assert.deepEqual(busbarIdentityDiff(before.slice(1), before), [`${before[0].id}: new bar`]);
});

test('the SEP examples: every bar has attachments, and the signature is stable', () => {
  for (const f of ['distribution-feeder.evlm', 'ieee30-gd-faltas.evlm', 'ieee33-contingencias.evlm']) {
    const m = evlmView(exampleText(f), {lang: 'en'}).model, r = createFastSimRegistry(m.submodels ?? {});
    const {state} = fromJSON(m.diagram, r), g = busbarSignature(state, r);
    assert.ok(g.length >= 3, f);
    assert.ok(g.every((e) => e.attached.length > 0 && e.conductors), `${f}: a bar with nothing attached`);
    assert.deepEqual(busbarIdentityDiff(g, busbarSignature(fromJSON(m.diagram, r).state, r)), [], f);
  }
});
