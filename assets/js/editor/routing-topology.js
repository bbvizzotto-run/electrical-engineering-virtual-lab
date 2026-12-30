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
