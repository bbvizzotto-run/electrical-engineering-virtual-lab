// Branch points of the wires (assets/js/editor/wire-junctions.js): a wire that leaves a pin together with another and parts from it later
// gets its dot where they part; no wire end or dot sits on the middle of a wire it is not joined to. Runs over every Spice example and stored FastSim diagram; rebuilt FastSim examples are checked in editor-wire-quality.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRegistry, fromJSON, computeNets, endpointPosition, deepFreeze } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { branchReport, splitSharedRuns } from '../assets/js/editor/wire-junctions.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';

const spiceReg = createRegistry([analogDomain]);
const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
const bends = (state, reg) => state.wires.reduce((n, w) => n + Math.max(0, [endpointPosition(state, reg, w.from), ...w.vertices, endpointPosition(state, reg, w.to)].length - 2), 0);
const states = new Map();
function stateOf(ex) {
  if (!states.has(ex.id)) states.set(ex.id, deepFreeze(parseNetlistText(ex.text).state));
  return states.get(ex.id);
}

// Wire ends that still land on the middle of another net's wire (a pin or corner on a line that is not joined to it), per example: a ceiling
// that only goes down. They come from components placed on a line of another net, which the router can only go around when there is room.
const TOUCH_CEILING = { 'lab-bjt-pnp': 1, 'lab-fet-mosfet': 1, 'logic-d-flipflop': 4 };
// Wires of one pin that still run together (collinear) because the point where they part is on a third wire: lab-bjt-emitter (collector wire
// crossing the base wire at the pin's lead).
const OVERLAP_CEILING = { 'lab-bjt-emitter': 1 };

test('two wires that leave a pin together get a junction where they part, and keep the connectivity', () => {
  // use the latch example, whose stored layout had exactly this case, through the splitter
  const latch = parseNetlistText(EXAMPLES.find((e) => e.id === 'logic-sr-latch').text);
  const before = branchReport(latch.state, spiceReg);
  assert.deepEqual(before.overlaps, []); assert.deepEqual(before.strayDots, []);
  const raw = JSON.parse(JSON.stringify(latch.state));
  // undo the fix by merging: the original text had W7 E2.out->LBL1 along 440..520 and W9 E2.out -> ... along 440..460
  const w7 = raw.wires.find((w) => w.id === 'W7'), w13 = raw.wires.find((w) => w.id === 'W13'), w9 = raw.wires.find((w) => w.id === 'W9');
  assert.ok(w7 && w13 && w9);
  raw.wires = raw.wires.filter((w) => w.id !== 'W13').map((w) => (w.id === 'W7' ? { ...w, from: { componentId: 'E2', portId: 'out' }, vertices: [] } : w.id === 'W9' ? { ...w, from: { componentId: 'E2', portId: 'out' }, vertices: [{ x: 460, y: -100 }, { x: 460, y: -30 }, ...w9.vertices.slice(2)] } : w));
  raw.junctions = raw.junctions.filter((j) => j.id !== 'J1');
  const overlapped = branchReport(raw, spiceReg);
  assert.equal(overlapped.overlaps.length, 1, 'the two wires of E2.out overlap before the split');
  assert.equal(overlapped.strayDots.length, 1);
  const { state, split } = splitSharedRuns(raw, spiceReg);
  assert.equal(split, 1);
  const j = state.junctions.find((x) => !raw.junctions.some((y) => y.id === x.id));
  assert.deepEqual(j.position, { x: 460, y: -100 }, 'the junction sits where the wires part, not on the pin');
  assert.deepEqual(branchReport(state, spiceReg).overlaps, []);
  const nets = (s) => computeNets(s, spiceReg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).sort().join()).sort();
  assert.deepEqual(nets(state), nets(raw), 'same nets');
});

test('Spice examples: no wires running together from one pin, no dot off its branch, touches under the ceiling', () => {
  for (const ex of EXAMPLES) {
    const state = stateOf(ex);
    const b = branchReport(state, spiceReg);
    assert.ok(b.overlaps.length <= (OVERLAP_CEILING[ex.id] ?? 0), `${ex.id}: wires running together ${JSON.stringify(b.overlaps)}`);
    assert.ok(b.strayDots.length <= (OVERLAP_CEILING[ex.id] ?? 0), `${ex.id}: dots at ${JSON.stringify(b.strayDots)}`);
    assert.ok(b.touches.length <= (TOUCH_CEILING[ex.id] ?? 0), `${ex.id}: wire ends on the middle of a wire ${JSON.stringify(b.touches)}`);
  }
});

test('stored FastSim diagrams keep dots on real branch points', () => {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const raw = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), subs = raw.submodels ?? {}, reg = createFastSimRegistry(subs);
    if (!raw.diagram) continue;
    const b = branchReport(fromJSON(raw.diagram, reg).state, reg);
    assert.deepEqual(b.overlaps, [], f); assert.deepEqual(b.strayDots, [], f); assert.deepEqual(b.touches, [], f);
  }
});

test('Spice auto-layout bends: regression ceiling (was 249; the clearance pass adds a few bends to take wires off pins)', () => {
  let spice = 0;
  for (const ex of EXAMPLES) spice += bends(stateOf(ex), spiceReg);
  console.log('  [bends]', JSON.stringify({ spice }));
  assert.ok(spice <= 125, `spice ${spice}`);
});
