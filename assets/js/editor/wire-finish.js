// Finishing audit of an editor state (pure functions; no DOM, no domain knowledge): loose wire ends, orphan wires, redundant branches and
// redundant net labels. It only measures; nothing here changes a document (the optional cleanup is in wire-cleanup.js).
//
// Terms (all about the drawing, not about the netlist):
//  - island:       wires, junctions and pins joined by wires and by pins that sit on the same point (what is physically drawn as one piece),
//                  WITHOUT the union that equal net-label names make. A net (computeNets) is one or more islands.
//  - manualWires: wires of an island that has a free-point end (the user may be drawing): reported, and never classified as stub or orphan nor changed.
//  - freeEnds:     a junction where a single wire ends, or where none does (dangling stub), or a wire end at a free point that touches no pin, junction or wire.
//  - orphanWires:  wires of an island that has no pin at all (nothing to connect), or whose only pin is the label that names it.
//  - openPins:     a pin with nothing wired to it and nothing touching it (informational: often an unused output on purpose).
//  - redundantBends: a junction that only two wires meet at: it draws a dot (a branch) where nothing branches.
//  - labels:       classified by name and island: `sameIsland` (a label whose name is also on another label of the SAME island: it adds
//                  no connection), `remote` (the same name in different islands: the label is what connects them), `named` (the only label with
//                  that name: it names the net, which is user intent, kept), `ground` (a reference symbol, never touched).
import {computeNets, componentPorts, labelKey, endpointPosition} from './document.js?v=1.1.183';

/** The registry as seen by the wires alone: a net label is a pin like any other, so names do not join pieces (same trick as rerouteWires). */
export const wiresOnly = (registry) => ({__proto__: registry, getType: (t) => { const d = registry.getType(t); return d.netLabel ? {...d, netLabel: undefined} : d; }});

/**
 * Islands of the drawing: [{id, pins:[ref], wires:[id], junctions:[id]}], the labels' pins included, label names NOT joining islands.
 * They are the nets of the document itself (`computeNets`: wire ends, pins that coincide when the domain accepts the pair, free ends that land on a
 * pin, tilted pins, bus bars) with the names of labels switched off, so the audit and the editor never disagree on what is connected.
 */
export function islandsOf(state, registry) {
  return computeNets(state, wiresOnly(registry)).map((n) => ({id: n.id, pins: n.ports.map((p) => `${p.componentId}.${p.portId}`), wires: [...n.wires], junctions: [...n.junctions]}));
}
/** Wires that the user may be drawing or has left free on purpose: those with an end at a free point, and every wire of their island. Never changed. */
export function lockedWires(state, registry) {
  const free = new Set(state.wires.filter((w) => w.from.point || w.to.point).map((w) => w.id));
  const out = new Set();
  for (const isl of islandsOf(state, registry)) if (isl.wires.some((id) => free.has(id))) for (const id of isl.wires) out.add(id);
  return out;
}

export function analyzeFinish(state, registry, {isGround = () => false} = {}) {
  const out = {freeEnds: [], orphanWires: [], redundantBends: [], openPins: [], manualWires: [], labels: {sameIsland: [], remote: [], named: [], ground: []}};
  const compOf = new Map(state.components.map((c) => [c.id, c]));
  const labelDesc = (c) => registry.getType(c.type).netLabel ? registry.getType(c.type) : null;
  const isLabelRef = (ref) => { const c = compOf.get(ref.split('.')[0]); return !!c && !!labelDesc(c); };
  // junction degree: the wires that end at it, plus the pin that sits on it and that the document joins to it (computeNets: coincidence, domain rules),
  // so that a junction on a pin is a branch, not a stub or a bend. Nothing is joined by proximity here: the islands are the document's.
  const locked = lockedWires(state, registry), lockedJ = new Set(state.wires.filter((w) => locked.has(w.id)).flatMap((w) => [w.from, w.to]).map((e) => e.junctionId).filter(Boolean));
  const allIslands = islandsOf(state, registry), islandOfWire = new Map(allIslands.flatMap((i) => i.wires.map((w) => [w, i]))), islandOfJ = new Map(allIslands.flatMap((i) => i.junctions.map((j) => [j, i])));
  const at = (p) => `${p.x},${p.y}`, pinsAt = new Map();   // island id + point -> a pin of that island sits there
  for (const isl of allIslands) for (const ref of isl.pins) {
    const [cid, pid] = ref.split('.'), pos = endpointPosition(state, registry, {componentId: cid, portId: pid});
    if (pos) pinsAt.set(`${isl.id}|${at(pos)}`, true);
  }
  const deg = new Map(state.junctions.filter((j) => !lockedJ.has(j.id)).map((j) => [j.id, 0]));
  for (const w of state.wires) for (const e of [w.from, w.to]) if (e.junctionId !== undefined && deg.has(e.junctionId)) deg.set(e.junctionId, deg.get(e.junctionId) + 1);
  const onPin = new Set(state.junctions.filter((j) => pinsAt.has(`${islandOfJ.get(j.id)?.id}|${at(j.position)}`)).map((j) => j.id));
  for (const [id, wires] of deg) {
    const n = wires + (onPin.has(id) ? 1 : 0);
    if (n <= 1) out.freeEnds.push({kind: 'stub', junction: id});
    else if (wires === 2 && !onPin.has(id)) out.redundantBends.push({junction: id});   // two wires and nothing else: they could be one wire (a junction on a pin cannot be fused)
  }
  // a wire end at a free point is free only when no pin or junction of its island sits there (an end that lands on a pin is connected)
  for (const w of state.wires) for (const side of ['from', 'to']) {
    if (!w[side].point) continue;
    const isl = islandOfWire.get(w.id), p = w[side].point;
    if (!pinsAt.has(`${isl?.id}|${at(p)}`) && !state.junctions.some((j) => at(j.position) === at(p) && islandOfJ.get(j.id) === isl)) out.freeEnds.push({kind: 'point', wire: w.id, side});
  }
  out.manualWires = [...locked];   // wires of an island with a free end: reported, never changed
  // islands, orphans and labels
  const islands = islandsOf(state, registry), byName = new Map();
  // open pins: a pin that is in no island (nothing wired to it, nothing touching it). Informational: an open pin is often intended (an unused output).
  const joined = new Set(islands.flatMap((i) => i.pins));
  for (const c of state.components) { if (labelDesc(c)) continue; for (const p of componentPorts(registry, c)) if (!p.hidden && !p.manual && !joined.has(`${c.id}.${p.id}`)) out.openPins.push({pin: `${c.id}.${p.id}`}); }
  for (const isl of islands) {
    const real = isl.pins.filter((r) => !isLabelRef(r));
    if (isl.wires.length && !real.length && !isl.wires.some((id) => locked.has(id))) out.orphanWires.push({island: isl.id, wires: isl.wires, labels: isl.pins});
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

export const finishCounts = (a) => ({manualWires: a.manualWires.length, freeEnds: a.freeEnds.length, orphanWires: a.orphanWires.length, redundantBends: a.redundantBends.length, openPins: a.openPins.length,
  labelsSameIsland: a.labels.sameIsland.length, labelsRemote: a.labels.remote.length, labelsNamed: a.labels.named.length});
