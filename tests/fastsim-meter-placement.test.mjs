// Placement of meters and sensors as it comes out of the auto-layout, MEASURED on the finished drawing (the pending item "generalized meters" of the #1035 plan).
// No placement code is added or changed. For every instrument the test computes (and prints, as a diagnostic) the values a designer would look at, in grid cells (10 px):
//   series meter (ammeter, torque / heat-flow / speed meter on a shaft or path): the length of the wire on each side up to its neighbour (`legs`), the largest leg, the difference
//   between the two (`imbalance`), the bends, and whether the neighbours are on OPPOSITE sides (the meter is between them, in line);
//   shunt reading (voltmeter, temperature sensor): the length of the wire to the measured net and its bends.
// The asserts are the things that must hold today (straight and in line, between its neighbours, orthogonal, no detour, nothing through a body, no overlap); the distances are
// reported without a limit: they make a possible improvement visible, or show that there is none in the fixture.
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

const SERIES = new Set(['ammeter', 'torque_meter', 'heat_meter', 'speed_meter']);
const SHUNT = new Set(['voltmeter', 'temp_sensor']);
const CELL = 10;
const bodyOf = (c) => { const s = getSpec(c.type, c.params), b = boxOf(c, {W: s.W, H: s.bodyH ?? s.H}); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
const len = (pts) => pts.slice(1).reduce((t, q, i) => t + Math.abs(q.x - pts[i].x) + Math.abs(q.y - pts[i].y), 0);
const bends = (pts) => Math.max(0, pts.length - 2);
const orthogonal = (pts) => pts.slice(1).every((q, i) => q.x === pts[i].x || q.y === pts[i].y);
const mainPins = (m) => (m.type === 'speed_meter' ? ['p', 'p2'] : ['p', 'n']);

/** The values of one instrument on a state, from the wires that touch it. */
function instrument(state, registry, paths, m) {
  const pinPos = (id) => { const q = componentPorts(registry, m).find((p) => p.id === id); return q && transformPoint(q.offset, m.rotation ?? 0, !!m.mirror, m.position); };
  const wiresAt = (port) => paths.filter((w) => [w.from, w.to].some((e) => e.componentId === m.id && e.portId === port));
  // the wire as seen from the instrument: from its pin to the other end
  const leg = (port) => {
    const w = wiresAt(port)[0];
    if (!w) return null;
    const pts = w.from.componentId === m.id && w.from.portId === port ? w.pts : [...w.pts].reverse();
    return {cells: len(pts) / CELL, bends: bends(pts), orthogonal: orthogonal(pts), dir: {x: Math.sign(pts.at(-1).x - pts[0].x), y: Math.sign(pts.at(-1).y - pts[0].y)}, pts};
  };
  if (SERIES.has(m.type)) {
    const [a, b] = mainPins(m).map(leg);
    const legs = [a, b];
    return {id: m.id, type: m.type, kind: 'series', legs: legs.map((l) => l?.cells ?? null), maxLeg: Math.max(...legs.map((l) => l?.cells ?? 0)), imbalance: Math.abs((a?.cells ?? 0) - (b?.cells ?? 0)),
      bends: legs.reduce((t, l) => t + (l?.bends ?? 0), 0), between: !!a && !!b && (a.dir.x * b.dir.x + a.dir.y * b.dir.y) < 0, orthogonal: legs.every((l) => l?.orthogonal), pin: pinPos('p')};
  }
  const l = leg('p');
  return {id: m.id, type: m.type, kind: 'shunt', tap: l?.cells ?? null, bends: l?.bends ?? null, orthogonal: !!l?.orthogonal};
}

const measure = (name, hierarchy) => {
  const d = buildDiagram({model: modelOf(METERS[name]()), hierarchy}), registry = createFastSimRegistry({}), {state} = fromJSON(d.diagram, registry);
  const paths = wirePaths(state, registry), meters = state.components.filter((c) => SERIES.has(c.type) || SHUNT.has(c.type));
  const trial = d.stats.hierarchyTrial;
  return {d, state, registry, paths, meters, trial, quality: analyzeWires(state, registry, {bodyOf}), values: meters.map((m) => instrument(state, registry, paths, m)),
    // the profile that was REQUESTED is not always the one that was drawn: a fixture without a hierarchy group has no trial, a refused trial keeps the conventional drawing
    drawn: hierarchy ? (trial?.selected ? 'hierarchical' : trial ? `conventional (hierarchy refused: ${JSON.stringify(trial.rejected)})` : 'conventional (no hierarchy trial)') : 'conventional'};
};

for (const hierarchy of [false, true]) for (const name of Object.keys(METERS)) test(`meters and sensors of "${name}" (${hierarchy ? 'hierarchical' : 'conventional'} request): in line, between their neighbours, straight, nothing through or over a body`, (t) => {
  const {paths, meters, quality, values, drawn} = measure(name, hierarchy);
  t.diagnostic(`${name}: requested ${hierarchy ? 'hierarchical' : 'conventional'}, drawn ${drawn}`);
  for (const v of values) t.diagnostic(`  ${v.id} (${v.type}) ` + (v.kind === 'series' ? `legs ${v.legs.join('/')} cells, max ${v.maxLeg}, imbalance ${v.imbalance}, bends ${v.bends}, between neighbours ${v.between}` : `wire to the measured net ${v.tap} cells, bends ${v.bends}`));
  assert.ok(meters.length >= 2, 'the fixture has meters');
  assert.equal(quality.throughBody.length, 0, 'a wire through a body: ' + JSON.stringify(quality.throughBody));
  assert.equal(quality.bodyOverlaps.length, 0, 'bodies overlap: ' + JSON.stringify(quality.bodyOverlaps));
  assert.equal(quality.pinsOnWire.length, 0, 'a pin on a foreign wire');
  assert.equal(quality.uTurns.length, 0);
  for (const m of meters) {
    const mine = paths.filter((w) => w.from.componentId === m.id || w.to.componentId === m.id);
    assert.ok(mine.length >= 1, `${m.id} is connected`);
    for (const w of mine) assert.ok(orthogonal(w.pts), `${m.id}: wire ${w.id} is not orthogonal`);
    for (const w of mine) assert.equal(len(w.pts), Math.abs(w.pts.at(-1).x - w.pts[0].x) + Math.abs(w.pts.at(-1).y - w.pts[0].y), `${m.id}: wire ${w.id} detours`);
  }
  for (const v of values) {
    assert.ok(v.orthogonal, `${v.id}: orthogonal wires`);
    if (v.kind === 'series') {
      assert.equal(v.bends, 0, `${v.id}: the wires of a series meter are straight`);
      assert.ok(v.between, `${v.id}: its two neighbours are on opposite sides (the meter is between them)`);
      assert.ok(v.legs.every((c) => c > 0), `${v.id}: both legs have a length`);
    } else {
      assert.ok(v.tap > 0 && v.bends <= 1, `${v.id}: the wire to the measured net has ${v.bends} bends`);   // the one allowed bend is the L of a tap from a trunk
    }
  }
});

test('the fixtures regenerate with the same netlist, names and partition in both profiles (a meter is never what changes the circuit)', () => {
  for (const name of Object.keys(METERS)) {
    const g = regenerateLayout(modelOf(METERS[name]()));
    assert.ok(g.ok && g.valid, name);
    for (const [p, r] of Object.entries(g.profiles)) assert.equal(r.differences.equal, true, `${name} ${p}: ` + JSON.stringify(r.differences));
  }
});

test('the checks are able to fail: a meter displaced off its line (not orthogonal), or along it (still straight but farther from one neighbour), is reported by the distance measure', () => {
  const {state, registry, paths, meters} = measure('seriesShunt', false), am = meters.find((m) => m.id === 'Am1');
  const before = instrument(state, registry, paths, am);
  assert.ok(before.orthogonal && before.between && before.bends === 0);
  const displace = (dx, dy) => {
    const moved = {...state, components: state.components.map((c) => (c.id === 'Am1' ? {...c, position: {x: c.position.x + dx, y: c.position.y + dy}} : c))};
    const m2 = moved.components.find((c) => c.id === 'Am1');
    return instrument(moved, registry, wirePaths(moved, registry), m2);
  };
  // off the line: the wires are no longer orthogonal
  assert.equal(displace(0, 40).orthogonal, false);
  // along the line, with the wires still straight: only the DISTANCE notices it: the longest leg and the imbalance grow (moving it the other way, towards the middle, would improve both)
  assert.ok(displace(100, 0).imbalance < before.imbalance, 'towards the middle the imbalance falls: the measure tells better from worse')
  const along = displace(-10, 0);   // Am1 sits 2 cells from R1 and 16 from L1: one more cell towards R1 only makes it worse
  assert.ok(along.orthogonal && along.bends === 0, 'still straight');
  assert.ok(along.maxLeg > before.maxLeg && along.imbalance > before.imbalance, `along the line: max ${before.maxLeg} -> ${along.maxLeg}, imbalance ${before.imbalance} -> ${along.imbalance}`);
  // past a neighbour: no longer between them
  assert.equal(displace(2000, 0).between, false);
});
