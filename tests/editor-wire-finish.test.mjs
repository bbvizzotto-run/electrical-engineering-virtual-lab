// Finishing of the drawings (assets/js/editor/wire-finish.js: audit; wire-cleanup.js: optional candidate): small cases for every rule, and the audit
// of every FastSim and Spice example (the drawing as it opens). The cleanup is a candidate: it never changes a drawing unless the pins stay joined
// as before, no hard defect appears and, for a pair of labels turned into a wire, the weighted legibility goes down.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {fromJSON, computeNets, createRegistry} from '../assets/js/editor/document.js';
import {analyzeFinish, finishCounts} from '../assets/js/editor/wire-finish.js';
import {finishCandidate, labelClasses} from '../assets/js/editor-tools/wire-cleanup.js';
import {LEGIBILITY} from '../assets/js/editor/auto-layout.js';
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
import {symbolBodyBox} from '../assets/js/editor/domains/analog-sync.js';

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
  assert.deepEqual(finishCounts(a), {manualWires: 0, freeEnds: 0, orphanWires: 0, redundantBends: 0, openPins: 2, labelsSameIsland: 0, labelsRemote: 2, labelsNamed: 0});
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

test('cleanup: a short pair of labels whose name the editor made (generatedNames) becomes one wire; the pins stay joined; both labels and their stubs go away', () => {
  const d = pair(300, 'n1'), before = frozen(d), r = run(d, {generatedNames: (n) => /^n\d+$/.test(n)});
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

test('cleanup: by default one label always stays, whatever the name looks like (n1, N001, 10 may be the user\'s): the net is wired and still named', () => {
  for (const name of ['Vsense', 'n1', 'N001', 'n10']) {
    const q = run(pair(300, name));
    assert.deepEqual(q.applied.map((x) => x.kept), ['L1'], name);
    assert.equal(q.document.components.filter((c) => c.type === 'label').length, 1, name);
  }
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
    wire('W3', 'R2.n', 'J2'), wire('W4', 'J2', 'R3.p'), wire('W5', 'J2', 'J6', [{x: 360, y: 150}]),   // J6: a stub that branches off a real net (J2 stays a branch of three)
    wire('W6', 'R3.n', 'N1.p', [{x: 560, y: 60}]),
    wire('W7', 'J3', 'J4'), wire('W8', 'J4', 'J5'), wire('W9', 'J5', 'J3')],
  [junction('J1', 160, 180), junction('J2', 380, 120), junction('J6', 380, 150), junction('J3', 700, 300), junction('J4', 760, 300), junction('J5', 730, 340)]);
  const r = run(d), ops = r.applied.map((x) => x.op).sort();
  assert.deepEqual(ops, ['bend-junction', 'bend-junction', 'orphan-wires', 'stub']);   // after the stub goes, J2 only joins two wires
  assert.deepEqual(joined(r.document), joined(d));
  const a = audit(r.document);
  assert.deepEqual([a.freeEnds.length, a.orphanWires.length, a.redundantBends.length], [0, 0, 0]);
  assert.deepEqual(r.document.components.filter((c) => c.type === 'label').map((c) => c.id), ['N1'], 'the label that names a net stays');
});

test('cleanup: a wire that is the only thing on a pin is not a stub to remove (single-pin nets count in the guard)', () => {
  const d = doc([comp('R1', 'resistor', 100, 100)], [wire('W1', 'R1.n', 'J1')], [junction('J1', 200, 120)]);
  const r = run(d);
  assert.equal(r.document, d); assert.deepEqual(r.refused.map((x) => x.why), ['connectivity']);
});

test('manual wires: a free end is never changed, nor is anything in its island (free-free, junction-free, pin-free, next to a bend)', () => {
  const free = (id, x, y) => ({point: {x, y}});
  const cases = {
    'free-free': doc([comp('R1', 'resistor', 100, 100)], [{id: 'W1', from: free(0, 300, 300), to: free(0, 350, 300), vertices: []}]),
    'junction-free': doc([comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100)], [wire('W1', 'R1.n', 'J1', [{x: 160, y: 200}]), wire('W2', 'J1', 'R2.p', [{x: 300, y: 200}]), {id: 'W3', from: {junctionId: 'J1'}, to: free(0, 230, 260), vertices: []}], [junction('J1', 230, 200)]),
    'pin-free': doc([comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100)], [wire('W1', 'R1.n', 'R2.p', [{x: 160, y: 200}, {x: 300, y: 200}]), {id: 'W2', from: {componentId: 'R1', portId: 'n'}, to: free(0, 200, 160), vertices: [{x: 160, y: 160}]}]),
    'bend-next-to-free': doc([comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100)], [wire('W1', 'R1.n', 'J1', [{x: 160, y: 200}]), wire('W2', 'J1', 'R2.p', [{x: 300, y: 200}]), {id: 'W3', from: {componentId: 'R2', portId: 'n'}, to: free(0, 400, 160), vertices: []}], [junction('J1', 230, 200)]),
  };
  for (const [name, d] of Object.entries(cases)) {
    const r = run(d), a = audit(d);
    if (name !== 'bend-next-to-free') assert.equal(r.document, d, `${name}: nothing changes (${JSON.stringify(r.applied)})`);
    assert.deepEqual(r.applied.filter((x) => ['orphan-wires', 'stub'].includes(x.op)), [], name);
    assert.ok(a.manualWires.length > 0 || name === 'bend-next-to-free', name);
    for (const w of fromJSON(d, reg).toJSON().wires.filter((x) => x.from.point || x.to.point)) assert.deepEqual(r.document.wires.find((x) => x.id === w.id), w, `${name}: ${w.id} is the user's`);
  }
});

test('audit and the document agree on what is connected: a junction on a pin with a free-end wire is that pin\'s net, not a stub, an orphan or an open pin', () => {
  const d = doc([comp('R1', 'resistor', 100, 100)], [{id: 'W1', from: {junctionId: 'J1'}, to: {point: {x: 50, y: 120}}, vertices: []}], [junction('J1', 100, 120)]);   // J1 sits on R1.p
  const nets = computeNets(fromJSON(d, reg).state, reg);
  assert.deepEqual(nets.map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`)), [['R1.p']], 'computeNets: W1 is wired to R1.p');
  const a = audit(d), c = finishCounts(a);
  assert.deepEqual([c.freeEnds >= 0, c.orphanWires, c.redundantBends, a.openPins.some((p) => p.pin === 'R1.p')], [true, 0, 0, false]);
  assert.deepEqual(a.freeEnds.filter((f) => f.kind === 'stub'), [], 'the junction is in a manual island: not a stub');
  assert.equal(run(d).document, d);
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

test('the guard looks at the real nets: a route that joins the wrong pins is refused, whatever the legibility', () => {
  const d = pair(300, 'Vs');
  const wrong = ({after}) => ({status: 'rerouted', document: {...after, wires: after.wires.map((w) => (w.id === 'W3' ? {...w, to: {componentId: 'R2', portId: 'n'}, vertices: []} : w))}});
  const r = run(d, {settle: wrong});
  assert.equal(r.document, d); assert.deepEqual(r.refused.map((x) => x.why), ['connectivity']);
  const moves = ({after}) => ({status: 'rerouted', document: after});   // leaves the new wire as the L draft: valid, and nothing else moves
  assert.equal(run(d, {settle: moves}).applied.length, 1);
});

test('label prices: FastSim by the pins of components (power 120), Spice by spiceNetClass (control signal 80, interface 80, ordinary power 120); branch defects are hard', () => {
  assert.deepEqual([LEGIBILITY.label.power, LEGIBILITY.label.thermal, LEGIBILITY.label.signal, LEGIBILITY.label.interface], [120, 100, 80, 80]);
  const f = fromJSON(pair(300, 'Vs'), reg).state;
  assert.deepEqual([...labelClasses(f, reg)], [['L1', 'power'], ['L2', 'power']]);
  const sreg = createRegistry([analogDomain]), sc = (id, type, x, y, params = {}) => ({id, type, domainId: 'analog', position: {x, y}, rotation: 0, mirror: false, params: {...Object.fromEntries(Object.entries(sreg.getType(type).params).map(([k, q]) => [k, q.default])), ...params}});
  const sdoc = (parts, wires) => fromJSON({format: 'eevl-editor-document', version: 6, domain: 'analog', junctions: [], meta: {}, counters: {component: {}, wire: wires.length, junction: 0}, components: parts, wires}, sreg).state;
  const w = (id, a, b) => ({id, from: {componentId: a.split('.')[0], portId: a.split('.')[1]}, to: {componentId: b.split('.')[0], portId: b.split('.')[1]}, vertices: []});
  const control = sdoc([sc('G1', 'logic_not', 100, 100), sc('LBL1', 'netlabel', 200, 100, {name: 'c'})], [w('W1', 'G1.out', 'LBL1.p')]);   // out of a logic gate: a control node
  const ordinary = sdoc([sc('R1', 'resistor', 100, 100, {value: 1000}), sc('LBL1', 'netlabel', 200, 110, {name: 'c'})], [w('W1', 'R1.b', 'LBL1.p')]);
  assert.equal(LEGIBILITY.label[labelClasses(control, sreg).get('LBL1')], 80, 'control label: signal');
  assert.equal(LEGIBILITY.label[labelClasses(ordinary, sreg).get('LBL1')], 120, 'ordinary Spice net: power');
  const r = run(pair(300, 'Vs'));
  for (const k of ['branchOverlaps', 'branchTouches', 'strayDots']) assert.ok(k in r.measures.before && r.measures.after[k] <= r.measures.before[k], k);
});

test('audit: a junction that sits on a pin counts that pin (document incidence): a branch, not a stub or a bend; a free end that lands on a pin is not free', () => {
  const comps = [comp('R1', 'resistor', 100, 100), comp('R2', 'resistor', 300, 100), comp('R3', 'resistor', 300, 300)];
  const stubLike = doc(comps.slice(0, 2), [wire('W1', 'R1.n', 'J1')], [junction('J1', 300, 120)]);   // J1 on R2.p: the pins R1.n and R2.p are joined
  const st = fromJSON(stubLike, reg).state;
  assert.deepEqual(computeNets(st, reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).sort()), [['R1.n', 'R2.p']], 'the document joins them');
  const a = analyzeFinish(st, reg);
  assert.deepEqual([a.freeEnds.length, a.redundantBends.length, a.orphanWires.length], [0, 0, 0]);
  assert.equal(run(stubLike).document, stubLike);
  const branch = doc(comps, [wire('W1', 'R1.n', 'J1'), wire('W2', 'J1', 'R3.p', [{x: 300, y: 320}])], [junction('J1', 300, 120)]);   // J1: two wires and the pin of R2 = a branch of three
  assert.equal(analyzeFinish(fromJSON(branch, reg).state, reg).redundantBends.length, 0);
  const onPin = doc(comps.slice(0, 2), [wire('W1', 'R1.n', 'R2.p', [{x: 160, y: 200}, {x: 300, y: 200}]), {id: 'W2', from: {componentId: 'R1', portId: 'n'}, to: {point: {x: 160, y: 120}}, vertices: []}]);
  assert.deepEqual(analyzeFinish(fromJSON(onPin, reg).state, reg).freeEnds, [], 'a point on the pin of its own island is connected');
});

test('Spice (analog domain): a pair of labels near each other becomes one wire with the same default router; the other nets keep their wires', () => {
  const sreg = createRegistry([analogDomain]), sbody = (c) => symbolBodyBox(sreg, c);
  const sc = (id, type, x, y, params = {}, rotation = 0) => ({id, type, domainId: 'analog', position: {x, y}, rotation, mirror: false, params});
  const sd = {format: 'eevl-editor-document', version: 6, domain: 'analog', junctions: [], meta: {}, counters: {component: {}, wire: 2, junction: 0},
    components: [sc('R1', 'resistor', 100, 100, {value: 1000}), sc('R2', 'resistor', 300, 100, {value: 1000}), sc('LBL1', 'netlabel', 170, 60, {name: 'mid'}), sc('LBL2', 'netlabel', 310, 60, {name: 'mid'})],
    wires: [{id: 'W1', from: {componentId: 'R1', portId: 'b'}, to: {componentId: 'LBL1', portId: 'p'}, vertices: [{x: 160, y: 60}]}, {id: 'W2', from: {componentId: 'R2', portId: 'a'}, to: {componentId: 'LBL2', portId: 'p'}, vertices: [{x: 300, y: 60}]}]};
  const r = finishCandidate({registry: sreg, document: sd, bodyOf: sbody});
  assert.deepEqual(r.applied.map((x) => x.op), ['label-pair']);
  const st = fromJSON(r.document, sreg).state;
  assert.deepEqual(computeNets(st, sreg).map((n) => n.ports.filter((p) => !p.componentId.startsWith('LBL')).map((p) => `${p.componentId}.${p.portId}`).sort()), [['R1.b', 'R2.a']]);
  assert.equal(st.components.filter((c) => c.type === 'netlabel').length, 1, 'one label stays by default');
  assert.ok(r.measures.after.legibility < r.measures.before.legibility);
});
