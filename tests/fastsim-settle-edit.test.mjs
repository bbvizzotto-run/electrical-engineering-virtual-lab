// Edits made by hand on the Canvas that were not covered by the domain rules (docs/VISUAL-EDITOR.md, "Regras por domínio nas edições"): insert, paste,
// duplicate, 45° tilt and the chamfer of SEP wires try to route the wires again before they are refused; a refusal, or a failure of the check itself,
// takes the whole edit back (document, history and nets), and never accepts it by omission. The view does the same with `stack.mark` / `stack.settle`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocument, fromJSON, computeNets, EditorError } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { drawingViolations, LayoutError } from '../assets/js/editor/auto-layout.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { createSettleEdit } from '../assets/js/fastsim/settle-edit.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { shaftAndWire as crossed } from './helpers/enclosed-shaft.mjs';

const reg = createFastSimRegistry({});
const stateOf = (diagram) => fromJSON(diagram, reg).state;
const at = (componentId, portId) => ({ componentId, portId });
const tr = (key, params = {}) => `${key}${Object.keys(params).length ? ' ' + JSON.stringify(params) : ''}`;
const partition = (state) => computeNets(state, reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).sort().join(' ')).filter((x) => x.includes(' ')).sort();

/** The Canvas as editor-view.js has it: a mark at the start of the gesture, settleEdit at its end, stack.settle with what it answers. */
function canvas(state, { settle, toState = stateOf, limit } = {}) {
  const doc = createDocument({ domain: 'fastsim', registry: reg }), stack = createCommandStack(doc, limit ? { limit } : undefined), logged = [], heard = [];
  stack.applyState(state); stack.clearHistory(); stack.subscribe((e) => heard.push(e.type));
  const settleEdit = createSettleEdit({ registry: reg, tr, log: (text) => logged.push(text), toState, ...(settle ? { settle } : {}) });
  const edit = (fn, kind = 'move') => {   // `gesture` and `settle` of editor-view.js
    const mark = stack.mark({ hold: true });
    try { fn(stack); } catch (e) { if (!(e instanceof EditorError)) { stack.settle(mark, mark.state); throw e; } }   // `attempt` absorbs the refusals of the document
    if (doc.state === mark.state) { stack.settle(mark, mark.state); return null; }
    let r; try { r = settleEdit({ before: mark.state, after: doc.state, kind }); } catch (e) { r = { state: null, refused: true }; }
    if (r) stack.settle(mark, r.state ?? mark.state); else stack.release(mark);
    return r;
  };
  return { doc, stack, edit, logged, heard, broken: () => drawingViolations(doc.state, reg).map((v) => v.code) };
}
const shaft = (opts) => canvas(stateOf(evlmView(crossed(opts)).model.diagram));
/** What paste and duplicate do (editor-view.js, doPaste): copies of the components and of the wires between them, shifted by `d`, in one transaction. */
const paste = (state, ids, wires, d) => (s) => s.transaction('colar', (t) => {
  const map = new Map();
  for (const id of ids) { const c = state.components.find((x) => x.id === id); map.set(id, t.addComponent({ type: c.type, position: { x: c.position.x + d.x, y: c.position.y + d.y }, rotation: c.rotation, mirror: c.mirror, params: structuredClone(c.params) })); }
  for (const wid of wires) { const w = state.wires.find((x) => x.id === wid), ep = (e) => at(map.get(e.componentId), e.portId); t.addWire({ from: ep(w.from), to: ep(w.to), vertices: w.vertices.map((v) => ({ x: v.x + d.x, y: v.y + d.y })) }); }
  t.joinPortsToWires([...map.values()]);
  return [...map.values()];
});
const insert = (type, position, rotation = 0) => (s) => s.transaction('inserir', (t) => { const id = t.addComponent({ type, position, rotation }); t.joinPortsToWires([id]); return id; });
const noTrace = (c, start) => { assert.equal(c.doc.state, start, 'the drawing is the one before the edit'); assert.deepEqual([c.stack.canUndo, c.stack.canRedo], [false, false]); };

const quiet = console.error; test.before(() => { console.error = () => {}; }); test.after(() => { console.error = quiet; });
test('insert: in a free place it stays; with a pin on a shaft (another domain) it is taken back whole, with the reason', () => {
  const c = shaft(), start = c.doc.state;
  assert.equal(c.edit(insert('resistor', { x: 300, y: 100 })), null);
  assert.equal(c.doc.state.components.length, start.components.length + 1); assert.equal(c.stack.undoDepth, 1); assert.deepEqual(c.broken(), []);
  const kept = c.doc.state, r = c.edit(insert('resistor', { x: 300, y: 200 }));   // its pin lands on the wire of the shaft
  assert.equal(r.refused, true); assert.equal(r.state, null); assert.match(r.message, /^layout\.settleFailed/);
  assert.equal(c.doc.state, kept); assert.equal(c.stack.undoDepth, 1);
  c.stack.undo(); assert.equal(c.doc.state, start);
});

test('paste and duplicate: wires that would cross a shaft are routed again, in one step of undo; with no valid drawing the paste is taken back', () => {
  const c = shaft(), start = c.doc.state;
  const r = c.edit(paste(start, ['V', 'R'], ['W2'], { x: 0, y: 260 }));   // the copy of the supply goes to the other side of the shaft
  assert.equal(r.refused, undefined); assert.equal(r.message, 'layout.rerouted'); assert.deepEqual(c.broken(), []); assert.equal(c.stack.undoDepth, 1);
  assert.equal(c.doc.state.components.length, start.components.length + 2);
  const done = c.doc.state; c.stack.undo(); assert.equal(c.doc.state, start); c.stack.redo(); assert.equal(c.doc.state, done);
  // the copy of a shaft over the wires of the circuit: no valid path, nothing of it stays
  const d = shaft(), first = d.doc.state;
  const refused = d.edit(paste(first, ['J1', 'J2'], ['W1'], { x: 0, y: -200 }));
  assert.equal(refused.refused, true); assert.match(refused.message, /^layout\.editRefused/); assert.match(d.logged[0], /^layout\.editRefused/);
  noTrace(d, first); assert.deepEqual(partition(d.doc.state), partition(first));
  // duplicate is the same paste, one grid step away: allowed where it breaks nothing
  assert.equal(d.edit(paste(first, ['V', 'R'], ['W2'], { x: 20, y: 20 })), null); assert.deepEqual(d.broken(), []);
});

test('45° tilt: kept where it breaks nothing, taken back where the tilted body leaves no valid path', () => {
  const ok = shaft({ ry: 100 }); assert.equal(ok.edit((s) => s.rotate45(['R'])), null); assert.equal(ok.stack.undoDepth, 1);
  const c = shaft({ ry: 180 }), start = c.doc.state, r = c.edit((s) => s.rotate45(['R']));
  assert.equal(r.refused, true); assert.match(r.message, /^layout\.editRefused/); noTrace(c, start);
  assert.equal(c.doc.getComponent('R').tilt === true, false, 'the tilt is gone, with the selection of the view untouched');
});

test('chamfer of a SEP wire: taken back when its diagonal would cross a shaft, and kept where there is room', () => {
  const build = (x) => {
    const doc = createDocument({ registry: reg, domain: 'fastsim' }), st = createCommandStack(doc);
    const bar = (px, py) => st.addComponent({ type: 'busbar', position: { x: px, y: py }, params: { length: 80 } }), A = bar(100, 100), B = bar(400, 300);
    st.addComponent({ type: 'sep_region', position: { x: 40, y: 40 }, params: { members: JSON.stringify([A, B]) } });
    const w = st.addWire({ from: at(A, 'U1t'), to: at(B, 'U1b') });
    for (const [px, py] of [[x, 130], [x, 330]]) st.addComponent({ type: 'inertia', position: { x: px, y: py }, rotation: 90 });
    const [j1, j2] = doc.state.components.filter((q) => q.type === 'inertia').map((q) => q.id);
    st.addWire({ from: at(j1, 'p'), to: at(j2, 'p') });
    return { state: doc.state, w };
  };
  const { state, w } = build(420);
  assert.deepEqual(drawingViolations(state, reg), []);
  const c = canvas(state), r = c.edit((s) => s.toggleWire45([w]), 'wire');
  assert.equal(r.refused, true); assert.match(r.message, /^layout\.editRefused/); noTrace(c, state);
  const far = build(700), f = canvas(far.state);
  assert.equal(f.edit((s) => s.toggleWire45([far.w]), 'wire'), null); assert.equal(f.stack.undoDepth, 1);
});

test('an unexpected failure of the check takes the edit back, with a translated message and the detail in the log; a failure of layout has its own message', () => {
  const boom = () => { throw new TypeError('injected failure'); };
  const c = canvas(stateOf(evlmView(crossed()).model.diagram), { settle: boom }), start = c.doc.state;
  const errors = console.error; console.error = () => {};
  try {
    const r = c.edit(insert('resistor', { x: 300, y: 100 }));
    assert.equal(r.refused, true); assert.equal(r.state, null); assert.match(r.message, /^layout\.settleError \{"message":"injected failure"\}/);
    assert.match(c.logged[0], /injected failure/); assert.match(c.logged[0], /TypeError/, 'the technical detail (stack) is logged');
    noTrace(c, start);
    const l = canvas(stateOf(evlmView(crossed()).model.diagram), { settle: () => { throw new LayoutError('domain-geometry', 'no path'); } });
    assert.match(l.edit((s) => s.rotate45(['R'])).message, /^layout\.settleFailed/);
  } finally { console.error = errors; }
});

test('the messages of the edit exist in pt-BR, en and es', async () => {
  const { readFileSync } = await import('node:fs');
  const all = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const key of ['layout.settleFailed', 'layout.settleError']) assert.match(all[lang][key] ?? '', /\{message\}/, `${lang} ${key}`);
});

test('a refused edit leaves the whole history as it was: the redo that was there, the oldest entry of a full stack, and the entry it could have joined', () => {
  const state = stateOf(evlmView(crossed()).model.diagram);
  const c = canvas(state, { limit: 3 });
  for (const x of [100, 140, 180]) c.edit(insert('resistor', { x, y: 100 }));   // the stack is full
  c.stack.undo(); assert.deepEqual([c.stack.undoDepth, c.stack.redoDepth], [2, 1]);
  const first = c.stack.undoLabel, here = c.doc.state;
  const r = c.edit(insert('resistor', { x: 300, y: 200 }));   // refused: a pin on the shaft
  assert.equal(r.refused, true); assert.equal(c.doc.state, here);
  assert.deepEqual([c.stack.undoDepth, c.stack.redoDepth], [2, 1], 'undo and redo are the ones before the edit'); assert.equal(c.stack.undoLabel, first);
  c.stack.redo(); assert.equal(c.stack.redoDepth, 0);
  // a full stack: the refused edit does not push the oldest entry out
  const full = canvas(state, { limit: 2 }); for (const x of [100, 140]) full.edit(insert('resistor', { x, y: 100 }));
  const fullState = full.doc.state; full.edit(insert('resistor', { x: 300, y: 200 })); assert.equal(full.stack.undoDepth, 2);
  full.stack.undo(); full.stack.undo(); assert.equal(full.stack.canUndo, false); assert.notEqual(full.doc.state, fullState);
  // arrow keys: a move that joins the previous step and is refused is taken back alone, and the step is as it was
  const j = canvas(state); j.edit((s) => s.moveComponents(['R'], 0, 10));
  const moved = j.doc.state, depth = j.stack.undoDepth, top = j.stack.undoLabel;
  assert.equal(j.edit((s) => s.moveComponents(['J2'], 0, 30)).refused, true);
  assert.equal(j.doc.state, moved); assert.equal(j.stack.undoDepth, depth); assert.equal(j.stack.undoLabel, top);
  j.stack.undo(); assert.equal(j.doc.getComponent('R').position.y, 0, 'undo takes back the step that was there');
});

test('a refused edit is not heard by the listeners; an accepted one is, and so is one that stays as it is', () => {
  const state = stateOf(evlmView(crossed()).model.diagram), c = canvas(state);
  c.edit(insert('resistor', { x: 300, y: 200 }));   // refused
  assert.deepEqual(c.heard, [], 'nothing outside the document hears of it (dirty flag, revision, results)');
  c.edit(insert('resistor', { x: 300, y: 100 }));   // kept
  assert.ok(c.heard.length > 0 && c.heard.every((t) => t === 'do')); const kept = c.heard.length;
  const r = c.edit(paste(c.doc.state, ['V', 'R'], ['W2'], { x: 0, y: 260 }));   // routed again
  assert.equal(r.message, 'layout.rerouted'); assert.ok(c.heard.length > kept); assert.equal(c.heard.at(-1), 'do');
});

test('the check fails fail-closed in every step: the answer of settle, the conversion of the new drawing and a callback that throws', () => {
  const state = stateOf(evlmView(crossed()).model.diagram);
  const errors = console.error; console.error = () => {};
  try {
    for (const [name, opts] of [
      ['conversion', { toState: () => { throw new TypeError('bad document'); } }],
      ['invalid answer', { settle: () => ({ status: 'maybe' }) }],
      ['no answer', { settle: () => undefined }],
      ['rerouted without a state', { settle: () => ({ status: 'rerouted', document: {} }), toState: () => null }],
    ]) {
      const c = canvas(state, opts), start = c.doc.state, was = c.stack.undoDepth;
      const r = c.edit(paste(start, ['V', 'R'], ['W2'], { x: 0, y: 260 }));   // each injected step fails: the edit is taken back
      assert.equal(r.refused, true, name);
      assert.equal(c.doc.state, start, name); assert.equal(c.stack.undoDepth, was, name); assert.deepEqual(c.heard, [], name);
      assert.match(r.message, /^layout\.settle(Error|Failed)/, name); assert.ok(c.logged.length > 0, name);
    }
  } finally { console.error = errors; }
});

test('after a paste routed again the nets are the ones of the original plus the nets of the copies, and no shaft is crossed', () => {
  const state = stateOf(evlmView(crossed()).model.diagram), c = canvas(state), before = partition(state);
  const r = c.edit(paste(state, ['V', 'R'], ['W2'], { x: 0, y: 260 }));
  assert.equal(r.message, 'layout.rerouted'); assert.deepEqual(c.broken(), []);
  const after = partition(c.doc.state);
  for (const net of before) assert.ok(after.includes(net), `the net ${net} is kept`);
  assert.equal(after.length, before.length + 1, 'one new net: the copy of W2');
  const copies = c.doc.state.components.filter((x) => !state.components.some((o) => o.id === x.id)).map((x) => x.id);
  const [v2, r2] = ['vdc', 'resistor'].map((type) => c.doc.state.components.find((x) => copies.includes(x.id) && x.type === type).id);
  assert.ok(after.includes([`${v2}.p`, `${r2}.p`].sort().join(' ')), 'the new net joins exactly the pins of the copies');
});

test('an edit refused by the document inside its own transaction (after a first command) is not heard either, and a failure inside it takes it back whole', () => {
  const state = stateOf(evlmView(crossed()).model.diagram), c = canvas(state), start = c.doc.state;
  const refusing = (s) => s.transaction('inserir', (t) => { t.addComponent({ type: 'resistor', position: { x: 300, y: 100 } }); throw new EditorError('nesting', 'refused after a first command'); });
  assert.equal(c.edit(refusing), null);
  assert.equal(c.doc.state, start); assert.deepEqual(c.heard, [], 'neither the command nor the rollback was heard'); assert.deepEqual([c.stack.canUndo, c.stack.canRedo], [false, false]);
  assert.throws(() => c.edit((s) => { s.addComponent({ type: 'resistor', position: { x: 300, y: 100 } }); throw new TypeError('bug'); }), /bug/);
  assert.equal(c.doc.state, start); assert.deepEqual(c.heard, []); assert.equal(c.stack.undoDepth, 0);
  // the held edit is over: the next one is heard again
  c.edit(insert('resistor', { x: 300, y: 100 })); assert.ok(c.heard.length > 0);
});

test('45° on a mixed selection (a part and a SEP wire) is one transaction: one step of undo, validated as a whole, and a refusal takes both back', () => {
  const build = (x) => {
    const doc = createDocument({ registry: reg, domain: 'fastsim' }), st = createCommandStack(doc);
    const bar = (px, py) => st.addComponent({ type: 'busbar', position: { x: px, y: py }, params: { length: 80 } }), A = bar(100, 100), B = bar(400, 300);
    st.addComponent({ type: 'sep_region', position: { x: 40, y: 40 }, params: {members: JSON.stringify([A, B])} });
    const w = st.addWire({ from: at(A, 'U1t'), to: at(B, 'U1b') }), r = st.addComponent({ type: 'resistor', position: { x: 600, y: 500 } });
    for (const [px, py] of [[x, 130], [x, 330]]) st.addComponent({ type: 'inertia', position: { x: px, y: py }, rotation: 90 });
    const [j1, j2] = doc.state.components.filter((q) => q.type === 'inertia').map((q) => q.id);
    st.addWire({ from: at(j1, 'p'), to: at(j2, 'p') });
    return { state: doc.state, w, r };
  };
  const both = (r, w) => (s) => s.transaction('girar 45°', (t) => { t.rotate45([r]); t.toggleWire45([w]); });
  const ok = build(700), a = canvas(ok.state);
  assert.equal(a.edit(both(ok.r, ok.w), 'wire'), null); assert.equal(a.stack.undoDepth, 1, 'one step for both');
  assert.equal(a.doc.getComponent(ok.r).tilt, true); const done = a.doc.state; a.stack.undo(); assert.equal(a.doc.state, ok.state); a.stack.redo(); assert.equal(a.doc.state, done);
  const bad = build(420), b = canvas(bad.state), r = b.edit(both(bad.r, bad.w), 'wire');   // the diagonal of the wire has no valid path: the tilt of the part goes too
  assert.equal(r.refused, true); assert.equal(b.doc.state, bad.state); assert.equal(b.doc.getComponent(bad.r).tilt === true, false); assert.deepEqual([b.stack.canUndo, b.stack.canRedo], [false, false]);
});

test('a refused move that would join the previous step of the same selection leaves that step exactly as it was', () => {
  const c = shaft(), start = c.doc.state;
  assert.equal(c.edit((s) => s.moveComponents(['J2'], 20, 0)), null);   // along the shaft
  assert.equal(c.edit((s) => s.moveComponents(['J2'], 20, 0)), null); const moved = c.doc.state, depth = c.stack.undoDepth;
  assert.equal(c.edit((s) => s.moveComponents(['J2'], 0, 30)).refused, true);   // off the shaft
  assert.equal(c.doc.state, moved); assert.equal(c.stack.undoDepth, depth);
  c.stack.undo(); c.stack.redo(); assert.equal(c.doc.state, moved, 'the step still leads to the same drawing');
  while (c.stack.canUndo) c.stack.undo(); assert.equal(c.doc.state, start);
});
