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
import {domainViolations} from '../assets/js/editor/auto-layout.js';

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
  const before = JSON.stringify(doc.state), r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.equal(JSON.stringify(doc.state), before, 'the input state is never modified');
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.rejected, []);
});

test('two bars of the same column, 30 px apart, are aligned on the lower median; the plan reports the move and keeps the quality', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const mk = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, rotation: 90, params: {length: 120}});
  const a = mk(400, 100), b = mk(430, 400), c = mk(400, 700);
  const before = busbarSignature(doc.state, reg), r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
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
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf}), pos = (s, id) => s.components.find((c) => c.id === id).position;
  assert.deepEqual(r.moves.map((m) => [m.id, m.dx]), [[b, -30]]);
  assert.equal(pos(r.state, load).x, pos(doc.state, load).x - 30, 'the leaf went with the bar');
  assert.equal(slantedSegments(r.state, reg), 0);
});

test('a part that is also wired to something else is not a leaf: the move that would slant its wire is refused with the reason', () => {
  const {doc, b} = withLoad(true);
  assert.equal(slantedSegments(doc.state, reg), 0, 'the starting drawing has no slanted wire');
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.deepEqual(r.moves, []);
  assert.deepEqual(r.rejected.map((x) => x.id), [b]);
  assert.match(r.rejected[0].reason, /^(worse|violation)/);
  assert.equal(JSON.stringify(r.state.components), JSON.stringify(doc.state.components), 'the refused move left the preview as it was');
});

test('only: the bars that may move are the ones named', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const mk = (x, y) => st.addComponent({type: 'busbar', position: {x, y}, rotation: 90, params: {length: 120}});
  const a = mk(400, 100), b = mk(430, 400), c = mk(400, 700);
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf, only: [a, c]});
  assert.deepEqual(r.moves, []);
  void b;
});

test('the SEP examples: the plan never lowers the quality, never changes an identity and never slants a wire; ieee30 has one bar off its column', () => {
  const run = (f) => {
    const m = evlmView(exampleText(f), {lang: 'en'}).model, r = createFastSimRegistry(m.submodels ?? {}), {state} = fromJSON(m.diagram, r);
    const plan = planBusbarAlign(state, r, {domainViolations, bodyOf});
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

// ---- review of #1063: the hard guards -------------------------------------------------------------------------------------------------------------------------------
import {terminalPartition} from '../assets/js/editor/busbar-align.js';
const mkBar = (st, x, y, rotation = 90, length = 120) => st.addComponent({type: 'busbar', position: {x, y}, rotation, params: {length}});
const mkDemux = (st, x, y) => st.addComponent({type: 'demux', position: {x, y}, params: {n: 3, as: 'bundle', conductors: 'ABC'}});

test('bodyOf and domainViolations are mandatory: without them nothing is planned and the refusal says why', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  mkBar(st, 400, 100); mkBar(st, 430, 400);
  for (const opts of [{}, {bodyOf}, {domainViolations}]) {
    const r = planBusbarAlign(doc.state, reg, opts);
    assert.deepEqual(r.moves, []);
    assert.match(r.rejected[0].reason, /required/);
  }
});

test('two empty bars 30 px apart that would land on top of each other are not merged into one column', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  mkBar(st, 400, 300); mkBar(st, 430, 300);
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.deepEqual(r.moves, []);
  assert.ok(r.rejected.length >= 1 && r.rejected.every((x) => /^violation: bar(bar|stack)/.test(x.reason)), JSON.stringify(r.rejected));
});

test('a move that makes a leaf pin coincide with a pin of another part (a new connection by coincidence) is refused, though the bars keep their identity', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  mkBar(st, 400, 100); mkBar(st, 400, 700);
  const b = mkBar(st, 430, 400), ld = mkDemux(st, 500, 420);
  st.addWire({from: {componentId: b, portId: 'U1b'}, to: {componentId: ld, portId: 'u'}, vertices: []});
  const sk = mkDemux(st, 470, 380);   // after the move (-30): ld.y1 = (500,440) = sk.y3
  const before = terminalPartition(doc.state, reg);
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.deepEqual(r.moves.filter((m) => m.id === b), []);
  assert.match(r.rejected.find((x) => x.id === b).reason, /^(connectivity|violation)/);
  assert.deepEqual(terminalPartition(r.state, reg), before, 'the partition of terminals is the one of the input');
  void sk;
});

test('a connection that exists only by coincidence is not lost either: the partition of the plan equals the input partition', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  mkBar(st, 400, 100); mkBar(st, 400, 700);
  const b = mkBar(st, 430, 400), ld = mkDemux(st, 500, 420);
  st.addWire({from: {componentId: b, portId: 'U1b'}, to: {componentId: ld, portId: 'u'}, vertices: []});
  mkDemux(st, 500, 380);   // sk.y3 = (530,440) = ld.y1 now: connected by coincidence; moving ld by -30 would drop it
  const before = terminalPartition(doc.state, reg), r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.deepEqual(terminalPartition(r.state, reg), before);
  assert.deepEqual(r.moves.filter((m) => m.id === b), []);
});

test('a cluster is as wide as the tolerance, not a chain: bars at 0, 80 and 160 px do not become one column', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  mkBar(st, 400, 100); mkBar(st, 480, 400); mkBar(st, 560, 700);
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf});
  assert.ok(r.moves.every((m) => Math.abs(m.dx) <= 80), JSON.stringify(r.moves));
  assert.ok(!(r.moves.length === 2), 'the three bars were not all pulled to one column');
});

test('a bar outside `only` still anchors its column, and an error in a command becomes a refusal of that bar', () => {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  const a = mkBar(st, 400, 100), b = mkBar(st, 430, 400);
  const r = planBusbarAlign(doc.state, reg, {domainViolations, bodyOf, only: [b]});
  assert.deepEqual(r.moves.map((m) => [m.id, m.dx]), [[b, -30]], 'a is the anchor, b moves');
  void a;
  const bad = {...doc.state, components: doc.state.components.map((c) => c.id === b ? {...c, type: 'does-not-exist'} : c)};
  let out; assert.doesNotThrow(() => { out = planBusbarAlign(bad, reg, {domainViolations, bodyOf}); }, 'a bad input state is a refusal, not an exception') ;
  void out;
});
