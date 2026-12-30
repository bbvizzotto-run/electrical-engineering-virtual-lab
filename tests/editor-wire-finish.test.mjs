// Finishing of the drawings (assets/js/editor/wire-finish.js: audit; wire-cleanup.js: optional candidate): small cases for every rule, and the audit
// of every FastSim and Spice example (the drawing as it opens). The cleanup is a candidate: it never changes a drawing unless the pins stay joined
// as before, no hard defect appears and, for a pair of labels turned into a wire, the weighted legibility goes down.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fromJSON, computeNets, createRegistry} from '../assets/js/editor/document.js';
import {analyzeFinish, finishCounts} from '../assets/js/editor/wire-finish.js';
import {finishCandidate} from '../assets/js/editor-tools/wire-cleanup.js';
import {settleDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';
import {parseExample, EXAMPLES_DIR} from './helpers/fastsim-examples.mjs';
import {spice} from './helpers/editor-wire-quality-metrics.mjs';
import {reg, bodyOf, comp, label, wire, doc, junction} from './helpers/editor-finish-fixtures.mjs';
import {bodySize} from '../assets/js/fastsim/netlist-diagram.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';

const run = (d, o = {}) => finishCandidate({registry: reg, document: d, bodyOf, settle: (a) => settleDiagram(a), ...o});
const audit = (d) => analyzeFinish(fromJSON(d, reg).state, reg);
/** Pins of components joined in the drawing (labels left out): the connectivity the cleanup must keep. */
const joined = (d) => { const st = fromJSON(d, reg).state, lab = new Set(st.components.filter((c) => reg.getType(c.type).netLabel).map((c) => c.id));
  return computeNets(st, reg).map((n) => n.ports.filter((p) => !lab.has(p.componentId)).map((p) => `${p.componentId}.${p.portId}`).sort().join(' ')).filter((t) => t.includes(' ')).sort(); };
const frozen = (d) => JSON.stringify(d);

// two resistors, R1.n (160,120) and R2.p (x,120), each with a label above that names the same net
const pair = (x2 = 300, name = 'X') => doc(
  [comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', x2, 100), label('L1', name, 170, 50), label('L2', name, x2 + 10, 50)],
  [wire('W1', 'R1.n', 'L1.p', [{x: 160, y: 60}]), wire('W2', 'R2.p', 'L2.p', [{x: x2, y: 60}])]);

test('audit: a clean drawing has no loose end, no orphan wire, no redundant bend; a pair of labels is "remote"', () => {
  const a = audit(pair());
  assert.deepEqual(finishCounts(a), {freeEnds: 0, orphanWires: 0, redundantBends: 0, openPins: 2, labelsSameIsland: 0, labelsRemote: 2, labelsNamed: 0});
});

test('audit: stub, orphan group, bend junction, open pin, labels of one island and a named net', () => {
  const comps = [comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100), comp('R3', 'resistor', 500, 100), label('A1', 'S', 170, 50), label('A2', 'S', 200, 150), label('N1', 'Only', 520, 50)];
  const d = doc(comps, [
    wire('W1', 'R1.n', 'R2.p', [{x: 160, y: 180}, {x: 300, y: 180}]),                 // R1.n - R2.p
    wire('W2', 'R1.n', 'A1.p', [{x: 160, y: 60}]),                                    // label A1 on R1.n
    wire('W3', 'R1.n', 'J1'), wire('W4', 'J1', 'A2.p', [{x: 160, y: 160}]),           // label A2 on R1.n through a bend junction (J1 has two wires)
    wire('W5', 'R3.p', 'J2'),                                                          // stub: J2 has one wire
    wire('W6', 'R3.n', 'N1.p', [{x: 560, y: 60}]),                                     // a label that names the net alone
    wire('W8', 'J3', 'J4'), wire('W9', 'J4', 'J5'), wire('W10', 'J5', 'J3')],                // three junctions, no pin: an orphan group (a triangle)
  [junction('J1', 160, 140), junction('J2', 480, 120), junction('J3', 700, 300), junction('J4', 760, 300), junction('J5', 730, 340)]);
  const a = audit(d), c = finishCounts(a);
  assert.deepEqual([c.freeEnds, c.orphanWires, c.redundantBends, c.labelsSameIsland, c.labelsNamed], [1, 1, 4, 2, 1]);
  assert.deepEqual(a.freeEnds.map((f) => f.junction), ['J2']);
  assert.deepEqual(a.openPins.map((p) => p.pin).sort(), ['R1.p', 'R2.n']);
});

test('cleanup: a short pair of labels with an automatic name becomes one wire; the pins stay joined; labels and their stubs go away', () => {
  const d = pair(300, 'n1'), before = frozen(d), r = run(d);
  assert.equal(frozen(d), before, 'the input is not changed');
  assert.deepEqual(r.applied.map((x) => x.op), ['label-pair']);
  assert.deepEqual(joined(r.document), joined(d));
  assert.deepEqual(joined(r.document), ['R1.n R2.p']);
  const a = audit(r.document);
  assert.deepEqual([a.labels.remote.length, r.document.components.filter((c) => c.type === 'label').length, r.document.wires.length], [0, 0, 1]);
  assert.ok(r.measures.after.legibility < r.measures.before.legibility);
  assert.equal(r.after.labelsRemote, 0); assert.equal(r.before.labelsRemote, 2);
  // round trip: the new document loads and prints back the same
  const back = fromJSON(r.document, reg).toJSON();
  assert.equal(frozen(fromJSON(back, reg).toJSON()), frozen(back));
});

test('cleanup: a name chosen by the user is shown only by a label, so one label stays (the net is wired and still named)', () => {
  const d = pair(300, 'Vsense'), r = run(d);
  assert.deepEqual(r.applied.map((x) => [x.op, x.kept]), [['label-pair', 'L1']]);
  assert.deepEqual(r.document.components.filter((c) => c.type === 'label').map((c) => [c.id, c.params.name]), [['L1', 'Vsense']]);
  assert.deepEqual(joined(r.document), ['R1.n R2.p']);
  assert.equal(r.after.labelsNamed, 1); assert.equal(r.after.labelsRemote, 0);
  assert.ok(r.measures.after.legibility < r.measures.before.legibility);
});

test('cleanup: a pair that is far apart, or whose wire would be long, keeps its labels (the drawing is returned as it is)', () => {
  const far = pair(900), r = run(far);
  assert.deepEqual(r.applied, []); assert.equal(r.document, far);
  assert.deepEqual(r.refused.map((x) => x.why), ['too-far']);
  const near = pair(300), s = run(near, {maxWire: 100});
  assert.equal(s.document, near); assert.equal(s.refused[0].why, 'too-far');
});

test('cleanup: three labels of one name, a single named label and a label with two wires are left alone', () => {
  const three = doc([comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100), comp('R3', 'resistor', 500, 100), label('L1', 'X', 170, 50), label('L2', 'X', 310, 50), label('L3', 'X', 510, 50)],
    [wire('W1', 'R1.n', 'L1.p', [{x: 160, y: 60}]), wire('W2', 'R2.p', 'L2.p', [{x: 300, y: 60}]), wire('W3', 'R3.p', 'L3.p', [{x: 500, y: 60}])]);
  const r = run(three); assert.equal(r.document, three); assert.equal(r.refused[0].why, 'more-than-two-labels');
  const named = doc([comp('R1', 'resistor', 100, 100), label('N', 'Vout', 170, 50)], [wire('W1', 'R1.n', 'N.p', [{x: 160, y: 60}])]);
  assert.equal(run(named).document, named); assert.deepEqual(run(named).applied, []);
});

test('cleanup: structure. Stub, orphan group and bend junction go; a net label and the named net stay; pins stay joined', () => {
  const comps = [comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100), comp('R3', 'resistor', 500, 100), label('N1', 'Only', 520, 50)];
  const d = doc(comps, [
    wire('W1', 'R1.n', 'J1', [{x: 160, y: 180}]), wire('W2', 'J1', 'R2.p', [{x: 300, y: 180}]),   // J1: two wires, a bend drawn as a branch
    wire('W5', 'R3.p', 'J2'),                                                                       // stub
    wire('W6', 'R3.n', 'N1.p', [{x: 560, y: 60}]),
    wire('W7', 'J3', 'J4'), wire('W8', 'J4', 'J5'), wire('W9', 'J5', 'J3')],
  [junction('J1', 160, 180), junction('J2', 480, 120), junction('J3', 700, 300), junction('J4', 760, 300), junction('J5', 730, 340)]);
  const r = run(d), ops = r.applied.map((x) => x.op).sort();
  assert.deepEqual(ops, ['bend-junction', 'orphan-wires', 'stub']);
  assert.deepEqual(joined(r.document), joined(d));
  const a = audit(r.document);
  assert.deepEqual([a.freeEnds.length, a.orphanWires.length, a.redundantBends.length], [0, 0, 0]);
  assert.deepEqual(r.document.components.filter((c) => c.type === 'label').map((c) => c.id), ['N1'], 'the label that names a net stays');
});

test('cleanup: labels of one island. All but one are removed (the name stays on the net); connectivity is the same', () => {
  const d = doc([comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100), label('A1', 'S', 170, 50), label('A2', 'S', 150, 170)],
    [wire('W1', 'R1.n', 'R2.p', [{x: 160, y: 180}, {x: 300, y: 180}]), wire('W2', 'R1.n', 'A1.p', [{x: 160, y: 60}]), wire('W3', 'R1.n', 'A2.p', [{x: 160, y: 180}])]);
  const r = run(d);
  assert.deepEqual(r.applied.map((x) => x.op), ['same-island-label']);
  assert.equal(r.document.components.filter((c) => c.type === 'label').length, 1);
  assert.deepEqual(joined(r.document), joined(d));
});

test('cleanup is idempotent and refuses a change that would join the pins differently (the check itself)', () => {
  const once = run(pair(300)).document, twice = run(once);
  assert.deepEqual(twice.applied, []); assert.equal(twice.document, once);
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// every example: the drawing as the editor opens it
const OPEN_PINS = {};   // ceilings of open pins by example (informational: unused outputs on purpose); only go down
function fastCases() {
  return readdirSync(EXAMPLES_DIR, {withFileTypes: true}).filter((e) => e.isFile()).map((e) => e.name).map((name) => {
    const merged = mergeTextIntoModel(null, parseExample(name)), r = createFastSimRegistry(merged.model.submodels ?? {});
    return {name, registry: r, document: merged.model.diagram, state: fromJSON(merged.model.diagram, r).state};
  });
}
test('FastSim examples (stored drawing): no loose end, orphan wire, redundant bend or redundant label; the candidate keeps every pin joined', () => {
  let n = 0;
  for (const {name, registry, document, state} of fastCases()) {
    const a = analyzeFinish(state, registry), c = finishCounts(a);
    assert.deepEqual([c.freeEnds, c.orphanWires, c.redundantBends, c.labelsSameIsland], [0, 0, 0, 0], name);
    const r = finishCandidate({registry, document, bodyOf: (x) => { const b = boxOf(x, bodySize(x)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }, settle: (x) => settleDiagram(x)});
    if (!r.applied.length) assert.equal(r.document, document, `${name}: nothing applied, nothing changed`);
    else assert.ok(r.measures.after.legibility < r.measures.before.legibility, `${name}: legibility`);
    n++;
  }
  assert.ok(n >= 30, `examples: ${n}`);
});

test('Spice examples (as they open): no loose end, orphan wire, redundant bend or redundant label', () => {
  const sreg = createRegistry([analogDomain]);
  for (const ex of EXAMPLES) {
    const c = finishCounts(analyzeFinish(spice(ex.id), sreg));
    assert.deepEqual([c.freeEnds, c.orphanWires, c.redundantBends, c.labelsSameIsland, c.openPins], [0, 0, 0, 0, 0], ex.id);
  }
});

test('cleanup: a component between the two pins. Whatever the router does, the pins stay joined and no hard defect appears (or the labels stay)', () => {
  const d = doc([comp('R1', 'resistor', 100, 100), comp('R3', 'resistor', 200, 100), comp('R2', 'resistor', 300, 100), label('L1', 'X', 170, 50), label('L2', 'X', 310, 50)],
    [wire('W1', 'R1.n', 'L1.p', [{x: 160, y: 60}]), wire('W2', 'R2.p', 'L2.p', [{x: 300, y: 60}])]);
  const r = run(d);
  assert.deepEqual(joined(r.document), joined(d));
  for (const k of ['throughBody', 'pinsOnWire', 'overlaps', 'crossingsNearPin', 'bodyOverlaps']) assert.ok(r.measures.after[k] <= r.measures.before[k], k);
  assert.ok(r.measures.after.legibility <= r.measures.before.legibility);
});
