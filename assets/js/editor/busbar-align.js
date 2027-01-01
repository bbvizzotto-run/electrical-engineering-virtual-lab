// Alignment of busbars that are almost in the same column or row (stage B4, part 2 of docs/BARRAMENTOS-PLANO.md). A PLANNER, not a command: it works on a copy of the
// document, moves only the bars that are close to a common coordinate onto it, and keeps a move only if the drawing does not get worse and the identity of every bar
// is preserved (editor/busbar-identity.js). Nothing is applied to the document it receives and nothing calls it from the interface yet: the person applies a plan.
//
// PARTIAL GEOMETRIC PROTOTYPE: bars are grouped by geometry alone (no region, no voltage base, no AC/DC), so the integration must filter `only` by region/base before
// offering a plan, and the person must validate it in the real editor. Hard guards (never traded against the score): the partition of ALL terminals is unchanged (wires,
// coincidences, labels, ties), no component other than the moved ones changes, and no violation appears (see `violationKeys`); `bodyOf` and `domainViolations` (editor/auto-layout.js, passed by the caller so this module stays free of the layout engine) are mandatory.
//
// What it does not do: insert, remove, rotate or resize a bar; move any component other than a bar and the leaves that hang only from it (the other wires follow the bar as in the editor, and a move that would leave a slanted wire is refused); touch the
// `bases` data (it is anchored to the pins of the components); read voltage bases (bars are grouped by geometry alone, and the caller may filter the bars it passes).
// Shared by the editors: the body of a symbol comes from the caller (`bodyOf`), as in `analyzeWires`.
import {createDocument, computeNets} from './document.js?v=1.1.183';
import {createCommandStack} from './commands.js?v=1.1.183';
import {analyzeWires, wireQualityScore, wirePaths} from './wire-quality.js?v=1.1.183';
import {barAxes, barParallelClose, BAR_CLEARANCE} from './bar-clearance.js?v=1.1.183';
import {busbarSignature, busbarIdentityDiff} from './busbar-identity.js?v=1.1.183';

const GRID = 10;
/** Segments of the wires that are neither horizontal nor vertical (a wire that a move turned slanted: it keeps its Manhattan length, so the wire score does not see it). */
export function slantedSegments(state, registry) {
  return wirePaths(state, registry).reduce((n, w) => n + w.pts.slice(1).filter((p, i) => p.x !== w.pts[i].x && p.y !== w.pts[i].y).length, 0);
}
/** Quality of a state: the wire quality score plus a heavy penalty per wire running along a bar closer than the clearance and per slanted segment. Lower is better. */
export function barDrawingScore(state, registry, bodyOf) {
  return wireQualityScore(analyzeWires(state, registry, {bodyOf})) + 1000 * barParallelClose(state, registry).length + 1000 * slantedSegments(state, registry);
}

const pairKey = (a, b) => [a, b].sort().join('~');
/** The partition of every terminal into nets, independent of net ids: ["A.u|B.y", ...]. Includes coincidences, labels, ties and wire ends. */
export function terminalPartition(state, registry) {
  return computeNets(state, registry).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).sort().join('|')).sort();
}
/** Everything but positions of the components that must not change in a move: type, params, rotation, mirror, wires (ends and vertices count), junction count. */
function structureKey(state, moved) {
  const m = new Set(moved);
  return JSON.stringify([state.components.map((c) => [c.id, c.type, c.params, c.rotation ?? 0, !!c.mirror, m.has(c.id) ? null : c.position]), state.wires.map((w) => [w.id, w.from, w.to]), state.junctions.length]);
}
/** Keys of the hard violations of a state (a multiset: key -> count). A move may remove violations, never add one or move a defect onto another pair. */
export function violationKeys(state, registry, bodyOf, domainViolations) {
  const a = analyzeWires(state, registry, {bodyOf}), out = new Map();
  const add = (k) => out.set(k, (out.get(k) ?? 0) + 1);
  a.throughBody.forEach((x) => add(`through:${x.wire}|${x.component}`));
  a.pinsOnWire.forEach((x) => add(`pin:${x.wire}|${x.pin}`));
  a.overlaps.forEach((x) => add(`overlap:${pairKey(...x.wires)}`));
  a.crossings.forEach((x) => add(`cross:${pairKey(...x.wires)}`));
  a.bodyOverlaps.forEach((x) => add(`body:${pairKey(...x.components)}`));
  barParallelClose(state, registry).forEach((x) => add(`barclose:${x.wire}|${x.bar}`));
  domainViolations(state, registry).forEach((x) => add(`domain:${x.code}:${pairKey(...x.wires)}`));
  wirePaths(state, registry).forEach((w) => { const n = w.pts.slice(1).filter((p, i) => p.x !== w.pts[i].x && p.y !== w.pts[i].y).length; for (let i = 0; i < n; i++) add(`slant:${w.id}`); });
  // two bars: axes that touch, overlap or run closer than the clearance
  const bars = barAxes(state, registry);
  for (let i = 0; i < bars.length; i++) for (let j = i + 1; j < bars.length; j++) {
    const p = bars[i], q = bars[j], box = (b) => ({x0: Math.min(b.a.x, b.b.x) - BAR_CLEARANCE, x1: Math.max(b.a.x, b.b.x) + BAR_CLEARANCE, y0: Math.min(b.a.y, b.b.y) - BAR_CLEARANCE, y1: Math.max(b.a.y, b.b.y) + BAR_CLEARANCE});
    const u = box(p), v = box(q);
    if (u.x0 < v.x1 && v.x0 < u.x1 && u.y0 < v.y1 && v.y0 < u.y1) add(`barbar:${pairKey(p.id, q.id)}`);
    // two bars one on the other (same axis, extents overlapping) are one bar drawn twice: never a result, even if they already were
    const hz = p.a.y === p.b.y && q.a.y === q.b.y && p.a.y === q.a.y, vt = p.a.x === p.b.x && q.a.x === q.b.x && p.a.x === q.a.x;
    if ((hz && Math.min(Math.max(p.a.x, p.b.x), Math.max(q.a.x, q.b.x)) > Math.max(Math.min(p.a.x, p.b.x), Math.min(q.a.x, q.b.x))) || (vt && Math.min(Math.max(p.a.y, p.b.y), Math.max(q.a.y, q.b.y)) > Math.max(Math.min(p.a.y, p.b.y), Math.min(q.a.y, q.b.y)))) add(`barstack:${pairKey(p.id, q.id)}:${out.size}`);
  }
  return out;
}
/** First key whose count grew from `before` to `after`, or null. */
const newViolation = (before, after) => { for (const [k, n] of after) if (n > (before.get(k) ?? 0)) return k; return null; };
/** Components that hang only from this bar: every wire at a terminal of theirs goes straight to the bar (no junction, no other part). They move with it, so their wires stay as they are. */
function leavesOf(state, barId) {
  const byComp = new Map();
  for (const w of state.wires) for (const [mine, far] of [[w.from, w.to], [w.to, w.from]]) {
    if (mine.componentId === undefined || mine.componentId === barId) continue;
    if (!byComp.has(mine.componentId)) byComp.set(mine.componentId, []);
    byComp.get(mine.componentId).push(far.componentId === barId);
  }
  return [...byComp].filter(([id, list]) => list.every(Boolean) && state.components.find((c) => c.id === id)?.type !== 'busbar').map(([id]) => id).sort();
}

/** Clusters of values whose WIDTH (last minus first) is at most `tolerance`, so no bar moves more than that (a chain 0, 80, 160 is not one column): [[{id, v}]], only clusters with two or more distinct values. */
function clusters(items, tolerance) {
  const sorted = [...items].sort((a, b) => a.v - b.v || (a.id < b.id ? -1 : 1)), out = [];
  let cur = [];
  for (const it of sorted) {
    if (cur.length && it.v - cur[0].v > tolerance) { out.push(cur); cur = []; }
    cur.push(it);
  }
  if (cur.length) out.push(cur);
  return out.filter((c) => new Set(c.map((x) => x.v)).size > 1);
}
const median = (vs) => { const s = [...vs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : s[m - 1]; };   // the lower median: a coordinate that exists

/**
 * @param {object} state  editor document state (never modified)
 * @param {object} registry
 * @param {{bodyOf:Function, tolerance?:number, only?:string[]}} [opts]  `tolerance` px (default 80): bars whose axes span no more than this are one column
 *   (vertical bars) or one row (horizontal); `only`: ids of the bars that may move
 * @returns {{moves:{id:string,dx:number,dy:number}[], rejected:{id:string,reason:string}[], before:number, after:number, state:object, identity:string[]}}
 *   `state` is the document after the accepted moves (a preview; the input is untouched); `identity` is empty when every bar keeps its identity.
 */
export function planBusbarAlign(state, registry, opts = {}) {
  try { return plan(state, registry, opts); } catch (e) { return {moves: [], rejected: [{id: '*', reason: `error: ${e?.message ?? e}`}], before: NaN, after: NaN, state, identity: []}; }
}
function plan(state, registry, {bodyOf, domainViolations, tolerance = 80, only = null} = {}) {
  const doc = createDocument({registry, domain: state.domain ?? null, state}), stack = createCommandStack(doc);
  if (typeof bodyOf !== 'function' || typeof domainViolations !== 'function') return {moves: [], rejected: [{id: '*', reason: 'bodyOf and domainViolations: required, bodies and domain crossings cannot be checked'}], before: NaN, after: NaN, state: doc.state, identity: []};
  const sigBefore = busbarSignature(doc.state, registry), before = barDrawingScore(doc.state, registry, bodyOf);
  const partBefore = terminalPartition(doc.state, registry), viol0 = violationKeys(doc.state, registry, bodyOf, domainViolations), structBefore = (ids) => structureKey(state, ids);
  const moves = [], rejected = [];
  let score = before, viol = viol0;
  const axes = barAxes(doc.state, registry).filter((a) => a.a.x === a.b.x || a.a.y === a.b.y);
  for (const vertical of [true, false]) {
    const group = axes.filter((a) => (a.a.x === a.b.x) === vertical);   // the bars outside `only` stay as anchors of the column
    for (const cl of clusters(group.map((a) => ({id: a.id, v: vertical ? a.a.x : a.a.y})), tolerance)) {
      const target = Math.round(median(cl.map((c) => c.v)) / GRID) * GRID;
      for (const c of cl) {
        if (c.v === target || (only && !only.includes(c.id))) continue;
        const d = target - c.v, dx = vertical ? d : 0, dy = vertical ? 0 : d, ids = [c.id, ...leavesOf(doc.state, c.id)];
        try { stack.moveComponents(ids, dx, dy); } catch (e) { rejected.push({id: c.id, reason: `error: ${e?.message ?? e}`}); continue; }
        const reject = (reason) => { stack.undo(); rejected.push({id: c.id, reason}); };
        try {
          const diff = busbarIdentityDiff(sigBefore, busbarSignature(doc.state, registry));
          if (diff.length) { reject(`identity: ${diff[0]}`); continue; }
          const part = terminalPartition(doc.state, registry);
          if (part.length !== partBefore.length || part.some((x, i) => x !== partBefore[i])) { reject('connectivity: the partition of terminals changed'); continue; }
          const movedAll = moves.flatMap((m) => m.ids).concat(ids);
          if (structureKey(doc.state, movedAll) !== structBefore(movedAll)) { reject('structure: something other than a position changed'); continue; }
          const v = violationKeys(doc.state, registry, bodyOf, domainViolations), bad = newViolation(viol, v);
          if (bad) { reject(`violation: ${bad}`); continue; }
          const next = barDrawingScore(doc.state, registry, bodyOf);
          if (next > score) { reject(`worse: ${Math.round(score)} -> ${Math.round(next)}`); continue; }
          score = next; viol = v; moves.push({id: c.id, dx, dy, ids});
        } catch (e) { reject(`error: ${e?.message ?? e}`); }
      }
    }
  }
  return {moves: moves.map(({ids, ...m}) => m), rejected, before, after: score, state: doc.state, identity: busbarIdentityDiff(sigBefore, busbarSignature(doc.state, registry))};
}
