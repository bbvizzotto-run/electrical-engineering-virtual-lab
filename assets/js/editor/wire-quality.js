// Legibility checks of the wires of an editor state (pure functions; no DOM, no domain knowledge). Shared by the automatic placement / routing
// (to score candidates) and by tests/editor-wire-quality.test.mjs (over every Spice and FastSim example).
//
// What is measured (all in px of the editor grid; `bodyOf(component)` gives the drawn body {x,y,w,h} in absolute coordinates):
//  - throughBody:   a wire segment that runs through the body of a component, or within `touch` px of it (a wire along the edge of a capacitor
//                   reads as attached to its plates). The first / last segment of a wire that ends at that component (its lead) is exempt.
//  - uTurns:        wires that leave in one direction, turn and come back the opposite way (a U / C shape): the first and third segments of three
//                   consecutive ones point in opposite directions.
//  - crossings:     proper crossings of wires of different nets (not at an end); crossingsNearPin: the ones within `near` px of a pin or junction,
//                   where a jump can be read as a connection of the pin.
//  - pinsOnWire:    a pin of a component lying on a wire of another net that does not end at that pin (the ground of the lab-bjt-pnp example sat on the
//                   emitter wire).
//  - overlaps:      wires of different nets running on top of each other (collinear, positive length).
//  - bodyOverlaps:  pairs of components whose drawn bodies overlap.
//  - bends, length: totals, for before / after comparisons.
import {computeNets, endpointPosition, componentPorts, transformPoint} from './document.js?v=1.1.183';
import {simplifyPath} from './wire-geometry.js?v=1.1.183';

/** Labels and measuring symbols are finalized after the main diagram is routed. */
export const isLateRoutingSymbol=(registry,c)=>!!registry.getType(c.type).netLabel||
  /(?:meter|sensor)$/.test(c.type)||c.type==='probe';

const sgn = Math.sign;
export const onSeg = (p, a, b) => (b.x - a.x) * (p.y - a.y) === (b.y - a.y) * (p.x - a.x) && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);   // collinear and inside the box: any of h, v, 45°
const same = (a, b) => a.x === b.x && a.y === b.y;

/** Segment (horizontal, vertical or at 45°) intersects the OPEN interior of rect {x0,y0,x1,y1}. */
export function segmentInRect(a, b, r) {
  if (a.x === b.x) return a.x > r.x0 && a.x < r.x1 && Math.max(Math.min(a.y, b.y), r.y0) < Math.min(Math.max(a.y, b.y), r.y1);
  if (a.y === b.y) return a.y > r.y0 && a.y < r.y1 && Math.max(Math.min(a.x, b.x), r.x0) < Math.min(Math.max(a.x, b.x), r.x1);
  // oblique: the parameter interval inside the open x slab and the open y slab must overlap with positive length
  const range = (p, q, lo, hi) => { const t0 = (lo - p) / (q - p), t1 = (hi - p) / (q - p); return [Math.min(t0, t1), Math.max(t0, t1)]; };
  const [x0, x1] = range(a.x, b.x, r.x0, r.x1), [y0, y1] = range(a.y, b.y, r.y0, r.y1);
  return Math.max(0, x0, y0) < Math.min(1, x1, y1);
}
/** True when three consecutive segments of the polyline form a U (first and third antiparallel on one axis, joined by a perpendicular one). */
export function hasUTurn(pts) {
  const p = simplifyPath(pts);
  for (let i = 0; i + 3 < p.length; i++) {
    const d1 = {x: sgn(p[i + 1].x - p[i].x), y: sgn(p[i + 1].y - p[i].y)}, d3 = {x: sgn(p[i + 3].x - p[i + 2].x), y: sgn(p[i + 3].y - p[i + 2].y)};
    if (d1.x * d3.x + d1.y * d3.y < 0) return true;
  }
  return false;
}
export const overlapLen = (a, b, c, d) => {
  // collinear segments (any of h, v, 45°): length of the shared stretch
  if ((b.x - a.x) * (c.y - a.y) !== (b.y - a.y) * (c.x - a.x) || (b.x - a.x) * (d.y - a.y) !== (b.y - a.y) * (d.x - a.x)) return 0;
  const key = a.x !== b.x ? 'x' : 'y', lo = Math.max(Math.min(a[key], b[key]), Math.min(c[key], d[key])), hi = Math.min(Math.max(a[key], b[key]), Math.max(c[key], d[key]));
  const along = Math.max(0, hi - lo), span = Math.abs(b[key] - a[key]);
  return span === 0 ? 0 : along * (Math.hypot(b.x - a.x, b.y - a.y) / span);
};
/** Proper crossing point of two segments (any of h, v, 45°): interior of both, not parallel; or null. */
export function crossPoint(a, b, c, d) {
  const r = {x: b.x - a.x, y: b.y - a.y}, q = {x: d.x - c.x, y: d.y - c.y}, den = r.x * q.y - r.y * q.x;
  if (den === 0) return null;
  const t = ((c.x - a.x) * q.y - (c.y - a.y) * q.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 0 && t < 1 && u > 0 && u < 1 ? {x: a.x + t * r.x, y: a.y + t * r.y} : null;
}

/** Wires of the state as {id, net, pts (simplified), from, to}. */
export function wirePaths(state, registry) {
  const netOf = new Map();
  for (const n of computeNets(state, registry)) for (const w of n.wires) netOf.set(w, n.id);
  return state.wires.map((w) => ({id: w.id, net: netOf.get(w.id) ?? w.id, from: w.from, to: w.to, pts: simplifyPath([endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)])}));
}
/** All pins {ref, componentId, pos} of the state. */
export function pinsOf(state, registry) {
  const out = [];
  for (const c of state.components) for (const p of componentPorts(registry, c)) if (!p.hidden) out.push({ref: `${c.id}.${p.id}`, componentId: c.id, portId: p.id, pos: transformPoint(p.offset, c.rotation ?? 0, !!c.mirror, c.position)});
  return out;
}

/**
 * analyzeWires(state, registry, {bodyOf, touch = 3, near = 20}) -> {throughBody, uTurns, crossings, crossingsNearPin, pinsOnWire, overlaps, bends, length}
 * (lists of {wire, ...}; the numeric fields are totals). See the header for the meaning of each.
 */
export function analyzeWires(state, registry, {bodyOf, touch = 3, near = 20} = {}) {
  const paths = wirePaths(state, registry), pins = pinsOf(state, registry);
  const out = {throughBody: [], uTurns: [], crossings: [], crossingsNearPin: [], pinsOnWire: [], overlaps: [], bends: 0, length: 0, bodyOverlaps: []};
  const bodies = bodyOf ? state.components.map((c) => ({c, b: bodyOf(c)})).filter((x) => x.b && x.b.w > 0 && x.b.h > 0).map(({c, b}) => ({id: c.id, raw: {x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h}, r: {x0: b.x - touch, y0: b.y - touch, x1: b.x + b.w + touch, y1: b.y + b.h + touch}})) : [];
  for (const w of paths) {
    const n = w.pts.length;
    out.bends += Math.max(0, n - 2);
    for (let i = 1; i < n; i++) out.length += Math.abs(w.pts[i].x - w.pts[i - 1].x) + Math.abs(w.pts[i].y - w.pts[i - 1].y);
    if (hasUTurn(w.pts)) out.uTurns.push({wire: w.id});
    for (const {id, r} of bodies) {
      for (let i = 1; i < n; i++) {
        const lead = (i === 1 && w.from.componentId === id) || (i === n - 1 && w.to.componentId === id);
        if (lead) continue;
        if (segmentInRect(w.pts[i - 1], w.pts[i], r)) { out.throughBody.push({wire: w.id, component: id}); break; }
      }
    }
  }
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const p = bodies[i].raw, q = bodies[j].raw;
    if (p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1) out.bodyOverlaps.push({components: [bodies[i].id, bodies[j].id]});
  }
  const junctionPts = state.junctions.map((j) => j.position);
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const A = paths[i], B = paths[j];
    if (A.net === B.net) continue;
    let ov = 0;
    for (let a = 1; a < A.pts.length; a++) for (let b = 1; b < B.pts.length; b++) {
      ov += overlapLen(A.pts[a - 1], A.pts[a], B.pts[b - 1], B.pts[b]);
      const p = crossPoint(A.pts[a - 1], A.pts[a], B.pts[b - 1], B.pts[b]);
      if (p) {
        out.crossings.push({wires: [A.id, B.id], at: p});
        if ([...pins.map((q) => q.pos), ...junctionPts].some((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) <= near)) out.crossingsNearPin.push({wires: [A.id, B.id], at: p});
      }
    }
    if (ov > 0) out.overlaps.push({wires: [A.id, B.id], length: ov});
  }
  for (const q of pins) for (const w of paths) {
    if (w.from.componentId === q.componentId && w.from.portId === q.portId) continue;
    if (w.to.componentId === q.componentId && w.to.portId === q.portId) continue;
    // a pin on a wire of its own net is a harmless coincidence only when that wire is wired to the pin by another wire: the editor joins nets by wire ends, so any pin ON a wire is ambiguous
    if (w.pts.some((p, i) => i > 0 && onSeg(q.pos, w.pts[i - 1], p)) || same(w.pts[0], q.pos)) out.pinsOnWire.push({wire: w.id, pin: q.ref});
  }
  return out;
}

/** One number for the result of `analyzeWires` (lower is better): defects dominate, then bends and length. */
export const wireQualityScore = (a) => a.throughBody.length * 1000 + a.pinsOnWire.length * 800 + a.overlaps.length * 800 + a.crossings.length * 150 + a.crossingsNearPin.length * 100
  + a.uTurns.length * 200 + a.bodyOverlaps.length * 2000 + a.bends * 40 + a.length * 0.2;
