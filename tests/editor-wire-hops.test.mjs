// Every contact between wires of different nets that is not a connection reads as a pass-over: a hop is drawn (crossings, pins of the same
// component resting on another wire, corners and ends landing on one). Runs over every Spice example with the real nets; FastSim rebuilds are shared in editor-wire-quality.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRegistry, deepFreeze } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText, symbolBodyBox } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { analyzeWires } from '../assets/js/editor/wire-quality.js';
import { bareContacts } from './helpers/editor-wire-hops.mjs';

const reg = createRegistry([analogDomain]);
const states = new Map();
function stateOf(ex) {
  if (!states.has(ex.id)) states.set(ex.id, deepFreeze(parseNetlistText(ex.text, { keepNodeNames: true }).state));
  return states.get(ex.id);
}

test('Spice examples: every contact of wires of different nets is drawn with a hop', () => {
  for (const ex of EXAMPLES) assert.deepEqual(bareContacts(stateOf(ex), reg), [], ex.id);
});

test('logic-d-flipflop: no pin rests on the wire of another net any more (so no wire needs a hop over a pin)', () => {
  const state = stateOf(EXAMPLES.find((e) => e.id === 'logic-d-flipflop'));
  assert.deepEqual(analyzeWires(state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) }).pinsOnWire, []);
  assert.deepEqual(bareContacts(state, reg), []);
});

test('Spice clearance rule: a wire keeps a grid step from the pins it does not end at (15 pins sat on a wire before the clearance pass)', () => {
  let total = 0;
  for (const ex of EXAMPLES) total += analyzeWires(stateOf(ex), reg, { bodyOf: (c) => symbolBodyBox(reg, c) }).pinsOnWire.length;
  assert.equal(total, 0, `${total} pins on a wire`);
});
