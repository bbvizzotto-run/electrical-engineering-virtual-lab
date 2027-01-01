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
  assert.deepEqual(e1.joined, []);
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
  const d2 = busbarIdentityDiff(b0, sig(m));
  assert.equal(d2.filter((x) => x.includes('terminals on the bar changed')).length, 2);
  assert.equal(d2.filter((x) => x.includes('bars on the same net changed')).length, 2);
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

// ---- junctions, bars with no terminals, labels (the review of stage B4.1) ----
function twoBars() {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const b1 = st.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {length: 160}}), b2 = st.addComponent({type: 'busbar', position: {x: 200, y: 400}, params: {length: 160}});
  return {doc, st, b1, b2};
}
const S = (x) => busbarSignature(x.doc.state, reg);

test('two bars with no external terminal: a merge through a junction is a change, and so is a separation', () => {
  const x = twoBars(), apart = S(x);
  assert.deepEqual(apart.map((e) => [e.attached, e.net, e.joined]), [[[], [], []], [[], [], []]]);
  const j = x.st.addJunction({position: {x: 60, y: 300}});
  x.st.addWire({from: at(x.b1, 'U4b'), to: {junctionId: j}, vertices: []});
  const w2 = x.st.addWire({from: {junctionId: j}, to: at(x.b2, 'U4t'), vertices: []});
  const merged = S(x);
  assert.deepEqual(merged.map((e) => [e.id, e.joined]), [[x.b1, [x.b2]], [x.b2, [x.b1]]].sort((p, q) => (p[0] < q[0] ? -1 : 1)));
  assert.equal(busbarIdentityDiff(apart, merged).filter((d) => d.includes('bars on the same net changed')).length, 2);
  assert.ok(busbarIdentityDiff(merged, apart).length > 0, 'separation');
  assert.deepEqual(busbarIdentityDiff(merged, merged), []);
  x.st.removeWire(w2);
  assert.ok(busbarIdentityDiff(merged, S(x)).length > 0, 'separated again by removing a wire');
});

test('a hidden pin changed behind a junction is a change in strict mode, and only a move along the bar when relaxed', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const b = st.addComponent({type: 'busbar', position: {x: 200, y: 200}, params: {length: 160}});
  const l = st.addComponent({type: 'demux', position: {x: 100, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  const j = st.addJunction({position: {x: 150, y: 150}});
  st.addWire({from: at(b, 'U4b'), to: {junctionId: j}, vertices: []});
  const w = st.addWire({from: {junctionId: j}, to: at(l, 'u'), vertices: []});
  const before = busbarSignature(doc.state, reg);
  assert.deepEqual(before[0].attached, [`U4b>${l}.u`]);
  // the router recreates the junction with another id and the pin moves along the bar
  st.removeWire(doc.state.wires.find((x) => x.from.portId === 'U4b' || x.to?.portId === 'U4b').id);
  const j2 = st.addJunction({position: {x: 160, y: 160}});
  st.addWire({from: at(b, 'U8b'), to: {junctionId: j2}, vertices: []});
  st.removeWire(w); st.addWire({from: {junctionId: j2}, to: at(l, 'u'), vertices: []});
  const after = busbarSignature(doc.state, reg);
  assert.deepEqual(after[0].attached, [`U8b>${l}.u`], 'the junction id is not part of it');
  assert.deepEqual(busbarIdentityDiff(before, after), [`${b}: attachment to the hidden pins changed`]);
  assert.deepEqual(busbarIdentityDiff(before, after, {allowPinMove: true}), []);
});

test('relaxed mode compares what a pin reaches: moving a terminal to another bar, or dropping a connection, is still reported', () => {
  const s = scene(), before = sig(s);
  s.st.removeWire(s.w2);
  assert.ok(busbarIdentityDiff(before, sig(s), {allowPinMove: true}).length > 0, 'a connection dropped');
});

test('conductor sets: ABCN and the DC sets PN, PR, PMN are read from the bar, and moving a DC bar leaves it untouched', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const ids = ['ABCN', 'PN', 'PR', 'PMN'].map((conductors, i) => st.addComponent({type: 'busbar', position: {x: 100, y: 100 + 100 * i}, params: {conductors, length: 120}}));
  const before = busbarSignature(doc.state, reg);
  assert.deepEqual(before.map((e) => e.conductors).sort(), ['ABCN', 'PMN', 'PN', 'PR']);
  st.moveComponents(ids, 20, 30);
  assert.deepEqual(busbarIdentityDiff(before, busbarSignature(doc.state, reg)), []);
});

test('equal base voltage does not merge bars: two bars with the same terminals kind stay two identities in a real document', () => {
  const x = twoBars(), l1 = x.st.addComponent({type: 'demux', position: {x: 20, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}}), l2 = x.st.addComponent({type: 'demux', position: {x: 20, y: 500}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  x.st.addWire({from: at(x.b1, 'U4b'), to: at(l1, 'u'), vertices: []}); x.st.addWire({from: at(x.b2, 'U4b'), to: at(l2, 'u'), vertices: []});
  const g = S(x);
  assert.notDeepEqual(g[0].net, g[1].net);
  assert.deepEqual(g.map((e) => e.joined), [[], []]);
});

test('bars wired through the same-named net labels are one net: the signature sees it', () => {
  const x = twoBars();
  const lab = (px) => x.st.addComponent({type: 'label', position: {x: px, y: 50}, params: {name: 'LINK'}});
  const l1 = lab(20), l2 = lab(300);
  x.st.addWire({from: at(x.b1, 'U4b'), to: at(l1, 'p'), vertices: []}); x.st.addWire({from: at(x.b2, 'U4b'), to: at(l2, 'p'), vertices: []});
  const g = S(x);
  assert.deepEqual(g.map((e) => [e.id, e.joined]), [[x.b1, [x.b2]], [x.b2, [x.b1]]].sort((p, q) => (p[0] < q[0] ? -1 : 1)));
});

test('relaxed mode between two bars: hidden pins of BOTH bars may move along them, a single end too, directly or through a junction; equipment terminals never normalized', () => {
  const x = twoBars();
  const ws = [];
  ws.push(x.st.addWire({from: at(x.b1, 'U4b'), to: at(x.b2, 'U4b'), vertices: []}));
  const before = S(x);
  // both pins move: B1.U4b->B2.U4b becomes B1.U8b->B2.U8b
  x.st.removeWire(ws[0]); x.st.addWire({from: at(x.b1, 'U8b'), to: at(x.b2, 'U8b'), vertices: []});
  const both = S(x);
  assert.ok(busbarIdentityDiff(before, both).length > 0, 'strict mode sees the pins');
  assert.deepEqual(busbarIdentityDiff(before, both, {allowPinMove: true}), []);
  // a single end moves
  const one = twoBars(), w = one.st.addWire({from: at(one.b1, 'U4b'), to: at(one.b2, 'U4b'), vertices: []}), b0 = S(one);
  one.st.removeWire(w); one.st.addWire({from: at(one.b1, 'U4b'), to: at(one.b2, 'U8b'), vertices: []});
  assert.deepEqual(busbarIdentityDiff(b0, S(one), {allowPinMove: true}), []);
  // through a junction, both ends
  const jn = twoBars(), j = jn.st.addJunction({position: {x: 60, y: 300}});
  jn.st.addWire({from: at(jn.b1, 'U4b'), to: {junctionId: j}, vertices: []}); const jw = jn.st.addWire({from: {junctionId: j}, to: at(jn.b2, 'U4b'), vertices: []});
  const jb = S(jn);
  jn.st.addWire({from: {junctionId: j}, to: at(jn.b2, 'U8b'), vertices: []}); jn.st.removeWire(jw);   // add first: a junction left with one wire is pruned
  assert.deepEqual(busbarIdentityDiff(jb, S(jn), {allowPinMove: true}), []);
  // equipment terminals are never normalized: moving a connection from one terminal of a part to another is a change even when relaxed
  const eq = scene(), e0 = busbarSignature(eq.doc.state, reg);
  eq.st.removeWire(eq.w2);
  const other = eq.st.addComponent({type: 'demux', position: {x: 600, y: 100}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
  eq.st.addWire({from: at(eq.b1, 'U12t'), to: at(other, 'u'), vertices: []});
  assert.ok(busbarIdentityDiff(e0, busbarSignature(eq.doc.state, reg), {allowPinMove: true}).length > 0, 'another part is not the same part');
});
