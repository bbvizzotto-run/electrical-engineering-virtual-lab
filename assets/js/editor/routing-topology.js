// Recognize bridge arms from terminal connectivity, not from component names, order or geometry.
// Port polarity is supplied by the component family: active switches conduct from top to bottom,
// whereas rectifier diodes/thyristors conduct from bottom to top. These roles concern drawing only.
const TERMINALS = Object.freeze({
  mosfet: ['d','s','switch'], igbt: ['c','e','switch'],
  diode: ['k','a','rectifier'], thyristor: ['k','a','rectifier']
});

/** Finds disjoint groups of two or more half-bridge arms sharing the same ordered rails.
 * A leg must contain exactly one compatible upper and one lower device for its midpoint.
 * No guesses about ambiguous or parallel semiconductor connections are made.
 * Output: {top, bottom, family, legs:[{mid,upper,lower,upperPorts,lowerPorts}]}.
 */
export function findPowerBridges(components, roles = TERMINALS) {
  const devices = components.flatMap(c => {
    const terminals = Object.hasOwn(roles,c.type) ? roles[c.type] : null;
    if (!terminals || c.disabled || c.bypass) return [];
    const [topPort,bottomPort,family] = terminals;
    const p=c.ports?.[topPort], n=c.ports?.[bottomPort];
    if(p===undefined||n===undefined||String(p)===String(n))return [];
    return [{id:c.id,top:String(p),bottom:String(n),ports:[topPort,bottomPort],family}];
  });
  const groups = new Map();
  for (const upper of devices) for (const lower of devices) {
    if (upper===lower || upper.family!==lower.family || upper.bottom!==lower.top || upper.top===lower.bottom) continue;
    const key=JSON.stringify([upper.family,upper.top,lower.bottom]);
    if(!groups.has(key))groups.set(key,{top:upper.top,bottom:lower.bottom,family:upper.family,legs:[]});
    groups.get(key).legs.push({mid:upper.bottom,upper:upper.id,lower:lower.id,upperPorts:upper.ports,lowerPorts:lower.ports});
  }
  const candidates=[...groups.values()].filter(g=>g.legs.length>=2 && new Set(g.legs.map(l=>l.mid)).size===g.legs.length &&
    new Set(g.legs.flatMap(l=>[l.upper,l.lower])).size===2*g.legs.length);
  // A series stack can share a rail but not a device. Reject overlapping interpretations.
  const counts=new Map();
  for(const g of candidates)for(const l of g.legs)for(const id of [l.upper,l.lower])counts.set(id,(counts.get(id)??0)+1);
  const out=candidates.filter(g=>g.legs.every(l=>counts.get(l.upper)===1&&counts.get(l.lower)===1));
  for(const g of out) {
    // If a transformer or other multi-port component names the phases, its port order is a useful,
    // deterministic phase order. Otherwise retain the original order of the upper devices.
    const mids=new Set(g.legs.map(l=>l.mid));
    const phaseOrder=components.map(c=>[...new Set(Object.values(c.ports??{}).map(String).filter(n=>mids.has(n)))])
      .sort((a,b)=>b.length-a.length)[0]??[];
    if(phaseOrder.length===g.legs.length)g.legs.sort((a,b)=>phaseOrder.indexOf(a.mid)-phaseOrder.indexOf(b.mid));
  }
  return out;
}

/** RLC terminal families used by FastSim and Spice. No other element is a series edge. */
const PASSIVE_TYPES = new Set(['resistor', 'inductor', 'capacitor']);
const orderText = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Maximal unbranched RLC paths and paths in parallel, by terminal incidence only.
 * Supply the whole circuit (including non-passives), and explicit reference nodes.
 * The caller must normalize net identifiers in its own domain; nothing is renamed here.
 * A reference, tap, non-passive terminal, disabled/bypassed component or malformed
 * passive stops a chain. Closed rings without an unambiguous boundary are left alone.
 * Returns [{ends:[net,net], branches:[[{id, fromPort, toPort, from, to}]]}].
 * Each passive occurs at most once; input order and port polarity do not affect the result.
 */
export function findPassiveBranches(components, references = []) {
  const refs = new Set([...references].map(String));
  const incidence = new Map(), at = new Map(), ids = new Set();
  const put = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  for (const c of components) {
    if (typeof c.id !== 'string' || ids.has(c.id)) return [];
    ids.add(c.id);
    const ports = Object.entries(c.ports ?? {}).filter(([, n]) => n != null).map(([p, n]) => [p, String(n)]);
    for (const [p, n] of ports) put(incidence, n, {id: c.id, port: p});
    const declared = Object.keys(c.ports ?? {}).length;   // the ports the component declares, connected or not: an extra port (even a null one) keeps it out
    const pair = declared === 2 && ports.length === 2 && ((ports.some(([p]) => p === 'p') && ports.some(([p]) => p === 'n')) ||
      (ports.some(([p]) => p === 'a') && ports.some(([p]) => p === 'b')));
    if (!PASSIVE_TYPES.has(c.type) || c.disabled || c.bypass || !pair || ports[0][1] === ports[1][1]) continue;
    const edge = {id: c.id, ports};
    for (const [, n] of ports) put(at, n, edge);
  }
  const other = (e, n) => e.ports.find(([, v]) => v !== n)[1];
  const boundary = (n) => {
    const es = at.get(n);
    // Two directly parallel passives are not a series ring, even when isolated.
    return refs.has(n) || incidence.get(n).length !== 2 || es.length !== 2 || other(es[0], n) === other(es[1], n);
  };
  const seen = new Set(), groups = new Map();
  const trace = (start, first) => {
    const path = [];
    let node = start, e = first;
    while (e && !seen.has(e.id)) {
      seen.add(e.id);
      const [a, b] = e.ports[0][1] === node ? e.ports : [...e.ports].reverse();
      path.push({id: e.id, fromPort: a[0], toPort: b[0], from: a[1], to: b[1]});
      node = b[1];
      if (boundary(node)) break;
      e = at.get(node).find(x => x !== e);
    }
    if (node === start || !boundary(node)) return;
    const ends = [start, node].sort(orderText);
    const oriented = ends[0] === start ? path : path.reverse().map(x => ({id: x.id, fromPort: x.toPort, toPort: x.fromPort, from: x.to, to: x.from}));
    const key = JSON.stringify(ends);
    if (!groups.has(key)) groups.set(key, {ends, branches: []});
    groups.get(key).branches.push(oriented);
  };
  // Start at boundaries only. A degree-two closed ring has no justified opening.
  for (const n of [...at.keys()].sort(orderText)) if (boundary(n)) {
    for (const e of [...at.get(n)].sort((a, b) => orderText(a.id, b.id))) if (!seen.has(e.id)) trace(n, e);
  }
  const result = [...groups.values()].filter(g => g.branches.length > 1 || g.branches[0].length > 1);
  for (const g of result) g.branches.sort((a, b) => orderText(JSON.stringify(a.map(x => x.id)), JSON.stringify(b.map(x => x.id))));
  return result.sort((a, b) => orderText(JSON.stringify(a.ends), JSON.stringify(b.ends)));
}

/**
 * Geometry for one recognized group, independent of simulator symbol coordinates.
 * shape(step) returns one horizontal orientation {rotation, left:{x,y}, right:{x,y}}
 * relative to the component origin. Ports must have grid-aligned offsets.
 * Rows share a common horizontal center; each series connection has at least gap
 * between pins. Shorter branches are centered, rather than stretching symbols.
 * Returns null if any symbol cannot be oriented on the grid; no partial placement.
 * Callers still have to check body clearance, connectivity and route quality.
 */
export function passiveBranchSlots(group, shape, {x = 100, y = 100, grid = 10, gap = 60, row = 160} = {}) {
  if (![x, y, grid, gap, row].every(Number.isSafeInteger) || grid <= 0 || gap <= 0 || row <= 0 ||
      [x, y, gap, row].some(v => v % grid)) return null;
  const rows = group.branches.map(branch => branch.map(step => ({step, s: shape(step)})));
  if (!rows.length || rows.some(r => !r.length || r.some(({s}) => !s ||
    ![0, 90, 180, 270].includes(s.rotation) || !s.left || !s.right ||
    ![s.left.x, s.left.y, s.right.x, s.right.y].every(v => Number.isSafeInteger(v) && v % grid === 0) ||
    s.left.y !== s.right.y || s.left.x >= s.right.x))) return null;
  const widths = rows.map(r => r.reduce((w, {s}) => w + s.right.x - s.left.x, gap * (r.length - 1)));
  const width = Math.max(...widths);
  return rows.flatMap((r, i) => {
    let cursor = x + Math.floor((width - widths[i]) / (2 * grid)) * grid;
    const yy = y + i * row;
    return r.map(({step, s}) => {
      const q = {id: step.id, x: cursor - s.left.x, y: yy - s.left.y, rotation: s.rotation, mirror: false};
      cursor += s.right.x - s.left.x + gap;
      return q;
    });
  });
}

/**
 * Terminal roles of the two-terminal power parts of non-isolated DC-DC converters, by family. `ports` are the two power terminals: for a polarized part the current
 * conducts from the first to the second (diode a->k, switch d->s, source p is the positive terminal). Roles concern drawing only; nothing here reads names or geometry.
 */
const CONVERTER_PARTS = Object.freeze({
  vdc: {ports: ['p', 'n'], role: 'source'},
  resistor: {ports: ['p', 'n'], role: 'resistor'}, inductor: {ports: ['p', 'n'], role: 'inductor'}, capacitor: {ports: ['p', 'n'], role: 'capacitor'},
  diode: {ports: ['a', 'k'], role: 'diode'},
  mosfet: {ports: ['d', 's'], role: 'switch'}, igbt: {ports: ['c', 'e'], role: 'switch'}, switch: {ports: ['p', 'n'], role: 'switch', symmetric: true},
  ammeter: {ports: ['p', 'n'], role: 'meter'},
});
/** One-terminal taps of a net (a voltmeter measures `p` against the reference): they take no part in the topology. */
const CONVERTER_TAPS = Object.freeze({voltmeter: 'p'});

/**
 * Non-isolated DC-DC converters read as a ladder: a series chain from the source net to the output net, and shunt branches that go from the nets of the chain to the
 * reference. Recognition is by connectivity and function (polarity of the diode and of the switch, where the inductor stands), never by names or by the example.
 * Series meters (ammeters) stay in the chain in their place and do not take part in the classification. Shunt voltmeters are taps. Anything else on the power nets
 * (a transformer, a machine, a second source, a branch that forks) means no recognition: the caller keeps its other candidates.
 *
 * Variants: `buck` (switch, then inductor; the freewheel diode or the synchronous switch is a shunt at the switched node), `boost` (inductor, then a diode or synchronous switch
 * in series; the switch is the shunt), `buck-boost` (inverting: switch in series, inductor as the shunt, the diode reversed towards the output), `buck-boost-noninverting` (a buck half and a boost half around the same series inductor: switch, inductor, switch or diode, with a freewheel at the first node and an active switch at the second). Input and output filters
 * (series R/L, shunt C/R and their meters) around the core are kept in the ladder.
 * Returns the single recognized converter, or null (zero or more than one candidate is no recognition).
 * Output: {kind, synchronous, source, nets:[net], chain:[{id,type,role,fromPort,toPort,from,to}], shunts:{net:[[{id,type,role,topPort,bottomPort,top,bottom}]]}, taps:[{id,port,net,type}], core:{first,second,node}, reference}
 */
export function findDcDcConverters(components, {references = [], roles = CONVERTER_PARTS, taps = CONVERTER_TAPS} = {}) {
  const refs = new Set([...references].map(String));
  if (!refs.size) return [];
  const edges = [], tapList = [], ids = new Set();
  const incident = new Map();
  const put = (n, v) => { if (!incident.has(n)) incident.set(n, []); incident.get(n).push(v); };
  for (const c of components) {
    if (typeof c.id !== 'string' || ids.has(c.id)) return [];
    ids.add(c.id);
    const spec = Object.hasOwn(roles, c.type) ? roles[c.type] : null;
    if (spec) {
      if (c.disabled || c.bypass) return [];
      const [a, b] = spec.ports, na = c.ports?.[a], nb = c.ports?.[b];
      if (na == null || nb == null || String(na) === String(nb)) continue;   // a part with a terminal open or shorted draws no ladder
      const e = {id: c.id, type: c.type, role: spec.role, symmetric: !!spec.symmetric, a, b, na: String(na), nb: String(nb), attached: false};
      edges.push(e); put(e.na, e); put(e.nb, e);
    } else if (Object.hasOwn(taps, c.type) && c.ports?.[taps[c.type]] != null) tapList.push({id: c.id, type: c.type, port: taps[c.type], net: String(c.ports[taps[c.type]])});
  }
  const sources = edges.filter(e => e.role === 'source' && refs.has(e.nb) && !refs.has(e.na));
  if (sources.length !== 1) return [];
  // the return of the ladder is the net that the source returns to: a branch that ends on any other reference does not belong to the picture
  const source = sources[0], ret = source.nb, isRef = (n) => n === ret;
  const other = (e, n) => (e.na === n ? e.nb : e.na), portAt = (e, n) => (e.na === n ? e.a : e.b), portOther = (e, n) => (e.na === n ? e.b : e.a);
  // the chain, from the net of the source
  const chain = [], nets = [source.na], shunts = new Map(), used = new Set([source.id]);
  const shuntsAt = (net, from) => {
    const out = [];
    for (const e of incident.get(net) ?? []) {
      if (used.has(e.id) || e === from) continue;
      // a shunt branch: a path of parts through nets that have no other part, down to the reference
      const path = []; let cur = net, edge = e, ok = false;
      for (;;) {
        const next = other(edge, cur);
        path.push({id: edge.id, type: edge.type, role: edge.role, topPort: portAt(edge, cur), bottomPort: portOther(edge, cur), top: cur, bottom: next, symmetric: edge.symmetric});
        if (isRef(next)) { ok = true; break; }
        const rest = (incident.get(next) ?? []).filter(x => x !== edge);
        if (rest.length !== 1 || tapList.some(t => t.net === next) || rest[0] === from || used.has(rest[0].id) || path.some(p => p.id === rest[0].id)) break;
        cur = next; edge = rest[0];
      }
      if (ok) out.push(path);
    }
    return out;
  };
  const claim = (branches) => { for (const b of branches) for (const p of b) used.add(p.id); };
  let net = source.na, from = source;
  shunts.set(net, [[{id: source.id, type: source.type, role: 'source', topPort: source.a, bottomPort: source.b, top: net, bottom: source.nb}]]);
  for (let guard = 0; guard < 64; guard++) {
    const branches = shuntsAt(net, from);
    const claimed = new Set(branches.flat().map(p => p.id));
    const series = (incident.get(net) ?? []).filter(e => e !== from && !used.has(e.id) && !claimed.has(e.id));
    if (series.some(e => isRef(other(e, net)))) return [];   // a part to the reference that is not a clean branch (a meter, a fork)
    claim(branches);
    shunts.set(net, [...(shunts.get(net) ?? []), ...branches]);
    if (!series.length) break;
    if (series.length > 1) return [];
    const e = series[0], next = other(e, net);
    if (nets.includes(next)) return [];
    used.add(e.id); chain.push({id: e.id, type: e.type, role: e.role, fromPort: portAt(e, net), toPort: portOther(e, net), from: net, to: next, symmetric: e.symmetric});
    nets.push(next); net = next; from = e;
  }
  if (nets.some(n => refs.has(n))) return [];   // a series path that ends on a reference is a load to another return, not a ladder
  // everything with a power terminal on the ladder was claimed: a part that hangs off a net of the chain but belongs to no branch makes the picture ambiguous
  const claimedAll = used;
  for (const n of nets) for (const e of incident.get(n) ?? []) if (!claimedAll.has(e.id)) return [];
  if (edges.some(e => !claimedAll.has(e.id) && (nets.includes(e.na) || nets.includes(e.nb)))) return [];
  if (chain.length < 2) return [];
  // any other part with a terminal on the power nets of the ladder (a transformer, a machine, a probe on a power net) is outside what is recognized
  const ladderNets = new Set([...nets, ...[...shunts.values()].flat(2).flatMap(p => [p.top, p.bottom])]);
  // a probe is placed on a net of the chain; on the return or inside a branch there is no column for it: no recognition
  if (tapList.some(t => ladderNets.has(t.net) && !nets.includes(t.net))) return [];
  const tapsOn = tapList.filter(t => nets.includes(t.net)), known = new Set([...claimedAll, ...tapsOn.map(t => t.id)]);
  for (const c of components) if (!known.has(c.id) && Object.values(c.ports ?? {}).some(n => n != null && ladderNets.has(String(n)) && !isRef(String(n)))) return [];
  // classification of the core
  const flows = (e) => (e.symmetric ? true : e.fromPort === (roles[e.type]?.ports ?? [])[0]);   // conducts in the direction of the chain
  const core = chain.map((e, i) => ({...e, i})).filter(e => e.role !== 'meter');
  const shuntAt = (net) => (shunts.get(net) ?? []).filter(b => b[0].role !== 'source');
  const toRef = (b, pred) => { const parts = b.filter(p => p.role !== 'meter'); return parts.length === 1 && pred(parts[0]); };   // a current meter in the branch does not change its function
  const freewheel = (net) => shuntAt(net).some(b => toRef(b, p => (p.role === 'diode' && p.topPort === (roles[p.type].ports[1])) || p.role === 'switch'));   // diode conducting from the reference to the node, or an active switch
  const activeShunt = (net) => shuntAt(net).some(b => toRef(b, p => p.role === 'switch'));
  const inductorShunt = (net) => shuntAt(net).some(b => toRef(b, p => p.role === 'inductor'));
  // the top element of every shunt branch on `nodes` whose single non-meter part has the function the kind needs: the branch that CHARACTERIZED the cell, which the geometric
  // relations must credit (an auxiliary branch on the same node, such as a snubber, is allowed by the classifier but does not make the cell)
  const functionalIds = (nodes, pred) => nodes.flatMap(n => shuntAt(n).filter(br => toRef(br, pred)).map(br => br[0].id));
  const isFreewheel = p => (p.role === 'diode' && p.topPort === (roles[p.type].ports[1])) || p.role === 'switch', isActive = p => p.role === 'switch', isInductor = p => p.role === 'inductor';
  const found = [];
  for (let k = 0; k + 1 < core.length; k++) {
    const a = core[k], b = core[k + 1];
    // the node between the two core parts is the net where the part before `b` ends, taking the meters between them as part of the node's wire
    const nodeA = a.to, nodeB = b.from;
    const nodes = nets.slice(nets.indexOf(nodeA), nets.indexOf(nodeB) + 1);
    const withShunt = (pred) => nodes.some(pred);
    const dirOk = (e) => (e.role === 'diode' || e.role === 'switch') ? flows(e) : true;
    if (a.role === 'switch' && dirOk(a) && b.role === 'inductor' && withShunt(freewheel)) {
      const sync = nodes.some(n => shuntAt(n).some(br => toRef(br, p => p.role === 'switch')));
      const diode = nodes.some(n => shuntAt(n).some(br => toRef(br, p => p.role === 'diode' && p.topPort === roles[p.type].ports[1])));
      if (sync !== diode) found.push({kind: 'buck', synchronous: sync, first: a, second: b, node: nodes, functional: functionalIds(nodes, isFreewheel)});
    } else if (a.role === 'inductor' && (b.role === 'diode' || b.role === 'switch') && (b.role === 'switch' || flows(b)) && withShunt(activeShunt)) {   // a synchronous switch may have its drain on either side
      const sync = b.role === 'switch';
      if (!nodes.some(n => shuntAt(n).some(br => toRef(br, p => p.role === 'diode')))) found.push({kind: 'boost', synchronous: sync, first: a, second: b, node: nodes, functional: functionalIds(nodes, isActive)});
    } else if (a.role === 'switch' && dirOk(a) && (b.role === 'diode' || b.role === 'switch') && withShunt(inductorShunt)) {
      // the output is negative: the diode conducts from the output to the node
      const reversed = b.role === 'diode' ? !flows(b) : true;
      if (reversed) found.push({kind: 'buck-boost', synchronous: b.role === 'switch', first: a, second: b, node: nodes, functional: functionalIds(nodes, isInductor)});
    }
  }
  // the non-inverting buck-boost (four switches, or two plus two diodes): a buck half and a boost half that share THE SAME inductor, in that order, form one converter
  if (found.length === 2 && found[0].kind === 'buck' && found[1].kind === 'boost' && found[0].second.id === found[1].first.id) {
    const [h, t] = found;
    found.splice(0, 2, {kind: 'buck-boost-noninverting', synchronous: h.synchronous || t.synchronous, first: h.first, second: t.second, node: [...new Set([...h.node, ...t.node])], inductor: h.second.id,
      groups: [{first: h.first.id, second: h.second.id, nodes: h.node, functional: h.functional}, {first: t.first.id, second: t.second.id, nodes: t.node, functional: t.functional}]});
  }
  if (found.length !== 1) return [];
  const f = found[0];
  return [{kind: f.kind, synchronous: f.synchronous, source: source.id, reference: [...refs], nets, chain, shunts: Object.fromEntries(shunts), taps: tapsOn, core: {first: f.first.id, second: f.second.id, nodes: f.node, groups: f.groups ?? [{first: f.first.id, second: f.second.id, nodes: f.node, functional: f.functional}], ...(f.inductor ? {inductor: f.inductor} : {})}}];
}
