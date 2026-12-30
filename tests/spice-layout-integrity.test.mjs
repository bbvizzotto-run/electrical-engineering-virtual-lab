// Integrity of the Spice importer when it repairs a drawing: what the user recorded stays, and the circuit of the drawing is the one of the text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry, computeNets, endpointPosition } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText, PLACEMENT_VARIANTS, symbolBodyBox } from '../assets/js/editor/domains/analog-sync.js';
import { reorientRepair, clearPinsFromWires } from '../assets/js/editor/wire-clearance.js';
import { splitSharedRuns, branchReport } from '../assets/js/editor/wire-junctions.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';

const reg = createRegistry([analogDomain]), bodyOf = (c) => symbolBodyBox(reg, c);
const partition = (state, only = () => true) => computeNets(state, reg).map((n) => n.ports.filter((p) => only(p.componentId)).map((p) => `${p.componentId}.${p.portId}`).sort().join(' ')).filter(Boolean).sort();
const place = (c) => [c.position, c.rotation, !!c.mirror];
const strip = (text) => text.split('\n').filter((l) => !/^\* @(pos|ground|label|junction|wire) /.test(l)).join('\n');

test('@pos of some parts and new parts, no @wire: the recorded ones keep place and orientation through every repair', () => {
  for (const id of ['lab-fet-mosfet', 'lab-bjt-pnp', 'logic-sr-latch', 'logic-flipflop-block']) {
    const text = strip(EXAMPLES.find((e) => e.id === id).text), full = parseNetlistText(text).state;
    const real = full.components.filter((c) => !['netlabel', 'ground'].includes(c.type)), recorded = real.filter((_, i) => i % 2 === 0);
    // the recorded drawing is moved and turned, so that the repairs have something to do
    const lines = recorded.map((c, i) => `* @pos ${c.id} ${c.position.x + 20 * (i % 3)} ${c.position.y} r${(c.rotation + 180 * (i % 2)) % 360}${c.mirror ? ' m' : ''}`);
    const partial = `${text.trimEnd().replace(/\n\.end\s*$/i, '')}\n${lines.join('\n')}\n.end`;
    const seed = parseNetlistText(partial, { placement: PLACEMENT_VARIANTS[0] }).state;   // one plain layout, before any repair
    const r = parseNetlistText(partial);
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    for (const c of recorded) assert.deepEqual(place(r.state.components.find((k) => k.id === c.id)), place(seed.components.find((k) => k.id === c.id)), `${id}: ${c.id}`);
    const ids = new Set(real.map((c) => c.id));
    assert.deepEqual(r.state.components.filter((c) => ids.has(c.id)).map((c) => c.id).sort(), [...ids].sort());
  }
});

test('reorientRepair does not touch the components that are fixed', () => {
  const state = parseNetlistText(strip(EXAMPLES.find((e) => e.id === 'lab-fet-mosfet').text), { placement: PLACEMENT_VARIANTS[2] }).state;
  const fixed = new Set(state.components.map((c) => c.id));
  assert.deepEqual(reorientRepair(state, reg, { bodyOf, fixedComponents: fixed }).state.components, state.components);
});

/** Three resistors on the node of R0.b, wired one by one from the same pin, so that the wires run together. */
function threeBranches() {
  const c = (id, x, y, type = 'resistor', params = {}) => ({ id, type, domainId: reg.getType(type).domainId, position: { x, y }, rotation: 0, mirror: false, params });
  const components = [c('R0', 0, 0), c('R1', 300, -80), c('R2', 300, 0), c('R3', 300, 80), c('LBL1', 300, 160, 'netlabel', { name: 'mid' })];
  const st = { components, junctions: [], wires: [] }, o = endpointPosition(st, reg, { componentId: 'R0', portId: 'b' });
  const wire = (id, to, portId, x) => { const e = endpointPosition(st, reg, { componentId: to, portId }); return { id, from: { componentId: 'R0', portId: 'b' }, to: { componentId: to, portId }, vertices: e.y === o.y ? [] : [{ x: o.x + x, y: o.y }, { x: o.x + x, y: e.y }] }; };
  st.wires.push(wire('W1', 'R1', 'a', 100), wire('W2', 'R2', 'a', 0), wire('W3', 'R3', 'a', 140), wire('W4', 'LBL1', 'p', 180));
  return st;
}
test('splitting the shared stretch of three branches and a label keeps the nets and leaves no wires running together', () => {
  const st = threeBranches(), before = partition(st);
  assert.ok(branchReport(st, reg).overlaps.length >= 3);
  const cleared = clearPinsFromWires(st, reg, { bodyOf, extended: true }).state;
  assert.deepEqual(partition(cleared), before);
  const { state, split } = splitSharedRuns(cleared, reg);
  assert.ok(split >= 1);
  assert.deepEqual(partition(state), before);
  assert.deepEqual(branchReport(state, reg).overlaps, []);
  // wires that existed before (`only` leaves them out) are not touched
  const kept = splitSharedRuns(cleared, reg, { only: new Set() }).state;
  assert.deepEqual(kept.wires, cleared.wires); assert.deepEqual(kept.junctions, cleared.junctions);
});

test('Spice examples: the nets between the parts are the same with every repair, and stored wires stay as written', () => {
  for (const ex of EXAMPLES) {
    const seed = parseNetlistText(ex.text, { placement: PLACEMENT_VARIANTS[0] }).state, done = parseNetlistText(ex.text).state;
    const real = new Set(seed.components.filter((c) => !['netlabel', 'ground'].includes(c.type)).map((c) => c.id));
    assert.deepEqual(partition(done, (id) => real.has(id)), partition(seed, (id) => real.has(id)), ex.id);
    if (!/^\* @wire /m.test(ex.text)) continue;
    for (const line of ex.text.split('\n').filter((l) => /^\* @wire /.test(l))) {
      const [, , id, , , ...xy] = line.trim().split(/\s+/), w = done.wires.find((k) => k.id === id);
      assert.ok(w, `${ex.id} ${id}`);
      assert.deepEqual(w.vertices.flatMap((p) => [p.x, p.y]), xy.map(Number).slice(2, -2), `${ex.id} ${id}`);
    }
  }
});
