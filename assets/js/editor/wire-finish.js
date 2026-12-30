// Finishing audit of an editor state (pure functions; no DOM, no domain knowledge): loose wire ends, orphan wires, redundant branches and
// redundant net labels. It only measures; nothing here changes a document (the optional cleanup is in wire-cleanup.js).
//
// Terms (all about the drawing, not about the netlist):
//  - island:       wires, junctions and pins joined by wires and by pins that sit on the same point (what is physically drawn as one piece),
//                  WITHOUT the union that equal net-label names make. A net (computeNets) is one or more islands.
//  - freeEnds:     a junction where a single wire ends, or where none does (dangling stub), or a wire end at a free point that touches no pin, junction or wire.
//  - orphanWires:  wires of an island that has no pin at all (nothing to connect), or whose only pin is the label that names it.
//  - openPins:     a pin with nothing wired to it and nothing touching it (informational: often an unused output on purpose).
//  - redundantBends: a junction that only two wires meet at: it draws a dot (a branch) where nothing branches.
//  - labels:       classified by name and island: `sameIsland` (a label whose name is also on another label of the SAME island: it adds
//                  no connection), `remote` (the same name in different islands: the label is what connects them), `named` (the only label with
//                  that name: it names the net, which is user intent, kept), `ground` (a reference symbol, never touched).
import {endpointPosition, endpointKey, componentPorts, transformPoint, labelKey} from './document.js?v=1.1.183';
import {onSeg} from './wire-quality.js?v=1.1.183';

const posKey = (p) => `${p.x},${p.y}`;
const same = (a, b) => a.x === b.x && a.y === b.y;

/** Islands of the drawing: [{id, pins:[ref], wires:[id], junctions:[id]}], the labels' pins included, label names NOT joining islands. */
export function islandsOf(state, registry) {
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); return k; };
  const union = (a, b) => { const ra = find(add(a)), rb = find(add(b)); if (ra !== rb) parent.set(rb, ra); };
  const pinsAt = new Map();   // point -> pin keys (different components at one point touch)
  for (const c of state.components) for (const p of componentPorts(registry, c)) {
    if (p.hidden) continue;
    const k = add(`p:${c.id}.${p.id}`), at = posKey(transformPoint(p.offset, c.rotation ?? 0, !!c.mirror, c.position));
    (pinsAt.get(at) ?? pinsAt.set(at, []).get(at)).push({k, c});
  }
  for (const list of pinsAt.values()) for (let i = 1; i < list.length; i++) if (list[i].c.id !== list[0].c.id) union(list[0].k, list[i].k);
  for (const j of state.junctions) add(`j:${j.id}`);
  for (const w of state.wires) { add(`w:${w.id}`); for (const e of [w.from, w.to]) { const k = endpointKey(e); if (k) union(`w:${w.id}`, k); } }
  const out = new Map();
  const get = (r) => out.get(r) ?? out.set(r, {id: r, pins: [], wires: [], junctions: []}).get(r);
  for (const k of parent.keys()) {
    const r = find(k), isl = get(r);
    if (k.startsWith('p:')) isl.pins.push(k.slice(2)); else if (k.startsWith('w:')) isl.wires.push(k.slice(2)); else isl.junctions.push(k.slice(2));
  }
  return [...out.values()].filter((i) => i.wires.length || i.pins.length > 1);
}

export function analyzeFinish(state, registry, {isGround = () => false} = {}) {
  const out = {freeEnds: [], orphanWires: [], redundantBends: [], openPins: [], labels: {sameIsland: [], remote: [], named: [], ground: []}};
  const compOf = new Map(state.components.map((c) => [c.id, c]));
  const labelDesc = (c) => registry.getType(c.type).netLabel ? registry.getType(c.type) : null;
  const isLabelRef = (ref) => { const c = compOf.get(ref.split('.')[0]); return !!c && !!labelDesc(c); };
  // junction degree
  const deg = new Map(state.junctions.map((j) => [j.id, 0]));
  for (const w of state.wires) for (const e of [w.from, w.to]) if (e.junctionId !== undefined) deg.set(e.junctionId, (deg.get(e.junctionId) ?? 0) + 1);
  for (const [id, n] of deg) { if (n <= 1) out.freeEnds.push({kind: 'stub', junction: id}); else if (n === 2) out.redundantBends.push({junction: id}); }
  for (const w of state.wires) for (const side of ['from', 'to']) if (w[side].point) out.freeEnds.push({kind: 'point', wire: w.id, side});
  // islands, orphans and labels
  const islands = islandsOf(state, registry), byName = new Map();
  // open pins: a pin that is in no island (nothing wired to it, nothing touching it). Informational: an open pin is often intended (an unused output).
  const joined = new Set(islands.flatMap((i) => i.pins));
  for (const c of state.components) { if (labelDesc(c)) continue; for (const p of componentPorts(registry, c)) if (!p.hidden && !p.manual && !joined.has(`${c.id}.${p.id}`)) out.openPins.push({pin: `${c.id}.${p.id}`}); }
  for (const isl of islands) {
    const real = isl.pins.filter((r) => !isLabelRef(r));
    if (isl.wires.length && !real.length) out.orphanWires.push({island: isl.id, wires: isl.wires, labels: isl.pins});
    for (const ref of isl.pins) {
      const c = compOf.get(ref.split('.')[0]), d = c && labelDesc(c);
      if (!d) continue;
      const name = c.params[d.netLabel.param];
      if (typeof name !== 'string' || !name) continue;
      const key = `${d.domainId}:${labelKey(d, name)}`;
      (byName.get(key) ?? byName.set(key, []).get(key)).push({label: c.id, name, island: isl.id, realPins: real.length});
    }
  }
  for (const list of byName.values()) {
    const perIsland = new Map();
    for (const l of list) (perIsland.get(l.island) ?? perIsland.set(l.island, []).get(l.island)).push(l);
    if (list.length === 1) { out.labels.named.push(list[0]); continue; }
    for (const group of perIsland.values()) {
      if (group.length > 1) out.labels.sameIsland.push(...group);
      else if (perIsland.size > 1) out.labels.remote.push(group[0]);
    }
  }
  return out;
}

export const finishCounts = (a) => ({freeEnds: a.freeEnds.length, orphanWires: a.orphanWires.length, redundantBends: a.redundantBends.length, openPins: a.openPins.length,
  labelsSameIsland: a.labels.sameIsland.length, labelsRemote: a.labels.remote.length, labelsNamed: a.labels.named.length});
