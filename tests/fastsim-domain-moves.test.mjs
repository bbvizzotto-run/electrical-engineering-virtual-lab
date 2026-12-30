// The domain rules when a drawing changes (docs/VISUAL-EDITOR.md, "Regras por domínio nas edições"): each row of the author's table, on the public path of the text
// (evlmView, mergeTextIntoModel, createEvlmDocument) and of the Canvas (command stack and settleDiagram, as experiments/fast-sim/app.js uses them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { computeNets, createDocument, fromJSON } from '../assets/js/editor/document.js?v=1.1.183';
import { createCommandStack } from '../assets/js/editor/commands.js?v=1.1.183';
import { drawingViolations } from '../assets/js/editor/auto-layout.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { settleDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { mergeTextIntoModel, modelIrregularities } from '../assets/js/fastsim/text-model.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram, writeDrawnWires } from '../assets/js/evlm/fastsim-sync.js';
import { exampleText, EXAMPLES_DIR } from './helpers/fastsim-examples.mjs';
import { shaftAndWire, shaftAndWire as crossed } from './helpers/enclosed-shaft.mjs';

const reg = createFastSimRegistry({});
const stateOf = (diagram) => fromJSON(diagram, reg).state;
const broken = (diagram) => drawingViolations(stateOf(diagram), reg).map((v) => v.code);
const joined = (diagram) => computeNets(stateOf(diagram), reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).filter((p) => !/^LB?L|^NL|label/i.test(p)).sort().join(' ')).filter((x) => x.includes(' ')).sort();
const wireOf = (diagram, a) => diagram.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === a));

test('text, without a change of the connections: the wires of the part that moved are routed again and the others stay', () => {
  for (const wires of [true, false]) {
    const before = evlmView(crossed({ wires })).model, v = evlmView(crossed({ wires, ry: 100 }), { previous: { ...evlmView(crossed({ wires })) } });
    assert.equal(v.layout.refused, false, JSON.stringify(v.layout.diagnostics)); assert.deepEqual(broken(v.model.diagram), []);
    assert.deepEqual(joined(v.model.diagram), joined(before.diagram));
    assert.deepEqual(wireOf(v.model.diagram, 'J1'), wireOf(before.diagram, 'J1'), 'the shaft is not touched');
    assert.equal(v.model.diagram.components.find((c) => c.id === 'R').position.y, 100);
    if (wires) assert.deepEqual(v.model.diagram.components.filter((c) => reg.getType(c.type).netLabel || c.type === 'ground').map((c) => c.id), ['G1', 'G2'], 'the drawing of the text is kept, not made again');
    assert.notDeepEqual(wireOf(v.model.diagram, 'R').map((w) => w.id), wireOf(before.diagram, 'R').map((w) => w.id));
  }
});

test('text: a part that goes to the other side of a shaft gets a path around it, never across', () => {
  const v = evlmView(crossed({ ry: 400 }), { previous: evlmView(crossed()) });
  assert.equal(v.layout.refused, false, JSON.stringify(v.layout.diagnostics));
  assert.deepEqual(broken(v.model.diagram), []);
  assert.equal(v.layout.rerouted, true);
});

test('text with its own wires: what was drawn again is written in their lines, so the file opens with the same drawing', () => {
  const doc = createEvlmDocument(crossed()); doc.setText(crossed({ ry: 400 }));
  const shown = stateOf(doc.view.model.diagram), wires = (s) => s.wires.map((w) => JSON.stringify([w.from, w.to, w.vertices])).sort();
  assert.equal(writeDrawnWires(doc), true);
  assert.deepEqual(wires(stateOf(doc.view.model.diagram)), wires(shown)); assert.deepEqual(wires(stateOf(evlmView(doc.text).model.diagram)), wires(shown));
  assert.match(doc.text, /W1 = wire\(J1\.p, J2\.p\)\n/, 'the lines of the other wires are the ones of the author');
  assert.equal(writeDrawnWires(doc), false);
  assert.equal(writeDrawnWires(createEvlmDocument(crossed())), false);
});

test('text: no valid path is a refusal, with the reason, and the last valid drawing is untouched', () => {
  const doc = createEvlmDocument(crossed()), view = doc.view, was = JSON.stringify(view.model);
  const v = doc.setText(crossed({ jy: 260 }), { accept: (x) => !x.layout.refused });   // the shaft would not be straight
  assert.equal(v.layout.refused, true); assert.equal(v.model.diagram, null); assert.equal(v.canSimulate, true);
  assert.deepEqual(v.layout.diagnostics.map((d) => [d.code, d.severity, d.params.components]), [['shaft-impossible', 'error', 'J1, J2']]);
  assert.equal(doc.view, view); assert.equal(JSON.stringify(view.model), was); assert.equal(doc.canUndo, false);
});

test('text: a part put over the pins of another one would change the circuit, so it is refused', () => {
  const v = evlmView(crossed({ wires: false }).replace('R = place(x=400, y=0)', 'R = place(x=260, y=0)'), { previous: evlmView(crossed({ wires: false })) });   // R.p over V.n
  assert.equal(v.layout.refused, true); assert.equal(v.model.diagram, null); assert.deepEqual(v.layout.diagnostics.map((d) => d.code), ['contact']);
});

test('an edit made on the Canvas keeps its own wires in the text: they are not routed again under the hand of the user', () => {
  const doc = createEvlmDocument(crossed()), edited = structuredClone(doc.view.model);
  for (const [id, y] of [['R', 100], ['G2', 160]]) edited.diagram.components.find((c) => c.id === id).position.y = y;
  edited.diagram.wires.find((w) => w.id === 'W2').vertices = [{ x: 200, y: -60 }, { x: 380, y: -60 }, { x: 380, y: 120 }];
  edited.diagram.wires.find((w) => w.id === 'W4').vertices = [{ x: 520, y: 120 }];
  applyDiagram(doc, edited, doc.view.viewRevision);
  assert.deepEqual(doc.view.model.diagram.wires.find((w) => w.id === 'W2').vertices, edited.diagram.wires.find((w) => w.id === 'W2').vertices);
  assert.equal(doc.view.layout.refused, false);
});

test('an older drawing that already breaks a rule opens as it is, is reported, and only a new violation is refused', () => {
  // the two RMS examples as they were first published: the inertia above the shaft of the machine, and the wire bent to reach it
  for (const [name, code] of [['maquina-rede-falta-rms.evlm', 'shaft-bent'], ['motor-afundamento-rms.evlm', 'shaft-bent']]) {
    const now = exampleText(name), text = now.replace(/^( *JG = place\(x=(\d+), y=)130\)/m, '$160)').replace(/wire\(M\.shaft, JG\.p\)/, `wire(M.shaft, JG.p, via=[${/JG = place\(x=(\d+)/.exec(now)[1]} 150])`), v = evlmView(text);
    assert.equal(v.layout.refused, false, name); assert.ok(v.model.diagram.wires.length > 0);
    const notice = v.layout.diagnostics.find((d) => d.code === 'irregular-drawing');
    assert.equal(notice?.severity, 'warning', name); assert.match(notice.params.components, /JG/);
    assert.deepEqual(modelIrregularities(v.model).map((d) => [d.code, d.where]), [['irregular-drawing', 'model']]);
    const subs = createFastSimRegistry(v.model.submodels ?? {}), list = drawingViolations(fromJSON(v.model.diagram, subs).state, subs);
    assert.deepEqual([...new Set(list.map((x) => x.code))], [code], name);
    // the same bent shaft moved as it is stays accepted
    const moved = text.replace(/^( *JG = place\(x=)(-?\d+)/m, (m, a, x) => a + (Number(x) + 20)); assert.notEqual(moved, text);
    const w = evlmView(moved, { previous: v });
    assert.equal(w.layout.refused, false, JSON.stringify(w.layout.diagnostics)); assert.ok(w.layout.diagnostics.some((d) => d.code === 'irregular-drawing'));
  }
});


test('power and thermal wires: labels are tried before a refusal', () => {
  const type = 'thermal_resistor', ports = reg.getType(type).ports.map((p) => p.id);
  // the power net is a closed wall made by hand around H1 (its wires are kept); H2 is outside
  const c = (id, t, x, y, params = {}) => ({ id, type: t, domainId: 'fastsim', position: { x, y }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(reg.getType(t).params).map(([k, p]) => [k, p.default])), ...params } });
  const at = (x) => ({ format: 'eevl-editor-document', version: 5, domain: 'fastsim', meta: {}, counters: { component: {}, wire: 9, junction: 9 },
    components: [c('R1', 'resistor', 0, 0), c('H1', type, 300, 100), c('H2', type, x, 100)], junctions: [],
    wires: [{ id: 'W1', from: { componentId: 'R1', portId: 'p' }, to: { componentId: 'R1', portId: 'n' }, vertices: [{ x: -20, y: 20 }, { x: -20, y: -100 }, { x: 600, y: -100 }, { x: 600, y: 300 }, { x: 80, y: 300 }, { x: 80, y: 20 }] },
      { id: 'W2', from: { componentId: 'H1', portId: ports[1] }, to: { componentId: 'H2', portId: ports[0] }, vertices: [] }] });
  const before = at(450), after = at(800);
  assert.deepEqual(broken(before), []); assert.deepEqual(broken(after), ['forbidden-crossing']);
  const r = settleDiagram({ registry: reg, before, after });
  assert.equal(r.status, 'rerouted', JSON.stringify(r.diagnostics)); assert.deepEqual(broken(r.document), []);
  assert.ok(r.document.components.some((x) => reg.getType(x.type).netLabel), 'drawn with labels');
  assert.deepEqual(r.document.wires.find((w) => w.id === 'W1').vertices, before.wires[0].vertices, 'the other wire is the one drawn by hand');
  const net = computeNets(stateOf(r.document), reg).find((n) => n.ports.some((p) => p.componentId === 'H1' && p.portId === ports[1]));
  assert.ok(net.ports.some((p) => p.componentId === 'H2' && p.portId === ports[0]), 'the same connection');
});

/** The Canvas as the application has it: a stack, a mark at the start of the gesture and the answer of settleDiagram at its end. */
function canvas(text) {
  const doc = createDocument({ domain: 'fastsim', registry: reg }), stack = createCommandStack(doc);
  stack.applyState(stateOf(evlmView(text).model.diagram)); stack.clearHistory();
  const edit = (fn, reshaped = false) => {
    const mark = stack.mark(); fn(stack);
    const r = settleDiagram({ registry: reg, before: mark.state, after: doc.state, reshaped });
    if (r.status !== 'kept') stack.settle(mark, r.status === 'rerouted' ? stateOf(r.document) : mark.state);
    return r;
  };
  return { doc, stack, edit, broken: () => drawingViolations(doc.state, reg).map((v) => v.code) };
}
test('Canvas: a part dragged across a shaft has its wire routed again, in one step of undo', () => {
  const { doc, stack, edit, broken: now } = canvas(crossed()), start = doc.state;
  const r = edit((s) => { for (let i = 0; i < 40; i++) s.moveComponents(['R', 'G2'], 0, 10); });
  assert.equal(r.status, 'rerouted', JSON.stringify(r.diagnostics)); assert.deepEqual(now(), []);
  assert.equal(doc.getComponent('R').position.y, 400); assert.equal(stack.undoDepth, 1);
  const end = doc.state; stack.undo(); assert.equal(doc.state, start); stack.redo(); assert.equal(doc.state, end);
});
test('Canvas: an edit with no valid drawing is taken back whole, and leaves no step of undo or redo', () => {
  const { doc, stack, edit } = canvas(crossed()), start = doc.state;
  const r = edit((s) => { s.moveComponents(['J2'], 0, 30); s.moveComponents(['J2'], 0, 30); });
  assert.equal(r.status, 'refused'); assert.deepEqual(r.diagnostics.map((d) => [d.code, d.params.components]), [['shaft-impossible', 'J1, J2']]);
  assert.equal(doc.state, start); assert.deepEqual([stack.canUndo, stack.canRedo], [false, false]);
  // both parts of the shaft together, or along it: accepted
  assert.equal(edit((s) => s.moveComponents(['J1', 'J2'], 0, 50)).status, 'kept');
  assert.equal(edit((s) => s.moveComponents(['J2'], 40, 0)).status, 'kept');
  // arrow keys join the previous step: only the last move is taken back
  const at = doc.state; assert.equal(edit((s) => s.moveComponents(['J2'], 0, 10)).status, 'refused'); assert.equal(doc.state, at);
  const free = doc.state; edit((s) => s.moveComponents(['G1'], 10, 0)); stack.undo(); assert.deepEqual(doc.state, free);
});
test('Canvas: reshaping a shaft by its segment or by a junction is taken back; the shaft of a gearbox may turn', () => {
  const { doc, stack, edit, broken: now } = canvas(crossed()), start = doc.state, shaft = doc.state.wires.find((w) => w.from.componentId === 'J1').id;
  for (const dy of [30, -30]) {
    const r = edit((s) => s.moveWireSegment(shaft, 0, dy), true);
    assert.equal(r.status, 'refused'); assert.deepEqual(r.diagnostics.map((d) => [d.code, d.params.components]), [['shaft-impossible', 'J1, J2']]);
    assert.equal(doc.state, start); assert.deepEqual([stack.canUndo, stack.canRedo], [false, false]);
  }
  // the same shaft in two pieces that meet at a junction: across the line is refused, along it is not
  stack.applyState({ ...start, junctions: [{ id: 'J90', position: { x: 300, y: 220 } }], wires: [...start.wires.filter((w) => w.id !== shaft),
    { id: 'W90', from: { componentId: 'J1', portId: 'p' }, to: { junctionId: 'J90' }, vertices: [] }, { id: 'W91', from: { junctionId: 'J90' }, to: { componentId: 'J2', portId: 'p' }, vertices: [] }] });
  stack.clearHistory(); const split = doc.state;
  assert.equal(edit((s) => { s.moveJunction('J90', 0, 10); s.moveJunction('J90', 0, 20); }, true).status, 'refused'); assert.equal(doc.state, split); assert.equal(stack.canUndo, false);
  assert.equal(edit((s) => s.moveJunction('J90', 40, 0), true).status, 'kept'); assert.equal(stack.undoDepth, 1); assert.deepEqual(now(), []);
  const g = canvas(shaftAndWire({ gear: true })), own = g.doc.state.wires.find((w) => w.from.componentId === 'J1').id;
  assert.equal(g.edit((s) => s.moveWireSegment(own, 0, 40), true).status, 'kept'); assert.ok(g.doc.state.wires.find((w) => w.id === own).vertices.length > 0); assert.deepEqual(g.broken(), []);
});
test('Canvas: a wire drawn by hand over a shaft goes around it, and is refused when it cannot', () => {
  const { doc, edit, broken: now } = canvas(crossed());
  edit((s) => s.moveComponents(['G1'], 0, 400));
  const r = edit((s) => s.addWire({ from: { componentId: 'V', portId: 'n' }, to: { componentId: 'G1', portId: 'p' }, vertices: [{ x: doc.ports('G1')[0].x ?? 320, y: 20 }] }), true);
  assert.equal(r.status, 'rerouted', JSON.stringify(r.diagnostics)); assert.deepEqual(now(), []);
  assert.ok(doc.nets().some((n) => ['V.n', 'G1.p'].every((x) => n.ports.some((p) => `${p.componentId}.${p.portId}` === x))));
});

test('the examples have no drawing against the rules of the domains', () => {
  for (const name of readdirSync(EXAMPLES_DIR).filter((n) => /\.(evlm|json)$/.test(n))) {
    const v = evlmView(exampleText(name));
    assert.ok(v.model, name); assert.deepEqual(modelIrregularities(v.model), [], name);
  }
});
