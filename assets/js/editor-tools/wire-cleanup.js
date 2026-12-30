// Optional finishing step for a drawing (a candidate that competes with the drawing as it is; nothing here edits a document in place).
// `finishCandidate` takes an editor document and returns a NEW document, or the same one when nothing is worth changing, with the list of what was
// done and what was refused and why. The drawing of the user is never taken apart: every change is checked on its own and kept only when
//  - the pins stay joined exactly as before: the partition of the pins of components into the nets of the document (`computeNets`, labels left out),
//    single-pin nets with a wire included, so that a wire that is the only thing on a pin is never lost;
//  - no hard defect appears (a wire through a body, a pin on a wire, an overlap, a crossing at a pin, overlapping bodies, an ambiguous branch
//    (overlap, touch, stray dot), a new domain violation);
//  - no wire of another net moves (the router draws the merged net again, nothing else); and, for a label replaced by a wire, the weighted legibility of the drawing
//    (the weights of the automatic layout, a label priced by the class of its net) goes down.
// What it does (docs/EXAMPLES-FINISHING.md):
//  1. dangling stubs (a junction where one wire ends), wire groups that touch no pin, and a junction where only two wires meet (a bend drawn as a
//     branch) are removed or fused;
//  2. a label whose name is also on another label of the SAME island of wires is redundant (it adds no connection): all but one are removed;
//  3. a net whose two pieces are joined only by a pair of labels is wired instead, when the wire is short and clean. One label stays on the net by
//     default (a name is shown only by a label, and nothing tells a name the user chose from one the editor made); both go only for the names that
//     `generatedNames(name)` says were made by the editor (Spice: `!isUserNodeName`), never by guessing from the spelling.
// Not touched: a wire with an end at a free point and every wire of its island (the user may be drawing), a net that has a single label, ground and
// reference symbols, a label with more than one stub wire, pieces joined by more than two labels.
import {fromJSON, computeNets, endpointPosition, componentPorts, labelKey} from '../editor/document.js?v=1.1.183';
import {analyzeWires} from '../editor/wire-quality.js?v=1.1.183';
import {branchReport} from '../editor/wire-junctions.js?v=1.1.183';
import {drawingViolations, newViolations, LEGIBILITY, portClass, settleDrawing} from '../editor/auto-layout.js';
import {ROUTING_RANK, spiceNetClass} from '../editor/routing-policy.js?v=1.1.183';
import {analyzeFinish, islandsOf, finishCounts, lockedWires} from '../editor/wire-finish.js?v=1.1.183';

const clone = (v) => JSON.parse(JSON.stringify(v));
const refOf = (c, p) => `${c}.${p}`;
const ends = (w) => [w.from, w.to];
const touchesLabel = (w, id) => ends(w).some((e) => e.componentId === id);
const nextId = (list, prefix, floor = 0) => {
  const max = list.reduce((m, x) => Math.max(m, Number(new RegExp(`^${prefix}(\\d+)$`).exec(x.id)?.[1] ?? 0)), floor);
  return `${prefix}${max + 1}`;
};
const sameWire = (a, b) => JSON.stringify([a.from, a.to, a.vertices]) === JSON.stringify([b.from, b.to, b.vertices]);

/** Pins of components (labels excluded) joined as before and after: one text per net of the document, single-pin nets with a wire included. */
function partition(state, registry, skip = new Set()) {
  const isLabel = (id) => !!registry.getType(state.components.find((c) => c.id === id).type).netLabel;
  return computeNets(state, registry).map((n) => n.ports.filter((p) => !skip.has(p.componentId) && !isLabel(p.componentId)).map((p) => refOf(p.componentId, p.portId)).sort().join(' '))
    .filter((t) => t.length).sort().join('\n');
}
/**
 * Class of the net of a label: what the router prices the label by. FastSim and the generic registry: the most restrictive `portClass` of the pins of
 * components in the net. Spice (analog domain): every pin is an electrical node, so the router uses `spiceNetClass` over the real card pins (labels and
 * grounds left out): a net whose pins are all control pins is signal / interface, anything else is power.
 */
export function labelClasses(state, registry) {
  const byLabel = new Map(), comp = new Map(state.components.map((c) => [c.id, c]));
  for (const n of computeNets(state, registry)) {
    const labels = [], pins = [];
    for (const p of n.ports) {
      const c = comp.get(p.componentId), d = registry.getType(c.type);
      if (d.netLabel) labels.push(c); else pins.push({c, portId: p.portId, port: componentPorts(registry, c).find((q) => q.id === p.portId)});
    }
    for (const l of labels) {
      let best;
      if (registry.getType(l.type).domainId === 'analog') best = spiceNetClass(pins.filter((p) => p.c.type !== 'ground').map((p) => ({kind: 'card', c: p.c, portId: p.portId})));
      else { best = 'signal'; for (const p of pins) { const k = p.port ? portClass(p.port) : 'signal'; if ((ROUTING_RANK[k] ?? 3) < (ROUTING_RANK[best] ?? 3)) best = k; } }
      byLabel.set(l.id, best);
    }
  }
  return byLabel;
}
/** The measures that decide whether a change is kept. `hard`: none of them may grow. `legibility`: lower is better. */
function judge(state, registry, bodyOf) {
  const q = analyzeWires(state, registry, {bodyOf}), branch = branchReport(state, registry), cls = labelClasses(state, registry);
  const labelWeight = state.components.filter((c) => registry.getType(c.type).netLabel).reduce((s, c) => s + (LEGIBILITY.label[cls.get(c.id) ?? 'signal'] ?? LEGIBILITY.label.signal), 0);
  const hard = {throughBody: q.throughBody.length, pinsOnWire: q.pinsOnWire.length, overlaps: q.overlaps.length, crossingsNearPin: q.crossingsNearPin.length, bodyOverlaps: q.bodyOverlaps.length,
    branchOverlaps: branch.overlaps.length, branchTouches: branch.touches.length, strayDots: branch.strayDots.length};
  const legibility = LEGIBILITY.throughBody * q.throughBody.length + LEGIBILITY.nearPin * q.crossingsNearPin.length + LEGIBILITY.crossing * q.crossings.length
    + LEGIBILITY.uTurn * q.uTurns.length + LEGIBILITY.bend * q.bends + LEGIBILITY.length * q.length / 10 + labelWeight;
  return {hard, legibility, violations: drawingViolations(state, registry), q};
}
const worse = (a, b) => Object.keys(a.hard).some((k) => b.hard[k] > a.hard[k]) || newViolations(a.violations, b.violations).length > 0;

/** Wires that touch the pin of component `id` (its stubs). */
const stubsOf = (doc, id) => doc.wires.filter((w) => touchesLabel(w, id));
/** The end of a stub that is not the label. */
const otherEnd = (w, id) => (w.from.componentId === id ? w.to : w.from);

/** Fuses the two wires that meet at a junction of degree 2 into one wire (the junction goes away). */
function fuseBend(doc, junctionId) {
  const [a, b] = doc.wires.filter((w) => ends(w).some((e) => e.junctionId === junctionId));
  if (!a || !b || a === b) return false;
  const J = doc.junctions.find((j) => j.id === junctionId).position;
  // orient both: a runs X -> J, b runs J -> Y
  const toJ = a.to.junctionId === junctionId ? a : {...a, from: a.to, to: a.from, vertices: [...a.vertices].reverse()};
  const fromJ = b.from.junctionId === junctionId ? b : {...b, from: b.to, to: b.from, vertices: [...b.vertices].reverse()};
  a.from = toJ.from; a.to = fromJ.to; a.vertices = [...toJ.vertices, {...J}, ...fromJ.vertices];
  doc.wires = doc.wires.filter((w) => w !== b);
  doc.junctions = doc.junctions.filter((j) => j.id !== junctionId);
  return true;
}

/**
 * finishCandidate({registry, document, bodyOf, settle?, maxWire = 260, generatedNames?}) -> {document, applied, refused, before, after, measures}
 * `settle({registry, before, after, reroute})` routes the new wires on `after` (settleDiagram for FastSim; the default is settleDrawing of the
 * editor); it returns {status, document}. `bodyOf(component)` is the drawn body {x, y, w, h}. `maxWire`: longest wire (px of grid) that replaces a pair of
 * labels. `generatedNames(name)`: true for a name that the editor made (default: none, so one label of every pair stays).
 */
export function finishCandidate({registry, document, bodyOf, settle, maxWire = 260, generatedNames = () => false}) {
  const original = fromJSON(document, registry);
  let doc = original.toJSON();
  const applied = [], refused = [];
  const stateOf = (d) => fromJSON(d, registry).state;
  const before = analyzeFinish(original.state, registry), judged0 = judge(original.state, registry, bodyOf);
  let current = judged0;
  const locked = () => lockedWires(stateOf(doc), registry);
  const accept = (candidate, what, {requireBetter = false, skip = new Set(), keepWires = null} = {}) => {
    let st;
    try { st = stateOf(candidate); } catch (e) { refused.push({...what, why: `invalid: ${e.message}`}); return false; }
    if (partition(st, registry, skip) !== partition(stateOf(doc), registry, skip)) { refused.push({...what, why: 'connectivity'}); return false; }
    if (keepWires) {   // every wire that was in the drawing and is not being replaced is still there, unchanged
      const now = new Map(candidate.wires.map((w) => [w.id, w]));
      if (keepWires.some((w) => !now.has(w.id) || !sameWire(w, now.get(w.id)))) { refused.push({...what, why: 'moved-other-wires'}); return false; }
    }
    const j = judge(st, registry, bodyOf);
    if (worse(current, j)) { refused.push({...what, why: 'hard-defect'}); return false; }
    if (requireBetter && !(j.legibility < current.legibility)) { refused.push({...what, why: 'not-better'}); return false; }
    doc = fromJSON(candidate, registry).toJSON(); current = j; applied.push(what); return true;
  };
  const isLocked = (wireIds) => { const l = locked(); return wireIds.some((id) => l.has(id)); };

  // 1. structure ------------------------------------------------------------------------------------------------------------------
  for (let guard = 0; guard < 64; guard++) {   // a stub can leave a new stub behind
    const a = analyzeFinish(stateOf(doc), registry), stub = a.freeEnds.find((f) => f.kind === 'stub' && !refused.some((r) => r.op === 'stub' && r.junction === f.junction));
    if (!stub) break;
    const c = clone(doc); c.wires = c.wires.filter((w) => !ends(w).some((e) => e.junctionId === stub.junction)); c.junctions = c.junctions.filter((j) => j.id !== stub.junction);
    accept(c, {op: 'stub', junction: stub.junction});
  }
  for (const o of analyzeFinish(stateOf(doc), registry).orphanWires) {
    if (o.labels.length) continue;   // a label is there to name something: the user's
    const c = clone(doc), gone = new Set(o.wires);
    const js = new Set(c.wires.filter((w) => gone.has(w.id)).flatMap((w) => ends(w).map((e) => e.junctionId)).filter(Boolean));
    c.wires = c.wires.filter((w) => !gone.has(w.id)); c.junctions = c.junctions.filter((j) => !js.has(j.id));
    accept(c, {op: 'orphan-wires', wires: o.wires});
  }
  const fuseAll = () => { for (const b of analyzeFinish(stateOf(doc), registry).redundantBends) { const c = clone(doc); if (fuseBend(c, b.junction)) accept(c, {op: 'bend-junction', junction: b.junction}); } };
  fuseAll();

  // 2. labels of one island --------------------------------------------------------------------------------------------------------
  {
    const a = analyzeFinish(stateOf(doc), registry), byIsland = new Map();
    for (const l of a.labels.sameIsland) (byIsland.get(`${l.island}|${l.name}`) ?? byIsland.set(`${l.island}|${l.name}`, []).get(`${l.island}|${l.name}`)).push(l.label);
    for (const ids of byIsland.values()) for (const id of ids.slice(1)) {
      const c = clone(doc), stubs = stubsOf(c, id);
      if (stubs.length > 1) { refused.push({op: 'same-island-label', label: id, why: 'several-wires'}); continue; }
      if (isLocked(stubs.map((w) => w.id))) { refused.push({op: 'same-island-label', label: id, why: 'manual-wire'}); continue; }
      c.wires = c.wires.filter((w) => !stubs.includes(w)); c.components = c.components.filter((x) => x.id !== id);
      accept(c, {op: 'same-island-label', label: id}, {skip: new Set([id])});
    }
    fuseAll();
  }

  // 3. a pair of labels -> a wire --------------------------------------------------------------------------------------------------
  {
    const st = stateOf(doc), pairs = new Map();
    for (const c of st.components) {
      const d = registry.getType(c.type); if (!d.netLabel) continue;
      const name = c.params[d.netLabel.param]; if (typeof name !== 'string' || !name) continue;
      const k = `${d.domainId}:${labelKey(d, name)}`; (pairs.get(k) ?? pairs.set(k, []).get(k)).push(c);
    }
    const islands = islandsOf(st, registry), islandOf = new Map(islands.flatMap((i) => i.pins.map((p) => [p, i.id])));
    const lockedNow = locked(), todo = [];
    for (const [key, labels] of pairs) {
      if (labels.length !== 2) { if (labels.length > 2) refused.push({op: 'label-pair', name: key.split(':').slice(1).join(':'), why: 'more-than-two-labels'}); continue; }
      const [A, B] = labels, name = A.params[registry.getType(A.type).netLabel.param];
      if (islandOf.get(refOf(A.id, componentPorts(registry, A)[0].id)) === islandOf.get(refOf(B.id, componentPorts(registry, B)[0].id))) continue;
      const anchor = (L) => { const stubs = stubsOf(doc, L.id); return stubs.length === 1 ? {end: otherEnd(stubs[0], L.id), stub: stubs[0]} : null; };
      const a = anchor(A), b = anchor(B);
      if (!a || !b) { refused.push({op: 'label-pair', name, why: 'label-without-single-wire'}); continue; }
      if (lockedNow.has(a.stub.id) || lockedNow.has(b.stub.id)) { refused.push({op: 'label-pair', name, why: 'manual-wire'}); continue; }
      const pos = (e) => endpointPosition(st, registry, e);
      todo.push({name, A, B, a, b, span: Math.abs(pos(a.end).x - pos(b.end).x) + Math.abs(pos(a.end).y - pos(b.end).y)});
    }
    todo.sort((x, y) => x.span - y.span);
    for (const t of todo) {
      const what = {op: 'label-pair', name: t.name, labels: [t.A.id, t.B.id], span: t.span};
      if (t.span > maxWire) { refused.push({...what, why: 'too-far'}); continue; }
      // the stubs may be gone or changed by an earlier pair: look them up again
      const sa = stubsOf(doc, t.A.id), sb = stubsOf(doc, t.B.id);
      if (sa.length !== 1 || sb.length !== 1) { refused.push({...what, why: 'changed'}); continue; }
      const cur = stateOf(doc), after = clone(doc), id = nextId(after.wires, 'W', after.counters?.wire ?? 0);
      // one label stays unless the editor made the name (see the header): a name is shown only by a label
      const gone = generatedNames(t.name) ? [t.A, t.B] : [t.B], goneStubs = new Set(gone.map((c) => (c === t.A ? sa[0] : sb[0]).id));
      after.wires = after.wires.filter((w) => !goneStubs.has(w.id));
      after.components = after.components.filter((c) => !gone.some((g) => g.id === c.id));
      const e0 = otherEnd(sa[0], t.A.id), e1 = otherEnd(sb[0], t.B.id), p0 = endpointPosition(cur, registry, e0), p1 = endpointPosition(cur, registry, e1);
      // first draft: an L (the router replaces it); a straight or diagonal draft would not be a valid wire by itself
      after.wires.push({id, from: e0, to: e1, vertices: p0.x === p1.x || p0.y === p1.y ? [] : [{x: p1.x, y: p0.y}]});
      after.counters = {...after.counters, wire: Math.max(after.counters?.wire ?? 0, Number(id.slice(1)))};
      let routed;
      try { routed = (settle ?? defaultSettle)({registry, before: doc, after, reroute: [id]}); } catch (e) { refused.push({...what, why: `route: ${e.message}`}); continue; }
      if (!routed?.document || routed.status === 'refused') { refused.push({...what, why: 'no-valid-route'}); continue; }
      // the router may renumber the wire: it is the one that joins the two anchors (or, when it was split by junctions, the pieces between them: measured together)
      const rs = fromJSON(routed.document, registry).state;
      const key = (e) => (e.componentId !== undefined ? `p:${e.componentId}.${e.portId}` : `j:${e.junctionId}`);
      const direct = rs.wires.find((w) => (key(w.from) === key(e0) && key(w.to) === key(e1)) || (key(w.from) === key(e1) && key(w.to) === key(e0)));
      const had = new Set(doc.wires.map((w) => w.id)), fresh = rs.wires.filter((w) => !had.has(w.id) || w.id === id);
      const len = (direct ? [direct] : fresh).reduce((sum, w) => { const pts = [endpointPosition(rs, registry, w.from), ...w.vertices, endpointPosition(rs, registry, w.to)]; return sum + pts.slice(1).reduce((s2, p, i) => s2 + Math.abs(p.x - pts[i].x) + Math.abs(p.y - pts[i].y), 0); }, 0);
      if (len > maxWire) { refused.push({...what, why: 'too-long', length: len}); continue; }
      // the router draws the merged net again (its two pieces); the wires of every other net stay exactly as they were
      const pinIsland = (L) => islandsOf(cur, registry).find((i) => i.pins.includes(refOf(L.id, componentPorts(registry, L)[0].id)));
      const mine = new Set([...(pinIsland(t.A)?.wires ?? []), ...(pinIsland(t.B)?.wires ?? [])]);
      const keepWires = doc.wires.filter((w) => !mine.has(w.id));
      accept(routed.document, {...what, length: len, kept: gone.length === 1 ? t.A.id : null}, {requireBetter: true, skip: new Set(gone.map((c) => c.id)), keepWires});
    }
  }
  const finalState = stateOf(doc);
  return {document: applied.length ? doc : document, applied, refused, before: finishCounts(before), after: finishCounts(analyzeFinish(finalState, registry)),
    measures: {before: {...judged0.hard, legibility: judged0.legibility}, after: {...current.hard, legibility: current.legibility}}};
}
const defaultSettle = ({registry, before, after, reroute}) => settleDrawing({registry, before, after, reroute});
