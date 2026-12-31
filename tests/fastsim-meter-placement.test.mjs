// Placement of meters and sensors as it comes out of the auto-layout, MEASURED on the finished drawing (the pending item "generalized meters" of docs/CANVAS-LATE-PLACEMENT-PLAN.md).
// These are guards of what the drawing does today (no new placement code): a series meter is in line with its neighbours, a shunt meter hangs off its net with one short
// wire, no wire detours, nothing crosses a body. They fail if a change of the layout makes a meter worse, and they say nothing about what a better placement could be.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fromJSON, componentPorts, transformPoint} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {analyzeWires, wirePaths} from '../assets/js/editor/wire-quality.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {METERS, modelOf} from './helpers/meter-fixtures.mjs';

// meters in the line of a circuit / of a shaft / of a heat path, and the ones that only read a node
const SERIES = new Set(['ammeter', 'torque_meter', 'heat_meter', 'speed_meter']);
const SHUNT = new Set(['voltmeter', 'temp_sensor']);
const bodyOf = (c) => { const s = getSpec(c.type, c.params), b = boxOf(c, {W: s.W, H: s.bodyH ?? s.H}); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
const len = (pts) => pts.slice(1).reduce((t, q, i) => t + Math.abs(q.x - pts[i].x) + Math.abs(q.y - pts[i].y), 0);
const bends = (pts) => Math.max(0, pts.length - 2);
const orthogonal = (pts) => pts.slice(1).every((q, i) => q.x === pts[i].x || q.y === pts[i].y);

const measure = (name, hierarchy) => {
  const d = buildDiagram({model: modelOf(METERS[name]()), hierarchy}), registry = createFastSimRegistry({}), {state} = fromJSON(d.diagram, registry);
  const paths = wirePaths(state, registry);
  const pin = (c, id) => { const q = componentPorts(registry, c).find((p) => p.id === id); return q && transformPoint(q.offset, c.rotation ?? 0, !!c.mirror, c.position); };
  const meters = state.components.filter((c) => SERIES.has(c.type) || SHUNT.has(c.type));
  return {d, state, registry, paths, pin, meters, quality: analyzeWires(state, registry, {bodyOf})};
};

for (const hierarchy of [false, true]) for (const name of Object.keys(METERS)) test(`meters and sensors of "${name}" (${hierarchy ? 'hierarchical' : 'conventional'} request): in line, short and straight, nothing through a body`, () => {
  const {state, paths, pin, meters, quality} = measure(name, hierarchy);
  assert.ok(meters.length >= 2, 'the fixture has meters');
  assert.equal(quality.throughBody.length, 0, 'a wire through a body: ' + JSON.stringify(quality.throughBody));
  assert.equal(quality.pinsOnWire.length, 0, 'a pin on a foreign wire');
  assert.equal(quality.uTurns.length, 0);
  for (const m of meters) {
    const mine = paths.filter((w) => w.from.componentId === m.id || w.to.componentId === m.id);
    assert.ok(mine.length >= 1, `${m.id} is connected`);
    // no wire of a meter wanders: its length is the Manhattan distance of its two ends
    for (const w of mine) assert.ok(orthogonal(w.pts), `${m.id}: wire ${w.id} is not orthogonal`);
    for (const w of mine) assert.equal(len(w.pts), Math.abs(w.pts.at(-1).x - w.pts[0].x) + Math.abs(w.pts.at(-1).y - w.pts[0].y), `${m.id}: wire ${w.id} detours`);
    if (SERIES.has(m.type)) {
      const [a, b] = m.type === 'speed_meter' ? ['p', 'p2'] : ['p', 'n'];
      const pa = pin(m, a), pb = pin(m, b);
      assert.equal(pa.y, pb.y, `${m.id}: its two main pins are in line`);
      for (const w of mine.filter((q) => [q.from, q.to].some((e) => e.componentId === m.id && [a, b].includes(e.portId)))) assert.equal(bends(w.pts), 0, `${m.id}: the wire ${w.id} of a series pin is straight`);
    } else {
      // a reading of a node: ONE short wire from the node, at most one bend (the other, if any, is the output signal)
      const measured = mine.filter((w) => [w.from, w.to].some((e) => e.componentId === m.id && e.portId === 'p'));
      assert.ok(measured.length >= 1);
      for (const w of measured) assert.ok(bends(w.pts) <= 1, `${m.id}: the wire ${w.id} to the measured net has ${bends(w.pts)} bends`);
    }
  }
  void state;
});

test('the fixtures regenerate with the same netlist, names and partition in both profiles (a meter is never what changes the circuit)', () => {
  for (const name of Object.keys(METERS)) {
    const g = regenerateLayout(modelOf(METERS[name]()));
    assert.ok(g.ok && g.valid, name);
    for (const [p, r] of Object.entries(g.profiles)) assert.equal(r.differences.equal, true, `${name} ${p}: ` + JSON.stringify(r.differences));
  }
});

test('the check is able to fail: a series ammeter displaced off its line leaves a wire that is not orthogonal, and the same measure reports it', () => {
  const {state, registry, paths} = measure('seriesShunt', false);
  const wiresOf = (ps) => ps.filter((w) => w.from.componentId === 'Am1' || w.to.componentId === 'Am1');
  assert.ok(wiresOf(paths).every((w) => orthogonal(w.pts)));
  const moved = {...state, components: state.components.map((c) => (c.id === 'Am1' ? {...c, position: {x: c.position.x, y: c.position.y + 40}} : c))};
  assert.ok(wiresOf(wirePaths(moved, registry)).some((w) => !orthogonal(w.pts)), 'a displaced meter is detected');
});
