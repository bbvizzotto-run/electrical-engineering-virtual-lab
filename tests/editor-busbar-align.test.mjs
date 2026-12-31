// Alignment planner for busbars (editor/busbar-align.js): only bars (and the leaves that hang only from them) move; identity, clearance and wire quality hold; the input is never modified.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {planBusbarAlign, slantedSegments, barDrawingScore} from '../assets/js/editor/busbar-align.js';
import {busbarSignature, busbarIdentityDiff} from '../assets/js/editor/busbar-identity.js';
import {barAxes} from '../assets/js/editor/bar-clearance.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';
import {bodyOf} from './helpers/editor-finish-fixtures.mjs';

const reg = createFastSimRegistry();
const at = (c, p) => ({componentId: c, portId: p});
/** Three vertical bars, one slightly off (by `off` px), each with a load straight to its bottom pin and a feeder from above. */
function scene(off = 30) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const ids = [0, 1, 2].map((i) => {
    const bar = st.addComponent({type: 'busbar', position: {x: 400 + 300 * i + (i === 1 ? off : 0), y: 300}, rotation: 90, params: {length: 120}});
    const load = st.addComponent({type: 'demux', position: {x: 500 + 300 * i + (i === 1 ? off : 0), y: 420}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});
    return {bar, load};
  });
  return {doc, st, ids};
}
const wireTo = (st, doc, bar, load, port) => st.addWire({from: at(bar, port), to: at(load, 'u'), vertices: []});

test('bars in different columns (300 px apart) are not aligned, and the input state is untouched', () => {
  const {doc} = scene(30);
  const before = JSON.stringify(doc.state), r = planBusbarAlign(doc.state, reg, {bodyOf});
  assert.equal(JSON.stringify(doc.state), before, 'the input state is never modified');
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.rejected, []);
});

test('two bars of the same column, 30 px apart, are aligned on the lower median; the plan reports the move and keeps the quality', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const mk = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, rotation: 90, params: {length: 120}});
  const a = mk(400, 100), b = mk(430, 400), c = mk(400, 700);
  const before = busbarSignature(doc.state, reg), r = planBusbarAlign(doc.state, reg, {bodyOf});
  const xs = barAxes(r.state, reg).map((x) => [x.id, x.a.x]).sort();
  assert.equal(new Set(xs.map((p) => p[1])).size, 1, JSON.stringify(xs));
  assert.deepEqual(r.moves.map((m) => [m.id, m.dx, m.dy]), [[b, -30, 0]]);
  assert.deepEqual(r.identity, []);
  assert.deepEqual(busbarIdentityDiff(before, busbarSignature(r.state, reg)), []);
  assert.ok(r.after <= r.before);
  void a; void c;
});

/** A bar `b` 30 px off the column of `a` and `c`, with a bundle part wired straight (vertical, no vertex) to a top pin of `b`; `extra` wires that part to a second one too, so it is not a leaf. */
function withLoad(extra) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const mk = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, rotation: 90, params: {length: 120}});
  const a = mk(400, 100), b = mk(430, 500), c = mk(400, 900);
  const pin = doc.ports(b).find((p) => p.id === 'U3t');
  const load = st.addComponent({type: 'demux', position: {x: pin.position.x + 40, y: pin.position.y - 120}, rotation: 90, params: {n: 3, as: 'bundle', conductors: 'ABC'}});   // its pin `u` is 40 px to the left of its origin
  const u = doc.ports(load).find((p) => p.id === 'u').position;
  assert.equal(u.x, pin.position.x, 'the part pin is straight above the bar pin');
  st.addWire({from: at(b, 'U3t'), to: at(load, 'u'), vertices: []});
  let other = null;
  if (extra) { other = st.addComponent({type: 'demux', position: {x: 100, y: 100}, rotation: 90, params: {n: 3, as: 'bundle', conductors: 'ABC'}}); st.addWire({from: at(load, 'u'), to: at(other, 'u'), vertices: [{x: u.x, y: 20}, {x: 20, y: 20}]}); }
  return {doc, a, b, c, load, other, pin};
}
test('a leaf load (wired only to the bar) moves together with it, so no wire is left slanted', () => {
  const {doc, b, load} = withLoad(false);
  assert.equal(slantedSegments(doc.state, reg), 0, 'the starting drawing has only straight segments');
  const r = planBusbarAlign(doc.state, reg, {bodyOf}), pos = (s, id) => s.components.find((c) => c.id === id).position;
  assert.deepEqual(r.moves.map((m) => [m.id, m.dx]), [[b, -30]]);
  assert.equal(pos(r.state, load).x, pos(doc.state, load).x - 30, 'the leaf went with the bar');
  assert.equal(slantedSegments(r.state, reg), 0);
});

test('a part that is also wired to something else is not a leaf: the move that would slant its wire is refused with the reason', () => {
  const {doc, b} = withLoad(true);
  assert.equal(slantedSegments(doc.state, reg), 0, 'the starting drawing has no slanted wire');
  const r = planBusbarAlign(doc.state, reg, {bodyOf});
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.rejected.map((x) => x.id), [b]);
  assert.match(r.rejected[0].reason, /^worse/);
  assert.equal(JSON.stringify(r.state.components), JSON.stringify(doc.state.components), 'the refused move left the preview as it was');
});

test('only: the bars that may move are the ones named', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const mk = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, rotation: 90, params: {length: 120}});
  const a = mk(400, 100), b = mk(430, 400), c = mk(400, 700);
  const r = planBusbarAlign(doc.state, reg, {bodyOf, only: [a, c]});
  assert.deepEqual(r.moves, []);
  void b;
});

test('the SEP examples: the plan never lowers the quality, never changes an identity and never slants a wire; ieee30 has one bar off its column', () => {
  const run = (f) => {
    const m = evlmView(exampleText(f), {lang: 'en'}).model, r = createFastSimRegistry(m.submodels ?? {}), {state} = fromJSON(m.diagram, r);
    const plan = planBusbarAlign(state, r, {bodyOf});
    assert.ok(plan.after <= plan.before, f);
    assert.deepEqual(plan.identity, [], f);
    assert.ok(slantedSegments(plan.state, r) <= slantedSegments(state, r), f);
    assert.equal(barDrawingScore(state, r, bodyOf), plan.before, `${f}: the score of the input is the plan's starting point`);
    return plan;
  };
  assert.deepEqual(run('distribution-feeder.evlm').moves, []);
  assert.deepEqual(run('ieee33-contingencias.evlm').moves, []);
  assert.deepEqual(run('ieee30-gd-faltas.evlm').moves, [{id: 'BB26', dx: -70, dy: 0}]);
});
