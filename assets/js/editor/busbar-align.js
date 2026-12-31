// Alignment of busbars that are almost in the same column or row (stage B4, part 2 of docs/BARRAMENTOS-PLANO.md). A PLANNER, not a command: it works on a copy of the
// document, moves only the bars that are close to a common coordinate onto it, and keeps a move only if the drawing does not get worse and the identity of every bar
// is preserved (editor/busbar-identity.js). Nothing is applied to the document it receives and nothing calls it from the interface yet: the person applies a plan.
//
// What it does not do: insert, remove, rotate or resize a bar; move any component other than a bar and the leaves that hang only from it (the other wires follow the bar as in the editor, and a move that would leave a slanted wire is refused); touch the
// `bases` data (it is anchored to the pins of the components); read voltage bases (bars are grouped by geometry alone, and the caller may filter the bars it passes).
// Shared by the editors: the body of a symbol comes from the caller (`bodyOf`), as in `analyzeWires`.
import {createDocument} from './document.js?v=1.1.183';
import {createCommandStack} from './commands.js?v=1.1.183';
import {analyzeWires, wireQualityScore, wirePaths} from './wire-quality.js?v=1.1.183';
import {barAxes, barParallelClose} from './bar-clearance.js?v=1.1.183';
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

/** Clusters of values where consecutive sorted values differ by at most `tolerance`: [[{id, v}]], only clusters with two or more distinct values. */
function clusters(items, tolerance) {
  const sorted = [...items].sort((a, b) => a.v - b.v || (a.id < b.id ? -1 : 1)), out = [];
  let cur = [];
  for (const it of sorted) {
    if (cur.length && it.v - cur[cur.length - 1].v > tolerance) { out.push(cur); cur = []; }
    cur.push(it);
  }
  if (cur.length) out.push(cur);
  return out.filter((c) => new Set(c.map((x) => x.v)).size > 1);
}
const median = (vs) => { const s = [...vs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : s[m - 1]; };   // the lower median: a coordinate that exists

/**
 * @param {object} state  editor document state (never modified)
 * @param {object} registry
 * @param {{bodyOf?:Function, tolerance?:number, only?:string[]}} [opts]  `tolerance` px (default 80): bars whose axes differ by no more than this between neighbours are one column
 *   (vertical bars) or one row (horizontal); `only`: ids of the bars that may move
 * @returns {{moves:{id:string,dx:number,dy:number}[], rejected:{id:string,reason:string}[], before:number, after:number, state:object, identity:string[]}}
 *   `state` is the document after the accepted moves (a preview; the input is untouched); `identity` is empty when every bar keeps its identity.
 */
export function planBusbarAlign(state, registry, {bodyOf, tolerance = 80, only = null} = {}) {
  const doc = createDocument({registry, domain: state.domain ?? null, state}), stack = createCommandStack(doc);
  const sigBefore = busbarSignature(doc.state, registry), before = barDrawingScore(doc.state, registry, bodyOf);
  const moves = [], rejected = [];
  let score = before;
  const axes = barAxes(doc.state, registry).filter((a) => a.a.x === a.b.x || a.a.y === a.b.y);
  for (const vertical of [true, false]) {
    const group = axes.filter((a) => (a.a.x === a.b.x) === vertical && (!only || only.includes(a.id)));
    for (const cl of clusters(group.map((a) => ({id: a.id, v: vertical ? a.a.x : a.a.y})), tolerance)) {
      const target = Math.round(median(cl.map((c) => c.v)) / GRID) * GRID;
      for (const c of cl) {
        if (c.v === target) continue;
        const d = target - c.v, dx = vertical ? d : 0, dy = vertical ? 0 : d;
        const snapshot = doc.state;
        stack.moveComponents([c.id, ...leavesOf(doc.state, c.id)], dx, dy);
        const next = barDrawingScore(doc.state, registry, bodyOf), diff = busbarIdentityDiff(sigBefore, busbarSignature(doc.state, registry));
        if (diff.length) { stack.undo(); rejected.push({id: c.id, reason: `identity: ${diff[0]}`}); continue; }
        if (next > score) { stack.undo(); rejected.push({id: c.id, reason: `worse: ${Math.round(score)} -> ${Math.round(next)}`}); continue; }
        void snapshot;
        score = next; moves.push({id: c.id, dx, dy});
      }
    }
  }
  return {moves, rejected, before, after: score, state: doc.state, identity: busbarIdentityDiff(sigBefore, busbarSignature(doc.state, registry))};
}
