// Shared automatic layout + routing of editor documents (docs/VISUAL-EDITOR.md "Auto-layout", docs/FAST-SIM-TEXT.md section 3).
// Pure module (no DOM, no domain knowledge): given an editor registry (descriptors with port offsets) and a NETLIST (components with
// port -> net name) it produces an `eevl-editor-document` whose nets, computed by the editor's own `computeNets`, are exactly the
// netlist's connectivity (asserted; a mismatch throws). It can also work incrementally on top of a previous document.
//
// Method (reuse decision and evidence: docs/VISUAL-EDITOR.md, tests/fastsim-autolayout.test.mjs):
//  - Placement: signal-flow layering (left -> right). Directed edges = signal nets (driver -> consumers) plus, inside every physical
//    cluster, the BFS tree from a seed (sources first); back edges of cycles are dropped by a DFS (feedback). Columns = longest path;
//    rows are ordered by barycentre sweeps and aligned on the pins of their neighbours. Everything snaps to the 10 px grid.
//  - Reference nets (ground): every pin gets its own ground symbol (a pool of the netlist's ground components is reused first).
//  - Long, backward or crossing nets use net labels (domain label types found in the registry: net_label/th_label, goto/from).
//  - Routing: `GridRouter` (A* on a 10 px grid, bend/crossing/near-body penalties, tree growth per net, junctions at branches) was the
//    generator of the FastSim examples (scripts/build-fastsim-examples.mjs) and is the default; `router: 'pair'` connects the pins of a
//    net pair by pair with the editor's `routeOrthogonal` (view/wire-route.js, which reuses schematic/routing.js `routePair`).
//  - Incremental mode: components that exist in `previous` keep their placement (unless `positions` says otherwise); nets whose pins,
//    placements and wiring are unchanged keep their wires, junctions and labels; only the other nets are removed and re-routed.
import {FORMAT, FORMAT_VERSION, fromJSON, computeNets, componentPorts as allPorts, transformPoint, transformVector, endpointPosition, placementAfter} from './document.js?v=1.1.183';
/** Ports the automatic layout may use: the pins a busbar has only for wiring by hand (`manual`) are left out. */
const componentPorts = (registry, c) => allPorts(registry, c).filter((p) => !p.manual);
import {splitSharedRuns, branchReport} from './wire-junctions.js?v=1.1.183';
import {routeOrthogonal} from './view/wire-route.js?v=1.1.183';
import {ROUTING_RANK as CLASS_RANK, ROUTING_COST, crossingCost, labelCost, preferLabels, routingClass} from './routing-policy.js?v=1.1.183';
import {findPowerBridges, findPassiveBranches, passiveBranchSlots, findDcDcConverters} from './routing-topology.js?v=1.1.183';
import {planConverterLadder, ladderWires, converterRelations, converterWireRelations} from './routing-converters.js?v=1.1.183';
import {textZones, labelsOnText} from './late-labels.js?v=1.1.183';
import {analyzeWires, hasUTurn, isLateRoutingSymbol} from './wire-quality.js?v=1.1.183';
import {clearPinsFromWires, reorientRepair} from './wire-clearance.js?v=1.1.183';

const G_DEFAULT = 10;
const RETURN_MARGIN = 8; // grid steps that the return rail of a ladder may sit below its lowest pin before the extra drops stop counting as frame
/**
 * Routing profiles of the bounded candidates (docs/VISUAL-EDITOR.md "Auto-layout"). All of them obey the domain policy (routing order, forbidden
 * crossings, straight shafts); they differ in how the soft costs are balanced:
 *  leads / pinClear: protected pin corridors, and cells around a pin where no crossing is allowed; repair: hierarchical clearance pass; hybrid: labels per cluster of near pins;
 *  legible: long, backward or crossing nets take labels early, and bends / crossings weigh more against length; topology: bridge-aware placement; branches: series / parallel RLC rows;
 *  gap: horizontal / vertical distance between the bodies of the layered placement (default 150 / 80); reach and cluster scale the label distances with it.
 */
const PROFILES = Object.freeze({
  base: {},
  guarded: {leads: true, pinClear: 2, hybrid: true, repair: true, hardestFirst: true},
  legible: {legible: true, repair: true},
  legibleWide: {legible: true, leads: true, repair: true, gap: [180, 100], cluster: 1.2},
  legibleWider: {legible: true, leads: true, repair: true, gap: [240, 140], reach: 1.3, cluster: 1.5},
  topology: {topology: true, leads: true, hybrid: true, repair: true},
  topologyWide: {topology: true, sideBySide: true, leads: true, pinClear: 1, hybrid: true, repair: true},
  hierarchy: {hierarchy: true, leads: true, hybrid: true, repair: true},
  branches: {branches: true, leads: true, hybrid: true, repair: true},   // series / parallel RLC groups on shared horizontal rows (findPassiveBranches); fresh drawings only
});
/** Step costs of the legible profiles (a grid step is 10): the ratios the per-example ceilings were measured with. */
const LEGIBLE_WEIGHTS = Object.freeze({mechanical: {flatCross: 50, bend: 24}, power: {flatCross: 80, bend: 30}, thermal: {flatCross: 30, bend: 16}, signal: {flatCross: 25, bend: 14}});
/** Weights that compare finished drawings, in tenths of a grid step (the ratios of `wireQualityScore`, plus what a label costs the reader). */
export const LEGIBILITY = Object.freeze({throughBody: 500, nearPin: 150, crossing: 300, uTurn: 200, bend: 40, length: 2, nameLost: 300, label: Object.freeze({power: 120, thermal: 100, interface: 80, signal: 80, mechanical: 8000})});
const POWER_REACH = 1.25;   // a power net keeps its wire over a longer span than a control net
const SHAFT_CORNER = 200;   // a corner of a shaft of a gearbox that cannot be straight, in tenths of a grid step: as few as possible
/** Names that the editor gives by itself. Any other name was chosen by the user: only a label shows it, and a net drawn without one loses it when the text is written again. */
const AUTO_NET_NAME = /^n?\d+$/i;
const USER_NET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;   // an identifier of the text, of any length: the label carries it whole (what the label of the FastSim domain accepts, domains/fastsim.js)
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));
const snapTo = (v, g) => Math.round(v / g) * g;

/** Bounding box {x0,y0,x1,y1} of a component placed with (position, rotation, mirror); `size` = {W,H} of its body box. */
export function boxOf(c, size) {
  const y0 = size.y0 ?? 0, y1 = y0 + size.H;   // `y0`: the body does not start at the top of the symbol (a busbar is only its axis)
  const pts = [[0, y0], [size.W, y0], [0, y1], [size.W, y1]].map(([x, y]) => transformPoint({x, y}, c.rotation ?? 0, !!c.mirror, c.position));
  return {x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y))};
}
/** Position and outward direction (towards the nearest edge of the body box) of a port of a placed component. */
export function portExit(registry, c, port, box) {
  const pos = transformPoint(port.offset, c.rotation ?? 0, !!c.mirror, c.position);
  const dl = Math.abs(pos.x - box.x0), dr = Math.abs(pos.x - box.x1), dt = Math.abs(pos.y - box.y0), db = Math.abs(pos.y - box.y1), m = Math.min(dl, dr, dt, db);
  let dir = m === dl ? [-1, 0] : m === dr ? [1, 0] : m === dt ? [0, -1] : [0, 1];
  if (port.hidden && port.side) { const v = transformVector({t: {x: 0, y: -1}, b: {x: 0, y: 1}, l: {x: -1, y: 0}, r: {x: 1, y: 0}}[port.side], c.rotation ?? 0, !!c.mirror); dir = [v.x, v.y]; }   // a pin on a thin body leaves by its side
  return {pos, dir, edgeDistance: m};
}

/* ======================================================================================================================
 *  GridRouter: A* on a grid, one tree per net (moved from scripts/build-fastsim-examples.mjs, behaviour unchanged)
 * ==================================================================================================================== */
/** Cost of a step along a bar in the cells beside it (a wire parallel to a bar and less than two grid steps from it): larger than any detour. */
const BAR_HUG = 400;
const edgeKey = (i, j, a, b) => { const p = `${i},${j}`, q = `${a},${b}`; return p < q ? `${p}|${q}` : `${q}|${p}`; };

export class GridRouter {
  /**
   * @param registry editor registry
   * @param comps    editor components ({id,type,params,position,rotation,mirror}) = obstacles and pins
   * @param opts     {sizeOf(c)->{W,H}, grid=10, margin=160}
   */
  // `manualPins`: a script that wires the busbar by hand may use all of its pins (two of them share a point, one on each side)
  constructor(registry, comps, {sizeOf, grid = G_DEFAULT, margin = 160, manualPins = false, work = {expansions: 0}} = {}) {
    this.work = work;   // search effort, counted in expanded cells (never in time, so that the same input always gives the same drawing)
    this.registry = registry; this.portsOf = manualPins ? allPorts : componentPorts; this.G = grid; this.sizeOf = sizeOf; this.byId = new Map();
    const boxes = comps.map((c) => this.boxOf(c));
    const X0 = Math.min(...boxes.map((b) => b.x0)) - margin, X1 = Math.max(...boxes.map((b) => b.x1)) + margin;
    const Y0 = Math.min(...boxes.map((b) => b.y0)) - margin, Y1 = Math.max(...boxes.map((b) => b.y1)) + margin;
    this.ox = X0; this.oy = Y0; this.W = Math.ceil((X1 - X0) / grid) + 1; this.H = Math.ceil((Y1 - Y0) / grid) + 1;
    this.blocked = new Uint8Array(this.W * this.H); this.near = new Uint8Array(this.W * this.H);
    this.hug = new Uint8Array(this.W * this.H);   // cells beside a bar (a body that is only a line): 1 = along a horizontal bar, 2 = along a vertical one; running parallel there costs BAR_HUG
    this.corridors = new Map();          // cell -> pin-cell indices whose outward lead uses it
    this.pinCell = new Map();            // cell index -> {ref, dir, i, j, pos}
    this.pinRef = new Map();             // ref -> the same record (two pins of a busbar may share a cell)
    this.occ = new Map();                // cell index -> {net, h, v, node}
    this.nets = new Map();               // tag -> {refs, edges, cells}  (insertion order = routing order)
    this.crossings = 0;
    for (const c of comps) this.addBody(c);
  }
  boxOf(c) { return boxOf(c, this.sizeOf(c)); }
  idx(i, j) { return j * this.W + i; }
  toCell(p) { return [Math.round((p.x - this.ox) / this.G), Math.round((p.y - this.oy) / this.G)]; }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.W && j < this.H; }
  /** Registers a component: its body blocks cells, its ports become pin cells (entered only from outside). */
  addBody(c) {
    this.byId.set(c.id, c);
    const b = this.boxOf(c), [i0, j0] = this.toCell({x: b.x0, y: b.y0}), [i1, j1] = this.toCell({x: b.x1, y: b.y1});
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (this.inside(i, j)) this.blocked[this.idx(i, j)] = 1;
    for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) if (this.inside(i, j) && !this.blocked[this.idx(i, j)]) this.near[this.idx(i, j)] = 1;
    if (b.y1 === b.y0 || b.x1 === b.x0) {   // a bar: a wire may leave it or reach it across, but not run along it closer than two grid steps
      const horiz = b.y1 === b.y0;
      for (let j = j0 - (horiz ? 1 : 0); j <= j1 + (horiz ? 1 : 0); j++) for (let i = i0 - (horiz ? 0 : 1); i <= i1 + (horiz ? 0 : 1); i++) {
        if (this.inside(i, j) && !this.blocked[this.idx(i, j)] && (horiz ? j !== j0 : i !== i0)) this.hug[this.idx(i, j)] = horiz ? 1 : 2;
      }
    }
    for (const p of this.portsOf(this.registry, c)) {
      const {pos, dir, edgeDistance} = portExit(this.registry, c, p, b), [i, j] = this.toCell(pos);
      if (edgeDistance > 0) throw new Error(`${c.id}.${p.id}: pino fora da borda do símbolo`);
      const rec = {ref: `${c.id}.${p.id}`, dir, i, j, pos};
      if (this.pinCell.has(this.idx(i, j))) (this.shared ??= new Map()).set(this.idx(i, j), [this.pinCell.get(this.idx(i, j)), rec]);
      this.pinCell.set(this.idx(i, j), rec); this.pinRef.set(rec.ref, rec);
      for (let n = 1; n <= 2; n++) {
        const x = i + n * dir[0], y = j + n * dir[1];
        if (!this.inside(x, y)) break;
        const k = this.idx(x, y);
        this.corridors.set(k, [...(this.corridors.get(k) ?? []), this.idx(i, j)]);
      }
    }
  }
  pinPos(ref) {
    const [id, pid] = ref.split('.'), c = this.byId.get(id), p = c && this.portsOf(this.registry, c).find((q) => q.id === pid);
    if (!p) throw new Error(`pino inexistente ${ref}`);
    return transformPoint(p.offset, c.rotation ?? 0, !!c.mirror, c.position);
  }
  /** Occupies the cells of already existing wires (polylines of absolute points) so that new nets avoid them. `tag` must differ from routed tags. */
  addFixed(polylines, tag, kind = null) {
    for (const pts of polylines) {
      const cells = pts.map((p) => this.toCell(p));
      cells.forEach(([i, j], s) => {
        if (!this.inside(i, j)) return;
        const k = this.idx(i, j), o = this.occ.get(k) ?? {net: tag, h: false, v: false, node: false, kind};
        if (s === 0 || s === cells.length - 1 || o.net !== tag) o.node = true;
        const prev = cells[s - 1], next = cells[s + 1];
        if (prev && prev[0] !== i && prev[1] === j) o.h = true; if (prev && prev[1] !== j && prev[0] === i) o.v = true;
        if (next && next[0] !== i && next[1] === j) o.h = true; if (next && next[1] !== j && next[0] === i) o.v = true;
        if (prev && next && ((prev[0] !== next[0]) && (prev[1] !== next[1]))) o.node = true;
        this.occ.set(k, o);
        if (next) {   // walk the straight run between consecutive vertices
          const [a, b] = next, dx = Math.sign(a - i), dy = Math.sign(b - j);
          if ((dx === 0) !== (dy === 0)) for (let x = i + dx, y = j + dy; (x !== a || y !== b) && this.inside(x, y); x += dx, y += dy) {
            const kk = this.idx(x, y), q = this.occ.get(kk) ?? {net: tag, h: false, v: false, node: false, kind};
            if (q.net !== tag) q.node = true;
            if (dx !== 0) q.h = true; else q.v = true;
            this.occ.set(kk, q);
          }
        }
      });
    }
  }
  /** Cells index -> set of occupied flags are restored by `undo`; `routeNet` returns {ok, crossings, failed?}. */
  // `seed`: polylines (absolute points) already decided for this net by a placement template; the remaining pins are routed to them. A seed that is not free fails the net.
  routeNet(ni, refs, weights = null, seed = null) {
    const idx = (i, j) => this.idx(i, j), {occ, pinCell, blocked} = this;
    const pins = refs.map((ref) => ({ref, ...this.pinRef.get(ref)}));
    if (pins.some((p) => p.i === undefined)) throw new Error(`net ${ni}: pino não encontrado`);
    const mine = new Set(pins.map((p) => idx(p.i, p.j)));
    const tree = new Map(), edges = new Set(), journal = [];
    const mark = (i, j, axis, node) => {
      const k = idx(i, j), old = occ.get(k);
      journal.push([k, old ? {...old} : undefined]);
      const o = old ?? {net: ni, h: false, v: false, node: false, kind: weights?.kind};
      if (axis === 'h') o.h = true; else if (axis === 'v') o.v = true;
      if (node) o.node = true;
      occ.set(k, o); tree.set(k, [i, j]);
    };
    const fail = (pin) => { for (let n = journal.length - 1; n >= 0; n--) { const [k, old] = journal[n]; if (old) occ.set(k, old); else occ.delete(k); } return {ok: false, failed: pin}; };
    let crossings = 0, cost = 0, uTurn = false;
    for (const pts of seed ?? []) {
      const cells = pts.map((p) => this.toCell(p));
      for (let s = 1; s < cells.length; s++) {
        const [i0, j0] = cells[s - 1], [i1, j1] = cells[s], dx = Math.sign(i1 - i0), dy = Math.sign(j1 - j0), axis = dx ? 'h' : 'v';
        if (dx && dy) return fail(null);
        for (let i = i0, j = j0; ; i += dx, j += dy) {
          const k = idx(i, j), o = occ.get(k), end = (i === i0 && j === j0) || (i === i1 && j === j1);
          if (!this.inside(i, j) || ((blocked[k] || pinCell.has(k)) && !mine.has(k))) return fail(null);
          if (o && o.net !== ni) {
            if (end || o.node || o[axis] || (weights?.kind && o.kind && !Number.isFinite(crossingCost(weights.kind, o.kind)))) return fail(null);
            crossings++;
          }
          mark(i, j, axis, end);
          if (i === i1 && j === j1) break;
          edges.add(edgeKey(i, j, i + dx, j + dy)); cost += 10;
        }
      }
    }
    if (!tree.size) mark(pins[0].i, pins[0].j, null, true);
    const todo = (seed ? pins.filter((p) => !tree.has(idx(p.i, p.j))) : pins.slice(1)).sort((a, b) => (Math.abs(a.i - pins[0].i) + Math.abs(a.j - pins[0].j)) - (Math.abs(b.i - pins[0].i) + Math.abs(b.j - pins[0].j)));
    for (const pin of todo) {
      const path = this._search(pin, mine, tree, ni, weights);
      if (!path) return fail(pin);
      crossings += path.crossings; cost += path.cost;
      const cells = path.cells;
      uTurn ||= hasUTurn(cells.map(([x, y]) => ({x, y})));
      for (let s = 0; s < cells.length; s++) {
        const [i, j] = cells[s], prev = cells[s - 1], next = cells[s + 1];
        const bend = prev && next && (prev[0] !== next[0] && prev[1] !== next[1]);
        const axes = [];
        for (const q of [prev, next]) if (q) axes.push(q[0] !== i ? 'h' : 'v');
        for (const a of axes) mark(i, j, a, false);
        if (bend || s === 0 || s === cells.length - 1) mark(i, j, null, true);
        if (next) edges.add(edgeKey(i, j, next[0], next[1]));
      }
    }
    this.nets.set(ni, {refs, edges, journal, crossings});
    this.crossings += crossings;
    return {ok: true, crossings, cost, uTurn};
  }
  /** Removes a routed net (restores the occupancy it changed). */
  undo(ni) {
    const n = this.nets.get(ni); if (!n) return;
    for (let k = n.journal.length - 1; k >= 0; k--) { const [c, old] = n.journal[k]; if (old) this.occ.set(c, old); else this.occ.delete(c); }
    this.crossings -= n.crossings ?? 0;
    this.nets.delete(ni);
  }
  _search(pin, mine, tree, ni, weights = null) {
    const CROSS = weights?.cross ?? 40, BEND = weights?.bend ?? 20, NEAR = weights?.near ?? 3;
    const {W, H, blocked, near, pinCell, occ} = this, idx = (i, j) => this.idx(i, j);
    const heap = [], push = (e) => { heap.push(e); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[k] = heap[p]; k = p; } heap[k] = e; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[k] = heap[c]; k = c; } heap[k] = last; } return top; };
    // flat tables shared by the searches of this router; a stamp marks the entries of the current one
    const states = W * H * 4, tables = (this.tables ??= {dist: new Float64Array(states), came: new Int32Array(states), stamp: new Uint32Array(states), search: 0});
    const {dist, came, stamp} = tables, search = ++tables.search;
    const target = [...tree.values()], xs=target.map(p=>p[0]), ys=target.map(p=>p[1]);
    const xmin=Math.min(...xs), xmax=Math.max(...xs), ymin=Math.min(...ys), ymax=Math.max(...ys);
    const h = (i,j) => weights?.kind ? 10*(Math.max(xmin-i,0,i-xmax)+Math.max(ymin-j,0,j-ymax)) : 0;
    const dirIdx = DIRS.findIndex((d) => d[0] === pin.dir[0] && d[1] === pin.dir[1]);
    const startKey = (pin.j * W + pin.i) * 4 + dirIdx;
    dist[startKey] = 0; stamp[startKey] = search;
    push([h(pin.i,pin.j), startKey, pin.i, pin.j, dirIdx, 0, 0]);
    let expanded = 0;
    const limit = this.work.expansions > ROUTING_BUDGET ? SHORT_SEARCH : FULL_SEARCH;
    while (heap.length) {
      this.work.expansions++;
      if (weights?.kind && ++expanded > limit) return null; // bounded automatic search; validated alternatives may be tried
      const [, sk, i, j, d, cr, cost] = pop();
      if (dist[sk] < cost) continue;
      const here = idx(i, j), atStart = sk === startKey;
      if (!atStart && tree.has(here)) {
        const cells = [[i, j]];
        let k = sk;
        while (k !== startKey) { k = came[k]; cells.push([Math.floor(k / 4) % W, Math.floor(Math.floor(k / 4) / W)]); }
        cells.reverse();
        const out = cells.filter((c, s) => s === 0 || c[0] !== cells[s - 1][0] || c[1] !== cells[s - 1][1]);
        return {cells: out, crossings: cr, cost};
      }
      for (let nd = 0; nd < 4; nd++) {
        if (atStart && nd !== dirIdx) continue;                          // leave the pin outward
        if (nd === (d + 2) % 4 || (weights?.kind === 'mechanical' && !weights.corners && nd !== d)) continue;                                // no U-turn
        const ni2 = i + DIRS[nd][0], nj = j + DIRS[nd][1];
        if (ni2 < 0 || nj < 0 || ni2 >= W || nj >= H) continue;
        const nidx = idx(ni2, nj);
        let step = 10, ncr = cr;
        const pc = pinCell.get(nidx);
        if (weights?.protectLeads && pc && !mine.has(nidx)) continue;
        if (weights?.protectLeads && this.corridors.get(nidx)?.some(k => !mine.has(k))) step += 240;
        if (blocked[nidx]) {
          if (!(pc && mine.has(nidx))) continue;
          if (!(pc.dir[0] === -DIRS[nd][0] && pc.dir[1] === -DIRS[nd][1]) && !(this.shared?.get(nidx) ?? []).some((q) => q.dir[0] === -DIRS[nd][0] && q.dir[1] === -DIRS[nd][1])) continue;   // may enter a pin of this net only from its outward side
        }
        const o = occ.get(nidx);
        if (weights?.kind === 'mechanical' && tree.has(nidx) && o && (nd%2===0 ? o.v : o.h)) continue;
        if (o && o.net !== ni) {
          const axis = nd % 2 === 0 ? 'h' : 'v';
          if (o.node || (o.h && o.v) || (axis === 'h' ? o.h : o.v) || nd !== d) continue;   // cross straight, perpendicular, plain wire cells only
          if (weights?.pinClear && this._pinWithin(ni2, nj, weights.pinClear)) continue;   // a crossing next to a pin reads as a connection
          let cross = weights?.kind && o.kind ? crossingCost(weights.kind, o.kind) * 10 : CROSS;
          if (weights?.flatCross && Number.isFinite(cross)) cross = weights.flatCross;   // forbidden crossings stay forbidden
          if (!Number.isFinite(cross)) continue;
          step += cross; ncr++;
        }
        if (this.hug[nidx] && (this.hug[nidx] === 1) === (nd % 2 === 0)) step += BAR_HUG;   // moving along the bar, beside it
        if (near[nidx]) step += NEAR;
        if (weights?.kind && !weights.flatCross) {
          const alongX = nd % 2 === 0;   // a foreign wire running beside this one
          for (let side = -1; side <= 1; side += 2) {
            const x = alongX ? ni2 : ni2 + side, y = alongX ? nj + side : nj, q = this.inside(x, y) ? occ.get(idx(x, y)) : undefined;
            if (q && q.net !== ni && (alongX ? q.h : q.v)) { step += NEAR; break; }
          }
        }
        if (nd !== d && !atStart) step += BEND;
        if (weights?.forward && nd === 0) step += 5; // search runs from consumer back to the driver
        const nk = nidx * 4 + nd, nc = cost + step;
        if (stamp[nk] === search && dist[nk] <= nc) continue;
        if (occ.get(idx(i, j))?.net !== undefined && occ.get(idx(i, j)).net !== ni && nd !== d) continue;   // leaving a crossed cell: continue straight
        dist[nk] = nc; came[nk] = sk; stamp[nk] = search;
        push([nc+h(ni2,nj), nk, ni2, nj, nd, ncr, nc]);
      }
    }
    return null;
  }
  /** True when a pin cell lies within `r` cells (Chebyshev) of (i, j). */
  _pinWithin(i, j, r) {
    for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) if (this.inside(a, b) && this.pinCell.has(this.idx(a, b))) return true;
    return false;
  }
  /** Wires and junctions of the routed nets (in routing order). Ids continue from `wireStart` / `junctionStart`. */
  build({wireStart = 0, junctionStart = 0} = {}) {
    const {G, ox, oy} = this, idx = (i, j) => this.idx(i, j);
    const wires = [], junctions = [];
    let jn = junctionStart;
    for (const [, net] of this.nets) {
      const edges = net.edges;
      if (!edges.size) continue;
      const adj = new Map();
      const add = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
      for (const e of edges) { const [a, b] = e.split('|'); add(a, b); add(b, a); }
      const pinAt = new Map(net.refs.map((ref) => { const p = this.pinRef.get(ref); return [`${p.i},${p.j}`, ref]; }));
      const special = new Set([...pinAt.keys()]);
      for (const [c, ns] of adj) if (ns.size >= 3) special.add(c);
      for (const [c, ns] of adj) if (ns.size === 1 && !special.has(c)) throw new LayoutError('routing', `ponta solta em ${c}`);
      const endpointOf = new Map();
      const ep = (cell) => {
        if (pinAt.has(cell)) { const [cid, pid] = pinAt.get(cell).split('.'); return {componentId: cid, portId: pid}; }
        if (!endpointOf.has(cell)) { const [i, j] = cell.split(',').map(Number); const id = `J${++jn}`; junctions.push({id, position: {x: ox + i * G, y: oy + j * G}}); endpointOf.set(cell, {junctionId: id}); }
        return endpointOf.get(cell);
      };
      const exactOff = (cell) => {   // pin whose exact position is off the router grid: the wire first runs along the edge to the cell centre
        const ref = pinAt.get(cell); if (!ref) return null;
        const exact = this.pinPos(ref), [i, j] = cell.split(',').map(Number), c = {x: ox + i * G, y: oy + j * G};
        return exact.x === c.x && exact.y === c.y ? null : c;
      };
      const seen = new Set();
      for (const start of special) {
        for (const nb of adj.get(start) ?? []) {
          if (seen.has(`${start}>${nb}`)) continue;
          const chain = [start, nb];
          seen.add(`${start}>${nb}`);
          while (!special.has(chain.at(-1))) {
            const cur = chain.at(-1), nxt = [...adj.get(cur)].find((x) => x !== chain.at(-2));
            chain.push(nxt);
          }
          seen.add(`${chain.at(-1)}>${chain.at(-2)}`);
          const pts = chain.map((s) => s.split(',').map(Number));
          const verts = [];
          for (let s = 1; s < pts.length - 1; s++) {
            const a = pts[s - 1], b = pts[s], c = pts[s + 1];
            if ((a[0] - b[0]) * (c[1] - b[1]) - (a[1] - b[1]) * (c[0] - b[0]) !== 0) verts.push({x: ox + b[0] * G, y: oy + b[1] * G});
          }
          const s0 = exactOff(chain[0]), s1 = exactOff(chain.at(-1));
          if (s0) verts.unshift(s0);
          if (s1) verts.push(s1);
          wires.push({from: ep(chain[0]), to: ep(chain.at(-1)), vertices: verts});
        }
      }
    }
    wires.forEach((w, k) => { w.id = `W${wireStart + k + 1}`; });
    return {wires: wires.map((w) => ({id: w.id, from: w.from, to: w.to, vertices: w.vertices})), junctions, stats: {crossings: this.crossings}};
  }
}

/* ======================================================================================================================
 *  Metrics and checks
 * ==================================================================================================================== */
/** {wires, junctions, length, bends, crossings}: crossings = proper intersections of wires of different nets (not at ends). */
export function layoutMetrics(state, registry) {
  const nets = computeNets(state, registry), netOf = new Map();
  for (const n of nets) for (const w of n.wires) netOf.set(w, n.id);
  const polys = state.wires.map((w) => ({id: w.id, net: netOf.get(w.id) ?? w.id, pts: [endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)]}));
  const segs = [];
  let length = 0, bends = 0;
  for (const p of polys) {
    let prevDir = null;
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], b = p.pts[i];
      if (a.x === b.x && a.y === b.y) continue;
      length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const dir = a.x === b.x ? 'v' : 'h';
      if (prevDir && prevDir !== dir) bends++;
      prevDir = dir;
      segs.push({net: p.net, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), h: dir === 'h'});
    }
  }
  let crossings = 0;
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.net === b.net || a.h === b.h) continue;
    const H = a.h ? a : b, V = a.h ? b : a;
    if (V.x0 > H.x0 && V.x0 < H.x1 && H.y0 > V.y0 && H.y0 < V.y1) crossings++;
  }
  // pins of one net that lie on a wire of another net (they read as a connection)
  let pinsOnWire = 0;
  const pinNet = new Map();
  for (const n of nets) for (const r of n.ports) pinNet.set(`${r.componentId}.${r.portId}`, n.id);
  for (const c of state.components) for (const port of componentPorts(registry, c)) {
    const at = transformPoint(port.offset, c.rotation, c.mirror, c.position), own = pinNet.get(`${c.id}.${port.id}`);
    if (segs.some((g) => g.net !== own && at.x >= g.x0 && at.x <= g.x1 && at.y >= g.y0 && at.y <= g.y1)) pinsOnWire++;
  }
  return {wires: state.wires.length, junctions: state.junctions.length, length, bends, crossings, pinsOnWire};
}
/** Routing class of a port: 'power' (electrical domain), 'mechanical', 'thermal' or 'signal'. Power wires are routed first and bend / cross least. */
export const portClass = routingClass;
/** Per class of net {length, bends} and crossings by pair of classes ('power-signal'...), from the document state (metrics by priority class). */
export function layoutMetricsByClass(state, registry) {
  const nets = computeNets(state, registry), cls = new Map(), byId = new Map(state.components.map((c) => [c.id, c])), labelCounts = {};
  for (const n of nets) {
    const ranks = n.ports.map((r) => { const c = byId.get(r.componentId), pt = c && componentPorts(registry, c).find((q) => q.id === r.portId); return pt && pt.kind !== 'any' ? portClass(pt) : 'signal'; });
    const best = ranks.sort((a, b) => CLASS_RANK[a] - CLASS_RANK[b])[0] ?? 'signal';
    for (const w of n.wires) cls.set(w, best);
    const labels = new Set(n.ports.map(p=>p.componentId).filter(id=>registry.getType(byId.get(id).type).netLabel));
    labelCounts[best] = (labelCounts[best] ?? 0) + labels.size;
  }
  const out = {}, segs = [], bump = (k) => (out[k] ??= {length: 0, bends: 0, uTurns: 0});
  const netOf = new Map(); for (const n of nets) for (const w of n.wires) netOf.set(w, n.id);
  for (const w of state.wires) {
    const k = cls.get(w.id) ?? 'signal', pts = [endpointPosition(state, registry, w.from), ...w.vertices, endpointPosition(state, registry, w.to)];
    let prev = null, prevVector = null, prevPrevVector = null;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.x === b.x && a.y === b.y) continue;
      bump(k).length += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const h = a.y === b.y;
      if (prev !== null && prev !== h) bump(k).bends++;
      const v={x:Math.sign(b.x-a.x),y:Math.sign(b.y-a.y)};
      if (prevPrevVector && (v.x*prevPrevVector.x+v.y*prevPrevVector.y)<0 && prevVector.x*v.x+prevVector.y*v.y===0) bump(k).uTurns++;
      prevPrevVector=prevVector; prevVector=v; prev = h;
      segs.push({net: netOf.get(w.id) ?? w.id, k, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y), h});
    }
  }
  const crossings = {};
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const a = segs[i], b = segs[j];
    if (a.net === b.net || a.h === b.h) continue;
    const H = a.h ? a : b, V = a.h ? b : a;
    if (V.x0 > H.x0 && V.x0 < H.x1 && H.y0 > V.y0 && H.y0 < V.y1) { const key = [a.k, b.k].sort((x, y) => CLASS_RANK[x] - CLASS_RANK[y]).join('-'); crossings[key] = (crossings[key] ?? 0) + 1; }
  }
  return {classes: out, crossings, labels: labelCounts};
}
/** Failure of one drawing attempt, told apart by `code`: 'domain-geometry', 'connectivity', 'routing' or 'placement'. Any other exception is a defect of the program and is not caught. */
export class LayoutError extends Error {
  constructor(code, message, details = undefined) { super(`auto-layout: ${message}`); this.name = 'LayoutError'; this.code = code; if (details !== undefined) this.details = details; }
}
/** True for a component that turns the direction of a shaft (descriptor flag `gear`, a gearbox): only the shafts that reach one may have corners. */
const isGear = (registry, c) => registry.getType(c.type).gear === true;
/**
 * Hard constraints of the wires in `newIds` that the drawing breaks: [{code: 'shaft-bent'|'forbidden-crossing', wires, classes, at?: {x, y}, where two wires meet}].
 * A shaft (mechanical net) is one straight line. Only a net that reaches a gearbox may have corners; it is still a shaft, and nothing may cross it.
 */
export function domainViolations(state, registry, newIds = new Set(state.wires.map(w => w.id))) {
  const geared = new Set(), out = [];
  const byId = new Map(state.components.map(c => [c.id,c])), cls = new Map(), netOf = new Map();
  for (const n of computeNets(state, registry)) {
    const kinds = n.ports.map(p => componentPorts(registry, byId.get(p.componentId)).find(q => q.id === p.portId)).filter(p => p && p.kind !== 'any').map(portClass);
    const k = kinds.sort((a,b) => CLASS_RANK[a]-CLASS_RANK[b])[0] ?? 'signal', gear = n.ports.some(p => isGear(registry, byId.get(p.componentId)));
    for (const id of n.wires) { cls.set(id,k); netOf.set(id,n.id); if (gear) geared.add(id); }
  }
  const segments = [];
  for (const w of state.wires) {
    const k = cls.get(w.id) ?? 'signal', pts = [endpointPosition(state,registry,w.from), ...w.vertices, endpointPosition(state,registry,w.to)];
    if (newIds.has(w.id) && k === 'mechanical' && !geared.has(w.id) && !pts.every(p => p.x === pts[0].x) && !pts.every(p => p.y === pts[0].y)) out.push({code: 'shaft-bent', wires: [w.id], classes: [k]});
    for (let i=1;i<pts.length;i++) {
      const a=pts[i-1],b=pts[i]; if (a.x===b.x && a.y===b.y) continue;
      segments.push({id:w.id,k,net:netOf.get(w.id),a,b,x0:Math.min(a.x,b.x),x1:Math.max(a.x,b.x),y0:Math.min(a.y,b.y),y1:Math.max(a.y,b.y)});
    }
  }
  for (let i=0;i<segments.length;i++) for(let j=i+1;j<segments.length;j++) {
    const a=segments[i],b=segments[j];
    if (!newIds.has(a.id)&&!newIds.has(b.id)) continue;
    const own = a.net===b.net;   // two wires of one shaft that meet at an angle are a corner too
    if (own && (a.id===b.id || a.k!=='mechanical' || geared.has(a.id) || ((a.a.x===a.b.x)===(b.a.x===b.b.x)))) continue;
    if (Number.isFinite(crossingCost(a.k,b.k))) continue;
    const side=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
    if (a.x0<=b.x1 && b.x0<=a.x1 && a.y0<=b.y1 && b.y0<=a.y1 &&
      side(a.a,a.b,b.a)*side(a.a,a.b,b.b)<=0 && side(b.a,b.b,a.a)*side(b.a,b.b,a.b)<=0) out.push({code: own ? 'shaft-bent' : 'forbidden-crossing', wires: [a.id,b.id], classes: [a.k,b.k], at: meetingPoint(a,b)});
  }
  return out;
}
/** Where two segments that touch meet; for two that run one over the other, the start of the common stretch. */
function meetingPoint({a, b, ...s}, {a: c, b: d, ...t}) {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y, den = ux * vy - uy * vx;
  if (!den) return {x: Math.max(s.x0, t.x0), y: Math.max(s.y0, t.y0)};
  const k = ((c.x - a.x) * vy - (c.y - a.y) * vx) / den;
  return {x: Math.round(a.x + k * ux), y: Math.round(a.y + k * uy)};
}
/** Throws LayoutError 'domain-geometry' when a new wire breaks a hard constraint (see `domainViolations`). */
export function assertDomainGeometry(state, registry, newIds) {
  const list = domainViolations(state, registry, newIds), v = list[0];
  if (v) throw new LayoutError('domain-geometry', v.code === 'shaft-bent' ? `eixo mecânico não retilíneo (${v.wires[0]})` : `cruzamento proibido (${v.classes.join('/')}, ${v.wires.join('/')})`, list);
}
/**
 * The hard constraints a drawing breaks, each with a `key` that does not depend on the ids of the wires (the kind of the violation and the pins of
 * the nets), the components on those nets and the wires. Two drawings of one circuit are compared by it: what a drawing already had is told apart
 * from what a change would add. A crossing at a corner or at a junction, met by several segments, is one crossing.
 */
export function drawingViolations(state, registry) {
  const list = domainViolations(state, registry);
  if (!list.length) return [];
  const byId = new Map(state.components.map(c => [c.id, c])), of = new Map();
  for (const n of computeNets(state, registry)) {
    const pins = n.ports.filter(p => !registry.getType(byId.get(p.componentId).type).netLabel);
    for (const id of n.wires) of.set(id, {key: pins.map(p => refOf(p.componentId, p.portId)).sort().join(' '), components: pins.map(p => p.componentId)});
  }
  const seen = new Set();
  return list.map(v => {
    const nets = v.wires.map(id => of.get(id)).filter(Boolean);
    return {...v, nets: nets.map(n => n.key.split(' ').slice(0, 3).join('–')), key: `${v.code}: ${[...new Set(nets.map(n => n.key))].sort().join(' x ')}`, components: [...new Set(nets.flatMap(n => n.components))]};
  }).filter(v => { if (v.code !== 'forbidden-crossing') return true; const k = `${v.key} @${v.at.x},${v.at.y}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
/**
 * The violations of `now` that `before` did not have (lists of `drawingViolations`). Two nets that already crossed may go on crossing, there or
 * elsewhere, but not more times: each old crossing accounts for one. A shaft that was already bent may stay bent.
 */
export function newViolations(before, now) {
  const same = (a, b) => a.code === b.code && (a.key === b.key || a.wires.join(' ') === b.wires.join(' ')), used = new Set(), left = new Set(now);
  const place = (v) => (v.at ? `${v.at.x},${v.at.y}` : '');
  for (const exact of [true, false]) for (const v of [...left]) {
    const old = before.find((o) => same(o, v) && (v.code === 'shaft-bent' || (!used.has(o) && (!exact || place(o) === place(v)))));
    if (old) { used.add(old); left.delete(v); }
  }
  return [...left];
}
/** Pairs of components whose body boxes (inflated by `margin`) overlap. */
export function bodyOverlaps(state, registry, sizeOf, margin = 0) {
  const boxes = state.components.map((c) => ({id: c.id, ...boxOf(c, sizeOf(c))})), out = [];
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
    const p = boxes[a], q = boxes[b];
    if (p.x0 < q.x1 + margin && q.x0 < p.x1 + margin && p.y0 < q.y1 + margin && q.y0 < p.y1 + margin) out.push([p.id, q.id]);
  }
  return out;
}

/* ======================================================================================================================
 *  autoLayout
 * ==================================================================================================================== */
const defaultSize = (registry) => (c) => {
  const ps = componentPorts(registry, c);
  return {W: Math.max(20, ...ps.map((p) => p.offset.x)), H: Math.max(20, ...ps.map((p) => p.offset.y))};
};
/** A port that joins conductors (electrical, or a grouped port): its nets have no driver. */
const isPhysical = (port) => port.kind === 'electrical' || port.kind === 'bundle';
const refOf = (id, port) => `${id}.${port}`;
const dist1 = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function findLabelTypes(registry) {
  const phys = new Map(); let goto = null, from = null, anyT = null;
  for (const t of registry.typeNames()) {
    const d = registry.getType(t);
    if (!d.netLabel || d.dynamicPorts || d.ports.length !== 1) continue;
    const p = d.ports[0];
    if (p.kind === 'any') { if (!anyT) anyT = t; }
    else if (p.kind === 'electrical') { if (!phys.has(p.domain)) phys.set(p.domain, t); }
    else if (p.kind === 'signal-in' && p.relay && !goto) goto = t;
    else if (p.kind === 'signal-out' && p.relay && !from) from = t;
  }
  if (anyT) {   // one wildcard label serves every kind
    return {phys: {get: (dom) => phys.get(dom) ?? anyT, has: (dom) => phys.has(dom) || !!anyT}, goto: goto ?? anyT, from: from ?? anyT};
  }
  return {phys, goto, from};
}

/** Parameters of a component of `type`: the descriptor's defaults overridden by `given`, coerced to the declared types (text stays text). */
export function completeParams(registry, type, given = {}) {
  const d = registry.getType(type), out = {};
  for (const [k, s] of Object.entries(d.params ?? {})) {
    const v = given?.[k] ?? s.default;
    out[k] = s.type === 'integer' || s.type === 'number' ? Number(v) : s.type === 'boolean' ? (typeof v === 'string' ? !['', '0', 'false'].includes(v.trim().toLowerCase()) : !!v) : String(v);   // text models write booleans as 1 / 0
  }
  return out;
}

/**
 * autoLayout({registry, netlist, previous, positions, options}) -> {document, stats, warnings}
 *
 * netlist:   {components:[{id, type, params, ports:{portId: netName}}]} with editor types and text params. Net names are free strings.
 * previous:  an `eevl-editor-document` (JSON) to update incrementally, or null.
 * positions: {id: {x, y, rotation?, mirror?}} placements imposed by the caller (the text `layout` section); they win over `previous`.
 * options:   {grid=10, sizeOf(c)->{W,H}, router:'grid'|'pair', groundTypes:{electrical,mechanical,thermal} (editor types of ground symbols per
 *             port domain), referenceNames:[names of reference nets, e.g. '0'], labelThreshold=420 (Manhattan span above which a net gets
 *             labels), maxCrossings=2, seedPriority(c)->number, domain, meta,
 *             orient=true (false: skip the orientation attempt; components keep rotation 0 and no mirror; the oriented layout wins only when its length + bends + crossings score is lower), namedNets: Set of net names drawn only with labels of exactly that name, even with a single pin (the net is published
 *             elsewhere under that name, e.g. by a component without a pin); names that cannot take a label are routed normally}
 * stats:     {components, placed, kept, nets, netsKept, netsRouted, labelsAdded, wiresKept, wires, junctions, crossings, length, bends}
 */
/** Deterministic complete-link clusters: every pair of pins in a cluster fits the local span.
 * A driver is processed first and never merged with another driver. */
export function clusterLabelPins(pins, positionOf, maxSpan) {
  const ordered = [...pins].sort((a,b)=>Number(b.port.kind==='signal-out')-Number(a.port.kind==='signal-out'));
  const groups = [];
  const distance = (a,b) => {const p=positionOf(a),q=positionOf(b);return Math.abs(p.x-q.x)+Math.abs(p.y-q.y);};
  for (const pin of ordered) {
    const candidates = groups.filter(g=>!(pin.port.kind==='signal-out' && g.some(p=>p.port.kind==='signal-out')) &&
      g.every(p=>distance(p,pin)<=maxSpan));
    candidates.sort((a,b)=>Math.max(...a.map(p=>distance(p,pin)))-Math.max(...b.map(p=>distance(p,pin))));
    if(candidates.length) candidates[0].push(pin); else groups.push([pin]);
  }
  return groups;
}

const SMALL_NETLIST = 32;   // components: up to here every profile is tried; beyond, only the widest one (it is also the one that wins on the big examples)
const GOOD_BENDS = 4;       // a drawing without defects, crossings, U-turns or lost names and with no more bends than this ends the search
const TEXT_REPAIR_EVALS = 40; // candidates evaluated by the whole late-label pass of one call
const ROUTING_BUDGET = 4e6; // cells expanded by one call (the examples need up to 1.2e6): beyond it each branch gets SHORT_SEARCH and no more profiles are tried
const FULL_SEARCH = 20000, SHORT_SEARCH = 2000;
const FINALISTS = {small: 8, big: 2};   // candidates that get the local repair
/** Lexicographic selection: never exchange an ambiguous electrical drawing for a shorter one. */
export function compareLayoutQuality(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
function measureLayout(state,registry,qualityBodyOf,G,stats,warnings,shaftsOpen,domainPolicy) {
  const m = layoutMetrics(state, registry);
  const byClass = layoutMetricsByClass(state, registry);
  let routingCost = m.length / G;
  for (const [k, v] of Object.entries(byClass.classes)) routingCost += v.bends * (Number.isFinite(ROUTING_COST[k].bend) ? ROUTING_COST[k].bend : 8000) + v.uTurns * (Number.isFinite(ROUTING_COST[k].uTurn) ? ROUTING_COST[k].uTurn : 8000);
  for (const [key, count] of Object.entries(byClass.crossings)) {
    const [a,b] = key.split('-'), cost = crossingCost(a,b);
    routingCost += count * (Number.isFinite(cost) ? cost : 8000);
  }
  routingCost += stats.labelCost ?? 0;
  if (!domainPolicy) routingCost = (m.length + 60*m.bends + 300*m.crossings) / 10;
  const quality = analyzeWires(state, registry, {bodyOf: qualityBodyOf}), branch = branchReport(state, registry);
  // Domain validity and connectivity already passed. Defects that misread as another circuit come first, in order; the rest (a wire over a body,
  // crossings, U-turns, bends, length, labels) is one weighted sum, so that no single measure is improved at any price.
  const ambiguous = quality.overlaps.length + branch.overlaps.length + branch.touches.length + branch.strayDots.length;
  const labels = Object.entries(stats.labelsAddedByClass ?? {}).reduce((sum, [k, n]) => sum + n * LEGIBILITY.label[k], 0);
  const legibility = LEGIBILITY.throughBody * quality.throughBody.length + LEGIBILITY.nearPin * quality.crossingsNearPin.length + LEGIBILITY.crossing * quality.crossings.length
    + LEGIBILITY.uTurn * quality.uTurns.length + LEGIBILITY.bend * quality.bends + LEGIBILITY.length * quality.length / G + labels + LEGIBILITY.nameLost * ((stats.namesUnshown ?? 0) + (stats.namesLost ?? 0));
  stats.ambiguousBy = {overlaps: quality.overlaps.length + branch.overlaps.length, touches: branch.touches.length, strayDots: branch.strayDots.length};
  Object.assign(stats, {routingCost, defects: [shaftsOpen, quality.pinsOnWire.length, quality.bodyOverlaps.length, quality.throughBody.length, ambiguous, quality.crossingsNearPin.length, warnings.length],
    uTurns: quality.uTurns.length, quality: [shaftsOpen, quality.pinsOnWire.length, quality.bodyOverlaps.length, ambiguous, warnings.length, legibility]});
  Object.assign(stats, {wires: m.wires, junctions: m.junctions, crossings: m.crossings, length: m.length, bends: m.bends, pinsOnWire: m.pinsOnWire, shaftsOpen, warnings: warnings.length});
}

/**
 * Preferred placement group from actual port semantics. The application supplies
 * widget roles; a machine with power and shaft ports is an interface, not two pieces.
 * Unknown/neutral symbols stay outside the classification.
 */
export function hierarchyGroup(ports, widgetRole) {
  if (widgetRole === 'widget-control' || widgetRole === 'widget-result') return widgetRole;
  const classes = new Set(ports.filter(p => p.kind !== 'any').map(portClass));
  if (classes.has('power') && classes.has('mechanical')) return 'interface';
  if (classes.has('power')) return 'power'; // includes dissipating switches
  if (classes.has('mechanical')) return 'mechanical';
  if (classes.has('thermal')) return 'thermal';
  return classes.has('signal') ? 'control' : null;
}
/** Label policy of the experimental hierarchy profile, per class: power and thermal labels may not increase, a mechanical label is never
 * acceptable; signal labels may grow by up to HIERARCHY_SIGNAL_LABELS and interface labels by up to HIERARCHY_INTERFACE_LABELS. */
export const HIERARCHY_SIGNAL_LABELS = 4;
/** Interface labels the candidate may add (maintainer decision): the price of keeping the widgets upright. */
export const HIERARCHY_INTERFACE_LABELS = 2;
/** Measures of the candidate against the baseline, each protected on its own (true = not worse). Never a weighted sum. */
export function hierarchyStatChecks(base, found) {
  const lab = (st, k) => st.labelsAddedByClass?.[k] ?? 0;
  const checks = {
    defects: found.defects.every((n,i) => n <= base.defects[i]),
    metrics: ['crossings','bends','uTurns','namesLost','namesUnshown'].every(k => (found[k] ?? 0) <= (base[k] ?? 0)),
    ambiguous: ['overlaps','touches','strayDots'].every(k => found.ambiguousBy[k] <= base.ambiguousBy[k]),
    lateBodyHits: (found.lateBodyHits ?? 0) <= (base.lateBodyHits ?? 0),
    quality: compareLayoutQuality(found.quality, base.quality) <= 0,
  };
  for (const k of ['power','thermal','mechanical']) checks['labels:'+k] = lab(found,k) <= lab(base,k);
  checks['labels:interface'] = lab(found,'interface') <= lab(base,'interface') + HIERARCHY_INTERFACE_LABELS;
  checks['labels:signal'] = lab(found,'signal') <= lab(base,'signal') + HIERARCHY_SIGNAL_LABELS;
  return checks;
}
// Mechanical spans the power/thermal rows, to their right and above control and widgets.
const WIDGET_LABEL_ROOM = 160;   // room for a net label between two widgets or between the commands and the results
const WIDGET_BANDS = ['power','interface','thermal','mechanical','control','signal'];   // the order in which the bands are laid out
const WIDGET_KEY_ORDER = (a, b) => a[0]-b[0] || a[1]-b[1] || a[2]-b[2];
const isWidgetBand = g => String(g).startsWith('widget-');
/**
 * The ordering key of each widget by the parts it connects to (docs/VISUAL-EDITOR.md, "Ordenação funcional dos widgets"). `nets` is the Map of nets of the layout (each with
 * `pins: [{comp, port}]`), `groupOf(id)` the band of a component and `positionOf(id)` its {x, y}. A COMMAND (a widget `signal-out` pin) is keyed by the part that it DRIVES: a
 * `signal-in` pin of a non-widget on the same net; a RESULT (a widget `signal-in` pin) by the part that it READS: a `signal-out` pin of a non-widget. There is no fallback: a net without a
 * complementary pin (only other inputs, only other widgets, a one-pin net) gives the widget no key, and a generic pin is never taken for a source or a destination. The key is
 * [band, y, x] of the earliest such part; a widget with several connected pins takes the smallest. One pass per net computes the smallest key of the drivers and of the readers
 * once, and each widget pin of the net reads it: O(pins + widgets).
 * @returns {Map<string, number[]>} widget id -> key (widgets without a key are absent)
 */
export function widgetOrderKeys(nets, groupOf, positionOf) {
  const keys = new Map();
  for (const n of nets.values()) {
    let drive = null, read = null;   // the smallest key of a part that READS the net (`signal-in`) and of one that DRIVES it (`signal-out`)
    const widgets = [];
    for (const p of n.pins) {
      const g = groupOf(p.comp.id);
      if (isWidgetBand(g)) { if (p.port.kind === 'signal-out' || p.port.kind === 'signal-in') widgets.push(p); continue; }
      if (p.port.kind !== 'signal-in' && p.port.kind !== 'signal-out') continue;
      const q = positionOf(p.comp.id), band = WIDGET_BANDS.indexOf(g), key = [band < 0 ? WIDGET_BANDS.length : band, q.y, q.x];
      if (p.port.kind === 'signal-in') { if (!read || WIDGET_KEY_ORDER(key, read) < 0) read = key; }
      else if (!drive || WIDGET_KEY_ORDER(key, drive) < 0) drive = key;
    }
    for (const w of widgets) {
      const key = w.port.kind === 'signal-out' ? read : drive;   // a command drives the readers of its net; a result reads the drivers of its net
      const old = keys.get(w.comp.id);
      if (key && (!old || WIDGET_KEY_ORDER(key, old) < 0)) keys.set(w.comp.id, key);
    }
  }
  return keys;
}
const HIERARCHY_ROW = {power: 0, interface: 0, thermal: 1, control: 2, 'widget-control': 3, 'widget-result': 3};
/** Count ordered pairs that do not follow the preferred bands. Mechanical spans
 * the power/thermal rows, so it is compared horizontally to both. */
export function hierarchyPenalty(components, groups, sizeOf) {
  const items = components.filter(c => groups.has(c.id)).map(c => {
    const b = boxOf(c, sizeOf(c));
    return {g: groups.get(c.id), x: (b.x0+b.x1)/2, y: (b.y0+b.y1)/2};
  });
  let violations = 0;
  for (const a of items) for (const b of items) {
    if (a === b) continue;
    const ra = HIERARCHY_ROW[a.g], rb = HIERARCHY_ROW[b.g];
    if (ra !== undefined && rb !== undefined && ra < rb && a.y >= b.y) violations++;
    if (a.g === 'widget-control' && b.g === 'widget-result' && a.x >= b.x) violations++;
    if (['power','thermal','interface'].includes(a.g) && b.g === 'mechanical' && a.x >= b.x) violations++;
    if (a.g === 'power' && b.g === 'interface' && a.x >= b.x) violations++;
    if (a.g === 'mechanical' && (b.g === 'control' || b.g.startsWith('widget-')) && a.y >= b.y) violations++;
  }
  return violations;
}
/** The single DC-DC converter that the netlist holds, recognized by connectivity and function (never by names), or null. */
function hierarchyConverter({registry, netlist, options = {}}) {
  // only the ELECTRICAL reference: a mechanical or thermal ground is not the return of a converter
  const electrical = options.groundTypes?.electrical, references = new Set(Array.from(options.referenceNames ?? [], String));
  const other = new Set(Object.entries(options.groundTypes ?? {}).filter(([d]) => d !== 'electrical').map(([, t]) => t));
  for (const c of netlist.components) if (electrical && c.type === electrical) for (const n of Object.values(c.ports ?? {})) references.add(String(n));
  const found = findDcDcConverters(netlist.components.filter(c => c.type !== electrical && !other.has(c.type)), {references: [...references]});
  void registry;
  return found.length === 1 ? found[0] : null;
}
/** The wire of a drawing as a polyline of world points, or null. */
function wirePolyline(state, registry, w) {
  const a = endpointPosition(state, registry, w.from), b = endpointPosition(state, registry, w.to);
  return a && b ? [a, ...(w.vertices ?? []), b] : null;
}
/**
 * Relations of the conventions of the ladder that a finished drawing satisfies, measured on the real pins, bodies AND wires (routing-converters.js): the positions
 * (eight relations) and what only the wires tell (a common return net with a continuous rail, one reference symbol, continuous trunks, no label on a power net).
 * `frame` is what the power nets of the converter cost in this drawing (bends and length of their wires), measured, never assumed.
 */
export function converterScore(result, {registry, netlist, options = {}}, conv) {
  const size = options.sizeOf ?? defaultSize(registry), state = fromJSON(result.document, registry).state, byId = new Map(state.components.map(c => [c.id, c]));
  const pinAt = (id, port) => { const c = byId.get(id), p = componentPorts(registry, c).find(q => q.id === port); return transformPoint(p.offset, c.rotation ?? 0, !!c.mirror, c.position); };
  const inLadder = new Set([...conv.chain.map(e => e.id), ...Object.values(conv.shunts).flat(2).map(p => p.id), ...conv.taps.map(t => t.id)]);
  const real = new Set(netlist.components.map(c => c.id));
  const others = state.components.filter(c => real.has(c.id) && !inLadder.has(c.id)).map(c => c.id);
  const grounds = new Set(Object.values(options.groundTypes ?? {}));
  try {
    const pos = converterRelations(conv, pinAt, id => boxOf(byId.get(id), size(byId.get(id))), others);
    const nets = computeNets(state, registry), wires = new Map(state.wires.map(w => [w.id, w]));
    const wire = converterWireRelations(conv, {pinAt, nets, pathOf: id => wirePolyline(state, registry, wires.get(id)), isGround: id => grounds.has(byId.get(id)?.type), boxOf: id => boxOf(byId.get(id), size(byId.get(id)))});
    // the controls and instruments are below the REAL return rail, not only below the pins
    const belowRail = wire.railY !== null && others.every(id => boxOf(byId.get(id), size(byId.get(id))).y0 >= wire.railY - 1);
    wire.results.push({name: 'control-below-return', ok: belowRail}); wire.total++; if (belowRail) wire.score++; else wire.failed.push('control-below-return');
    // The frame that the conventions ask for, and nothing else: the wires of the RETURN net (the rail and the drops to it) are measured, and only as much as an ideal rail
    // needs is discounted (two corners; the span of the bottoms plus the drops to the rail). A detour in the return, or any wire of another net, is never discounted.
    const bottoms = Object.values(conv.shunts).flat().map(b => b.at(-1)).map(p => pinAt(p.id, p.bottomPort));
    const refNet = nets.find(n => bottoms.length && n.ports.some(q => q.componentId === Object.values(conv.shunts).flat()[0].at(-1).id && q.portId === Object.values(conv.shunts).flat()[0].at(-1).bottomPort));
    const measured = {bends: 0, length: 0};
    for (const id of refNet?.wires ?? []) {
      const pts = wirePolyline(state, registry, wires.get(id)) ?? [];
      for (let i = 1; i < pts.length; i++) {
        measured.length += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
        if (i > 1 && (pts[i].x - pts[i - 1].x === 0) !== (pts[i - 1].x - pts[i - 2].x === 0)) measured.bends++;
      }
    }
    // the ideal rail is a DESIGN margin below the lowest ladder pin, not the height the candidate happened to choose: a return drawn farther away is not discounted for the extra drops
    const lowest = Math.max(...bottoms.map(q => q.y)), gridStep = options.grid ?? G_DEFAULT;
    const railLine = Math.min(wire.railY ?? lowest, lowest + RETURN_MARGIN * gridStep);
    const ideal = {bends: 2, length: bottoms.length ? Math.max(...bottoms.map(q => q.x)) - Math.min(...bottoms.map(q => q.x)) + bottoms.reduce((n, q) => n + Math.max(0, railLine - q.y), 0) : 0};
    const frame = {bends: Math.min(measured.bends, ideal.bends), length: Math.min(measured.length, ideal.length), measured, ideal};
    // bends of the stubs of the net labels: measured, so that the labels the policy lets the ladder add are charged what their wires really cost
    let labelBends = 0;
    for (const w of state.wires) {
      if (![w.from, w.to].some(e => { const t = byId.get(e.componentId)?.type; return t && registry.hasType(t) && registry.getType(t).netLabel; })) continue;
      const pts = wirePolyline(state, registry, w) ?? [];
      for (let i = 2; i < pts.length; i++) if ((pts[i].x - pts[i - 1].x === 0) !== (pts[i - 1].x - pts[i - 2].x === 0)) labelBends++;
    }
    return {labelBends, score: pos.score + wire.score, total: pos.total + wire.total, failed: [...pos.failed, ...wire.failed], results: [...pos.results, ...wire.results], frame};
  } catch { return {labelBends: 0, score: 0, total: 15, failed: ['unreadable'], results: [], frame: {bends: 0, length: 0}}; }
}
function hierarchyGroups({registry, netlist, options = {}}) {
  const grounds = new Set(Object.values(options.groundTypes ?? {})), groups = new Map();
  for (const nc of netlist.components) {
    if (grounds.has(nc.type)) continue;
    const c = {...nc, params: completeParams(registry,nc.type,nc.params)};
    const role = hierarchyGroup(componentPorts(registry,c), options.widgetRole?.(c));
    // Explicit labels, annotations or other unclassified elements are left to the baseline.
    if (!role || nc.group) return null;
    groups.set(c.id, role);
  }
  const distinct = new Set(groups.values());
  return distinct.size >= 2 ? groups : null;
}

/** One vote per connected net (not per pair of pins); a median minimizes the absolute
 * misalignment without letting a large fan-out dominate. Snap toward the legal band. */
export function hierarchyAnchorShift(offsets, grid, min = -240, max = 240) {
  const sorted = offsets.filter(Number.isFinite).sort((a,b) => a-b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length/2);
  const median = sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
  const lo = Math.ceil(min/grid)*grid, hi = Math.floor(max/grid)*grid;
  return lo <= hi ? Math.max(lo, Math.min(hi, snapTo(median,grid))) : 0;
}
const PHYSICAL_HIERARCHY_GROUPS = new Set(['power','interface','thermal','mechanical']);
/** Real cross-band physical links, never a shared reference or a signal. */
function hasHierarchyInterface({registry,netlist,options = {}}, groups) {
  const references = new Set(Array.from(options.referenceNames ?? [], String));
  const grounds = new Set(Object.values(options.groundTypes ?? {}));
  for (const c of netlist.components) if (grounds.has(c.type)) for (const n of Object.values(c.ports ?? {})) references.add(String(n));
  const memberships = new Map();
  for (const c of netlist.components) {
    const group = groups.get(c.id);
    if (!PHYSICAL_HIERARCHY_GROUPS.has(group)) continue;
    const ports = componentPorts(registry,{...c,params:completeParams(registry,c.type,c.params)});
    for (const p of ports) {
      const name = c.ports?.[p.id], kind = portClass(p);
      if (name == null || references.has(String(name)) || !['power','thermal','mechanical'].includes(kind)) continue;
      const key = JSON.stringify([kind,String(name)]);
      if (memberships.has(key) && memberships.get(key) !== group) return true;
      memberships.set(key,group);
    }
  }
  return false;
}

/**
 * The pins whose VISIBLE name the hierarchical profile does not require (policy of the maintainer, docs/VISUAL-EDITOR.md): the pins that the drawn baseline `document` shows on an
 * electrical POWER net (every pin of the net of the power class), plus, for a DC-DC converter `conv`, a pin of the power class written on one of the converter's nets in the
 * `netlist`. Identified by TERMINAL ("comp.port"), never by the text of a net name: an alias that is also written on a signal, thermal or mechanical net, or in another
 * domain, exempts none of their pins, and a net of an unknown class is never promoted.
 * @returns {Set<string>}
 */
export function powerPinsOf(document, registry, netlist, conv = null) {
  const out = new Set(), st = fromJSON(document, registry).state, byId = new Map(st.components.map(c => [c.id, c]));
  const classOf = (r) => { const c = byId.get(r.componentId), pt = c && componentPorts(registry, c).find(q => q.id === r.portId); return pt && pt.kind !== 'any' ? portClass(pt) : null; };
  const convNames = new Set(conv ? [...conv.nets, ...conv.reference, ...Object.values(conv.shunts).flat(2).flatMap(p => [p.top, p.bottom]), ...conv.chain.flatMap(e => [e.from, e.to])].map(String) : []);
  const expected = new Map(netlist.components.flatMap(c => Object.entries(c.ports ?? {}).map(([p,n]) => [refOf(c.id,p),String(n)])));
  for (const n of computeNets(st, registry)) {
    const classes = new Set(n.ports.map(classOf).filter(Boolean)), wholly = classes.size === 1 && classes.has('power');
    for (const r of n.ports) {
      const pin = refOf(r.componentId, r.portId);
      if (wholly || (convNames.has(expected.get(pin) ?? '') && classOf(r) === 'power')) out.add(pin);
    }
  }
  return out;
}

/** Extra comparison for the experimental profile: compare all real pin memberships,
 * even singleton/open pins, and preserve original names carried by labels or logical anchors.
 * Names are compared per pin, not just as a set of names of the whole drawing. Reference symbols are
 * equivalent within their physical domain, even if drawn separately. */
export function hierarchySignature(result, args, groups) {
  const {registry} = args, state = fromJSON(result.document,registry).state;
  const grounds = new Set(Object.values(args.options.groundTypes ?? {}));
  const byId = new Map(state.components.map(c => [c.id,c])), members = new Map(), names = new Set();
  const logicalNames = new Set(), primaryNames = new Set(), misplacedNames = new Set();
  const expected = new Map(args.netlist.components.flatMap(c => Object.entries(c.ports ?? {}).map(([p,n]) => [refOf(c.id,p),String(n)])));
  const knownNames = new Set(expected.values());
  for (const n of computeNets(state,registry)) {
    const pins = n.ports.filter(p => groups.has(p.componentId)).map(p => refOf(p.componentId,p.portId)).sort();
    if (!pins.length) continue;
    const ref = n.ports.some(p => grounds.has(byId.get(p.componentId)?.type));
    const key = ref ? '@ref:'+n.domain : pins.join(' ');
    for (const pin of pins) members.set(pin,key);
    const labels = (n.labels ?? []).map(l => l.name).filter(Boolean);
    const logical = [...labels,...(n.names ?? [])].filter(name => knownNames.has(name));
    // Printing gives visible labels precedence over anchors; preserve the primary name too
    // so that introducing/reordering an alias cannot silently change the written netlist.
    const primary = labels[0] ?? n.names?.[0];
    for (const pin of pins) {
      for (const name of labels) if (knownNames.has(name)) names.add(JSON.stringify([pin,name]));
      for (const name of logical) {
        const entry = JSON.stringify([pin,name]);
        logicalNames.add(entry);
        if (expected.get(pin) !== name) misplacedNames.add(entry);
      }
      if (knownNames.has(primary)) primaryNames.add(JSON.stringify([pin,primary]));
    }
  }
  for (const c of state.components) if (groups.has(c.id)) for (const p of componentPorts(registry,c)) {
    if (p.manual) continue;
    const pin=refOf(c.id,p.id);
    if (!members.has(pin)) members.set(pin,pin);
  }
  return {partition:JSON.stringify([...members].sort((a,b)=>a[0].localeCompare(b[0]))),names,logicalNames,primaryNames,misplacedNames};
}

/** The same name-preservation checks run before repair and on the final drawing. A name
 * may gain a visible label, not lose its identity, change nets or change precedence. */
export function hierarchyNameChecks(base, found) {
  return {...Object.fromEntries(['names','logicalNames','primaryNames'].map(k => [k,[...base[k]].every(n => found[k].has(n))])),
    misplacedNames: [...found.misplacedNames].every(n => base.misplacedNames.has(n))};
}

/**
 * The ways of moving a generated one-wire leaf (a label or a ground symbol): rotated and slid along the line of its anchor, with a straight or a one-bend stub,
 * never onto another body. Yields complete candidate states; the caller decides which one to keep.
 */
function* stubVariants(st,registry,{w,helpers,bodyOf,grid,tick}) {
  const end=[w.from,w.to].find(e=>helpers.has(e.componentId)), other=end===w.from?w.to:w.from;
  if (!end || st.wires.filter(x=>[x.from,x.to].some(e=>e.componentId===end.componentId)).length!==1) return;
  const c=st.components.find(x=>x.id===end.componentId), port=componentPorts(registry,c).find(p=>p.id===end.portId);
  const anchor=endpointPosition(st,registry,other), owner=st.components.find(x=>x.id===other.componentId);
  if(!anchor||!port) return;
  const anchorPort=owner&&componentPorts(registry,owner).find(p=>p.id===other.portId);
  const rb=owner&&bodyOf(owner);
  const direction=anchorPort&&rb?portExit(registry,owner,anchorPort,{x0:rb.x,y0:rb.y,x1:rb.x+rb.w,y1:rb.y+rb.h}).dir:null;
  const dirs=direction?[direction]:DIRS;
  for(const d of dirs) for(const rotation of [c.rotation,(c.rotation+90)%360,(c.rotation+180)%360,(c.rotation+270)%360]) {
    const q={...c,rotation,position:{x:0,y:0}};
    const b=bodyOf(q), ex=portExit(registry,q,port,{x0:b.x,y0:b.y,x1:b.x+b.w,y1:b.y+b.h});
    const straight=ex.dir[0]===-d[0]&&ex.dir[1]===-d[1], perpendicular=ex.dir[0]*d[0]+ex.dir[1]*d[1]===0;
    if(!straight&&!perpendicular)continue;
    // A one-bend stub can move a crowded label sideways without moving the real component.
    const offsets=straight?[[2,0],[3,0],[4,0],[6,0],[8,0],[10,0],[14,0],[18,0],[22,0]]:[[1,2],[2,2],[3,2],[4,2],[6,2],[2,3],[4,3]];
    for(const [n,m] of offsets) {
      if(tick&&!tick()) return;   // a proposal is counted BEFORE it is built and validated
      const elbow={x:anchor.x+d[0]*n*grid,y:anchor.y+d[1]*n*grid};
      const at={x:elbow.x-ex.dir[0]*m*grid,y:elbow.y-ex.dir[1]*m*grid};
      q.position={x:at.x-ex.pos.x,y:at.y-ex.pos.y};
      if(![q.position.x,q.position.y].every(Number.isSafeInteger))continue;
      const box=bodyOf(q);
      if(st.components.some(k=>{if(k.id===c.id)return false;const z=bodyOf(k);return box.x<z.x+z.w+3&&z.x<box.x+box.w+3&&box.y<z.y+z.h+3&&z.y<box.y+box.h+3;}))continue;
      const cand=clone(st), cc=cand.components.find(k=>k.id===c.id), cw=cand.wires.find(k=>k.id===w.id);
      Object.assign(cc,{rotation,position:{...q.position}});cw.vertices=m?[elbow]:[];
      yield cand;
    }
  }
}

/** Repair labels/grounds which are newly generated one-wire leaves. Sliding a helper can
 * remove a detour that is impossible to repair with both wire endpoints held fixed. */
/**
 * Every defect of a drawing as a MULTISET of identities: kind + the ids of the wires, pins and components it involves. A defect that does not involve the wire being
 * repaired (`free`) also carries its place (the point of a crossing, the length of an overlap), so it cannot be exchanged for another one of the same pair; one that involves
 * `free` may slide with it, but not multiply. Returns Map(identity -> times).
 */
export function defectIds(s,registry,bodyOf,{free=null}={}) {
  const r=analyzeWires(s,registry,{bodyOf}),b=branchReport(s,registry), ids=new Map();
  const place=rec=>JSON.stringify(Object.keys(rec).sort().filter(k=>typeof rec[k]==='number'||(rec[k]&&typeof rec[k]==='object'&&!Array.isArray(rec[k]))).map(k=>[k,rec[k]]));
  const strip=rec=>JSON.stringify(Object.keys(rec).sort().filter(k=>typeof rec[k]==='string'||(Array.isArray(rec[k])&&rec[k].every(x=>typeof x==='string'))).map(k=>[k,rec[k]]));
  const involves=rec=>free!==null&&(rec.wire===free||(rec.wires??[]).includes(free)||rec.on===free);
  for(const [kind,list] of [...Object.entries({pinsOnWire:r.pinsOnWire,bodyOverlaps:r.bodyOverlaps,throughBody:r.throughBody,overlaps:r.overlaps,crossingsNearPin:r.crossingsNearPin,crossings:r.crossings,uTurns:r.uTurns}),...Object.entries({touches:b.touches,bOverlaps:b.overlaps,strayDots:b.strayDots})])
    for(const rec of list){ const k=kind+strip(rec)+(involves(rec)?'':place(rec)); ids.set(k,(ids.get(k)??0)+1); }
  return ids;
}
export const defectsWithin=(cand,base)=>{ for(const [k,n] of cand) if(n>(base.get(k)??0)) return false; return true; };
function stubReport(s,registry,bodyOf) {
  const r=analyzeWires(s,registry,{bodyOf}),b=branchReport(s,registry);
  return {r,b,key:[r.pinsOnWire.length,r.bodyOverlaps.length,r.throughBody.length,r.overlaps.length,b.touches.length,b.overlaps.length,b.strayDots.length,r.crossingsNearPin.length,r.crossings.length,r.uTurns.length,r.bends,r.length]};
}
/**
 * The generated one-wire labels that sit on the text of ANOTHER component are moved or turned (docs/VISUAL-EDITOR.md, "Colocação tardia de rótulos").
 * - ONE budget of proposals for the whole call of the layout (`budget.left`, shared by every candidate: ladder, generic, aligned), counted BEFORE a proposal is built and
 *   validated; at most two rounds, 16 targets and 12 proposals per target (the limits of the plan).
 * - ONE immutable baseline (the drawing that entered the pass): bends +2 and length +8 grid in total, never per target.
 * - Pairs {label, text} AND every defect are compared by identity (ids of wires, pins, components): a step is accepted only if its pairs and its defects are a strict subset /
 *   a subset of what was there, so a defect cannot be swapped for another one with the same count.
 * @returns {{state, before:number, after:number, moved:number, tried:number, refused:number, exhausted:boolean}}
 */
export function repairLabelsOnText(state0,registry,{helpers,bodyOf,textItems,grid,valid=()=>true,partition,budget=TEXT_REPAIR_EVALS}) {
  const shared=typeof budget==='number'?{left:budget}:budget;
  const why={fewer:0,counts:0,defects:0,invalid:0,partition:0,overlap:0};   // refusals by kind; `overlap` = proposals dropped by the generator before they were built
  if(shared.left<=0) return {state:state0,before:null,after:null,moved:0,tried:0,refused:0,why,exhausted:true,skipped:true};   // no budget: no sweep, no analysis
  const pairsOf=s=>new Set(labelsOnText(s,textZones(s,registry,{bodyOf,textItems,grid}),helpers,bodyOf).map(h=>h.label+'>'+h.text));
  const original=partition(state0), baseKey=stubReport(state0,registry,bodyOf).key;
  let st=state0, pairs=pairsOf(st); const start=pairs.size;
  let moved=0, tried=0, refused=0, exhausted=false;
  const tick=()=>{ if(shared.left<=0){exhausted=true;return false;} shared.left--; tried++; if(shared.tried!==undefined) shared.tried++; return true; };
  const refuse=k=>{refused++;why[k]++;};
  for(let round=0;round<2&&pairs.size>0&&!exhausted;round++){
    const targets=[...new Set([...pairs].map(p=>p.split('>')[0]))].slice(0,16);
    let progressed=false;
    for(const id of targets){
      const w=st.wires.find(x=>[x.from,x.to].some(e=>e.componentId===id)); if(!w) continue;
      const baseDefects=defectIds(st,registry,bodyOf,{free:w.id});
      let best=null, local=0, proposed=0, yielded=0;
      const own=()=>{ if(local>=12||!tick()) return false; local++; proposed++; return true; };   // a proposal is counted only once the budget has accepted it
      for(const cand of stubVariants(st,registry,{w,helpers,bodyOf,grid,tick:own})){
        yielded++;
        const cp=pairsOf(cand);
        if(cp.size>=pairs.size||![...cp].every(p=>pairs.has(p))) {refuse('fewer');continue;}   // strictly fewer, and none that was not there
        const k=stubReport(cand,registry,bodyOf).key;
        // the counts of every defect never grow (against the drawing that entered the pass), AND no defect is new by identity
        if(k.slice(0,10).some((v,j)=>v>baseKey[j])) {refuse('counts');continue;}
        if(k[10]>baseKey[10]+2||k[11]>baseKey[11]+8*grid) {refuse('counts');continue;}
        if(!defectsWithin(defectIds(cand,registry,bodyOf,{free:w.id}),baseDefects)) {refuse('defects');continue;}
        if(best&&(cp.size>best.n||(cp.size===best.n&&(k[10]*1000+k[11])>=best.cost))) continue;
        if(!valid(cand)) {refuse('invalid');continue;}
        if(partition(cand)!==original) {refuse('partition');continue;}
        best={cand,n:cp.size,cost:k[10]*1000+k[11],pairs:cp};
      }
      // proposals the generator dropped before building them (overlap with another body): counted, not silent
      if(proposed>yielded){ refused+=proposed-yielded; why.overlap+=proposed-yielded; }
      if(best){st=best.cand;pairs=best.pairs;moved++;progressed=true;}
      if(exhausted) break;
    }
    if(!progressed) break;
  }
  if(shared.refused!==undefined) shared.refused+=refused;
  return {state:st,before:start,after:pairs.size,moved,tried,refused,why,exhausted};
}
function repairGeneratedStubs(state,registry,{only,helpers,bodyOf,grid,valid,maxLeaves=16}) {
  let st=state,moved=0;
  const report=s=>stubReport(s,registry,bodyOf);
  const partition=s=>computeNets(s,registry).map(n=>n.ports.map(p=>p.componentId+'.'+p.portId).sort().join('|')).sort().join(';');
  const original=partition(st);
  const before=report(st);
  const bad = new Set([...before.r.pinsOnWire.map(p=>p.wire),...before.b.touches.flatMap(p=>[p.wire,p.on]),
    ...before.r.uTurns.map(p=>p.wire), ...before.r.throughBody.map(p=>p.wire), ...before.r.overlaps.flatMap(p=>p.wires), ...before.r.crossings.flatMap(p=>p.wires)]);
  const implicated = new Set([...before.r.pinsOnWire.map(p=>p.pin.split('.')[0]), ...before.r.throughBody.map(p=>p.component)]);
  const leaves=st.wires.filter(w=>only.has(w.id)&&[w.from,w.to].some(e=>helpers.has(e.componentId)))
    .filter(w=>bad.has(w.id)||w.vertices.length>=2||[w.from,w.to].some(e=>implicated.has(e.componentId)))
    .sort((a,b)=>Number([b.from,b.to].some(e=>implicated.has(e.componentId)))-Number([a.from,a.to].some(e=>implicated.has(e.componentId)))||Number(bad.has(b.id))-Number(bad.has(a.id))||b.vertices.length-a.vertices.length).slice(0,maxLeaves);
  for(const leaf of leaves) {
    const w=st.wires.find(x=>x.id===leaf.id);
    let best=st, key=report(st).key;
    for(const cand of stubVariants(st,registry,{w,helpers,bodyOf,grid})) {
      const k=report(cand).key;
      if(k.slice(0,10).some((v,j)=>v>key[j])||compareLayoutQuality(k,key)>=0)continue;
      if(!valid(cand)||partition(cand)!==original)continue;
      best=cand;key=k;
    }
    if(best!==st){st=best;moved++;}
  }
  return {state:st,moved};
}

const DIAGNOSTIC_TEXT = {
  'shaft-impossible': (p) => `sem traçado que respeite as regras por domínio: eixo(s) sem engrenagem que não podem ficar retos (${p.details})`,
  'domain-impossible': (p) => `sem traçado que respeite as regras por domínio: ${p.count} cruzamento(s) proibido(s) (${p.details})`,
};
const diagnosticText = (code, params) => DIAGNOSTIC_TEXT[code]?.(params) ?? code;
const CANDIDATE_FAILURES = new Set(['domain-geometry', 'connectivity', 'routing', 'placement']);
/** True for the failure of a drawing (LayoutError), after which another way of drawing may be tried; false for a defect of the program, which must be passed on. */
export const isLayoutFailure = (e) => e instanceof LayoutError;

/** The errors of a drawing that breaks hard constraints, one per kind of rule: [{code, severity: 'error', params: {count, details, components}}]. */
function refusalOf(list) {
  const of = (code, items, detail) => (items.length ? [{code, severity: 'error', params: {count: items.length, details: [...new Set(items.map(detail))].join('; '), components: [...new Set(items.flatMap(v => v.components))].join(', ')}}] : []);
  return [...of('shaft-impossible', list.filter(v => v.code === 'shaft-bent'), v => v.nets[0]),
    ...of('domain-impossible', list.filter(v => v.code !== 'shaft-bent'), v => `${v.nets.join(' × ')} (${v.classes.join('/')})`)];
}
const REROUTE_ROUNDS = 4;   // times that the kept nets in the way of a new one are routed again too

/**
 * Draws a netlist (docs/VISUAL-EDITOR.md, "Auto-layout"). The nets of `previous` that did not change keep their wires; when a kept net leaves no
 * valid path for a new one, it is routed again as well. `options.reroute`: ids of wires of `previous` whose nets are routed again in any case.
 * A drawing with a diagnostic of severity 'error' breaks a hard constraint: it is only for inspection.
 */
export function autoLayout(args) {
  let result = searchLayout(args), reroute = new Set(args.options?.reroute ?? []);
  const old = new Set((args.previous?.wires ?? []).map(w => w.id)), failed = r => r.diagnostics.some(d => d.severity === 'error');
  for (let n = 0; n < REROUTE_ROUNDS && failed(result); n++) {
    const more = result.stats.domainViolations.flatMap(v => v.wires).filter(id => old.has(id) && !reroute.has(id) && result.document.wires.some(w => w.id === id));
    if (!more.length) break;
    reroute = new Set([...reroute, ...more]);
    const next = searchLayout({...args, options: {...args.options, reroute: [...reroute]}});
    next.stats.expansions += result.stats.expansions;
    result = next;
  }
  result.stats.rerouted = [...reroute];
  return result;
}
function searchLayout(args) {
  const legacy = args.options?.priority === false;
  const work = {expansions: 0, textProposals: TEXT_REPAIR_EVALS, textTried: 0, textRefused: 0};   // of the whole call: the budget of the late-label pass is one for every candidate (ladder, generic, aligned)
  const once = (orient, shaftSlack = 0, routingProfile = 'base', extra = {}) => autoLayoutOnce({...args, options: {...args.options, orient, shaftSlack, routingProfile, relaxed: false, bendShafts: false, ...extra, work}});
  const score = r => r.stats.routingCost * 10 + 1000 * r.warnings.length + 600 * (r.stats.pinsOnWire ?? 0) + 8000 * (r.stats.shaftsOpen ?? 0);
  // Orientation only concerns components that this call places.
  const known = new Set([...(args.previous?.components ?? []).map(c => c.id), ...Object.keys(args.positions ?? {})]);
  const places = args.netlist.components.some(c => !known.has(c.id));
  const orientations = args.options?.orient === false ? [false] : legacy || places ? [false, true] : [true];
  let error, geometryFailed = false;
  const attempt = (orient, slack, name, extra) => {
    try { return once(orient,slack,name,extra); }
    catch (e) { if (!isLayoutFailure(e) || !CANDIDATE_FAILURES.has(e.code)) throw e; error = e; geometryFailed ||= e.code === 'domain-geometry'; return null; }
  };
  // Retain the original domain-aware result as the baseline, including its shaft-spacing retries.
  const policyFirst = [];
  const baseline = slack => { const rs = orientations.map(orient => attempt(orient,slack,'base')).filter(Boolean); policyFirst.push(...rs); return rs.sort((a,b) => score(a)-score(b))[0]; };
  let winner = baseline(0);
  if (!winner || (orientations.length > 1 && winner.stats.pinsOnWire && !winner.stats.shaftsOpen)) {
    for (const slack of (legacy || !winner ? [20,60] : [20])) {
      const r = baseline(slack);
      if(r && (!winner || score(r)<score(winner))) winner=r;
      if(winner && !winner.stats.pinsOnWire) break;
    }
  }
  const finish = r => { r.stats.expansions = work.expansions; return r; };   // the same measures on every way out
  if (legacy) { if(!winner) throw error; return finish(winner); }
  // Local changes: no new geometric defect or fallback warning in exchange for improving another measure.
  const better = (r, base) => {
    if (!r) return false;
    if (!base) return true;
    const a = r.stats.defects, b = base.stats.defects;
    if (a.some((v,i) => v > b[i])) return false;
    if (compareLayoutQuality(a,b) >= 0 && (r.stats.crossings > base.stats.crossings || r.stats.bends > base.stats.bends)) return false;
    return compareLayoutQuality(r.stats.quality, base.stats.quality) < 0;
  };
  const byQuality = (a, b) => compareLayoutQuality(a.stats.quality, b.stats.quality);
  // Topological templates: only for fresh automatically placed drawings. Explicit/user placements and the legacy comparator are never affected.
  const bridges=args.options?.orient !== false && args.options?.topology !== false && !args.previous &&
      !Object.keys(args.positions??{}).length && args.netlist.components.length<=100 ? findPowerBridges(args.netlist.components) : [];
  let trial, topologyError, finalized = false;
  if (bridges.length) {
    const names = ['topology', ...(bridges.length > 1 && bridges.every(g => g.family === 'rectifier') ? ['topologyWide'] : [])];
    // Repair the candidate locally before rejecting it on remediable geometry.
    const candidates = names.map(name => attempt(true,0,name)).filter(Boolean).map(refine).sort(byQuality);
    if (!candidates.length) topologyError = error?.message;
    trial = candidates[0];
  }
  const selected = !!trial && better(trial, winner);
  if (selected) winner = trial;
  else if (!winner || winner.stats.netsRouted) {
    // The wire-first baseline competes with bounded alternatives; the rungs of `legible` place the components farther apart, which opens channels.
    // The effort is limited by the size of the netlist and by the cells expanded so far, never by the clock: the same input gives the same drawing.
    const pool = [...policyFirst];
    const add = name => { for (const orient of orientations) { const r = attempt(orient,0,name); if (r) pool.push(r); } };
    const clean = () => pool.some(r => !r.stats.defects.some(Boolean) && !r.stats.crossings && !r.stats.uTurns && !r.stats.namesLost && !r.stats.namesUnshown && r.stats.bends <= GOOD_BENDS);   // a name given by the user that no label shows may still be kept by another candidate
    const small = args.netlist.components.length <= SMALL_NETLIST;
    if (small || !winner) add('guarded');
    if (args.options?.router !== 'pair') for (const name of !places ? ['legible'] : small ? ['legible','legibleWide','legibleWider'] : ['legibleWider']) {
      if (pool.length > policyFirst.length && (clean() || work.expansions > ROUTING_BUDGET)) break;
      add(name);
    }
    if (!pool.length && places) add('legible');
    // A chain of gearboxes that closes on itself cannot be lined up by the placement either: the shafts of the gearboxes get corners, but are still not crossed.
    if (!pool.length && geometryFailed) for (const name of ['base','legible']) for (const orient of orientations) { const r = attempt(orient,0,name,{bendShafts: true}); if (r) pool.push(r); }
    if (!pool.length) {
      // Positions can leave no valid drawing: a shaft between pins out of line, a pin enclosed by shafts. The circuit is still drawn, with the
      // connectivity checked and the fewest violations found, and the result carries them as errors; any other failure is thrown.
      if (!geometryFailed) throw error;
      const forced = ['base','legible'].flatMap(name => orientations.map(orient => attempt(orient,0,name,{relaxed: true, bendShafts: true}))).filter(Boolean)
        .sort((a,b) => a.stats.domainViolations.length-b.stats.domainViolations.length || byQuality(a,b))[0];
      if (!forced) throw error;
      for (const d of refusalOf(forced.stats.domainViolations)) { forced.diagnostics.push(d); forced.warnings.push(diagnosticText(d.code, d.params)); }
      forced.stats.warnings = forced.warnings.length;
      return finish(forced);
    }
    winner = pool.sort(byQuality).slice(0, small ? FINALISTS.small : FINALISTS.big).map(refine).sort(byQuality)[0];
  }
  // Series / parallel rows compete with the drawing that won, only for a fresh drawing: the same conditions as the bridge templates (no previous drawing, no positions).
  // It replaces the winner only if it adds no defect and is strictly better by the same measures; explicit positions never see it.
  if (!bridges.length && args.options?.orient !== false && args.options?.branches !== false && !args.previous && !Object.keys(args.positions ?? {}).length && work.expansions <= ROUTING_BUDGET
      && args.netlist.components.length <= 100 && findPassiveBranches(args.netlist.components, [...(args.options?.referenceNames ?? [])]).length) {
    const raw = attempt(true, 0, 'branches'), found = raw && refine(raw);
    if (found) {
      const chosen = better(found, winner);
      winner.stats.branchTrial = {parts: found.stats.branchParts, bends: found.stats.bends, crossings: found.stats.crossings, quality: found.stats.quality, selected: chosen};
      if (chosen) { found.stats.branchTrial = winner.stats.branchTrial; winner = found; }
    }
  }
  // Experimental, opt-in global bands: one bounded attempt after the existing profiles.
  // Never trade a worse defect, crossing, bend, U-turn or lost name for band order.
  // The original winner is untouched if this candidate cannot be routed.
  if (args.options?.hierarchy === true && args.options?.orient !== false && args.options?.router !== 'pair'
      && !args.previous && !Object.keys(args.positions ?? {}).length && work.expansions <= ROUTING_BUDGET
      && args.netlist.components.length <= 100) {
    const groups = hierarchyGroups(args);
    if (groups) {
      const size = args.options.sizeOf ?? defaultSize(args.registry);
      const penalty = r => hierarchyPenalty(r.document.components, groups, size);
      // A DC-DC converter recognized by its connectivity (routing-topology.js) gets the ladder of the conventions of power electronics inside the power band.
      const conv = hierarchyConverter(args);
      const convScore = r => converterScore(r, args, conv);
      // Both sides go through the same final repairs (meters, labels) before they are compared,
      // because those repairs can change the metrics and the centres of the bodies.
      const base = lateRepair(winner), baselinePenalty = penalty(base);
      const baseScore = conv ? convScore(base) : null;
      if (baselinePenalty === 0 && (!conv || baseScore.score === baseScore.total)) {
        // Nothing to gain: the comparison needs a strict reduction, so do not route the candidate at all.
        winner = base; finalized = true;
        winner.stats.hierarchyTrial = {selected: false, baselinePenalty, candidatePenalty: null, skipped: 'ordered'};
      } else {
        const baseSignature = hierarchySignature(base,args,groups);
        const lost = r => new Set(r.diagnostics.filter(d => d.code === 'net-names-lost').flatMap(d => d.params.names.split(', ')));
        const oldLost = lost(base);
        // Neither the local repair nor the late one can give a name back or change the pin partition.
        // A ladder draws the power nets with continuous wires, so a name that the baseline showed on a label may stay on the net without one: the identity of every
        // name (logical, primary, never moved to another pin) and the partition are still compared as before; only the visible-label comparison is left out.
        // The visible-label comparison is left out ONLY for the names of the power nets of the converter (which a continuous wire carries); every other name, the signals above all, must still be shown.
        // Policy of the maintainer (decision of 2026-12-31): in the hierarchical profile the VISIBLE name of a power net is not required, because the profile draws the power nets as
        // continuous wires. It applies to every electrical power net (all its pins of the power class), of a converter or not; the names of signals, mechanical and thermal nets, the
        // identity of every name (logical, primary, never moved to another pin) and the partition are still compared exactly as before. The exemption is by TERMINAL, never by
        // the text of the name: the entries of the signature are [pin, name], and only the pins that the drawn baseline shows on a power net are exempt, so a power alias that is
        // also written on a signal, thermal or mechanical net (or on a net of another domain) does not exempt those pins.
        const powerPins = powerPinsOf(base.document, args.registry, args.netlist, conv);
        const isPowerEntry = n => { try { return powerPins.has(JSON.parse(n)[0]); } catch { return false; } };
        // Names the drawn baseline carries (on a label) stay in the candidate: generated ones (n5) are anchored without a label so that the identity (logical and primary names) is kept,
        // and a name that is not shown again is asked once more with a label (`namedNets`, see evaluateHierarchy): a visible name is never dropped for the sake of a shorter wire.
        const allNames = [...new Set([...baseSignature.names].map(n => { try { return JSON.parse(n)[1]; } catch { return null; } }).filter(Boolean))];
        const nameChecks = (sg, ladder) => {
          const c = hierarchyNameChecks(baseSignature, sg);
          // the entries are [pin, net name]: the ones of the power nets are not compared, every other one must be shown again
          c.names = [...baseSignature.names].filter(n => !isPowerEntry(n)).every(n => sg.names.has(n));
          return c;
        };
        // Why a candidate is not sound, PER CANDIDATE (never in a variable shared between attempts): the partition, the name comparisons that failed, the names lost and the first
        // visible names that were not shown again; `relievedNames` counts what the policy of the ladder legitimately does not require (power nets drawn on a continuous wire).
        const soundDetail = (r, stage, given = null) => {
          const sg = given ?? hierarchySignature(r,args,groups), ladder = !!r.stats.converterKind;
          const partitionOk = sg.partition === baseSignature.partition, checks = nameChecks(sg, ladder), newlyLost = [...lost(r)].filter(n => !oldLost.has(n));
          if (partitionOk && Object.values(checks).every(Boolean) && !newlyLost.length) return null;
          const isPower = isPowerEntry;
          const missing = [...baseSignature.names].filter(n => !sg.names.has(n));
          return {stage, ladder, partition: partitionOk, names: Object.keys(checks).filter(k => !checks[k]), lost: newlyLost.slice(0, 8), lostCount: newlyLost.length,
            unshown: missing.filter(n => !isPower(n)).slice(0, 6), relievedNames: missing.filter(isPower).length,
            identity: Object.fromEntries(['logicalNames', 'primaryNames'].map(k => [k, [...baseSignature[k]].filter(n => !sg[k].has(n)).slice(0, 4)]).filter(([, v]) => v.length))};
        };
        // ONE place decides the fallback: evaluateHierarchy evaluates a single candidate (the ladder or the generic bands, never both). If the ladder is not selected for any
        // reason (not drawn, relations failed, soundness, metrics, guards) the generic hierarchical drawing competes ONCE on its own merits, only while the profile budget of the
        // call has not been spent; the reason the ladder lost, the generic one's too and the number of attempts stay in the report.
        const tryHierarchy = (alignInterfaces = false, withLadder = !!conv) => {
          const first = evaluateHierarchy(alignInterfaces, withLadder);
          first.report.attempts = 1;
          if (!withLadder || !conv || first.report.selected) return first;
          if (work.expansions > ROUTING_BUDGET) { first.report.genericSkipped = 'budget'; return first; }
          const generic = evaluateHierarchy(alignInterfaces, false);
          const why = {ladder: false, ladderRejected: first.report.rejected, ladderFailure: first.report.failure, ladderRefused: first.report.converter?.refused ?? null, ladderSoundnessDetail: first.report.soundnessDetail ?? null};
          generic.report.attempts = 2;
          if (generic.report.selected) { generic.report.converter = {...(generic.report.converter ?? {kind: conv.kind, synchronous: conv.synchronous}), ...why}; return generic; }
          first.report.genericRejected = generic.report.rejected; first.report.genericFailure = generic.report.failure; first.report.genericSoundnessDetail = generic.report.soundnessDetail ?? null; first.report.attempts = 2;
          return first;
        };
        // Optional per-phase clock of the trial (`options.phaseTimes`, for the benchmark only: the numbers vary from run to run, so they are never in a report by default).
        const phaseMs = args.options?.phaseTimes ? {} : null;
        const timed = (k, fn) => { if (!phaseMs) return fn(); const t0 = performance.now(); try { return fn(); } finally { phaseMs[k] = (phaseMs[k] ?? 0) + performance.now() - t0; } };
        const evaluateHierarchy = (alignInterfaces = false, withLadder = !!conv) => {
          const errorBefore = error;   // a failure of an earlier candidate is not this attempt's
          const route = (named) => timed('route', () => attempt(true,0,'hierarchy',{hierarchyGroups: groups, hierarchyAlignInterfaces: alignInterfaces, namedNets: [...new Set([...(args.options?.namedNets ?? []), ...named])], anchorNames: allNames, ...(withLadder ? {converter: conv} : {})}));
          let raw = route([]);
          let rawDetail = raw ? timed('soundness', () => soundDetail(raw, 'raw')) : null;
          if (rawDetail && rawDetail.partition && rawDetail.names.length === 1 && rawDetail.names[0] === 'names' && !rawDetail.lostCount && work.expansions <= ROUTING_BUDGET) {
            // Only visible names are missing: the nets that lost theirs are drawn again with a label, those alone (a label per cluster of the net).
            const sg = hierarchySignature(raw, args, groups);
            const missing = [...new Set([...baseSignature.names].filter(n => !sg.names.has(n) && !isPowerEntry(n)).map(n => JSON.parse(n)[1]))];
            const again = route(missing);
            const againDetail = again ? timed('soundness', () => soundDetail(again, 'raw')) : null;
            if (again && !againDetail) { raw = again; rawDetail = null; }
          }
          const refined = raw && !rawDetail ? timed('refine', () => refine(raw)) : null;
          const repaired = refined ? timed('lateRepair', () => lateRepair(refined)) : null;
          const found = repaired ? timed('textRepair', () => textRepair(repaired)) : null;
          const signature = found && timed('soundness', () => hierarchySignature(found,args,groups));   // computed ONCE for the drawing that would be selected, after the late repairs
          const finalDetail = found ? soundDetail(found, 'final', signature) : null;
          const hopeless = !!raw && !found;
          const candidatePenalty = found ? penalty(found) : null;
          // Every measure is protected on its own: a new defect is never hidden in a sum of costs.
          const candidateScore = found && conv && withLadder ? convScore(found) : null;
          // The treatment of a ladder is only for a drawing that satisfies every relation, positions and wires: otherwise it is the generic hierarchical drawing, with no allowance
          if (candidateScore && candidateScore.failed.length) {
            return {found: null, report: {selected: false, baselinePenalty, candidatePenalty, droppedEarly: false, baselineLabels: base.stats.labelsAddedByClass ?? {}, candidateLabels: null,
              candidateQuality: null, candidateCrossings: null, candidateBends: null, failure: null, rejected: ['ladder-relations'], ...(finalDetail ? {soundnessDetail: finalDetail} : {}),
              converter: {kind: conv.kind, synchronous: conv.synchronous, ladder: false, refused: candidateScore.failed, total: baseScore.total, baseline: baseScore.score, baselineFailed: baseScore.failed, candidate: candidateScore.score, candidateFailed: candidateScore.failed}}};
          }
          const ladderBetter = !!candidateScore && candidateScore.score > baseScore.score && candidatePenalty <= baselinePenalty;
          const checks = found ? {
            order: candidatePenalty < baselinePenalty || ladderBetter,
            ...(candidateScore ? {converter: candidateScore.score >= baseScore.score} : {}),
            partition: signature.partition === baseSignature.partition,
            ...nameChecks(signature, !!found.stats.converterKind),
            lostNames: [...lost(found)].every(n => oldLost.has(n)),
            ...hierarchyStatChecks(base.stats, found.stats),
          } : null;
          // What the ladder costs by construction is accounted for, never forgiven: the labels that the band policy already allows (`labels:signal` and
          // `labels:interface`, each bounded on its own) and the frame of the drawing, whose four corners and return rail the conventions ask for
          // (`stats.converterFrame`). Both are taken out of the weighted sum and of the bends; every other term is compared as it is.
          if (checks && ladderBetter) {
            const G0 = args.options?.grid ?? G_DEFAULT, cf = candidateScore.frame, bf = baseScore.frame;
            // a name left on a continuous wire is not a lost name: `namesLost` stays strict, `namesUnshown` (a visual measure) is not required of the ladder
            // the frame is measured on both drawings, on the wires that the power nets really have there; what is not frame is compared as it is
            // the labels that the band policy lets the ladder add (bounded on its own) are charged the bends their stubs REALLY have, at most one per added label
            const addedLabels = Math.min(Math.max(0, candidateScore.labelBends - baseScore.labelBends), ['signal','interface'].reduce((n, k) => n + Math.max(0, (found.stats.labelsAddedByClass?.[k] ?? 0) - (base.stats.labelsAddedByClass?.[k] ?? 0)), 0));
            checks.metrics = ['crossings','bends','uTurns','namesLost'].every(k => (found.stats[k] ?? 0) - (k === 'bends' ? cf.bends + addedLabels : 0) <= (base.stats[k] ?? 0) - (k === 'bends' ? bf.bends : 0));
            if (!checks.quality) {
              const grew = k => Math.max(0, (found.stats.labelsAddedByClass?.[k] ?? 0) - (base.stats.labelsAddedByClass?.[k] ?? 0)) * LEGIBILITY.label[k];
              const frameCost = f => LEGIBILITY.bend * f.bends + LEGIBILITY.length * f.length / G0;
              const adjusted = [...found.stats.quality], baseAdjusted = [...base.stats.quality];
              adjusted[adjusted.length - 1] -= grew('signal') + grew('interface') + frameCost(cf) + LEGIBILITY.bend * addedLabels;
              baseAdjusted[baseAdjusted.length - 1] -= frameCost(bf);
              checks.quality = compareLayoutQuality(adjusted, baseAdjusted) <= 0;
            }
          }
          const chosen = !!checks && Object.values(checks).every(Boolean);
          return {found, report: {selected: chosen, baselinePenalty, candidatePenalty, droppedEarly: hopeless,
            baselineLabels: base.stats.labelsAddedByClass ?? {}, candidateLabels: found?.stats.labelsAddedByClass ?? null,
            candidateQuality: found?.stats.quality ?? null, candidateCrossings: found?.stats.crossings ?? null,
            candidateBends: found?.stats.bends ?? null, lateText: found?.stats.lateText ?? null,
            ...(conv ? {converter: {kind: conv.kind, synchronous: conv.synchronous, ladder: withLadder && !!found?.stats.converterKind, total: baseScore.total, baseline: baseScore.score, baselineFailed: baseScore.failed,
              candidate: candidateScore?.score ?? null, candidateFailed: candidateScore?.failed ?? null,
                ...(candidateScore ? {frame: {candidate: candidateScore.frame, baseline: baseScore.frame}} : {})}} : {}), failure: raw ? null : (error !== errorBefore ? error?.code : null) ?? 'layout',
            ...((rawDetail ?? finalDetail) ? {soundnessDetail: rawDetail ?? finalDetail} : {}),
            rejected: checks ? Object.keys(checks).filter(k => !checks[k]) : hopeless ? ['soundness'] : null}};
        };
        let {found, report} = tryHierarchy();
        // Keep an accepted original hierarchy. Only if it failed, try a port-aligned arrangement
        // of connected physical bands; both candidates face exactly the same conventional baseline.
        if (!report.selected && work.expansions <= ROUTING_BUDGET && hasHierarchyInterface(args, groups)) {
          const aligned = tryHierarchy(true);
          if (aligned.report.selected) {
            found = aligned.found;
            report = {...aligned.report, interfaceTrial: {...aligned.report}, originalTrial: report};
          } else report = {...report, interfaceTrial: aligned.report};
        }
        winner = report.selected ? found : base;
        if (report.selected && base.stats.branchTrial) found.stats.branchTrial = {...base.stats.branchTrial, selected:false};
        finalized = true;
        if (phaseMs) report = {...report, phaseMs: Object.fromEntries(Object.entries(phaseMs).map(([k, v]) => [k, Math.round(v * 10) / 10]))};
        winner.stats.hierarchyTrial = report;
      }
    }
  }
  if(bridges.length)winner.stats.topologyTrial=trial?{groups:trial.stats.bridgeGroups,bends:trial.stats.bends,
    crossings:trial.stats.crossings,labels:trial.stats.labelsAdded,quality:trial.stats.quality,selected:selected && !winner.stats.hierarchyTrial?.selected}:{groups:bridges.length,selected:false,error:topologyError};
  // Local rip-up is cheaper than rebuilding the entire layout and also handles one remaining crossing
  // or excess bends in an otherwise clean schematic. Only newly generated wires are editable.
  function refine(winner) {
  const consider=r=>{if(better(r,winner))winner=r;};
  if (winner.stats.netsRouted && (winner.stats.crossings || winner.stats.bends > 0 || winner.stats.defects.some(Boolean))) {
    const {registry,options={}}=args, G=options.grid??G_DEFAULT, sizeOf=options.sizeOf??defaultSize(registry);
    const previousIds=new Set((args.previous?.wires??[]).map(w=>w.id));
    const only=new Set(winner.document.wires.filter(w=>!previousIds.has(w.id)).map(w=>w.id));
    const bodyOf=c=>{const b=boxOf(c,sizeOf(c));return {x:b.x0,y:b.y0,w:b.x1-b.x0,h:b.y1-b.y0};};
    const valid=candidate=>{try{assertDomainGeometry(candidate,registry,only);return true;}catch{return false;}};
    if (only.size) {
      const polished=clearPinsFromWires(winner.document,registry,{only,grid:G,bodyOf,hierarchical:true,extended:true,polish:true,keepLeads:!!winner.stats.bridgeGroups,rounds:2,maxWiresPerRound:8,acceptCandidate:valid});
      if(polished.moved && valid(polished.state)) {
        // Endpoint identities and the component list are unchanged, so the net partition is unchanged.
        const stats={...winner.stats};
        measureLayout(fromJSON(polished.state,registry).state,registry,bodyOf,G,stats,winner.warnings,stats.shaftsOpen,true);
        consider({...winner,document:polished.state,stats});
      }
      const existing=new Set([...args.netlist.components.map(c=>c.id),...(args.previous?.components??[]).map(c=>c.id),...Object.keys(args.positions??{})]);
      const helpers=new Set(winner.document.components.filter(c=>!existing.has(c.id)&&(registry.getType(c.type).netLabel||Object.values(options.groundTypes??{}).includes(c.type))).map(c=>c.id));
      if(helpers.size) {
        const repaired=repairGeneratedStubs(winner.document,registry,{only,helpers,bodyOf,grid:G,valid});
        if(repaired.moved) {
          const stats={...winner.stats};
          measureLayout(fromJSON(repaired.state,registry).state,registry,bodyOf,G,stats,winner.warnings,stats.shaftsOpen,true);
          consider({...winner,document:repaired.state,stats});
        }
      }
    }
  }
  return winner;
  }
  // Late placement of labels: with the circuit drawn, the text of each component is placed as the view does, and a generated label that sits on it is moved or turned.
  // Only new drawings, only the labels this call generated, never a worse drawing: every defect count stays, and bends and length may grow by a small bounded amount.
  function textRepair(winner) {
    const {registry,options={}}=args, textItems=options.textItems;
    if(!textItems||args.previous||Object.keys(args.positions??{}).length||!winner.document.components.length) return winner;
    const G=options.grid??G_DEFAULT, sizeOf=options.sizeOf??defaultSize(registry);
    const bodyOf=c=>{const b=boxOf(c,sizeOf(c));return {x:b.x0,y:b.y0,w:b.x1-b.x0,h:b.y1-b.y0};};
    const existing=new Set([...args.netlist.components.map(c=>c.id),...Object.keys(args.positions??{})]);
    const helpers=new Set(winner.document.components.filter(c=>!existing.has(c.id)&&registry.getType(c.type).netLabel).map(c=>c.id));
    if(!helpers.size) return winner;
    const only=new Set(winner.document.wires.map(w=>w.id));
    const valid=candidate=>{try{assertDomainGeometry(candidate,registry,only);return true;}catch{return false;}};
    const partition=s=>computeNets(s,registry).map(n=>n.ports.map(p=>p.componentId+'.'+p.portId).sort().join('|')).sort().join(';');
    const budget={get left(){return work.textProposals;},set left(v){work.textProposals=v;},get tried(){return work.textTried;},set tried(v){work.textTried=v;},get refused(){return work.textRefused;},set refused(v){work.textRefused=v;}};
    const repaired=repairLabelsOnText(winner.document,registry,{helpers,bodyOf,textItems,grid:G,valid,partition,budget});
    const {state:st,before:start,after:now,moved}=repaired;
    if(!moved) { winner.stats.lateText={before:start,after:start,moved:0,tried:repaired.tried,refused:repaired.refused,why:repaired.why,exhausted:repaired.exhausted,budgetLeft:work.textProposals,totalTried:work.textTried,totalRefused:work.textRefused}; return winner; }
    const stats={...winner.stats,lateText:{before:start,after:now,moved,tried:repaired.tried,refused:repaired.refused,why:repaired.why,exhausted:repaired.exhausted,budgetLeft:work.textProposals,totalTried:work.textTried,totalRefused:work.textRefused}};
    measureLayout(fromJSON(st,registry).state,registry,bodyOf,G,stats,winner.warnings,stats.shaftsOpen,true);
    return {...winner,document:st,stats};
  }
  // Meters reserve their place in the physical graph; their final orientation and labels'
  // orientation/offset are decided against the completed route, never the user's drawing.
  function lateRepair(winner) {
  if(args.previous||Object.keys(args.positions??{}).length||args.options?.orient===false) return winner;
  {
    const {registry,options={}}=args, sizeOf=options.sizeOf??defaultSize(registry);
    const bodyOf=c=>{const b=boxOf(c,sizeOf(c));return {x:b.x0,y:b.y0,w:b.x1-b.x0,h:b.y1-b.y0};};
    const onlyComponents=new Set(winner.document.components.filter(c=>isLateRoutingSymbol(registry,c)).map(c=>c.id));
    const report=state=>analyzeWires(state,registry,{bodyOf});
    const before=report(winner.document);
    const hits=r=>r.throughBody.filter(x=>onlyComponents.has(x.component)).length;
    if(hits(before)){
      const partition=s=>computeNets(s,registry).map(n=>n.ports.map(p=>p.componentId+'.'+p.portId).sort().join('|')).sort().join(';');
      const expected=partition(winner.document);
      const acceptCandidate=(candidate,previous)=>{
        try{
          assertDomainGeometry(candidate,registry);
          fromJSON(candidate,registry);
          const a=report(candidate),b=report(previous);
          return partition(candidate)===expected&&hits(a)<hits(b)&&
            ['pinsOnWire','throughBody','bodyOverlaps','overlaps','crossingsNearPin','crossings','uTurns'].every(k=>a[k].length<=b[k].length);
        }catch{return false;}
      };
      const result=reorientRepair(winner.document,registry,{bodyOf,grid:options.grid??G_DEFAULT,rounds:2,onlyComponents,acceptCandidate});
      if(result.turned){
        const stats={...winner.stats};
        measureLayout(result.state,registry,bodyOf,options.grid??G_DEFAULT,stats,winner.warnings,stats.shaftsOpen,true);
        winner={...winner,document:result.state,stats};
      }
    }
    winner.stats.lateBodyHits=hits(report(winner.document));
    }
  return winner;
  }
  if(!finalized) winner=lateRepair(winner);
  return finish(winner);
}
function autoLayoutOnce({registry, netlist, previous = null, positions = {}, options = {}}) {
  const G = options.grid ?? G_DEFAULT;
  const sizeOf = options.sizeOf ?? defaultSize(registry);
  const groundTypes = options.groundTypes ?? {};
  const groundSet = new Set(Object.values(groundTypes));
  const refNames = new Set(options.referenceNames ?? []);
  const routerKind = options.router ?? 'grid';
  const domainPolicy = options.priority !== false;
  const profile = (domainPolicy && PROFILES[options.routingProfile]) || PROFILES.base;
  const {legible = false, repair = false} = profile;
  const labelThreshold = (options.labelThreshold ?? 420) * (profile.reach ?? 1), maxCrossings = options.maxCrossings ?? 2;
  const classWeights = (kind, forward = false) => ({kind, ...(legible ? {...LEGIBLE_WEIGHTS[kind], near: 3}
    : {bend: ROUTING_COST[kind].bend * 10, near: ROUTING_COST[kind].near * 10, forward}),
    protectLeads: !!profile.leads, pinClear: profile.pinClear ?? 0});
  const namedNets = new Set(options.namedNets ?? []);
  const anchorNames = new Set(options.anchorNames ?? []);   // generated names (n5, 12) that the drawing keeps anchored without a label: the hierarchical profile asks for the ones that the baseline carried on a label
  const warnings = [], diagnostics = [];
  /** Structured notice for the interface (texts by `code` in the locales of each application); a warning is also kept as text in `warnings`. */
  const diagnose = (code, params, severity = 'warning') => { diagnostics.push({code, severity, params}); if (severity !== 'info') warnings.push(diagnosticText(code, params)); };
  let shaftsOpen = 0;                          // shafts (mechanical nets) that could not be drawn straight
  const labels = findLabelTypes(registry);
  const isLabelType = (t) => !!registry.getType(t).netLabel;
  const isTie = (c) => registry.getType(c.type).tie === true;   // a busbar: its pins are one node without any wire

  /* ---------- 1. input: real components, pins, nets ---------- */
  const real = [], groundPool = [];            // groundPool: netlist ground components (reused as symbols of reference nets)
  const seenIds = new Set();
  for (const nc of netlist.components) {
    if (seenIds.has(nc.id)) throw new Error(`auto-layout: id duplicado ${nc.id}`);
    seenIds.add(nc.id);
    if (!registry.hasType(nc.type)) throw new Error(`auto-layout: tipo desconhecido ${nc.type}`);
    (groundSet.has(nc.type) ? groundPool : real).push(nc);
  }
  const d_of = (t) => registry.getType(t);
  const paramsFor = (nc) => completeParams(registry, nc.type, nc.params);
  const comps = new Map();                     // id -> editor component (placement filled later)
  for (const nc of real) comps.set(nc.id, {id: nc.id, type: nc.type, domainId: d_of(nc.type).domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, ...(nc.disabled === true ? {disabled: true} : {}), ...(nc.bypass === true ? {bypass: true} : {}), ...(nc.group ? {group: nc.group} : {}), params: paramsFor(nc)});
  const portList = (c) => componentPorts(registry, c);
  const nets = new Map();                      // net name -> {name, pins:[{ref,comp,port,kind,domain}], reference, ground:[netlist ground comps]}
  const netOf = (name) => { if (!nets.has(name)) nets.set(name, {name, pins: [], reference: refNames.has(name), grounds: []}); return nets.get(name); };
  for (const nc of real) {
    const c = comps.get(nc.id), ports = portList(c);
    for (const [pid, net] of Object.entries(nc.ports ?? {})) {
      const p = ports.find((q) => q.id === pid);
      if (!p) { warnings.push(`${nc.id}.${pid}: porta inexistente`); continue; }
      netOf(String(net)).pins.push({ref: refOf(nc.id, pid), comp: c, port: p});
    }
  }
  for (const g of groundPool) for (const net of Object.values(g.ports ?? {})) { const n = netOf(String(net)); n.reference = true; n.grounds.push(g); }
  const pinInfo = new Map();                   // ref -> net
  for (const n of nets.values()) for (const p of n.pins) pinInfo.set(p.ref, n);

  /* ---------- 2. previous document ---------- */
  let prev = null;
  if (previous) {
    try { prev = fromJSON(previous, registry).state; } catch (e) { warnings.push(`documento anterior ignorado: ${e.message}`); }
  }
  const prevComp = new Map((prev?.components ?? []).map((c) => [c.id, c]));
  const keptReal = new Set();                  // real components that keep their identity (same id and type)
  for (const c of comps.values()) { const p = prevComp.get(c.id); if (p && p.type === c.type) keptReal.add(c.id); }
  const placement = new Map();                 // id -> {x,y,rotation,mirror} for components whose placement is known
  const fixedByCaller = new Set();
  for (const c of comps.values()) {
    const pos = positions[c.id];
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      placement.set(c.id, {x: snapTo(pos.x, G), y: snapTo(pos.y, G), rotation: [0, 90, 180, 270].includes(pos.rotation) ? pos.rotation : 0, mirror: !!pos.mirror});
      fixedByCaller.add(c.id);
    } else if (keptReal.has(c.id)) { const p = prevComp.get(c.id); placement.set(c.id, {x: p.position.x, y: p.position.y, rotation: p.rotation, mirror: p.mirror}); }
  }
  const moved = new Set();                     // kept components whose placement differs from `previous`
  for (const id of keptReal) { const p = prevComp.get(id), q = placement.get(id); if (!q || q.x !== p.position.x || q.y !== p.position.y || q.rotation !== p.rotation || q.mirror !== p.mirror) moved.add(id); }

  /* ---------- 3. which previous nets survive ---------- */
  const keptNets = [];                         // {net (computeNets entry), name}
  const reroute = new Set(options.reroute ?? []);   // wires whose nets are not kept
  const prevHelpers = new Set();               // ids of previous components that are not real (labels, ground symbols)
  const isHelperPrev = (c) => !comps.has(c.id) && (isLabelType(c.type) || groundSet.has(c.type));
  let prevNets = [];
  if (prev) {
    for (const c of prev.components) if (isHelperPrev(c)) prevHelpers.add(c.id);
    prevNets = computeNets(prev, options.pieces ? wiresOnly(registry) : registry);
    const manualRefs = new Set(prev.components.flatMap((c) => allPorts(registry, c).filter((p) => p.manual).map((p) => refOf(c.id, p.id))));
    const portsByNet = new Map();
    for (const pn of prevNets) {
      if (pn.wires.some((id) => reroute.has(id))) continue;
      const realPins = pn.ports.filter((p) => keptReal.has(p.componentId) && !manualRefs.has(refOf(p.componentId, p.portId))).map((p) => refOf(p.componentId, p.portId));   // a wire on a pin of the busbar's grid keeps its net
      const foreign = pn.ports.some((p) => !keptReal.has(p.componentId) && !prevHelpers.has(p.componentId));
      if (foreign || !realPins.length || realPins.some((r) => moved.has(r.split('.')[0]))) continue;
      const target = new Set(realPins.map((r) => pinInfo.get(r)?.name));
      if (target.size !== 1 || target.has(undefined)) continue;
      const X = nets.get([...target][0]);
      const hasGround = pn.ports.some((p) => prevHelpers.has(p.componentId) && groundSet.has(prevComp.get(p.componentId).type));
      if (X.reference) { if (!hasGround) continue; if (!realPins.every((r) => pinInfo.get(r) === X)) continue; }
      else {
        if (hasGround || X.pins.length !== realPins.length) continue;
        if (!X.pins.every((p) => realPins.includes(p.ref))) continue;
      }
      // every real pin of the old net must still exist with the same net membership (checked above)
      keptNets.push({pn, net: X}); portsByNet.set(pn.id, X);
    }
  }
  const keptPin = new Set(keptNets.flatMap((k) => k.pn.ports.filter((p) => keptReal.has(p.componentId)).map((p) => refOf(p.componentId, p.portId))));
  const keptWireIds = new Set(keptNets.flatMap((k) => k.pn.wires)), keptJunctionIds = new Set(keptNets.flatMap((k) => k.pn.junctions));
  const keptHelperIds = new Set(keptNets.flatMap((k) => k.pn.ports.filter((p) => prevHelpers.has(p.componentId)).map((p) => p.componentId)));

  /* ---------- 4. placement of components without a known position ---------- */
  const todo = [...comps.values()].filter((c) => !placement.has(c.id));
  let bridgeGroups=0, branchParts=0;
  const topologyLocked=new Set(), topologyWires=new Map();   // net name -> polylines that the bridge template draws
  let converterPlan = null;                    // the DC-DC ladder that the hierarchical placement made ({conv, returnY}); its wires come from the final positions
  if (todo.length) {
    if (!placement.size) {
      if(profile.topology)bridgeGroups=placePowerTopology(todo,topologyLocked,topologyWires);
      if(!bridgeGroups&&profile.branches)branchParts=placePassiveBranches(topologyLocked);
      if(branchParts){const rest=todo.filter(c=>!placement.has(c.id));if(rest.length)incrementalPlacement(rest);}
      else if(!bridgeGroups) {
        if (profile.hierarchy) placeHierarchy(todo); else fullPlacement(todo);
      }
    } else incrementalPlacement(todo);
  }
  if (options.orient === true && todo.length) orientComponents(todo.filter(c=>!topologyLocked.has(c.id)));
  if (todo.length) alignShafts(todo);
  for (const c of comps.values()) { const p = placement.get(c.id); c.position = {x: p.x, y: p.y}; c.rotation = p.rotation; c.mirror = p.mirror; }

  /* ---------- 5. document pieces that survive; counters ---------- */
  const outComps = [...comps.values()];
  const keptHelperComps = prev ? prev.components.filter((c) => keptHelperIds.has(c.id)).map(clone) : [];
  const allComps = () => [...outComps, ...keptHelperComps, ...newHelpers];
  const newHelpers = [];
  const outWires = prev ? prev.wires.filter((w) => keptWireIds.has(w.id)).map(clone) : [];
  const outJunctions = prev ? prev.junctions.filter((j) => keptJunctionIds.has(j.id)).map(clone) : [];
  for (const c of outComps) {   // kept components: keep their extra fields (display...), refresh params and placement
    const p = prevComp.get(c.id);
    if (p && keptReal.has(c.id)) { const off = c.disabled, through = c.bypass, group = c.group, extra = {...clone(p), params: c.params, position: c.position, rotation: c.rotation, mirror: c.mirror}; Object.assign(c, extra); if (off) c.disabled = true; else delete c.disabled; if (through) c.bypass = true; else delete c.bypass; if (group) c.group = group; else delete c.group; }
  }
  const counters = {component: {...(prev?.counters.component ?? {})}, wire: prev?.counters.wire ?? 0, junction: prev?.counters.junction ?? 0};
  const usedIds = new Set([...outComps, ...keptHelperComps].map((c) => c.id));
  const takeId = (prefix, preferred) => {
    if (preferred && !usedIds.has(preferred)) { usedIds.add(preferred); return preferred; }
    let n = counters.component[prefix] ?? 0;
    do n++; while (usedIds.has(prefix + n));
    counters.component[prefix] = n; usedIds.add(prefix + n); return prefix + n;
  };
  const labelNames = new Set(keptHelperComps.filter((c) => isLabelType(c.type)).map((c) => c.params[d_of(c.type).netLabel.param]));
  for (const c of outComps) if (isLabelType(c.type)) labelNames.add(c.params[d_of(c.type).netLabel.param]);
  for (const name of namedNets) labelNames.add(name);   // reserved: other nets never take these names
  const userNames = new Set([...nets.keys()].filter((name) => USER_NET_NAME.test(name) && !AUTO_NET_NAME.test(name)));   // permanent: a failed attempt never frees one
  for (const name of userNames) labelNames.add(name);   // the real names come first: a generated name never takes one

  /* ---------- 6. helpers (ground symbols, labels) and routing of the nets that are not kept ---------- */
  const bodyComps = () => [...outComps, ...keptHelperComps, ...newHelpers];
  const keptPolylines = outWires.map((w) => [w.from, ...[], w.to]);   // placeholder, filled below with absolute points
  const stateForPos = {components: bodyComps(), junctions: outJunctions, wires: outWires};
  const absPoints = (w) => { const a = endpointPosition(stateForPos, registry, w.from), b = endpointPosition(stateForPos, registry, w.to); return [a, ...w.vertices, b]; };
  void keptPolylines;
  const router = new GridRouter(registry, bodyComps(), {sizeOf, grid: G, margin: 280, work: options.work});
  if (routerKind === 'grid' || domainPolicy) {
    if (!domainPolicy) router.addFixed(outWires.map(absPoints), -1);
    else {
      const byWire = new Map(outWires.map(w => [w.id, w]));
      keptNets.forEach(({pn, net}, i) => router.addFixed(pn.wires.map(id => byWire.get(id)).filter(Boolean).map(absPoints), -1-i, net.pins.map(p => portClass(p.port)).sort((a,b) => CLASS_RANK[a]-CLASS_RANK[b])[0] ?? 'signal'));
    }
  }
  const boxes = new Map(bodyComps().map((c) => [c.id, boxOf(c, sizeOf(c))]));
  const fixedSegs = outWires.flatMap((w) => { const p = absPoints(w); return p.slice(1).map((q, i) => ({a: p[i], b: q})); });
  const collides = (box, margin) => {
    for (const b of boxes.values()) if (box.x0 < b.x1 + margin && b.x0 < box.x1 + margin && box.y0 < b.y1 + margin && b.y0 < box.y1 + margin) return true;
    for (const s of fixedSegs) {
      const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y);
      if (x1 > box.x0 && x0 < box.x1 && y1 > box.y0 && y0 < box.y1) return true;
    }
    return false;
  };
  let wireSeq = 0, tagSeq = 0;
  const newWires = [], stubWires = [];
  const stats = {bridgeGroups, branchParts, ...(converterPlan ? {converterKind: converterPlan.conv.kind, ...(converterPlan.frame ? {converterFrame: converterPlan.frame} : {})} : {}), components: comps.size, placed: todo.length, kept: keptReal.size, nets: 0, netsKept: keptNets.length, netsRouted: 0, labelsAdded: 0, wiresKept: outWires.length};

  const addHelper = (type, name, preferredId) => {
    const d = d_of(type), params = Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
    if (d.netLabel) params[d.netLabel.param] = name;
    return {id: takeId(d.prefix, preferredId), type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params};
  };
  /** Places helper `h` so that its port faces pin `pin` (exit direction `dir`); returns the pin ref of the helper or null. */
  function placeStub(pin, h) {
    const d = d_of(h.type), hp = d.ports[0], size = sizeOf(h);
    const exit = portExit(registry, pin.comp, pin.port, boxes.get(pin.comp.id)), e = {x: exit.dir[0], y: exit.dir[1]};
    const cands = [];
    for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
      const probe = {...h, position: {x: 0, y: 0}, rotation, mirror}, box0 = boxOf(probe, size);
      const q = portExit(registry, probe, hp, box0), face = {x: q.dir[0], y: q.dir[1]};
      const penalty = (rotation ? 3 : 0) + (mirror ? 1 : 0);   // a turned label (straight stub) beats a one-bend stub (cost >= 7): no U-shaped detour around the pin
      for (const L of repair ? [20, 30, 40, 60, 80, 100, 120, 140, 180, 220] : [20, 30, 40, 60, 80, 100, 120]) {
        // straight stub: helper pin at pin + e*L, helper facing back
        if (face.x === -e.x && face.y === -e.y) cands.push({rotation, mirror, at: {x: exit.pos.x + e.x * L, y: exit.pos.y + e.y * L}, cost: penalty + L / 10});
        // one-bend stub: helper pin at pin + e*L + s*perp*20, helper facing back along the perpendicular
        for (const s of [1, -1]) for (const M of [20, 30, 50, 70, 100]) {
          const perp = {x: Math.abs(e.y) * s, y: Math.abs(e.x) * s};
          if (face.x === -perp.x && face.y === -perp.y) cands.push({rotation, mirror, at: {x: exit.pos.x + e.x * L + perp.x * M, y: exit.pos.y + e.y * L + perp.y * M}, cost: penalty + L / 10 + 5 + (s < 0 ? 0.5 : 0) + M / 40});
        }
      }
    }
    cands.sort((a, b) => a.cost - b.cost);
    let fallback = null;
    for (const cand of cands) {
      const probe = {...h, position: {x: 0, y: 0}, rotation: cand.rotation, mirror: cand.mirror};
      const off = transformPoint(hp.offset, cand.rotation, cand.mirror, {x: 0, y: 0});
      probe.position = {x: snapTo(cand.at.x - off.x, G), y: snapTo(cand.at.y - off.y, G)};
      const box = boxOf(probe, size);
      if (collides(box, 10)) continue;
      if (domainPolicy) {
        const [i0,j0]=router.toCell({x:box.x0,y:box.y0}), [i1,j1]=router.toCell({x:box.x1,y:box.y1});
        let occupied=false; for(let j=j0;j<=j1&&!occupied;j++)for(let i=i0;i<=i1;i++)if(router.inside(i,j)&&router.occ.has(router.idx(i,j))){occupied=true;break;}
        if (occupied) continue;
      }
      const fit={position:probe.position,rotation:cand.rotation,mirror:cand.mirror};
      if(repair && routerKind === 'grid') {
        // A free helper body is not enough: its natural straight/L lead must also be free.
        // Keep the first body-only candidate as a fallback if all leads need detours.
        fallback ??= fit;
        const start=router.toCell(exit.pos), end=router.toCell(transformPoint(hp.offset, cand.rotation,cand.mirror,probe.position));
        const elbow=e.x?[end[0],start[1]]:[start[0],end[1]];
        let clear=true;
        for(const [a,b] of [[start,elbow],[elbow,end]]) {
          const dx=Math.sign(b[0]-a[0]),dy=Math.sign(b[1]-a[1]);
          let i=a[0],j=a[1];
          for(;;) {
            const k=router.idx(i,j);
            if(!(i===start[0]&&j===start[1]) && (!router.inside(i,j)||router.blocked[k]||router.occ.has(k)||router.pinCell.has(k))) {clear=false;break;}
            if(i===b[0]&&j===b[1])break;
            i+=dx;j+=dy;
          }
          if(!clear)break;
        }
        if(!clear)continue;
      }
      Object.assign(h,fit);
      return true;
    }
    if(fallback){Object.assign(h,fallback);return true;}
    return false;
  }
  /** Connects two pin refs: grid router first (atomic), then pair router, then a plain L. Returns {wires?, ok}. */
  const stubNets = [];
  function connectStub(a, b, kind) {
    const tag = ++tagSeq;
    if (routerKind === 'grid') {
      const r = router.routeNet(tag, [a, b], domainPolicy ? classWeights(kind) : null);
      if (r.ok) { stubNets.push(tag); return; }
    }
    pairWires([a, b], kind);
  }
  function pairWires(refs, kind = null) {
    const pts = refs.map((r) => ({ref: r, pos: router.pinPos(r)}));
    const joined = [pts[0]];
    const obstacles = bodyComps().map((c) => ({...boxOf(c, sizeOf(c))})).map((b) => ({x: b.x0 + 1, y: b.y0 + 1, width: b.x1 - b.x0 - 2, height: b.y1 - b.y0 - 2}));
    const rest = pts.slice(1);
    const existing = [];
    // in the drawing that only shows what is impossible, a shaft whose pins are in line stays straight: what is reported is the wire in its way
    const forbidden = domainPolicy && kind && !(options.relaxed && kind === 'mechanical') ? [...router.occ.entries()].filter(([,o]) => o.kind && !Number.isFinite(crossingCost(kind,o.kind))).map(([k]) => ({x:router.ox+(k%router.W)*G-1,y:router.oy+Math.floor(k/router.W)*G-1,width:2,height:2})) : [];
    while (rest.length) {
      let best = null;
      for (const p of rest) for (const q of joined) { const d = dist1(p.pos, q.pos); if (!best || d < best.d) best = {p, q, d}; }
      rest.splice(rest.indexOf(best.p), 1);
      const dirOf = (ref) => { const c = router.byId.get(ref.split('.')[0]), port = componentPorts(registry, c).find((x) => x.id === ref.split('.')[1]); const ex = portExit(registry, c, port, boxOf(c, sizeOf(c))); return {x: ex.dir[0], y: ex.dir[1]}; };
      const foreignPins = domainPolicy ? [...router.pinRef.values()].filter(p=>p.ref!==best.q.ref && p.ref!==best.p.ref).map(p=>p.pos)
        .filter(p=>dist1(p,best.q.pos)>0 && dist1(p,best.p.pos)>0) : [];
      const pinObstacles=foreignPins.map(p=>({x:p.x-1,y:p.y-1,width:2,height:2}));
      const r = routeOrthogonal(best.q.pos, best.p.pos, {obstacles: [...forbidden,...obstacles,...pinObstacles].filter((o) => !(best.q.pos.x >= o.x && best.q.pos.x <= o.x + o.width && best.q.pos.y >= o.y && best.q.pos.y <= o.y + o.height) && !(best.p.pos.x >= o.x && best.p.pos.x <= o.x + o.width && best.p.pos.y >= o.y && best.p.pos.y <= o.y + o.height)), existingWires: existing, avoidPoints:foreignPins, grid: G, startDir: dirOf(best.q.ref), endDir: dirOf(best.p.ref)});
      existing.push(r.points);
      if (domainPolicy && kind) router.addFixed([r.points], ++tagSeq, kind);
      const [ci, pi] = [best.q.ref.split('.'), best.p.ref.split('.')];
      newWires.push({from: {componentId: ci[0], portId: ci[1]}, to: {componentId: pi[0], portId: pi[1]}, vertices: r.points.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
      joined.push(best.p);
    }
  }
  const pinRefOfHelper = (h) => refOf(h.id, d_of(h.type).ports[0].id);
  const registerHelper = (h) => {
    newHelpers.push(h); boxes.set(h.id, boxOf(h, sizeOf(h))); router.addBody(h);
  };
  /** Plans a helper symbol for `pin` (placement found, box reserved, nothing routed yet); null when no free place exists. */
  function planStub(pin, type, name, preferredId) {
    const h = addHelper(type, name, preferredId);
    if (!placeStub(pin, h)) { if (globalThis.__dbg) console.log('nofit', pin.ref, type); usedIds.delete(h.id); return null; }
    boxes.set(h.id, boxOf(h, sizeOf(h)));
    return {pin, h};
  }
  const dropPlan = (pl) => { boxes.delete(pl.h.id); usedIds.delete(pl.h.id); };
  function commitStub(pl) { newHelpers.push(pl.h); router.addBody(pl.h); connectStub(pl.pin.ref, pinRefOfHelper(pl.h), portClass(pl.pin.port)); }
  function stubFor(pin, type, name, preferredId) {
    const pl = planStub(pin, type, name, preferredId);
    if (!pl) return false;
    commitStub(pl); return true;
  }
  const labelName = (net) => {
    const own = net.pins.find((p) => isLabelType(p.comp.type));   // drawn again with its label (`pieces`): the net keeps that name
    if (own) return own.comp.params[d_of(own.comp.type).netLabel.param];
    if (namedNets.has(net.name)) return net.name;
    if (USER_NET_NAME.test(net.name) && !AUTO_NET_NAME.test(net.name)) return net.name;   // a name the user wrote is a valid identifier: the label carries it whole, never shortened
    const base = /^[A-Za-z_]/.test(net.name) ? net.name.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 20) : `n${String(net.name).replace(/[^A-Za-z0-9_]/g, '_')}`.slice(0, 20);
    let name = base || 'n', k = 2;
    while (labelNames.has(name)) name = `${base}_${k++}`.slice(0, 24);
    labelNames.add(name);
    return name;
  };
  const domainOf = (pin) => pin.port.domain;
  const keptRefs = keptPin;

  // reference nets: a ground symbol per pin
  const poolByDomain = new Map();
  for (const g of groundPool) { const dom = d_of(g.type).ports[0].domain; if (!poolByDomain.has(dom)) poolByDomain.set(dom, []); poolByDomain.get(dom).push(g); }
  const netList = [...nets.values()].filter((n) => n.pins.length || n.grounds.length);
  stats.nets = netList.filter((n) => n.reference || n.pins.length > 1).length;
  const refNets = netList.filter((n) => n.reference);
  const keptNetNames = new Set(keptNets.map((k) => k.net.name));
  const routedFirst = new Set(), placedNow = new Set(todo.map((c) => c.id));
  let bentShafts = 0;
  // the shafts that must be straight have one path each: they come before the ones that a gearbox may turn
  const shafts = netList.filter((n) => !n.reference && n.pins.length > 1 && !keptNetNames.has(n.name) && n.pins.every((p) => portClass(p.port) === 'mechanical'));
  const turns = (n) => Number(n.pins.some((p) => isGear(registry, p.comp)));
  if (domainPolicy) for (const n of shafts.sort((a, b) => turns(a) - turns(b))) {
    const tag = ++tagSeq, r = router.routeNet(tag,n.pins.map(p=>p.ref),classWeights('mechanical'));
    if (r.ok) { routedFirst.add(n.name); stats.netsRouted++; }
    // The shaft of a gearbox may turn, as little as possible, when the positions are given or no placement makes it straight. Any other shaft is a
    // straight line or the drawing is not valid.
    else if (n.pins.some((p) => isGear(registry, p.comp)) && (options.bendShafts || n.pins.every((p) => !placedNow.has(p.comp.id)))) {
      bentShafts++;
      if (router.routeNet(++tagSeq, n.pins.map((p) => p.ref), {...classWeights('mechanical'), bend: SHAFT_CORNER, corners: true}).ok) { routedFirst.add(n.name); stats.netsRouted++; }
    }
  }

  // The ladder of a DC-DC converter: trunks of the chain nets and the return rail with one ground symbol, from the pins where the parts ended up
  if (converterPlan) {
    const pinAtFinal = (id, port) => { const p = placement.get(id), c = comps.get(id); return transformPoint(portList(c).find(q => q.id === port).offset, p.rotation, p.mirror, {x: p.x, y: p.y}); };
    const lw = ladderWires(converterPlan.conv, pinAtFinal);
    if (lw) {
      for (const [name, lines] of lw.nets) topologyWires.set(name, lines);
      converterPlan.wires = lw;
      const rail = lw.ret.lines[0];
      converterPlan.frame = {bends: 4, railLength: Math.abs(rail[rail.length - 1].x - rail[0].x)};
      stats.converterFrame = converterPlan.frame;
    }
  }
  // The wires of a bridge drawing are part of its template (phase lanes, rails); a net whose template is not free is routed as any other.
  for (const [name, seed] of topologyWires) {
    const n = nets.get(name);
    if (!n || n.reference || keptNetNames.has(name) || namedNets.has(name)) continue;
    if (router.routeNet(++tagSeq, n.pins.map((p) => p.ref), classWeights('power'), seed).ok) { routedFirst.add(name); stats.netsRouted++; }
  }
  // The return rail of a DC-DC ladder: its branches joined by one rail with a single ground symbol, as a power electronics drawing has it.
  // The ladder is a template, not a guess: if the rail cannot be drawn, the candidate fails and the others compete.
  if (converterPlan?.wires?.ret) {
    const ret = converterPlan.wires.ret, refs = ret.pins.map(p => refOf(p.id, p.port)), net = pinInfo.get(refs[0]);
    if (!net?.reference || !refs.every(r => pinInfo.get(r) === net)) throw new LayoutError('placement', 'retorno do conversor não é uma referência única');
    const pin = net.pins.find(p => p.ref === refs[0]), type = groundTypes[domainOf(pin)];
    if (!type) throw new LayoutError('placement', 'sem símbolo de terra para o retorno do conversor');
    const h = addHelper(type, '', net.grounds.find(g => g.type === type && !usedIds.has(g.id))?.id), hp = d_of(type).ports[0], size = sizeOf(h);
    let fit = null;
    for (const rotation of [0, 90, 180, 270]) {
      const probe = {...h, position: {x: 0, y: 0}, rotation, mirror: false}, q = portExit(registry, probe, hp, boxOf(probe, size));
      if (q.dir[0] !== 0 || q.dir[1] !== -1) continue;
      const off = transformPoint(hp.offset, rotation, false, {x: 0, y: 0});
      fit = {rotation, position: {x: ret.ground.x - off.x, y: ret.ground.y - off.y}};
      break;
    }
    if (!fit) throw new LayoutError('placement', 'símbolo de terra sem posição para o retorno do conversor');
    Object.assign(h, fit);
    if (collides(boxOf(h, size), 10)) throw new LayoutError('placement', 'sem espaço para o símbolo de terra do retorno');
    registerHelper(h);
    const lines = [...ret.lines, [{x: ret.ground.x, y: ret.railY}, {x: ret.ground.x, y: ret.ground.y}]];
    if (!router.routeNet(++tagSeq, [...refs, pinRefOfHelper(h)], classWeights('power'), lines).ok) throw new LayoutError('routing', 'retorno do conversor sem traçado');
    for (const r of refs) keptRefs.add(r);
    stats.netsRouted++;
  }
  for (const n of refNets) {
    let touched = false;
    for (const pin of n.pins) {
      if (keptRefs.has(pin.ref)) continue;
      const type = groundTypes[domainOf(pin)];
      if (!type) { warnings.push(`${pin.ref}: sem símbolo de terra para o domínio ${domainOf(pin)}`); continue; }
      const pool = n.grounds.filter((g) => g.type === type && !usedIds.has(g.id));
      if (!stubFor(pin, type, '', pool[0]?.id)) warnings.push(`${pin.ref}: sem espaço para o símbolo de terra`);
      touched = true;
    }
    if (touched) stats.netsRouted++;
  }
  // signal / physical nets: shortest first; labels for long, backward or crossing nets
  const spanOf = (n) => { const ps = n.pins.map((p) => router.pinPos(p.ref)); return Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y)); };
  const isNamed = (n) => namedNets.has(n.name) && n.pins.length > 0;
  // priority classes (mechanical > power > thermal > signal, ROUTING_RANK): higher classes are routed first, in their order, and pay more for bends and crossings;
  // lower classes yield (accept a detour or a crossing of a higher class instead of pushing it aside). `options.priority === false` restores one class.
  const prioOn = options.priority !== false;
  const netClass = (n) => (prioOn ? n.pins.map((p) => portClass(p.port)).sort((a, b) => CLASS_RANK[a] - CLASS_RANK[b])[0] ?? 'signal' : 'power');
  const weightsOf = (n) => prioOn ? classWeights(netClass(n), netClass(n) === 'signal' && n.pins.filter(p => p.port.kind === 'signal-out').length === 1) : null;
  const labelKind = n => netClass(n) === 'signal' && n.pins.some(p => portList(p.comp).some(q => isPhysical(q))) && n.pins.some(p => !portList(p.comp).some(q => isPhysical(q))) ? 'interface' : netClass(n);
  const difficulty = n => n.pins.reduce((sum,p) => {
    const pin = router.pinRef.get(p.ref);
    // Narrow or blocked exits have fewer ways to reach the rest of the diagram.
    let free = 0;
    for (let d=1;d<=3;d++) for (let side=-1;side<=1;side++) {
      const i=pin.i+pin.dir[0]*d-pin.dir[1]*side, j=pin.j+pin.dir[1]*d+pin.dir[0]*side;
      if (router.inside(i,j) && !router.blocked[router.idx(i,j)]) free++;
    }
    return sum + (9-free);
  },0);
  const work = netList.filter((n) => !n.reference && (n.pins.length > 1 || isNamed(n)) && !keptNetNames.has(n.name) && !routedFirst.has(n.name)).map((n) => ({n, span: spanOf(n), rank: profile.topology&&netClass(n)==='thermal'&&n.pins.length>2 ? -1 : CLASS_RANK[netClass(n)], difficulty: profile.hardestFirst ? difficulty(n) : 0})).sort((a, b) => a.rank - b.rank || b.difficulty - a.difficulty || a.span - b.span);
  const unlabeled = (n) => n.pins.filter((p) => !isLabelType(p.comp.type));
  const labelCapable = (n) => {
    const kinds = new Set(unlabeled(n).map((p) => (isPhysical(p.port) ? 'e' : 's')));
    if (kinds.size !== 1) return false;
    if (n.pins.some((p) => isTie(p.comp))) return false;   // the bar already is the node: wires to it, never labels
    // a shaft (rotational mechanical net) is never drawn with net labels: only wires
    if (n.pins.some((p) => p.port.domain === 'mechanical')) return false;
    return kinds.has('e') ? new Set(unlabeled(n).map(domainOf)).size === 1 && labels.phys.has(unlabeled(n)[0].port.domain) : !!(labels.goto && labels.from);
  };
  const backward = (n) => {
    if (n.pins.some((p) => isPhysical(p.port))) return false;
    const drv = n.pins.filter((p) => p.port.kind === 'signal-out'), con = n.pins.filter((p) => p.port.kind === 'signal-in');
    return drv.some((d) => con.some((c) => router.pinPos(c.ref).x <= router.pinPos(d.ref).x));
  };
  function labelNet(n, maxWireCost = Infinity, singletons = false) {
    if (unlabeled(n).length < n.pins.length) return tryLabelNet({...n, pins: unlabeled(n)}, maxWireCost, unlabeled(n).map((p) => [p]), singletons, labelName(n));
    // Keep short local connections wired, using one label per cluster rather than one per pin.
    if (!singletons && domainPolicy && routerKind === 'grid' && (profile.hybrid || (legible && netClass(n) === 'power')) && n.pins.length >= 3) {
      const groups = clusterLabelPins(n.pins, p => router.pinPos(p.ref), netClass(n) === 'power' ? 120 * (profile.cluster ?? 1) : 160);
      if (groups.length > 1 && groups.length < n.pins.length && tryLabelNet(n,maxWireCost,groups)) return true;
    }
    return tryLabelNet(n,maxWireCost,n.pins.map(p=>[p]),singletons);
  }
  const labelledNames = new Set();   // names of the nets that have a label of the drawing
  function tryLabelNet(n, maxWireCost, groups, strict = false, given = null) {
    const hybrid = groups.some(g => g.length > 1);
    const name = given ?? labelName(n), reserved = given !== null || namedNets.has(name) || userNames.has(name);
    const kinds = isPhysical(n.pins[0].port) ? 'phys' : 'sig';
    const plans = [];
    for (const group of groups) {
      // The driver's cluster gets the Goto; consumer-only groups get From.
      const pin = group.find(p=>p.port.kind === 'signal-out') ?? group[0];
      const type = kinds === 'phys' ? labels.phys.get(pin.port.domain) : (pin.port.kind === 'signal-out' ? labels.goto : labels.from);
      const pl = planStub(pin, type, name);
      if (!pl) { plans.forEach(dropPlan); if (!reserved) labelNames.delete(name); return false; }
      plans.push({...pl, group});
    }
    if (domainPolicy && routerKind === 'grid') {
      // Trial labels and their actual stubs as one transaction; no fallback can commit a forbidden crossing.
      const saved = {blocked: router.blocked.slice(), near: router.near.slice(), hug: router.hug.slice(), byId: new Map(router.byId),
        corridors: new Map(router.corridors), pinCell: new Map(router.pinCell), pinRef: new Map(router.pinRef), shared: router.shared ? new Map(router.shared) : undefined};
      const tags = [];
      let cost = 0, ok = true;
      for (const pl of plans) router.addBody(pl.h);
      for (const pl of plans) {
        const tag = ++tagSeq, r = router.routeNet(tag,[pl.pin.ref,...pl.group.filter(p=>p !== pl.pin).map(p=>p.ref),pinRefOfHelper(pl.h)],classWeights(netClass(n)));
        if (!r.ok) { ok=false; break; }
        tags.push(tag);
        if (hybrid && legible && r.uTurn) { ok=false; break; }   // a second label reads better than a wire that doubles back
        cost += r.cost / 10;
      }
      if (!ok || !preferLabels(maxWireCost,labelCost(labelKind(n),plans.length,cost))) {
        for(const tag of tags.reverse()) router.undo(tag);
        Object.assign(router,saved);
        if (!ok && maxWireCost === Infinity && !hybrid && !strict) {
          // No direct grid route exists (or the label is required by the model).
          // Try the constrained pair router for the stubs; the final hard check rejects invalid geometry.
          for (const pl of plans) commitStub(pl);
        } else {
          for(const pl of plans) dropPlan(pl);
          if (!reserved) labelNames.delete(name);
          return false;
        }
      }
      if (ok) for (const pl of plans) newHelpers.push(pl.h);
    } else for (const pl of plans) commitStub(pl);
    stats.labelsAdded += plans.length;
    labelledNames.add(n.name);
    if (hybrid) stats.hybridNets = (stats.hybridNets ?? 0) + 1;
    (stats.labelsAddedByClass ??= {})[labelKind(n)] = (stats.labelsAddedByClass?.[labelKind(n)] ?? 0) + plans.length;
    stats.labelCost = (stats.labelCost ?? 0) + labelCost(labelKind(n), plans.length, 0);
    return true;
  }
  /**
   * Wires of a net with busbars: every other pin goes to a tap of its own while there are free ones (the nearest), and each bar after the first is
   * wired to the one before. Returns lists of refs, each one tree of wires; null for a net without a busbar.
   */
  function tapGroups(n) {
    const bars = [...new Set(n.pins.filter((p) => isTie(p.comp)).map((p) => p.comp))];
    if (!bars.length) return null;
    const at = (p) => router.pinPos(p.ref), taps = n.pins.filter((p) => isTie(p.comp)), used = new Map();
    const nearest = (from, list) => {
      const free = list.filter((t) => !used.has(t.ref)), pool = free.length ? free : list;
      return pool.reduce((a, b) => (dist1(at(b), at(from)) < dist1(at(a), at(from)) ? b : a));
    };
    const join = (tap, ref) => used.set(tap.ref, [...(used.get(tap.ref) ?? [tap.ref]), ref]);
    bars.slice(1).forEach((bar, i) => { const a = nearest(taps.find((t) => t.comp === bar), taps.filter((t) => t.comp === bars[i])); const b = nearest(a, taps.filter((t) => t.comp === bar)); join(a, b.ref); used.set(b.ref, used.get(b.ref) ?? [b.ref]); });
    for (const p of n.pins) if (!isTie(p.comp)) join(nearest(p, taps), p.ref);
    return [...used.values()].filter((g) => g.length > 1);
  }
  for (const {n, span} of work) {
    stats.netsRouted++;
    const cap = labelCapable(n);
    if (isNamed(n) && cap) { if (labelNet(n)) continue; warnings.push(`rede ${n.name}: sem espaço para os rótulos com o nome da rede`); }
    if (n.pins.length < 2) continue;
    // A shared heatsink across a bridge collects several thermal terminals in the
    // power lanes. Prefer separate label stubs here rather than cross the DC rails.
    if(profile.topology&&netClass(n)==='thermal'&&cap&&n.pins.length>2&&labelNet(n,Infinity,true))continue;
    const taps = tapGroups(n);
    if (taps) {
      for (const g of taps) {
        const tag = ++tagSeq;
        if (routerKind === 'grid' && router.routeNet(tag, g, weightsOf(n)).ok) { stubNets.push(tag); continue; }
        if (routerKind === 'grid') warnings.push(`rede ${n.name}: sem rota livre; fios ortogonais simples (podem cruzar símbolos)`);
        pairWires(g, netClass(n));
      }
      continue;
    }
    if ((!domainPolicy || legible) && cap && (span > labelThreshold * (legible && netClass(n) === 'power' ? POWER_REACH : 1) || backward(n))) { if (labelNet(n)) continue; }
    const refs = n.pins.slice().sort((a,b) => Number(b.port.kind === 'signal-out') - Number(a.port.kind === 'signal-out')).map((p) => p.ref);
    if (domainPolicy && !legible && !profile.lateLabels && cap && !isNamed(n) && preferLabels(span / G, labelCost(labelKind(n), refs.length))) { if (labelNet(n,span/G)) continue; }
    if (routerKind === 'grid') {
      const tag = ++tagSeq, r = router.routeNet(tag, refs, weightsOf(n));
      if (r.ok && !(cap && (domainPolicy && !legible ? preferLabels(r.cost / 10, labelCost(labelKind(n), refs.length,0)) : r.crossings > maxCrossings))) { stubNets.push(tag); continue; }
      if (r.ok) router.undo(tag);
      if (cap && labelNet(n, domainPolicy && !legible && r.ok ? r.cost / 10 : Infinity)) continue;
      if (r.ok) { const again = router.routeNet(++tagSeq, refs, weightsOf(n)); if (again.ok) { stubNets.push(tagSeq); continue; } }
      warnings.push(`rede ${n.name}: sem rota livre; fios ortogonais simples (podem cruzar símbolos)`);
    }
    pairWires(refs, netClass(n));
  }

  // The name of a net and its drawing are apart: a name chosen by the user (vin, vo) is kept in the document (`netNames`, anchored at a pin), with or without a
  // net label. A label is drawn only where it helps the reader (long, backward or crossing nets); every other net keeps its name without one, so the names never
  // cost a label, a branch or a crossing. The nets of a previous drawing keep the names that it had, while their pin exists.
  const netNames = [];
  if (!options.pieces) {
    const seen = new Set();
    for (const n of netList) {
      if (n.reference || n.pins.length < 2 || isNamed(n) || (AUTO_NET_NAME.test(n.name) && !anchorNames.has(n.name)) || seen.has(n.name)) continue;
      if (n.pins.some((p) => isLabelType(p.comp.type) || p.comp.type === 'port')) continue;   // a label or a port block carries the name
      if (labelledNames.has(n.name)) continue;
      const pin = n.pins.find((p) => !String(p.comp.type).startsWith('sub.')) ?? n.pins[0];   // a port of a submodel instance may be switched off (`when`)
      seen.add(n.name); netNames.push({name: n.name, pin: pin.ref});
    }
    // the names of the previous drawing stay only where the netlist still gives that name to the net of the pin: a name the text replaced or took away is not brought back
    const nameAtPin = new Map(netList.flatMap((n) => n.pins.map((p) => [p.ref, n.name])));
    for (const x of prev?.netNames ?? []) if (!seen.has(x.name) && nameAtPin.get(x.pin) === x.name) { seen.add(x.name); netNames.push({name: x.name, pin: x.pin}); }
  }

  /* ---------- 7. assemble ---------- */
  const built = router.build({wireStart: 0, junctionStart: 0});
  let wn = Math.max(counters.wire, ...outWires.map((w) => Number(/^W(\d+)$/.exec(w.id)?.[1] ?? 0)), 0);
  let jn = Math.max(counters.junction, ...outJunctions.map((j) => Number(/^J(\d+)$/.exec(j.id)?.[1] ?? 0)), 0);
  const jmap = new Map();
  for (const j of built.junctions) { const id = `J${++jn}`; jmap.set(j.id, id); outJunctions.push({id, position: j.position}); }
  const fixEp = (e) => (e.junctionId !== undefined ? {junctionId: jmap.get(e.junctionId)} : e);
  const drawnNow = new Set();
  for (const w of [...built.wires, ...newWires]) { const id = `W${++wn}`; drawnNow.add(id); outWires.push({id, from: fixEp(w.from), to: fixEp(w.to), vertices: w.vertices}); }
  const documentJSON0 = {
    format: FORMAT, version: FORMAT_VERSION, domain: options.domain ?? prev?.domain ?? outComps[0]?.domainId ?? null,
    components: allComps(), junctions: outJunctions, wires: outWires, meta: clone(options.meta ?? prev?.meta ?? {}),
    ...(netNames.length ? {netNames} : {}),
    counters: {component: counters.component, wire: wn, junction: jn}
  };
  // wires drawn now that leave one pin together and part later: the branch point (dot) goes where they part, not on the pin
  const documentJSON1 = splitSharedRuns(documentJSON0, registry, {only: drawnNow}).state;
  for (const w of documentJSON1.wires) if (!keptWireIds.has(w.id)) drawnNow.add(w.id);
  // a wire keeps one grid step from the pins it does not end at (see wire-clearance.js)
  const qualityBodyOf = c => { const b = boxOf(c, sizeOf(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
  let documentJSON = clearPinsFromWires(documentJSON1, registry, {only: drawnNow, grid: G, hierarchical: repair, extended: repair, rounds: repair ? 2 : 4, maxWiresPerRound: domainPolicy ? 8 : Infinity,
    acceptCandidate: domainPolicy ? candidate => { try { assertDomainGeometry(candidate,registry,drawnNow); return true; } catch { return false; } } : null, bodyOf: qualityBodyOf}).state;
  if (domainPolicy) {
    try { assertDomainGeometry(documentJSON, registry, drawnNow); }
    catch { documentJSON = documentJSON1; }
  }
  for (const c of documentJSON.components) {   // component counters follow the ids in use
    const d = d_of(c.type), m = new RegExp(`^${d.prefix}(\\d+)$`).exec(c.id);
    if (m) documentJSON.counters.component[d.prefix] = Math.max(documentJSON.counters.component[d.prefix] ?? 0, Number(m[1]));
  }
  // verification: the editor's own connectivity must equal the netlist
  // 45° wires are valid only between members of a SEP region: when a kept wire has one, the region of the previous drawing stays in the result
  const hasDiag = documentJSON.wires.some((w) => { const p = [endpointPosition(stateForPos, registry, w.from), ...w.vertices, endpointPosition(stateForPos, registry, w.to)].filter(Boolean); return p.some((q, i) => i > 0 && q.x !== p[i - 1].x && q.y !== p[i - 1].y); });
  if (hasDiag) documentJSON.components.push(...(prev?.components ?? []).filter((c) => c.type === 'sep_region'));
  let state;
  try { ({state} = fromJSON(documentJSON, registry)); }
  catch (e) { if (e?.name !== 'EditorError') throw e; throw new LayoutError('routing', `desenho inválido: ${e.message}`); }   // a route that closes on itself, for example
  if (!options.pieces) assertConnectivity(state, registry, nets, groundSet, refNames);   // `rerouteWires` compares the whole drawings
  // every path is checked; only the last resort (`relaxed`) and the comparator without priorities may return a drawing that breaks a rule, and both say so
  stats.domainViolations = domainViolations(state, registry, drawnNow).map((v) => ({...v, ...netsOfWires(state, v.wires)}));
  if (domainPolicy && !options.relaxed) assertDomainGeometry(state, registry, drawnNow);
  const lost = options.pieces ? [] : namesLost(state), unlabelled = options.pieces ? [] : namesLost(state, false);
  // The names are safe in `netNames`, so a name is lost only when neither a label nor `netNames` carries it (`lost`, reported). A net of three pins or more that is
  // named is still better with a label than with a branch, which is what the choice of the drawing weighs (`namesUnshown`, as before the names were kept apart).
  stats.namesLost = lost.length;   // the names that nothing in the drawing carries: a real loss
  stats.namesUnshown = unlabelled.filter((n) => n.pins.length > 2 && labelCapable(n)).length;   // a named net of three pins or more without a label: the name is safe, the reader sees no label
  if (lost.length) diagnose('net-names-lost', {names: lost.map((n) => n.name).join(', '), count: lost.length}, 'info');
  shaftsOpen = Math.max(shaftsOpen, bentShafts);
  measureLayout(state,registry,qualityBodyOf,G,stats,warnings,shaftsOpen,domainPolicy);
  return {document: documentJSON, stats, warnings, diagnostics};
  /** Names of the nets of some wires and the components on them, to tell the user where a rule is broken. */
  function netsOfWires(st, ids) {
    const on = computeNets(st, registry).filter((cn) => cn.wires.some((id) => ids.includes(id)));
    const pins = on.map((cn) => cn.ports.filter((p) => comps.has(p.componentId)));
    return {nets: pins.map((list) => pinInfo.get(list.map((p) => refOf(p.componentId, p.portId)).find((ref) => pinInfo.has(ref)))?.name ?? '?'), components: [...new Set(pins.flat().map((p) => p.componentId))]};
  }
  /** Nets drawn by this call whose name was chosen by the user and that the drawing does not carry (neither a label nor `netNames`): read back from the drawing, they get an automatic name. */
  function namesLost(st, withKept = true) {
    const byId = new Map(st.components.map((c) => [c.id, c])), shown = new Map();
    for (const cn of computeNets(st, registry)) {
      const names = [...cn.ports.map((p) => byId.get(p.componentId)).filter((c) => c && isLabelType(c.type)).map((c) => c.params[d_of(c.type).netLabel.param]), ...(withKept ? cn.names : [])];
      for (const p of cn.ports) shown.set(refOf(p.componentId, p.portId), names);
    }
    return netList.filter((n) => !n.reference && n.pins.length > 1 && !keptNetNames.has(n.name) && !AUTO_NET_NAME.test(n.name) && !shown.get(n.pins[0].ref)?.includes(n.name));
  }

  /* ---------------------------------------------------------------------------------------------------------------- */
  /**
   * Series / parallel candidate (profile `branches`): the RLC paths found by findPassiveBranches go on shared horizontal rows, one group below the other,
   * and the rest of the circuit is placed around them. Nothing is drawn here (the router does it) and the netlist is not touched. A group whose symbols
   * cannot all lie on a row (a pin offset off the grid, a body that does not turn to the horizontal) is left to the ordinary placement. Returns the
   * number of components placed.
   */
  function placePassiveBranches(locked) {
    const references = [...refNames, ...groundPool.flatMap((g) => Object.values(g.ports ?? {}).map(String))];
    const row = 16 * G, gap = 6 * G;
    let y = 10 * G, count = 0;
    for (const group of findPassiveBranches(real, references)) {
      const shape = (step) => {
        const c = comps.get(step.id), ports = c && portList(c), a = ports?.find((q) => q.id === step.fromPort), b = ports?.find((q) => q.id === step.toPort);
        if (!a || !b) return null;
        for (const rotation of [0, 90, 180, 270]) {
          const left = transformPoint(a.offset, rotation, false, {x: 0, y: 0}), right = transformPoint(b.offset, rotation, false, {x: 0, y: 0});
          if (left.y === right.y && left.x < right.x) return {rotation, left, right};
        }
        return null;
      };
      const slots = passiveBranchSlots(group, shape, {x: 10 * G, y, grid: G, gap, row});
      if (!slots) continue;
      for (const q of slots) { placement.set(q.id, {x: q.x, y: q.y, rotation: q.rotation, mirror: q.mirror}); locked.add(q.id); }
      count += slots.length;
      y += group.branches.length * row + 4 * G;
    }
    return count;
  }
  /** Layered placement of every component of `list` (no component has a known position). */
  /** Bridge-aware placement candidate. The netlist is unchanged; all coordinates are
   * local to this candidate. Power and control are separated before routing. */
  function placePowerTopology(list, locked, wires, linked = true) {
    const groups=findPowerBridges(real);
    if(!groups.length)return 0;
    const rawById=new Map(real.map(c=>[c.id,c]));
    const placedBoxes=new Map(), reserved=[], outputParts=new Set();
    let outputEdge=-Infinity;
    const placed=(c,p)=>({...c,position:{x:p.x,y:p.y},rotation:p.rotation,mirror:p.mirror});
    const fits=(c,p,keepCorridors=true)=>{
      if(![p.x,p.y].every(Number.isSafeInteger))return false;
      const pc=placed(c,p), b=boxOf(pc,sizeOf(c)), m=20;
      if(outputParts.has(c.id)&&b.x0<outputEdge)return false;
      if(portList(c).some(port=>{const a=transformPoint(port.offset,p.rotation,p.mirror,pc.position);return a.x%G||a.y%G;}))return false;
      return ![...placedBoxes.values(),...(keepCorridors?reserved:[])].some(o=>b.x0<o.x1+m&&o.x0<b.x1+m&&b.y0<o.y1+m&&o.y0<b.y1+m);
    };
    const commit=(c,p)=>{placement.set(c.id,p);placedBoxes.set(c.id,boxOf(placed(c,p),sizeOf(c)));locked.add(c.id);};
    /** Stacked rectifiers: phases enter from the left, one lane each in the gap of the legs, first phase on the first leg; common rail between the bridges. */
    function stackedPhases() {
      const [a,b]=geometry,n=a.xs.length;
      const pinsY=(gm,k,upper)=>{const l=gm.g.legs[k];return upper?pinAt(comps.get(l.upper),l.upperPorts[1]).y:pinAt(comps.get(l.lower),l.lowerPorts[0]).y;};
      const railY=snapTo((a.bottomY+b.topY)/2,G);
      wire(a.g.bottom,...[a.xs[0],a.xs.at(-1)].map(x=>({x,y:railY})));
      for(const gm of [a,b])gm.g.legs.forEach(l=>{const p=gm===a?pinAt(comps.get(l.lower),l.lowerPorts[1]):pinAt(comps.get(l.upper),l.upperPorts[0]);wire(a.g.bottom,p,{x:p.x,y:railY});});
      const tr=transformers.find(c=>c.type==='transformer3ph');
      if(!tr||transformers.length!==1)return;
      const feeds=geometry.map(gm=>gm.g.legs.map(l=>powerPorts(tr).find(p=>netAt(tr,p.id).name===l.mid)?.id));
      if(feeds.flat().some(p=>!p))return;
      const size=sizeOf(tr),x=a.xs[0]-(gated(a.g)?150:50)-20*(n+1)-size.W,ys=powerPorts(tr).filter(p=>feeds.flat().includes(p.id)).map(p=>p.offset.y);
      const q={x:snapTo(x,G),y:snapTo(railY-(Math.min(...ys)+Math.max(...ys))/2,G),rotation:0,mirror:false};
      if(!fits(tr,q))return;
      commit(tr,q);
      geometry.forEach((gm,gi)=>gm.g.legs.forEach((l,k)=>{
        const lane=snapTo((pinsY(gm,k,true)+pinsY(gm,k,false))/2+(k-(n-1)/2)*30,G),pin=pinAt(tr,feeds[gi][k]);
        // nested corners: the wire that goes farthest up (or down) turns first
        const turn=pin.x+20*(lane<pin.y?k+1:n-k);
        wire(l.mid,pin,{x:turn,y:pin.y},{x:turn,y:lane},{x:gm.xs[k],y:lane});
      }));
      sourceSide(tr,feeds.flat());
    }
    /** The other terminals of the transformer: series parts in line with them, then the source with its terminals in the same order. */
    function sourceSide(tr,used) {
      const ends=[];
      for(const p of powerPorts(tr)){
        const net=netAt(tr,p.id),pin=pinAt(tr,p.id);
        if(used.includes(p.id)||net.reference||net.pins.length!==2||pin.x!==placement.get(tr.id).x)continue;
        const part=seriesPart(net,tr),q=part&&!part.net.reference&&inline(part.c,part.far,part.near,pin.x-30,pin.y,true);
        if(!q){ends.push({net,pin});continue;}
        commit(part.c,q);wire(net.name,pin,pinAt(part.c,part.near));
        ends.push({net:part.net,pin:pinAt(part.c,part.far)});
      }
      if(ends.length<2||ends.some(e=>e.net.pins.length!==2))return;
      ends.sort((a,b)=>a.pin.y-b.pin.y);
      const src=ends[0].net.pins.map(p=>p.comp).find(c=>free(c)),ports=src&&ends.map(e=>e.net.pins.find(p=>p.comp.id===src.id)?.port.id);
      if(!ports||ports.some(p=>!p))return;
      const middle=Math.floor(ends.length/2),x=Math.min(...ends.map(e=>e.pin.x))-60;
      const order=[ports[middle],...ports.filter((_,i)=>i!==middle)],rank=order.map(p=>ports.indexOf(p));
      const q=facing(src,order[0],[1,0],x,ends[middle].pin.y,{others:order.slice(1).map(p=>[p,[1,0]]),accept:pos=>rank.every((a,i)=>rank.every((b,j)=>a>=b||pos[i].y<pos[j].y))});
      if(!q)return;
      commit(src,q);
      ends.forEach((e,i)=>{const a=pinAt(src,ports[i]);wire(e.net.name,a,{x:x+30,y:a.y},{x:x+30,y:e.pin.y},e.pin);});
    }
    /** The upper DC rail goes on to the right: parts to the reference hang from it and one series part at a time continues it. */
    function outputRail({g,topY}) {
      const railY=topY-20;
      let net=nets.get(g.top),start=null,cursor=Math.max(...[...placedBoxes.values()].filter(b=>b.y0<topY+100&&b.y1>topY).map(b=>b.x1));
      if(!net||net.reference)return;
      for(let step=0;step<6&&net;step++){
        const tops=start?[]:net.pins.filter(p=>placement.has(p.comp.id)).map(p=>pinAt(p.comp,p.port.id));
        if(tops.some(p=>p.y!==topY))return;
        const waiting=[...new Set(net.pins.map(p=>p.comp))].filter(free),near=c=>net.pins.find(p=>p.comp===c).port;
        const far=c=>powerPorts(c).filter(p=>netAt(c,p.id)!==net);
        const hanging=waiting.filter(c=>far(c).every(p=>netAt(c,p.id).reference)&&far(c).length<2);
        const onward=waiting.filter(c=>!hanging.includes(c)&&far(c).length===1);
        for(const c of hanging.sort((a,b)=>far(b).length-far(a).length||list.indexOf(a)-list.indexOf(b))){
          const others=far(c).map(p=>[p.id,[0,1]]),x=snapTo(cursor+60,G),q=facing(c,near(c).id,[0,-1],x,topY,{others,accept:pos=>pos.every(p=>p.x===pos[0].x),margin:10});
          if(!q)continue;
          commit(c,q);tops.push(pinAt(c,near(c).id));
          cursor=placedBoxes.get(c.id).x1+(portList(c).some(p=>portClass(p)==='signal')?90:0);
        }
        let next=null;
        if(onward.length===1&&waiting.every(c=>c===onward[0]||placement.has(c.id))){
          const c=onward[0],left=near(c).id,right=far(c)[0].id,q=inline(c,left,right,snapTo(cursor+50,G),railY);
          if(q&&clearOf(c,q,10)){commit(c,q);next={net:netAt(c,right),start:pinAt(c,right),end:pinAt(c,left)};cursor=placedBoxes.get(c.id).x1;}
        }
        const xsOn=[...tops.map(p=>p.x),...(start?[start.x]:[]),...(next?[next.end.x]:[])];
        if(xsOn.length>1){
          wire(net.name,{x:Math.min(...xsOn),y:railY},{x:Math.max(...xsOn),y:railY});
          for(const p of tops)wire(net.name,p,{x:p.x,y:railY});
        }
        net=next?.net;start=next?.start??null;
      }
    }
    // Return an orientation that puts the two power terminals on one vertical axis.
    const vertical=(c,terminals,x,y,anchorBottom=false)=>{
      const ps=portList(c), a=ps.find(p=>p.id===terminals[0]), b=ps.find(p=>p.id===terminals[1]);
      if(!a||!b||portClass(a)!=='power'||portClass(b)!=='power')return null;
      const candidates=[];
      for(const mirror of [false,true])for(const rotation of [0,90,180,270]){
        const u=transformPoint(a.offset,rotation,mirror,{x:0,y:0}),v=transformPoint(b.offset,rotation,mirror,{x:0,y:0});
        if(u.x!==v.x||u.y>=v.y)continue;
        const gate=ps.find(p=>p.kind==='signal-in');
        const gateX=gate?transformPoint(gate.offset,rotation,mirror,{x:0,y:0}).x:u.x;
        const p={x:x-u.x,y:y-(anchorBottom?v.y:u.y),rotation,mirror};
        candidates.push({p,penalty:Number(gateX>u.x)*10+Number(mirror)});
      }
      return candidates.sort((a,b)=>a.penalty-b.penalty).map(k=>k.p).find(p=>fits(c,p,false))??null;
    };
    // ---- wires of the template (polylines per net, absolute points) and the helpers that place a part on them
    const pinAt=(c,id)=>{const p=placement.get(c.id);return transformPoint(portList(c).find(q=>q.id===id).offset,p.rotation,p.mirror,{x:p.x,y:p.y});};
    const wire=(name,...pts)=>{const q=pts.filter((a,i)=>!i||a.x!==pts[i-1].x||a.y!==pts[i-1].y);if(q.length>1)wires.set(name,[...(wires.get(name)??[]),q]);};
    const powerPorts=c=>portList(c).filter(p=>portClass(p)==='power'&&pinInfo.has(refOf(c.id,p.id)));
    const netAt=(c,id)=>pinInfo.get(refOf(c.id,id));
    const free=c=>!placement.has(c.id)&&portList(c).every(p=>['power','signal'].includes(portClass(p)));
    const clearOf=(c,p,m)=>{const b=boxOf(placed(c,p),sizeOf(c));return ![...placedBoxes.values()].some(o=>b.x0<o.x1+m&&o.x0<b.x1+m&&b.y0<o.y1+m&&o.y0<b.y1+m);};
    // Orientation (the plainest one) in which the given ports leave towards `dir`, with port `id` at (x,y); null when there is none or the place is taken.
    const facing=(c,id,dir,x,y,{others=[],margin=0,accept=()=>true}={})=>{
      for(const mirror of [false,true])for(const rotation of [0,90,180,270]){
        const probe=placed(c,{x:0,y:0,rotation,mirror}),box=boxOf(probe,sizeOf(c));
        const ex=[id,...others.map(o=>o[0])].map(q=>portExit(registry,probe,portList(c).find(p=>p.id===q),box));
        if(![dir,...others.map(o=>o[1])].every((d,i)=>ex[i].dir[0]===d[0]&&ex[i].dir[1]===d[1])||!accept(ex.map(e=>e.pos)))continue;
        const q={x:x-ex[0].pos.x,y:y-ex[0].pos.y,rotation,mirror};
        if(clearOf(c,q,margin))return q;
      }
      return null;
    };
    /** Two power terminals in line on a horizontal wire: `left` leaves to the left and the other one to the right, at the same height. */
    const inline=(c,left,right,x,y,anchorRight=false)=>facing(c,anchorRight?right:left,anchorRight?[1,0]:[-1,0],x,y,{others:[[anchorRight?left:right,anchorRight?[-1,0]:[1,0]]],accept:([a,b])=>a.y===b.y});
    /** The only part between two nets of the drawing, when `net` has just that part besides `from`. */
    const seriesPart=(net,from)=>{
      const next=net.pins.filter(p=>p.comp.id!==from.id&&free(p.comp)&&powerPorts(p.comp).length===2);
      if(next.length!==1)return null;
      const c=next[0].comp,far=powerPorts(c).find(p=>p.id!==next[0].port.id);
      return {c,near:next[0].port.id,far:far.id,net:netAt(c,far.id)};
    };
    const gated=g=>g.legs.some(l=>portList(comps.get(l.upper)).some(p=>portClass(p)==='signal'));
    const snubs=(a,b)=>list.filter(c=>['capacitor','resistor'].includes(c.type)&&
      [String(rawById.get(c.id)?.ports?.p),String(rawById.get(c.id)?.ports?.n)].sort().join('|')===[a,b].sort().join('|'));
    const hasSnubs=g=>g.legs.some(l=>snubs(g.top,l.mid).length||snubs(l.mid,g.bottom).length);
    /**
     * Two H bridges joined by a transformer (dual active bridge). Each side of the transformer has two terminals; each one reaches the midpoint of a leg
     * directly or through one series part (a current sensor), and a part across both terminals (a voltage sensor) stands between the two lanes.
     */
    const planLink=()=>{
      if(!linked||profile.sideBySide||groups.length!==2||groups.some(g=>g.family!=='switch'||g.legs.length!==2))return null;
      const ts=list.filter(c=>c.type==='transformer');
      if(ts.length!==1)return null;
      const tr=ts[0],ps=powerPorts(tr),width=Math.max(...ps.map(p=>p.offset.x)),sides=[0,width].map(x=>ps.filter(p=>p.offset.x===x).sort((a,b)=>a.offset.y-b.offset.y));
      if(!width||sides.some(q=>q.length!==2))return null;
      const plan=sides.map(q=>{
        const ends=q.map(p=>{
          const net=netAt(tr,p.id);
          for(const g of groups){const leg=g.legs.findIndex(l=>l.mid===net.name);if(leg>=0)return {pin:p.id,net,g,leg};}
          const part=net.pins.map(k=>k.comp).filter((c,i,a)=>a.indexOf(c)===i).map(c=>{
            if(c.id===tr.id||!free(c))return null;
            const ps=powerPorts(c),near=ps.find(k=>netAt(c,k.id)===net),far=ps.find(k=>k!==near);
            if(ps.length!==2||!near||!far)return null;
            for(const g of groups){const leg=g.legs.findIndex(l=>l.mid===netAt(c,far.id).name);if(leg>=0&&!q.some(k=>netAt(tr,k.id)===netAt(c,far.id)))return {c,near:near.id,far:far.id,g,leg,mid:netAt(c,far.id)};}
            return null;
          }).filter(Boolean);
          return part.length===1?{pin:p.id,net,g:part[0].g,leg:part[0].leg,part:part[0]}:null;
        });
        if(ends.some(e=>!e)||ends[0].g!==ends[1].g||ends[0].leg===ends[1].leg)return null;
        const across=list.find(c=>c.id!==tr.id&&free(c)&&!ends.some(e=>e.part?.c===c)&&powerPorts(c).length===2&&
          powerPorts(c).every(p=>ends.some(e=>e.net===netAt(c,p.id)))&&netAt(c,powerPorts(c)[0].id)!==netAt(c,powerPorts(c)[1].id));
        return {g:ends[0].g,ends,across};
      });
      if(!plan.every(Boolean)||plan[0].g===plan[1].g)return null;
      // the bridge with the source goes to the left (the transformer is mirrored when its terminals ask for it)
      const fed=g=>list.some(c=>c.type==='vdc'&&[g.top,g.bottom].every(n=>Object.values(rawById.get(c.id)?.ports??{}).map(String).includes(n)));
      if(fed(plan[1].g)&&!fed(plan[0].g))plan.reverse();
      return {tr,sides:plan};
    };
    const link=planLink();
    if(link)groups.sort((a,b)=>Number(a===link.sides[1].g)-Number(b===link.sides[1].g));
    const LANE=[120,200];   // phase lanes of an H bridge below its upper rail: far from the snubber lanes and with room for a sensor between them
    /** Places the transformer and the parts of one side; returns the abscissa of the next free column. `dir` = 1: the bridge is on the left. */
    const placeLinkSide=(side,x,y,dir)=>{
      side.y=LANE.map(v=>y+v);
      let cursor=x;
      const parts=side.ends.map((e,i)=>e.part&&{e,i});
      if(dir<0){cursor+=side.across?70:40;side.column=cursor;if(side.across)cursor+=40;}
      let end=cursor;
      for(const k of parts)if(k){
        const {c,near,far}=k.e.part,q=dir>0?inline(c,far,near,cursor+30,side.y[k.i]):inline(c,near,far,cursor+30,side.y[k.i]);
        if(!q)return null;
        commit(c,q);end=Math.max(end,Math.max(pinAt(c,near).x,pinAt(c,far).x)+20);
      }
      cursor=end;
      if(dir>0){side.column=cursor+(side.across?30:0);cursor=side.column+(side.across?70:30);
        const [[a,b],[c,d]]=link.sides.map(s=>s.ends.map(e=>e.pin));
        const q=facing(link.tr,a,[-1,0],cursor,side.y[0],{others:[[b,[-1,0]],[c,[1,0]],[d,[1,0]]],accept:([a,b,c,d])=>a.y<b.y&&c.y<d.y&&a.y===c.y});
        if(!q)return null;
        commit(link.tr,q);cursor=placedBoxes.get(link.tr.id).x1;}
      if(side.across){
        const ps=powerPorts(side.across),top=ps.find(p=>netAt(side.across,p.id)===side.ends[0].net),bottom=ps.find(p=>p!==top);
        const q=facing(side.across,top.id,[0,-1],side.column,side.y[0]+10,{others:[[bottom.id,[0,1]]],accept:([a,b])=>a.x===b.x&&b.y>a.y&&b.y-a.y<LANE[1]-LANE[0]});
        if(!q)return null;
        commit(side.across,q);
      }
      return cursor;
    };
    const wireLinkSide=(side,xs,dir)=>{
      side.ends.forEach((e,i)=>{
        const y=side.y[i],pin=pinAt(link.tr,e.pin),jog=pin.x-dir*20,toPin=[{x:jog,y},{x:jog,y:pin.y},pin],leg={x:xs[e.leg],y};
        if(e.part){wire(e.part.mid.name,leg,pinAt(e.part.c,e.part.far));wire(e.net.name,pinAt(e.part.c,e.part.near),...toPin);}
        else wire(e.net.name,leg,...toPin);
        if(side.across){const p=powerPorts(side.across).find(p=>netAt(side.across,p.id)===e.net);wire(e.net.name,{x:side.column,y},pinAt(side.across,p.id));}
      });
    };
    let gx=240;
    const groupGap=420,geometry=[];
    // Series-connected rectifiers share a DC rail: stack the bridges instead of
    // stretching that common rail across both groups. Independent H bridges stay side by side.
    const series=!profile.sideBySide&&groups.length===2&&groups.every(g=>g.family==='rectifier')&&groups.some(g=>groups.some(h=>g!==h&&g.bottom===h.top));
    if(series)groups.sort((a,b)=>Number(groups.some(g=>g.bottom===a.top))-Number(groups.some(g=>g.bottom===b.top)));
    for(const [groupIndex,g] of groups.entries()) {
      const topY=160+(series?groupIndex*400:0),bottomY=topY+(link?320:280),pitch=link&&gated(g)&&hasSnubs(g)?240:180;
      if(series)gx=240;
      const xs=[];
      for(let index=0;index<g.legs.length;index++) {
        const l=g.legs[index],x=gx+index*pitch,upper=comps.get(l.upper),lower=comps.get(l.lower);
        const up=upper&&vertical(upper,l.upperPorts,x,topY),lo=lower&&vertical(lower,l.lowerPorts,x,bottomY,true);
        if(!up||!lo){placement.clear();locked.clear();return 0;}
        commit(upper,up);commit(lower,lo);xs.push(x);
        if(link||series)wire(l.mid,pinAt(upper,l.upperPorts[1]),pinAt(lower,l.lowerPorts[0]));
        // A capacitor (or resistor) across a semiconductor is drawn beside it, not in a distant layer.
        for(const [a,b,yy,anchorBottom] of [[g.top,l.mid,topY,false],[l.mid,g.bottom,bottomY,true]]) {
          const parallel=snubs(a,b).filter(c=>!placement.has(c.id));
          for(const [j,c] of parallel.entries()){
            const p=rawById.get(c.id).ports,terms=String(p.p)===a?['p','n']:['n','p'];
            const q=vertical(c,terms,x+80+j*70,yy,anchorBottom);
            if(q)commit(c,q);
            if(q&&(link||series)){   // joined to the leg next to its own device, clear of the phase lanes
              const pin=pinAt(c,terms[anchorBottom?0:1]),lane=pin.y+(anchorBottom?-20:20);
              wire(l.mid,pin,{x:pin.x,y:lane},{x,y:lane});
            }
          }
        }
      }
      geometry.push({g,xs,topY,bottomY});
      // Keep the vertical phase trunks and the horizontal rail space free of later bodies.
      for(const x of xs)reserved.push({x0:x-12,x1:x+12,y0:topY-50,y1:bottomY+50});
      reserved.push({x0:xs[0]-35,x1:xs.at(-1)+35,y0:topY-50,y1:topY-20},
        {x0:xs[0]-35,x1:xs.at(-1)+35,y0:bottomY+20,y1:bottomY+50});
      gx=xs.at(-1)+groupGap;
      if(link&&groupIndex===0){
        const x=placeLinkSide(link.sides[0],Math.max(...[...placedBoxes.values()].map(b=>b.x1)),topY,1);
        const next=x===null?null:placeLinkSide(link.sides[1],x,topY,-1);
        if(next===null){placement.clear();locked.clear();wires.clear();return placePowerTopology(list,locked,wires,false);}
        gx=next+(gated(groups[1])?130:50);
      }
    }
    if(link){wireLinkSide(link.sides[0],geometry[0].xs,1);wireLinkSide(link.sides[1],geometry[1].xs,-1);}
    // Cut at the bridge boundary, then follow the load side through filters, meters and
    // mechanical shafts. Never use the ground/reference or a gate/thermal net to merge islands.
    // A single active bridge has a conventional AC output; rectifiers have a DC output.
    // For multiple active bridges the intermediate AC link is not an output load.
    const boundary=new Set(groups.flatMap(g=>[g.top,g.bottom,...g.legs.map(l=>l.mid)]));
    const allRectifiers=groups.every(g=>g.family==='rectifier');
    const outputNets=allRectifiers
      ? groups.flatMap(g=>[g.top,g.bottom]).filter(n=>groups.filter(g=>g.top===n||g.bottom===n).length===1)
      : groups.length===1?groups[0].legs.map(l=>l.mid):[];
    const isLoadEdge=p=>['power','mechanical'].includes(portClass(p.port));
    const queue=[];
    const addOutput=c=>{if(!placement.has(c.id)&&!outputParts.has(c.id)){outputParts.add(c.id);queue.push(c);}};
    for(const name of outputNets){
      const net=nets.get(name);
      if(net&&!net.reference)for(const p of net.pins)if(portClass(p.port)==='power')addOutput(p.comp);
    }
    for(let i=0;i<queue.length;i++)for(const port of portList(queue[i])){
      const net=pinInfo.get(refOf(queue[i].id,port.id));
      if(!net||net.reference||boundary.has(net.name)||!isLoadEdge({port}))continue;
      for(const p of net.pins)if(isLoadEdge(p))addOutput(p.comp);
    }
    outputEdge=Math.max(...[...placedBoxes.values()].map(b=>b.x1))+30;
    // Passive/source branch across the two rails: put it to the side of its own bridge,
    // with positive terminal above negative. The two rails can be at the same reference
    // as another bridge, but their other net must match as well.
    for(const {g,xs,topY,bottomY} of geometry)for(const c of list) {
      if(placement.has(c.id)||!['vdc','capacitor','resistor'].includes(c.type))continue;
      const p=rawById.get(c.id)?.ports??{},a=String(p.p),b=String(p.n);
      if(!((a===g.top&&b===g.bottom)||(b===g.top&&a===g.bottom)))continue;
      const terms=a===g.top?['p','n']:['n','p'],isSource=c.type==='vdc';
      for(const distance of [120,200,280]) {
        const x=outputParts.has(c.id)?Math.max(xs.at(-1)+distance,outputEdge+distance-80):isSource?xs[0]-distance:xs.at(-1)+distance;
        const q=vertical(c,terms,link&&isSource&&gated(g)?x-80:x,link?topY:topY+80);
        if(q&&fits(c,q)){commit(c,q);break;}
      }
    }
    // A transformer must face the bridges, not point vertically into their rail corridor.
    // This candidate is limited to one clearly related transformer; other magnetics use the generic placement.
    const transformers=list.filter(c=>!placement.has(c.id)&&['transformer','transformer3ph'].includes(c.type));
    if(series)stackedPhases();
    if(link||series)outputRail(geometry[link?1:0]);
    const relatedTransformer=!transformers.some(c=>placement.has(c.id))&&transformers.length===1&&groups.every(g=>g.legs.some(l=>
      Object.values(rawById.get(transformers[0].id)?.ports??{}).map(String).includes(l.mid)));
    if(relatedTransformer&&geometry.length===2&&(series||groups[0].family==='switch')){
      const c=transformers[0],sz=sizeOf(c),a=geometry[0],b=geometry[1];
      const x=series?a.xs[0]-240:Math.round((a.xs.at(-1)+b.xs[0]-sz.W)/2);
      const y=Math.round((a.topY+a.bottomY+b.topY+b.bottomY)/4-sz.H/2);
      const q={x:snapTo(x,G),y:snapTo(y,G),rotation:0,mirror:false};
      if(fits(c,q))commit(c,q);
    }
    const isPowerPart=c=>portList(c).some(p=>portClass(p)!=='signal');
    const pending=list.filter(c=>!placement.has(c.id)&&isPowerPart(c));
    const connected=c=>portList(c).flatMap(port=>{
      const net=pinInfo.get(refOf(c.id,port.id));
      if(!net||net.reference||portClass(port)==='signal')return [];
      const targets=net.pins.filter(q=>q.comp.id!==c.id&&placement.has(q.comp.id)).map(q=>{
        const pc=placed(q.comp,placement.get(q.comp.id)),ex=portExit(registry,pc,q.port,boxOf(pc,sizeOf(q.comp)));
        return ex;
      });
      return targets.length?[{port,targets}]:[];
    });
    // Attach other power/multidomain components to already placed actual terminals. Try local
    // axial alignments in eight orientations; score closest terminal on each connected net.
    while(pending.length) {
      const ranked=pending.map(c=>({c,targets:connected(c)})).sort((a,b)=>b.targets.length-a.targets.length);
      const {c,targets}=ranked[0];
      if(!targets.length)break;
      pending.splice(pending.indexOf(c),1);
      let best=null;
      const score=(q)=>{
        const pc=placed(c,q),box=boxOf(pc,sizeOf(c));
        let total=0;
        for(const {port,targets:ts}of targets){
          const ex=portExit(registry,pc,port,box);
          total+=Math.min(...ts.map(t=>{
            const dx=t.pos.x-ex.pos.x,dy=t.pos.y-ex.pos.y;
            const outward=dx*ex.dir[0]+dy*ex.dir[1],back=-(dx*t.dir[0]+dy*t.dir[1]);
            return (portClass(port)==='power'?2:1)*(Math.abs(dx)+Math.abs(dy)+(dx&&dy?30:0)+(outward<0?110:0)+(back<0?70:0));
          }));
        }
        return total+Number(q.mirror)*2;
      };
      for(const mirror of [false,true])for(const rotation of [0,90,180,270]) {
        const candidates=new Map();
        for(const {port,targets:ts} of targets) {
          const off=transformPoint(port.offset,rotation,mirror,{x:0,y:0});
          for(const t of ts.slice(0,6))for(const d of DIRS)for(const length of (outputParts.has(c.id)?[70,130,220,340,520,760,1000]:[70,130,220,340]))for(const lateral of [0,-80,80]){
            const x=snapTo(t.pos.x+d[0]*length-d[1]*lateral-off.x,G),y=snapTo(t.pos.y+d[1]*length+d[0]*lateral-off.y,G);
            candidates.set(x+','+y,{x,y,rotation,mirror});
          }
        }
        for(const q of candidates.values())if(fits(c,q)) {
          const k=score(q);
          if(!best||k<best.k)best={q,k};
        }
      }
      if(best)commit(c,best.q);
    }
    // Disconnected physical islands and control blocks keep the normal layered algorithm but
    // are translated below the power section. Do not interleave signal blocks in bridge lanes.
    const remainder=list.filter(c=>!placement.has(c.id));
    if(remainder.some(c=>outputParts.has(c.id)))throw new LayoutError('placement', 'região de carga não localizada');
    if(remainder.length) {
      fullPlacement(remainder);
      const upperBound=Math.max(...[...placedBoxes.values()].map(b=>b.y1));
      const boxes=remainder.map(c=>boxOf(placed(c,placement.get(c.id)),sizeOf(c)));
      const dy=snapTo(upperBound+180-Math.min(...boxes.map(b=>b.y0)),G);
      for(const c of remainder){const p=placement.get(c.id);placement.set(c.id,{...p,y:p.y+dy});}
    }
    return groups.length;
  }
  /** Place independent groups with the existing layered placer, then pack their
   * bounding boxes into compact bands. Shafts, orientation and fine routing still
   * use the ordinary passes below; the profile may lose the competition. */
  /**
   * Places the power section of a recognized DC-DC converter (routing-topology.js, findDcDcConverters) as a ladder (routing-converters.js): the series chain on one
   * horizontal line, shunt branches hanging from it and a return rail below. Only when every member of the band is in the ladder; no partial placement.
   * The wires of the template are made later, from the final positions of the pins (`converterWires`).
   */
  function placeConverterLadder(members) {
    const conv = options.converter, ids = new Set([...conv.chain.map(e => e.id), ...Object.values(conv.shunts).flat(2).map(p => p.id), ...conv.taps.map(t => t.id)]);
    if (members.length !== ids.size || members.some(c => !ids.has(c.id))) return null;
    const ports = (id) => portList(comps.get(id));
    const boxAt = (c, rotation, mirror) => { const b = boxOf({...c, position: {x: 0, y: 0}, rotation, mirror}, sizeOf(c)); return {x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1}; };
    const spots = [];
    for (const mirror of [false, true]) for (const rotation of [0, 90, 180, 270]) spots.push({rotation, mirror});
    const pick = (id, ends, ok, penalty) => {
      const c = comps.get(id), by = new Map(ports(id).map(p => [p.id, p]));
      if (ends.some(e => !by.has(e))) return null;
      let best = null;
      for (const {rotation, mirror} of spots) {
        const at = ends.map(e => transformPoint(by.get(e).offset, rotation, mirror, {x: 0, y: 0}));
        if (!ok(at, rotation, mirror)) continue;
        const control = ports(id).filter(p => p.kind === 'signal-in').map(p => transformPoint(p.offset, rotation, mirror, {x: 0, y: 0}));
        const k = Number(mirror) * 2 + penalty(at, control) + (rotation ? 0.5 : 0);
        if (!best || k < best.k) best = {k, rotation, mirror, at, box: boxAt(c, rotation, mirror)};
      }
      return best;
    };
    // Use the same outward direction as placeStub. Only a connected control input
    // needs label room; a disconnected or inactive port cannot consume it.
    const controlExits = (id, b, axis, sign) => ports(id).some(p => {
      if (p.kind !== 'signal-in' || (pinInfo.get(refOf(id, p.id))?.pins.length ?? 0) < 2) return false;
      const c = {...comps.get(id), position: {x: 0, y: 0}, rotation: b.rotation, mirror: b.mirror};
      return portExit(registry, c, p, b.box).dir[axis] === sign;
    });
    const shapes = {
      h: (id, l, r) => { const b = pick(id, [l, r], ([a, c]) => a.y === c.y && a.x < c.x, ([a], ctl) => ctl.reduce((n, p) => n + (p.y > a.y ? 0 : 4), 0)); return b && {rotation: b.rotation, mirror: b.mirror, left: b.at[0], right: b.at[1], box: b.box, downControl: controlExits(id, b, 1, 1)}; },
      v: (id, t, u, outward = false) => { const b = pick(id, [t, u], ([a, c]) => a.x === c.x && a.y < c.y, ([a], ctl) => ctl.reduce((n, p) => n + ((outward ? p.x > a.x : p.x < a.x) ? 0 : 4), 0)); return b && {rotation: b.rotation, mirror: b.mirror, top: b.at[0], bottom: b.at[1], box: b.box, leftControl: controlExits(id, b, 0, -1)}; },
      tap: (id, p) => {
        const c = comps.get(id), port = ports(id).find(q => q.id === p);
        let best = null;
        for (const {rotation, mirror} of spots) {
          const probe = {...c, position: {x: 0, y: 0}, rotation, mirror}, box = boxOf(probe, sizeOf(c)), ex = portExit(registry, probe, port, box);
          if (ex.dir[0] !== 0 || ex.dir[1] !== -1) continue;
          const k = Number(mirror) * 2 + (rotation ? 0.5 : 0);
          if (!best || k < best.k) best = {k, rotation, mirror, pin: ex.pos, box: {x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1}};
        }
        return best;
      },
    };
    const plan = planConverterLadder(conv, shapes, {grid: G});
    if (!plan) return null;
    for (const [id, q] of plan.slots) { placement.set(id, q); topologyLocked.add(id); }
    converterPlan = {conv, returnY: plan.returnY};
    return {returnY: plan.returnY};
  }
  function placeHierarchy(list) {
    const groups = options.hierarchyGroups, byGroup = new Map();
    for (const c of list) {
      const g = groups.get(c.id);
      if (!byGroup.has(g)) byGroup.set(g,[]);
      byGroup.get(g).push(c);
    }
    const bounds = new Map(), gap = snapTo(140,G);
    for (const [g, members] of byGroup) {
      const ladder = g === 'power' && options.converter ? placeConverterLadder(members) : null;
      if (!ladder) fullPlacement(members);
      const boxes = members.map(c => {const p=placement.get(c.id);return boxOf({...c,position:{x:p.x,y:p.y}},sizeOf(c));});
      bounds.set(g,{x0:Math.min(...boxes.map(b=>b.x0)),y0:Math.min(...boxes.map(b=>b.y0)),
        x1:Math.max(...boxes.map(b=>b.x1)),y1:Math.max(...boxes.map(b=>b.y1),...(ladder ? [ladder.returnY + 90] : []))});
    }
    const width = g => bounds.has(g) ? bounds.get(g).x1-bounds.get(g).x0 : 0;
    const height = g => bounds.has(g) ? bounds.get(g).y1-bounds.get(g).y0 : 0;
    // Late placement of the widgets: the commands in a column on the left, the result instruments in a near-square grid on the right, both under the control band, never
    // turned or mirrored. Each widget is lined up by its SIGNAL PIN (the pins of a row of results share a y, the pins of a column of commands share an x), so that the
    // net labels of their signals sit in tidy rows/columns; the gaps are wide enough for a label between a widget and its neighbour. Members keep their reading order.
    // Cost: one pass for the signal pin of each widget, one for the per-column widths and pin extremes, one for the rows: O(n log n) with the sort.
    // The anchor of a widget is its first CONNECTED signal port (ports in declaration order); a widget with several inputs (XY, oscilloscope) is aligned by that one, the others
    // keep their offsets from it, and the order of the members is reading order with the id as the tie-break (the whole layout follows the order of the netlist: no independence from the order of the input is claimed).
    const connectedPorts = new Set();
    for (const n of nets.values()) if (n.pins.length > 1 || n.reference) for (const p of n.pins) connectedPorts.add(p.comp.id+'.'+p.port.id);
    // The order of the members follows the signals (docs/VISUAL-EDITOR.md, "Ordenação funcional dos widgets"): a command is placed by the part it DRIVES, a result by the part it
    // READS, both found through the nets by connectivity, never by name. The key is the band of that part (the order the bands are laid out: power, interface, thermal,
    // mechanical, control), then its reading position inside the band; a widget with several connected inputs takes the earliest of its ports; a widget with no part on its
    // nets with the COMPLEMENTARY direction (a one-pin net, only other widgets, or a result next to inputs only) has no key and keeps the reading order after the ones that
    // have one: no source or destination is guessed from mere incidence (`widgetOrderKeys`). The id is the last tie-break.
    const widgetEnds = widgetOrderKeys(nets, id => groups.get(id), id => placement.get(id));
    const byEnds = (m,n) => {
      const a = widgetEnds.get(m.id), b = widgetEnds.get(n.id);
      if (a && b) return WIDGET_KEY_ORDER(a, b);
      return a ? -1 : b ? 1 : 0;
    };
    const arrange = (g, cols, mode) => {
      if (!bounds.has(g)) return;
      const members = [...byGroup.get(g)].sort((m,n) => byEnds(m,n) || placement.get(m.id).y-placement.get(n.id).y || placement.get(m.id).x-placement.get(n.id).x || (m.id < n.id ? -1 : m.id > n.id ? 1 : 0));
      const colGap = snapTo(WIDGET_LABEL_ROOM,G), rowGap = snapTo(100,G), n = members.length;
      const boxes = new Array(n), pin = new Array(n);
      for (let i = 0; i < n; i++) {
        const c = members[i], q = placement.get(c.id);
        boxes[i] = boxOf({...c,position:{x:q.x,y:q.y}},sizeOf(c));
        const ports = portList(c).filter(p => String(p.kind).startsWith('signal'));
        const port = ports.find(p => connectedPorts.has(c.id+'.'+p.id)) ?? ports[0];
        if (!port) { pin[i] = {x:0,y:0}; continue; }
        const at = transformPoint(port.offset,q.rotation,q.mirror,{x:q.x,y:q.y});
        pin[i] = {x:at.x-boxes[i].x0,y:at.y-boxes[i].y0};
      }
      const colW = new Array(cols).fill(0), pinMax = new Array(cols).fill(0), pinMin = new Array(cols).fill(Infinity);
      for (let i = 0; i < n; i++) {
        const k = i%cols;
        colW[k] = Math.max(colW[k],boxes[i].x1-boxes[i].x0);
        pinMax[k] = Math.max(pinMax[k],pin[i].x); pinMin[k] = Math.min(pinMin[k],pin[i].x);
      }
      const b0 = bounds.get(g);
      let y = b0.y0, x1 = b0.x0, y1 = b0.y0;
      for (let r0 = 0; r0 < n; r0 += cols) {
        const end = Math.min(n,r0+cols);
        let lineY = 0;
        if (mode === 'row') for (let i = r0; i < end; i++) lineY = Math.max(lineY,pin[i].y);
        let rowH = 0;
        for (let i = r0; i < end; i++) rowH = Math.max(rowH,(mode==='row' ? lineY-pin[i].y : 0)+boxes[i].y1-boxes[i].y0);
        let x = b0.x0;
        for (let i = r0; i < end; i++) {
          const k = i-r0, c = members[i], bx = boxes[i], q = placement.get(c.id);
          const px = x + (mode==='column' ? pinMax[k]-pin[i].x : 0), py = y + (mode==='row' ? lineY-pin[i].y : 0);
          placement.set(c.id,{...q,x:q.x+snapTo(px-bx.x0,G),y:q.y+snapTo(py-bx.y0,G)});
          x1 = Math.max(x1,px+bx.x1-bx.x0); y1 = Math.max(y1,py+bx.y1-bx.y0);
          x += colW[k]+colGap+(mode==='column' ? pinMax[k]-pinMin[k] : 0);
        }
        y += rowH+rowGap;
      }
      bounds.set(g,{x0:b0.x0,y0:b0.y0,x1,y1});
    };
    if (bounds.has('widget-result')) arrange('widget-result', Math.ceil(Math.sqrt(byGroup.get('widget-result').length)), 'row');   // a near-square grid: ceil(sqrt(n)) columns
    if (bounds.has('widget-control')) arrange('widget-control', Math.ceil(byGroup.get('widget-control').length/6), 'column');   // one column, two from the seventh command on
    const put = (g,x,y) => {
      if (!bounds.has(g)) return;
      const b=bounds.get(g), dx=snapTo(x-b.x0,G), dy=snapTo(y-b.y0,G);
      for (const c of byGroup.get(g)) {const p=placement.get(c.id);placement.set(c.id,{...p,x:p.x+dx,y:p.y+dy});}
    };
    if (options.hierarchyAlignInterfaces) {
      // Translate complete bands, preserving the internal layered placement. Use connected port coordinates
      // before the normal orientation and shaft-alignment passes. Anchors are one vote per non-reference net.
      const move = (g,x,y) => {
        if (!bounds.has(g)) return;
        const b = bounds.get(g), dx = snapTo(x-b.x0,G), dy = snapTo(y-b.y0,G);
        put(g,x,y);
        bounds.set(g,{x0:b.x0+dx,y0:b.y0+dy,x1:b.x1+dx,y1:b.y1+dy});
      };
      const pinCoord = (p,axis) => {
        const q = placement.get(p.comp.id);
        return transformPoint(p.port.offset,q.rotation,q.mirror,{x:q.x,y:q.y})[axis];
      };
      const align = (g,anchors,axis,classes) => {
        const b = bounds.get(g);
        if (!b) return;
        const offsets = [];
        for (const n of nets.values()) {
          if (n.reference) continue;
          const pins = n.pins.filter(p => p.port.kind !== 'any' && classes.includes(portClass(p.port)));
          const own = pins.filter(p => groups.get(p.comp.id)===g), other = pins.filter(p => anchors.includes(groups.get(p.comp.id)));
          if (!own.length || !other.length) continue;
          const average = ps => ps.reduce((sum,p) => sum+pinCoord(p,axis),0)/ps.length;
          offsets.push(average(other)-average(own));
        }
        // Keep the left/top of the diagram at the original margin; the caller packs
        // subsequent bands from the updated bounds, so shifts cannot overlap a neighbour.
        const min = Math.max(-240,(axis==='x'?40:60)-b[axis+'0']);
        const delta = hierarchyAnchorShift(offsets,G,min,240);
        move(g,b.x0+(axis==='x'?delta:0),b.y0+(axis==='y'?delta:0));
      };
      const left=40, top=60;
      const right = (...gs) => Math.max(left,...gs.map(g=>bounds.get(g)?.x1 ?? left));
      const bottom = (...gs) => Math.max(top,...gs.map(g=>bounds.get(g)?.y1 ?? top));
      const present = (...gs) => gs.some(g=>bounds.has(g));
      move('power',left,top);
      move('interface',right('power')+(present('power')?gap:0),top);
      align('interface',['power'],'y',['power']);
      move('thermal',left,bottom('power','interface')+(present('power','interface')?gap:0));
      align('thermal',['power','interface'],'x',['thermal']);
      move('mechanical',right('power','interface','thermal')+(present('power','interface','thermal')?gap:0),top);
      align('mechanical',['interface'],'y',['mechanical']);
      move('control',left,bottom('power','interface','thermal','mechanical')+(present('power','interface','thermal','mechanical')?gap:0));
      align('control',['power','interface','thermal','mechanical'],'x',['signal']);
      const widgetY=bottom('power','interface','thermal','mechanical','control')+(present('power','interface','thermal','mechanical','control')?gap:0);
      move('widget-control',left,widgetY);
      move('widget-result',right('widget-control')+(present('widget-control')?gap+WIDGET_LABEL_ROOM/2:0),widgetY);
      return;
    }
    const left=40, top=60;
    const plantY=top;
    const powerW=width('power')+(bounds.has('power')&&bounds.has('interface')?gap:0)+width('interface');
    const powerH=Math.max(height('power'),height('interface'));
    const thermalY=plantY+(powerH?powerH+gap:0);
    const plantH=Math.max(bounds.has('thermal')?thermalY-plantY+height('thermal'):0,height('mechanical'),powerH);
    const mechX=left+Math.max(powerW,width('thermal'))+((powerW||width('thermal'))?gap:0);
    const controlY=plantY+(plantH?plantH+gap:0);
    const widgetY=controlY+(bounds.has('control')?height('control')+gap:0);
    put('power',left,plantY);
    put('interface',left+(bounds.has('power')?width('power')+gap:0),plantY);
    put('thermal',left,thermalY);
    put('mechanical',mechX,plantY);
    put('control',left,controlY);
    put('widget-control',left,widgetY);
    put('widget-result',left+(bounds.has('widget-control')?width('widget-control')+gap+WIDGET_LABEL_ROOM/2:0),widgetY);
  }
  function fullPlacement(list) {
    const idsList = list.map((c) => c.id), index = new Map(idsList.map((id, i) => [id, i]));
    const succ = new Map(idsList.map((id) => [id, []])), adj = new Map(idsList.map((id) => [id, []]));
    const link = (a, b, kind, via) => { if (a === b) return; succ.get(a).push({to: b, kind, via}); };
    const physAdj = new Map(idsList.map((id) => [id, new Set()]));
    for (const n of nets.values()) {
      if (n.reference) continue;
      const pins = n.pins.filter((p) => index.has(p.comp.id));
      if (pins.length < 2) continue;
      if (isPhysical(pins[0].port)) {
        for (const p of pins) for (const q of pins) if (p.comp.id !== q.comp.id) { physAdj.get(p.comp.id).add(q.comp.id); }
      } else {
        const drv = pins.filter((p) => p.port.kind === 'signal-out'), con = pins.filter((p) => p.port.kind === 'signal-in');
        for (const d of drv) for (const c of con) link(d.comp.id, c.comp.id, 'sig', n.name);
      }
      for (const p of pins) for (const q of pins) if (p.comp.id !== q.comp.id) adj.get(p.comp.id).push({to: q.comp.id, a: p, b: q});
    }
    // physical clusters: BFS tree from the seed (highest priority, then netlist order)
    const prio = options.seedPriority ?? (() => 0);
    const seen = new Set();
    const order = [...idsList].sort((a, b) => prio(comps.get(b)) - prio(comps.get(a)) || index.get(a) - index.get(b));
    for (const s of order) {
      if (seen.has(s) || !physAdj.get(s).size) continue;
      seen.add(s);
      const q = [s];
      for (let h = 0; h < q.length; h++) {
        const u = q[h];
        for (const v of [...physAdj.get(u)].sort((a, b) => index.get(a) - index.get(b))) if (!seen.has(v)) { seen.add(v); link(u, v, 'phys', ''); q.push(v); }
      }
    }
    // cycle removal: DFS from the sources, physical edges first; back edges are dropped
    const indeg = new Map(idsList.map((id) => [id, 0]));
    for (const [, es] of succ) for (const e of es) indeg.set(e.to, indeg.get(e.to) + 1);
    const state = new Map(), kept = new Map(idsList.map((id) => [id, []]));
    const roots = [...idsList.filter((id) => !indeg.get(id)), ...idsList.filter((id) => indeg.get(id))];
    const finish = [];
    for (const r of roots) {
      if (state.has(r)) continue;
      const stack = [{id: r, es: [...succ.get(r)].sort((a, b) => (a.kind === 'phys' ? 0 : 1) - (b.kind === 'phys' ? 0 : 1)), i: 0}];
      state.set(r, 1);
      while (stack.length) {
        const top = stack.at(-1);
        if (top.i >= top.es.length) { state.set(top.id, 2); finish.push(top.id); stack.pop(); continue; }
        const e = top.es[top.i++];
        const st = state.get(e.to);
        if (st === 1) continue;               // back edge: feedback, dropped
        kept.get(top.id).push(e.to);
        if (st === undefined) { state.set(e.to, 1); stack.push({id: e.to, es: [...succ.get(e.to)].sort((a, b) => (a.kind === 'phys' ? 0 : 1) - (b.kind === 'phys' ? 0 : 1)), i: 0}); }
      }
    }
    const layer = new Map(idsList.map((id) => [id, 0]));
    for (const id of [...finish].reverse()) for (const to of kept.get(id)) layer.set(to, Math.max(layer.get(to), layer.get(id) + 1));
    const cols = [];
    for (const id of idsList) { const l = layer.get(id); (cols[l] ??= []).push(id); }
    const size = new Map(list.map((c) => [c.id, sizeOf(c)]));
    const [baseGapX, baseGapY] = profile.gap ?? [150, 80];
    // Electrothermal bands can enclose a thermal terminal between power wires.
    // Give the layered placement six extra grid cells for a label and its lead
    // before either domain is routed. This is a bounded placement heuristic, not
    // permission to cross domains; the completed candidate still faces every guard.
    const thermalRoom = profile.hierarchy && labels.phys.has('thermal') && list.some(c => {
      const ps = portList(c);
      return ps.some(p => portClass(p) === 'power') && ps.some(p => portClass(p) === 'thermal' && (pinInfo.get(refOf(c.id, p.id))?.pins.length ?? 0) > 1);
    }) ? 6 * G : 0;
    const GAPX = baseGapX + thermalRoom, GAPY = baseGapY + thermalRoom;
    // pin offsets used to align neighbours: first pin of the connecting net
    const pinY = (c, ref) => { const pid = ref.split('.')[1]; const p = portList(c).find((q) => q.id === pid); return p ? p.offset.y : 0; };
    const y = new Map();
    for (const col of cols) { if (!col) continue; let cur = 40; for (const id of col) { y.set(id, cur); cur += size.get(id).H + GAPY; } }
    const targetY = (id, dirSign) => {
      const c = comps.get(id), ts = [];
      for (const e of adj.get(id)) {
        if ((layer.get(e.to) - layer.get(id)) * dirSign <= 0) continue;   // dirSign=-1: neighbours on the left
        const nb = comps.get(e.to);
        ts.push(y.get(e.to) + pinY(nb, e.b.ref) - pinY(c, e.a.ref));
      }
      return ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : null;
    };
    const restack = (col, dirSign) => {
      const t = new Map(col.map((id) => [id, targetY(id, dirSign) ?? y.get(id)]));
      col.sort((a, b) => t.get(a) - t.get(b) || index.get(a) - index.get(b));
      let cur = -Infinity;
      for (const id of col) { const v = Math.max(t.get(id), cur); y.set(id, snapTo(v, G)); cur = snapTo(v, G) + size.get(id).H + GAPY; }
    };
    for (let it = 0; it < 4; it++) {
      for (let l = 1; l < cols.length; l++) if (cols[l]) restack(cols[l], -1);
      for (let l = cols.length - 2; l >= 0; l--) if (cols[l]) restack(cols[l], 1);
    }
    for (let l = 1; l < cols.length; l++) if (cols[l]) restack(cols[l], -1);
    let minY = Infinity;
    for (const id of idsList) minY = Math.min(minY, y.get(id));
    let x = 40;
    cols.forEach((col) => {
      if (!col) return;
      const w = Math.max(...col.map((id) => size.get(id).W));
      for (const id of col) placement.set(id, {x: snapTo(x + (w - size.get(id).W) / 2, G), y: snapTo(y.get(id) - minY + 60, G), rotation: 0, mirror: false});
      x += w + GAPX;
    });
  }
  /**
   * Orientation of the components placed here (never those imposed by the caller or kept from `previous`): after the position is known, each one
   * takes the rotation / mirror (8 in all, about its pivot) that makes the wires to the other pins of its nets shortest and straightest: a pin
   * whose exit points away from its neighbour costs a U turn, a neighbour off the pin's axis costs a bend. The change must clear a margin, keep the
   * pins on the grid and not overlap another body; two sweeps let neighbours settle. `options.orient === false` turns it off.
   */
  function orientComponents(list) {
    const BEND = 20, UTURN = 70, MARGIN = 15;
    const sz = (c) => sizeOf(c);
    const pinsOf = (c) => portList(c).filter((p) => pinInfo.get(refOf(c.id, p.id)));
    const placedOf = (c, pl) => ({...c, position: {x: pl.x, y: pl.y}, rotation: pl.rotation, mirror: pl.mirror});
    const cost = (c, pl) => {
      const pc = placedOf(c, pl), box = boxOf(pc, sz(c));
      let total = 0;
      for (const port of pinsOf(c)) {
        const net = pinInfo.get(refOf(c.id, port.id));
        if (net.reference) continue;
        const ex = portExit(registry, pc, port, box);
        let best = null;
        for (const q of net.pins) {
          if (q.comp.id === c.id || !placement.has(q.comp.id)) continue;
          const qp = placement.get(q.comp.id), qc = placedOf(q.comp, qp);
          const t = transformPoint(q.port.offset, qc.rotation, qc.mirror, qc.position), dx = t.x - ex.pos.x, dy = t.y - ex.pos.y, d = Math.abs(dx) + Math.abs(dy);
          if (!best || d < best.d) best = {d, dx, dy};
        }
        if (!best) continue;
        const along = ex.dir[0] * best.dx + ex.dir[1] * best.dy, across = Math.abs(ex.dir[0] * best.dy) + Math.abs(ex.dir[1] * best.dx);
        total += best.d + (along < 0 ? UTURN : 0) + (across > 0 ? BEND : 0);
      }
      return total;
    };
    for (let sweep = 0; sweep < 2; sweep++) {
      for (const c of list) {
        // Widgets (knobs, displays, gauges, scopes) must read upright: the hierarchy profile never turns or mirrors them.
        if (profile.hierarchy && options.hierarchyGroups?.get(c.id)?.startsWith('widget-')) continue;
        const base = placement.get(c.id), desc = registry.getType(c.type);
        // dynamic ports are turned only while they are the descriptor's default ones (placementAfter works on those)
        if ((desc.dynamicPorts && JSON.stringify(desc.portsFor(c.params ?? {})) !== JSON.stringify(desc.ports)) || desc.netLabel || !pinsOf(c).length) continue;
        const others = [...placement.entries()].filter(([id]) => id !== c.id).map(([id, p]) => boxOf(placedOf(comps.get(id), p), sz(comps.get(id))));
        let best = {pl: base, cost: cost(c, base)};
        const start = best.cost;
        for (const mirror of [false,true]) for (const rot of [0, 90, 180, 270]) {
          if (mirror === base.mirror && rot === base.rotation) continue;
          let q = {position: {x: base.x, y: base.y}, rotation: base.rotation, mirror: base.mirror};
          try {
            if (mirror !== base.mirror) q = placementAfter(desc, q, 'mirror');
            const turn = (rot - q.rotation + 360) % 360;
            if (turn) q = placementAfter(desc, q, {rotate: turn});
          } catch { continue; }
          const pl = {x: q.position.x, y: q.position.y, rotation: q.rotation, mirror: q.mirror};
          if (pl.rotation !== rot || pl.mirror !== mirror) continue;
          const pc = placedOf(c, pl), box = boxOf(pc, sz(c));
          if (!portList(c).every((port) => { const w = transformPoint(port.offset, pl.rotation, pl.mirror, pc.position); return w.x % G === 0 && w.y % G === 0; })) continue;
          if (others.some((o) => box.x0 < o.x1 + 20 && o.x0 < box.x1 + 20 && box.y0 < o.y1 + 20 && o.y0 < box.y1 + 20)) continue;
          const k = cost(c, pl);
          if (k < best.cost) best = {pl, cost: k};
        }
        if (best.pl !== base && start - best.cost > MARGIN) placement.set(c.id, best.pl);
      }
    }
  }
  /**
   * Shafts do not bend (a rotational wire is a straight segment between collinear pins; a gearbox is what turns the direction). After placement and
   * orientation, every two-pin mechanical net between components placed here is made straight: starting from a component that stays put, its neighbour
   * across the shaft takes the orientation (only when `options.orient === true`) and the distance along the shaft that put the two pins on one line facing
   * each other, without overlapping another body or having a body on the segment. Chains and 90-degree gearboxes follow link by link. A shaft that cannot
   * be aligned (pins already placed by the caller or by `previous`, a net of three or more pins, a loop) stays as it is: only a gearbox may turn it.
   */
  function alignShafts(list) {
    const movable = new Set(list.map((c) => c.id)), isMech = (p) => p.port.domain === 'mechanical';
    const links = [], geared = (n) => n.pins.some((p) => isGear(registry, p.comp));   // the shaft of a gearbox may turn: no notice when it does
    for (const n of nets.values()) {
      if (n.reference || n.pins.length < 2 || !n.pins.every(isMech)) continue;
      const pins = n.pins;
      if (pins.length === 2 && pins[0].comp.id !== pins[1].comp.id) links.push({net: n, pins});
      else { shaftsOpen++; if (!geared(n)) warnings.push(`rede ${n.name}: eixo com ${pins.length} pinos não pode ser traçado sem curvas`); }
    }
    if (!links.length) return;
    const placedOf = (c, pl) => ({...c, position: {x: pl.x, y: pl.y}, rotation: pl.rotation, mirror: pl.mirror});
    const exitOf = (c, port, pl) => { const pc = placedOf(c, pl); return portExit(registry, pc, port, boxOf(pc, sizeOf(c))); };
    const anchored = new Set([...comps.keys()].filter((id) => !movable.has(id)));
    const touched = new Set(links.flatMap((l) => l.pins.map((p) => p.comp.id)));
    const pending = new Set(links);
    const attach = (a, b) => {   // a: anchored pin, b: pin of the component to move
      const ca = a.comp, cb = b.comp, ea = exitOf(ca, a.port, placement.get(ca.id));
      const base = placement.get(cb.id), desc = registry.getType(cb.type);
      const cur = exitOf(cb, b.port, base), Lcur = (cur.pos.x - ea.pos.x) * ea.dir[0] + (cur.pos.y - ea.pos.y) * ea.dir[1] + (options.shaftSlack ?? 0);
      const orients = [{pl: base, change: 0}];
      if ((options.orient === true || domainPolicy) && !(desc.dynamicPorts && JSON.stringify(desc.portsFor(cb.params ?? {})) !== JSON.stringify(desc.ports))) {
        for (const mirror of (options.orient === true ? [false,true] : [base.mirror])) for (const rot of [0, 90, 180, 270]) {
          if (mirror === base.mirror && rot === base.rotation) continue;
          let q = {position: {x: base.x, y: base.y}, rotation: base.rotation, mirror: base.mirror};
          try {
            if (mirror !== base.mirror) q = placementAfter(desc, q, 'mirror');
            const turn = (rot - q.rotation + 360) % 360;
            if (turn) q = placementAfter(desc, q, {rotate: turn});
          } catch { continue; }
          if (q.rotation === rot && q.mirror === mirror) orients.push({pl: {x: q.position.x, y: q.position.y, rotation: rot, mirror}, change: 1});
        }
      }
      const others = [...placement.entries()].filter(([id]) => id !== cb.id).map(([id, p]) => boxOf(placedOf(comps.get(id), p), sizeOf(comps.get(id))));
      const cands = [];
      for (const o of orients) {
        const eb = exitOf(cb, b.port, o.pl);
        if (eb.dir[0] !== -ea.dir[0] || eb.dir[1] !== -ea.dir[1]) continue;
        for (let L = 40; L <= 400; L += G) {
          const tx = ea.pos.x + ea.dir[0] * L, ty = ea.pos.y + ea.dir[1] * L, dx = tx - eb.pos.x, dy = ty - eb.pos.y;
          if (dx % G || dy % G) continue;
          cands.push({pl: {x: o.pl.x + dx, y: o.pl.y + dy, rotation: o.pl.rotation, mirror: o.pl.mirror}, cost: o.change * 30 + Math.abs(L - Math.max(40, Lcur)) / 10 + (Math.abs(dx) + Math.abs(dy)) / 40, a: ea.pos, bpos: {x: tx, y: ty}});
        }
      }
      cands.sort((u, v) => u.cost - v.cost);
      for (const k of cands) {
        const box = boxOf(placedOf(cb, k.pl), sizeOf(cb));
        if (others.some((o) => box.x0 < o.x1 + 20 && o.x0 < box.x1 + 20 && box.y0 < o.y1 + 20 && o.y0 < box.y1 + 20)) continue;
        const sx0 = Math.min(k.a.x, k.bpos.x), sx1 = Math.max(k.a.x, k.bpos.x), sy0 = Math.min(k.a.y, k.bpos.y), sy1 = Math.max(k.a.y, k.bpos.y);
        // another body on the shaft, or (domain policy) touching it: the router keeps the edge of a body blocked, so a shaft along one could not be drawn
        const m = domainPolicy ? 5 : 0;
        if ([...placement.entries()].some(([id, p]) => { if (id === cb.id || (m && id === ca.id)) return false; const o = boxOf(placedOf(comps.get(id), p), sizeOf(comps.get(id))); return o.x0 - m < sx1 && sx0 < o.x1 + m && o.y0 - m < sy1 && sy0 < o.y1 + m; })) continue;
        placement.set(cb.id, k.pl);
        return true;
      }
      return false;
    };
    const warnStart=warnings.length, openStart=shaftsOpen;
    const solve = () => {
    for (;;) {
      let progress = false;
      for (const l of [...pending]) {
        const [p, q] = l.pins, ap = anchored.has(p.comp.id), aq = anchored.has(q.comp.id);
        if (ap && aq) { pending.delete(l); if (!shaftStraight(p, q)) { shaftsOpen++; if (!geared(l.net)) warnings.push(`rede ${l.net.name}: eixo entre ${p.ref} e ${q.ref} não pôde ser alinhado (componentes fixos)`); } continue; }
        if (!ap && !aq) continue;
        const [a, b] = ap ? [p, q] : [q, p];
        pending.delete(l); progress = true;
        if (attach(a, b)) anchored.add(b.comp.id);
        else { anchored.add(b.comp.id); shaftsOpen++; if (!geared(l.net)) warnings.push(`rede ${l.net.name}: sem espaço para alinhar o eixo entre ${a.ref} e ${b.ref}`); }
      }
      if (progress) continue;
      // nothing is anchored in the remaining chains: the first component (netlist order) stays and the others follow
      const next = [...pending][0];
      if (!next) break;
      anchored.add(next.pins[0].comp.id);
    }
    };
    solve();
    // If an unconstrained chain is crowded by the electrical placement, move the complete
    // chain to a free region and align again. Never move explicitly placed components.
    if (domainPolicy && shaftsOpen > openStart && [...touched].every(id => movable.has(id))) {
      const bounds=[...placement.entries()].filter(([id])=>!touched.has(id)).map(([id,p])=>boxOf(placedOf(comps.get(id),p),sizeOf(comps.get(id))));
      const right=snapTo(Math.max(0,...bounds.map(b=>b.x1))+500,G), top=snapTo(Math.min(0,...bounds.map(b=>b.y0)),G);
      let i=0;
      for(const id of touched) { const p=placement.get(id); placement.set(id,{...p,x:right+300*i++,y:top}); }
      warnings.splice(warnStart); shaftsOpen=openStart;
      anchored.clear(); for(const id of comps.keys()) if(!movable.has(id))anchored.add(id);
      for(const l of links) pending.add(l);
      solve();
    }
    void touched;
    function shaftStraight(p, q) {
      const a = exitOf(p.comp, p.port, placement.get(p.comp.id)), b = exitOf(q.comp, q.port, placement.get(q.comp.id));
      return (a.pos.x === b.pos.x || a.pos.y === b.pos.y) && a.dir[0] === -b.dir[0] && a.dir[1] === -b.dir[1];
    }
  }
  /** Places components next to the neighbours that already have a position. */
  function incrementalPlacement(list) {
    const size = (c) => sizeOf(c);
    const placedBoxes = () => [...placement.entries()].map(([id, p]) => boxOf({position: {x: p.x, y: p.y}, rotation: p.rotation, mirror: p.mirror}, size(comps.get(id))));
    const pending = new Set(list.map((c) => c.id));
    const neighbours = (c) => {
      const out = [];
      for (const n of nets.values()) {
        if (n.reference) continue;
        const mine = n.pins.filter((p) => p.comp.id === c.id);
        if (!mine.length) continue;
        for (const q of n.pins) if (q.comp.id !== c.id && placement.has(q.comp.id)) out.push({q, mine: mine[0]});
      }
      return out;
    };
    const anchorOf = (c) => {
      const nb = neighbours(c);
      if (!nb.length) return null;
      let sx = 0, sy = 0;
      for (const {q, mine} of nb) {
        const o = comps.get(q.comp.id), p = placement.get(o.id), ob = {W: size(o).W, H: size(o).H};
        const qpos = q.port.offset;
        const left = mine.port.kind === 'signal-in' || (mine.port.kind === 'electrical' && true);
        const dx = mine.port.kind === 'signal-out' && q.port.kind === 'signal-in' ? -(size(c).W + 120) : (left ? ob.W + 120 : ob.W + 120);
        sx += p.x + dx; sy += p.y + qpos.y - mine.port.offset.y;
      }
      return {x: sx / nb.length, y: sy / nb.length};
    };
    const order = [...list];
    const remaining = new Set(order.map((c) => c.id));
    while (remaining.size) {
      // pick the pending component with the most placed neighbours first
      let best = null;
      for (const c of order) { if (!remaining.has(c.id)) continue; const nb = neighbours(c).length; if (!best || nb > best.nb) best = {c, nb}; }
      const c = best.c;
      remaining.delete(c.id);
      const sz = size(c), anchor = anchorOf(c) ?? (() => { const bs = placedBoxes(); return {x: Math.min(...bs.map((b) => b.x0)), y: Math.max(...bs.map((b) => b.y1)) + 80}; })();
      const bs = placedBoxes(), ax = snapTo(anchor.x, G), ay = snapTo(anchor.y, G);
      const free = (x, y) => {
        const b = boxOf({position: {x, y}, rotation: 0, mirror: false}, sz), m = 50;
        for (const o of bs) if (b.x0 < o.x1 + m && o.x0 < b.x1 + m && b.y0 < o.y1 + m && o.y0 < b.y1 + m) return false;
        for (const s of fixedWireSegs()) { const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y); if (x1 > b.x0 - 10 && x0 < b.x1 + 10 && y1 > b.y0 - 10 && y0 < b.y1 + 10) return false; }
        return true;
      };
      let found = null;
      for (let r = 0; r <= 4000 && !found; r += G) {
        let bestD = Infinity;
        for (let dx = -r; dx <= r; dx += G) for (const dy of (Math.abs(dx) === r ? range(-r, r, G) : [-r, r])) {
          const d = Math.hypot(dx, dy * 1.2);
          if (d < bestD && free(ax + dx, ay + dy)) { bestD = d; found = {x: ax + dx, y: ay + dy}; }
        }
      }
      placement.set(c.id, {x: (found ?? {x: ax, y: ay}).x, y: (found ?? {x: ax, y: ay}).y, rotation: 0, mirror: false});
      pending.delete(c.id);
    }
  }
  function range(a, b, step) { const out = []; for (let v = a; v <= b; v += step) out.push(v); return out; }
  function fixedWireSegs() {
    // wires of surviving nets, evaluated lazily (after `outWires` exists)
    if (!prev) return [];
    const st = {components: prev.components, junctions: prev.junctions, wires: prev.wires.filter((w) => keptWireIds.has(w.id))};
    return st.wires.flatMap((w) => { const a = endpointPosition(prev, registry, w.from), b = endpointPosition(prev, registry, w.to); const p = [a, ...w.vertices, b]; return p.slice(1).map((q, i) => ({a: p[i], b: q})); });
  }
}

/** The registry as seen by the wires alone: a label is a pin like any other, so two pieces of a net joined only by their labels are two nets. */
const wiresOnly = (registry) => ({__proto__: registry, getType: (t) => { const d = registry.getType(t); return d.netLabel ? {...d, netLabel: undefined} : d; }});
/** Which pins are joined in a drawing, leaving out the components in `skip`. */
const partitionOf = (state, registry, skip) => computeNets(state, registry).map((n) => n.ports.filter((p) => !skip.has(p.componentId)).map((p) => refOf(p.componentId, p.portId)).sort().join(' '))
  .filter((t) => t.includes(' ')).sort().join('\n');
/**
 * Routes some wires of a drawing again, on the drawing itself: every component, label and ground symbol stays where it is and every other wire is
 * kept, unless it leaves no valid path (then it is routed again too). A net that can take labels gets them when there is no path for its wires.
 * @returns {{document:object|null, rerouted:number, diagnostics:object[]}} `document` is null when there is no valid drawing; `diagnostics` says why.
 */
export function rerouteWires({registry, document, wires, options = {}}) {
  const {state} = fromJSON(document, registry), base = fromJSON(document, registry).toJSON(), ids = new Set(wires);
  const pieces = computeNets(state, wiresOnly(registry)), net = new Map();
  for (const n of pieces) if (n.ports.length > 1) for (const p of n.ports) net.set(refOf(p.componentId, p.portId), refOf(n.ports[0].componentId, n.ports[0].portId));
  const components = state.components.filter((c) => componentPorts(registry, c).length).map((c) => ({id: c.id, type: c.type, params: c.params, ...(c.disabled ? {disabled: true} : {}), ...(c.bypass ? {bypass: true} : {}), ...(c.group ? {group: c.group} : {}),
    ports: Object.fromEntries(componentPorts(registry, c).map((p) => [p.id, net.get(refOf(c.id, p.id))]).filter(([, n]) => n !== undefined))}));
  const last = (list, letter) => list.reduce((m, x) => Math.max(m, Number(new RegExp(`^${letter}(\\d+)$`).exec(x.id)?.[1] ?? 0)), 0);
  const counters = {component: {...base.counters?.component}, wire: Math.max(base.counters?.wire ?? 0, last(base.wires, 'W')), junction: Math.max(base.counters?.junction ?? 0, last(base.junctions, 'J'))};
  const run = (router) => autoLayout({registry, netlist: {components}, previous: {...base, counters}, options: {...options, router, orient: false, pieces: true, groundTypes: {}, referenceNames: [], namedNets: [], reroute: [...ids]}});
  const failed = (e) => ({document: null, rerouted: 0, diagnostics: [{code: 'layout-failed', severity: 'error', params: {message: e.message}}]});
  let r;
  try { r = run('grid'); } catch (e) {
    if (!isLayoutFailure(e)) throw e;
    try { r = run('pair'); } catch (e2) { if (!isLayoutFailure(e2)) throw e2; return failed(e); }
  }
  const errors = r.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) return {document: null, rerouted: 0, diagnostics: errors};
  // only the wires that changed are taken from the result: what the layout does not know (drawings, loose wires) stays as it was
  const kept = new Set(r.document.wires.map((w) => w.id)), had = new Set(base.components.map((c) => c.id));
  const gone = pieces.filter((n) => n.ports.length > 1 && n.wires.some((id) => !kept.has(id)));
  const goneWires = new Set(gone.flatMap((n) => n.wires)), goneJunctions = new Set(gone.flatMap((n) => n.junctions)), oldWires = new Set(base.wires.map((w) => w.id)), oldJunctions = new Set(base.junctions.map((j) => j.id));
  const next = {...base, counters: {component: {...counters.component, ...r.document.counters.component}, wire: r.document.counters.wire, junction: r.document.counters.junction},
    wires: [...base.wires.filter((w) => !goneWires.has(w.id)), ...r.document.wires.filter((w) => !oldWires.has(w.id))],
    junctions: [...base.junctions.filter((j) => !goneJunctions.has(j.id)), ...r.document.junctions.filter((j) => !oldJunctions.has(j.id))]};
  const added = r.document.components.filter((c) => !had.has(c.id)), wired = new Set(next.wires.flatMap((w) => [w.from.componentId, w.to.componentId]));
  // the label of a net that is now drawn with a label at each pin has nothing left to name
  const loose = new Set(gone.flatMap((n) => n.ports.map((p) => p.componentId)).filter((id) => registry.getType(state.components.find((c) => c.id === id).type).netLabel && !wired.has(id)));
  next.components = [...base.components.filter((c) => !loose.has(c.id)), ...added];
  try {
    const out = fromJSON(next, registry), skip = new Set([...loose, ...added.map((c) => c.id)]);
    if (partitionOf(out.state, registry, skip) !== partitionOf(state, registry, skip)) throw new LayoutError('connectivity', 'as ligações do desenho mudariam');
    return {document: out.toJSON(), rerouted: gone.length, diagnostics: []};
  } catch (e) { if (e?.name !== 'EditorError' && !isLayoutFailure(e)) throw e; return failed(e); }
}
/** Warning for a drawing that is kept although it breaks hard constraints (an older drawing): [] when it breaks none. */
export function irregularities(document, registry) {
  const list = drawingViolations(fromJSON(document, registry).state, registry);
  return list.length ? [{code: 'irregular-drawing', severity: 'warning', params: {count: list.length, details: [...new Set(list.map(describe))].join('; '), components: [...new Set(list.flatMap((v) => v.components))].join(', ')}}] : [];
}
const describe = (v) => (v.code === 'shaft-bent' ? v.nets[0] : `${v.nets.join(' × ')} (${v.classes.join('/')})`);
/**
 * What becomes of a drawing after its components moved (or a wire was drawn): the wires in `reroute`, and the ones that now break a hard constraint
 * that `before` did not break, are routed again. The result is 'rerouted', 'kept' (`after` as it is, which adds no violation) or 'refused' (no valid
 * drawing: `document` is null and the last valid one, `before`, is to be kept), with the errors to show. What `before` already broke is never refused.
 * `reshaped`: the edit was made on the wires themselves; a shaft that it bends goes back to what it was, instead of being routed again.
 */
export function settleDrawing({registry, before, beforeRegistry = registry, after, reroute = [], options = {}, reshaped = false}) {
  const known = before ? drawingViolations(fromJSON(before, beforeRegistry).state, beforeRegistry) : [];
  const fresh = (document) => newViolations(known, drawingViolations(fromJSON(document, registry).state, registry));
  // of the two wires of a new crossing, the one that the edit changed is routed again; the other only if there is no other way (autoLayout)
  const lines = (document, reg) => { const {state} = fromJSON(document, reg); return new Map(state.wires.map((w) => [w.id, JSON.stringify([endpointPosition(state, reg, w.from), ...w.vertices, endpointPosition(state, reg, w.to)].map((p) => [p.x, p.y]))])); };
  const bad = fresh(after), was = bad.length && before ? lines(before, beforeRegistry) : new Map(), now = bad.length ? lines(after, registry) : new Map();
  const toRoute = (v) => { const changed = v.wires.filter((id) => was.get(id) !== now.get(id)); return changed.length ? changed : v.wires; };
  const wires = [...new Set([...reroute, ...bad.flatMap(toRoute)])];
  if (!wires.length) return {status: 'kept', document: after, diagnostics: []};
  const {state} = fromJSON(after, registry), aligned = (id) => { const w = state.wires.find((x) => x.id === id), a = endpointPosition(state, registry, w.from), b = endpointPosition(state, registry, w.to); return a.x === b.x || a.y === b.y; };
  const refused = () => ({status: 'refused', document: null, diagnostics: refusalOf(bad)});
  if (bad.some((v) => v.code === 'shaft-bent' && (reshaped || !v.wires.every(aligned)))) return refused();   // no route makes that shaft straight
  const r = rerouteWires({registry, document: after, wires, options});
  if (r.document && !fresh(r.document).length) return {status: 'rerouted', document: r.document, diagnostics: r.diagnostics};
  return bad.length ? refused() : {status: 'kept', document: after, diagnostics: []};
}
/** The wires of the nets that reach some components (each piece of a net joined only by labels counts alone). */
export function wiresOfComponents(document, registry, ids) {
  const set = new Set(ids);
  return computeNets(fromJSON(document, registry).state, wiresOnly(registry)).filter((n) => n.ports.some((p) => set.has(p.componentId))).flatMap((n) => n.wires);
}

/** Asserts that the nets computed from the document are the nets of the netlist; throws Error('auto-layout: ...') otherwise. */
export function assertConnectivity(state, registry, nets, groundSet, refNames) {
  const computed = computeNets(state, registry), group = new Map();   // real pin ref -> logical group
  for (const n of nets.values()) for (const p of n.pins) group.set(p.ref, n.reference ? `@ref:${p.port.domain}` : `net:${n.name}`);
  const problems = [];
  const have = new Map();
  for (const cn of computed) {
    const pins = cn.ports.map((p) => refOf(p.componentId, p.portId)).filter((r) => group.has(r));
    const groups = new Set(pins.map((r) => group.get(r)));
    if (groups.size > 1) problems.push(`rede fundida: ${pins.join(' ')}`);
    const hasGround = cn.ports.some((p) => groundSet.has(state.components.find((c) => c.id === p.componentId)?.type));
    for (const r of pins) have.set(r, {net: cn.id, ground: hasGround});
  }
  for (const n of nets.values()) {
    const pins = n.pins.map((p) => p.ref);
    if (n.reference) { for (const p of n.pins) if (groundSet.size && Object.values({}).length === 0 && p.port.kind === 'electrical' && !have.get(p.ref)?.ground) problems.push(`pino sem terra: ${p.ref}`); }
    else if (pins.length > 1) { const ids = new Set(pins.map((r) => have.get(r)?.net)); if (ids.size !== 1 || ids.has(undefined)) problems.push(`rede ${n.name} não conectada: ${pins.join(' ')}`); }
  }
  void refNames;
  if (problems.length) throw new LayoutError('connectivity', `conectividade difere da netlist: ${problems.slice(0, 5).join('; ')}`);
}
