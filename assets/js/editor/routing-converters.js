/**
 * Geometry of the ladder that routing-topology.js (`findDcDcConverters`) recognizes in a non-isolated DC-DC converter. Pure functions: the symbols are asked
 * about their own geometry through callbacks, so that FastSim and Spice share it and no coordinate of any example is known here.
 *
 * Conventions (power electronics drawings): source at the left, output and loads at the right, power flow from left to right on a horizontal line that holds
 * the series parts (switch, inductor, series diode, current meters) in the order of the circuit; shunt branches (freewheel diode or switch, capacitors, loads,
 * the switch of a boost) hang vertically from the nets of that line down to a common return rail below them; a shunt voltmeter hangs from its net; control and
 * instruments of the display go below the power section (the caller places them).
 * @module editor/routing-converters
 */
const snap = (v, g) => Math.round(v / g) * g;
const ROLE_ORDER = {source: 0, switch: 1, diode: 1, inductor: 2, capacitor: 3, resistor: 4};
const orderOf = (branch) => ROLE_ORDER[branch[0].role] ?? 5;

/**
 * Slots for the parts of a recognized converter.
 * `shapes.h(id, leftPort, rightPort)` -> {rotation, mirror, left:{x,y}, right:{x,y}, box:{x0,y0,x1,y1}} (offsets from the origin of the part, left.y === right.y, left.x < right.x) or null;
 * `shapes.v(id, topPort, bottomPort, outward)` (`outward`: the last column of the ladder, whose signal pins face the free side to the right) -> {rotation, mirror, top, bottom, box} (top.x === bottom.x, top.y < bottom.y) or null;
 * Optional `downControl` (series) and `leftControl` (shunt) describe connected control inputs facing the intermediate label corridor.
 * `shapes.tap(id, port)` -> {rotation, mirror, pin, box} (the pin leaves upwards) or null.
 * @returns {{slots:Map<string,{x:number,y:number,rotation:number,mirror:boolean}>, columns:object[], railY:number, returnY:number}|null}  null when a symbol cannot be oriented: no partial placement
 */
export function planConverterLadder(conv, shapes, {grid = 10, x = 60, y = 100, stub = 40, gap = 40, interior = 40} = {}) {
  if (![grid, x, y, stub, gap, interior].every(Number.isSafeInteger) || grid <= 0) return null;
  const slots = new Map(), columns = [];
  const set = (id, s, ox, oy) => slots.set(id, {x: ox, y: oy, rotation: s.rotation, mirror: !!s.mirror});
  let cursor = x, bottomMost = y;
  const sortBranches = (list) => list.map((b, i) => ({b, i})).sort((p, q) => orderOf(p.b) - orderOf(q.b) || p.i - q.i).map(p => p.b);
  const netColumns = (net, preceding = null) => {
    const branches = sortBranches(conv.shunts[net] ?? []);
    const items = [...branches.map(b => ({kind: 'branch', b})), ...conv.taps.filter(t => t.net === net).map(t => ({kind: 'tap', t}))];
    for (const it of items) {
      if (it.kind === 'tap') {
        const s = shapes.tap(it.t.id, it.t.port);
        if (!s) return false;
        const half = snap((s.box.x1 - s.box.x0) / 2, grid), cx = cursor + gap + half;
        set(it.t.id, s, cx - s.pin.x, y + stub - s.pin.y);
        columns.push({net, tap: it.t.id, x: cx});
        cursor = cx + half;
        bottomMost = Math.max(bottomMost, y + stub - s.pin.y + s.box.y1);
        continue;
      }
      const outward = net === conv.nets.at(-1) && it === items.filter(q => q.kind === 'branch').at(-1);   // nothing to its right but the taps: its signal pins face that side
      const shapesOf = it.b.map(p => shapes.v(p.id, p.topPort, p.bottomPort, outward));
      if (shapesOf.some(s => !s)) return false;
      const half = snap(Math.max(...shapesOf.map(s => Math.max(s.top.x - s.box.x0, s.box.x1 - s.top.x))), grid);
      // A downward gate lead of the preceding series part and a leftward gate
      // lead of this branch compete for the same space. Give that column three
      // extra grid steps so the two labels can leave without a U-turn.
      const controlRoom = preceding?.downControl && shapesOf.some(s => s.leftControl) ? 3 * grid : 0;
      const cx = cursor + gap + half + controlRoom;
      let py = y + stub;
      shapesOf.forEach((s, j) => {
        set(it.b[j].id, s, cx - s.top.x, py - s.top.y);
        py += s.bottom.y - s.top.y;
        if (j < shapesOf.length - 1) py += interior;
      });
      columns.push({net, branch: it.b.map(p => p.id), x: cx, bottomY: py});
      bottomMost = Math.max(bottomMost, py);
      cursor = cx + half;
    }
    return true;
  };
  if (!netColumns(conv.nets[0])) return null;
  for (let i = 0; i < conv.chain.length; i++) {
    const e = conv.chain[i], s = shapes.h(e.id, e.fromPort, e.toPort);
    if (!s) return null;
    cursor += gap + Math.max(0, snap(s.left.x - s.box.x0, grid));
    set(e.id, s, cursor - s.left.x, y - s.left.y);
    cursor += s.right.x - s.left.x;
    cursor = Math.max(cursor, cursor - s.right.x + s.box.x1);
    if (!netColumns(conv.nets[i + 1], s)) return null;
  }
  return {slots, columns, railY: y, returnY: snap(bottomMost + 40, grid)};
}

const same = (a, b) => a.x === b.x && a.y === b.y;
const addLine = (map, key, ...pts) => {
  const q = pts.filter((p, i) => !i || !same(p, pts[i - 1]));
  if (q.length > 1) map.set(key, [...(map.get(key) ?? []), q]);
};

/**
 * Template wires of the ladder from the final positions of the pins (`pinAt(id, port)` -> {x,y}): one trunk per net of the chain with a tap for every part, the wires
 * inside a branch with several parts, and the return rail with the point where the ground symbol hangs. The caller routes them as seeds; whatever does not fit is routed
 * by the shared router. The nets are those of the converter (names as the netlist has them); the return net is the one every branch ends on.
 * @returns {{nets:Map<string,object[][]>, ret:{net:string, lines:object[][], ground:{x:number,y:number}, pins:{id:string,port:string}[]}}|null}
 */
export function ladderWires(conv, pinAt, {stub = 30} = {}) {
  const nets = new Map(), retPins = [], retPts = [];
  const railOf = (i) => {
    const before = conv.chain[i - 1], after = conv.chain[i];
    return before ? pinAt(before.id, before.toPort).y : pinAt(after.id, after.fromPort).y;
  };
  conv.nets.forEach((net, i) => {
    const y = railOf(i), pins = [];
    if (conv.chain[i - 1]) pins.push(pinAt(conv.chain[i - 1].id, conv.chain[i - 1].toPort));
    if (conv.chain[i]) pins.push(pinAt(conv.chain[i].id, conv.chain[i].fromPort));
    const hang = [];
    for (const b of conv.shunts[net] ?? []) hang.push(pinAt(b[0].id, b[0].topPort));
    for (const t of conv.taps.filter(k => k.net === net)) hang.push(pinAt(t.id, t.port));
    const xs = [...pins, ...hang].map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
    addLine(nets, net, {x: x0, y}, {x: x1, y});
    for (const p of hang) addLine(nets, net, {x: p.x, y}, p);
  });
  for (const net of conv.nets) for (const b of conv.shunts[net] ?? []) {
    for (let j = 0; j + 1 < b.length; j++) {
      const a = pinAt(b[j].id, b[j].bottomPort), c = pinAt(b[j + 1].id, b[j + 1].topPort);
      addLine(nets, b[j].bottom, a, ...(a.x === c.x || a.y === c.y ? [] : [{x: a.x, y: c.y}]), c);
    }
    const end = b.at(-1);
    retPins.push({id: end.id, port: end.bottomPort}); retPts.push(pinAt(end.id, end.bottomPort));
  }
  if (!retPts.length) return null;
  const ret = conv.reference[0] ?? null, railY = snap(Math.max(...retPts.map(p => p.y)) + 40, 10);
  const xs = retPts.map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs), lines = [];
  lines.push([{x: x0, y: railY}, {x: x1, y: railY}].filter((p, i, a) => i === 0 || !same(p, a[0])));
  for (const p of retPts) lines.push([{x: p.x, y: railY}, p]);
  return {nets, ret: {net: ret, lines: lines.filter(l => l.length > 1), ground: {x: x0, y: railY + stub}, railY, pins: retPins}};
}

/**
 * Independent geometric check of the conventions above on a finished drawing: `pinAt(id, port)` and `boxOf(id)` give the real positions. Returns the relations
 * that hold and the ones that do not; the selection of the candidate and the tests use it, not the planner's own numbers.
 */
export function converterRelations(conv, pinAt, boxOf, others = []) {
  const results = [], rel = (name, ok) => results.push({name, ok: !!ok});
  const rail = conv.chain.length ? pinAt(conv.chain[0].id, conv.chain[0].fromPort).y : 0;
  rel('series-horizontal', conv.chain.every(e => { const a = pinAt(e.id, e.fromPort), b = pinAt(e.id, e.toPort); return a.y === b.y && a.x < b.x && a.y === rail; }));
  const netX = conv.nets.map((n, i) => (conv.chain[i - 1] ? pinAt(conv.chain[i - 1].id, conv.chain[i - 1].toPort).x : pinAt(conv.chain[0].id, conv.chain[0].fromPort).x));
  rel('flow-left-to-right', netX.every((x, i) => !i || x > netX[i - 1]));
  const branches = conv.nets.flatMap(n => (conv.shunts[n] ?? []).map(b => ({net: n, b})));
  rel('shunts-vertical-below', branches.every(({b}) => b.every((p, j) => { const t = pinAt(p.id, p.topPort), u = pinAt(p.id, p.bottomPort); return t.x === u.x && t.y < u.y && t.y > rail && (!j || pinAt(b[j - 1].id, b[j - 1].bottomPort).y < t.y); })));
  const src = branches.find(x => x.b[0].role === 'source');
  const sx = src ? pinAt(src.b[0].id, src.b[0].topPort).x : Infinity;
  rel('source-left', src && conv.chain.every(e => pinAt(e.id, e.fromPort).x > sx) && branches.every(({b}) => pinAt(b[0].id, b[0].topPort).x >= sx));
  const lastChainX = pinAt(conv.chain.at(-1).id, conv.chain.at(-1).toPort).x;
  const outCols = (conv.shunts[conv.nets.at(-1)] ?? []).map(b => pinAt(b[0].id, b[0].topPort).x);
  rel('output-right', conv.chain.every(e => pinAt(e.id, e.toPort).x <= lastChainX) && outCols.every(x => x >= lastChainX) && branches.every(({net, b}) => net === conv.nets.at(-1) || pinAt(b[0].id, b[0].topPort).x < lastChainX));
  const bottoms = branches.map(({b}) => pinAt(b.at(-1).id, b.at(-1).bottomPort).y);
  const returnY = Math.max(...bottoms);
  rel('return-below', bottoms.length > 0 && bottoms.every(y => y > rail));
  // each GROUP of the core (one for buck, boost and inverting buck-boost; two for the non-inverting one: the freewheel cell between the input switch and L, and the active
  // cell between L and the output element) needs its OWN shunt branch whose column is between ITS two parts: one cell cannot stand for the other
  const groups = conv.core.groups ?? [{first: conv.core.first, second: conv.core.second, nodes: conv.core.nodes}];   // groups come with `functional` from findDcDcConverters
  const groupOk = (g) => {
    const first = conv.chain.find(e => e.id === g.first), second = conv.chain.find(e => e.id === g.second);
    if (!first || !second) return false;
    const xs = [first, second].flatMap(e => [pinAt(e.id, e.fromPort).x, pinAt(e.id, e.toPort).x]), xa = Math.min(...xs), xb = Math.max(...xs);
    // only the branches that gave the cell its function count (the ones the classification found); an auxiliary branch on the node, well placed, does not credit it
    const functional = new Set(g.functional ?? []);
    const shunts = g.nodes.flatMap(n => conv.shunts[n] ?? []).filter(b => b[0].role !== 'source' && (!g.functional || functional.has(b[0].id)));
    return shunts.length > 0 && shunts.some(b => { const x = pinAt(b[0].id, b[0].topPort).x; return x > xa && x < xb; });
  };
  rel('switched-node-between-core', groups.every(groupOk));
  const lowest = Math.max(returnY, ...conv.chain.map(e => boxOf(e.id).y1), ...branches.flatMap(({b}) => b.map(p => boxOf(p.id).y1)));
  rel('control-below', others.every(id => { const b = boxOf(id); return (b.y0 + b.y1) / 2 > rail && b.y0 >= lowest - 1; }));
  const ok = results.filter(r => r.ok).length;
  return {score: ok, total: results.length, failed: results.filter(r => !r.ok).map(r => r.name), results};
}

/**
 * The relations that only the real wires can tell, on a finished drawing: `nets` (computeNets), `pathOf(wireId)` (the polyline), `isGround(componentId)`.
 * A common return net with a rail that is drawn as continuous wire below everything, ONE reference symbol on it, trunks that are continuous wires along the chain,
 * and no net label on any power net of the converter. Positions alone do not show any of this.
 */
export function converterWireRelations(conv, {pinAt, nets, pathOf, isGround, boxOf = null}) {
  const results = [], rel = (name, ok) => results.push({name, ok: !!ok});
  const netOfPin = new Map();
  for (const n of nets) for (const p of n.ports) netOfPin.set(`${p.componentId}.${p.portId}`, n);
  const netAt = (id, port) => netOfPin.get(`${id}.${port}`) ?? null;
  const horizontals = (net) => (net?.wires ?? []).flatMap(w => {
    const pts = pathOf(w) ?? [];
    return pts.slice(1).map((q, i) => [pts[i], q]).filter(([a, b]) => a.y === b.y && a.x !== b.x).map(([a, b]) => ({y: a.y, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x)}));
  });
  const covers = (segs, y, x0, x1) => {
    let reach = x0;
    for (const sg of segs.filter(q => q.y === y).sort((a, b) => a.x0 - b.x0)) { if (sg.x0 > reach) break; reach = Math.max(reach, sg.x1); }
    return reach >= x1;
  };
  const branches = conv.nets.flatMap(n => (conv.shunts[n] ?? []).map(b => ({net: n, b})));
  const rail = conv.chain.length ? pinAt(conv.chain[0].id, conv.chain[0].fromPort).y : 0;
  const bottomsAt = branches.map(({b}) => ({id: b.at(-1).id, port: b.at(-1).bottomPort}));
  const refNets = new Set(bottomsAt.map(q => netAt(q.id, q.port)));
  const ref = refNets.size === 1 ? [...refNets][0] : null;
  rel('return-single-net', !!ref);
  const xs = bottomsAt.map(q => pinAt(q.id, q.port).x), segs = horizontals(ref);
  // the rail runs below the series line AND below the lowest terminal of every branch (and of the body of any ladder part, when the caller gives the boxes)
  const lowestPin = Math.max(rail, ...bottomsAt.map(q => pinAt(q.id, q.port).y), ...(boxOf ? conv.chain.map(e => boxOf(e.id).y1).concat(branches.flatMap(({b}) => b.map(p => boxOf(p.id).y1))) : []));
  const railYs = ref ? [...new Set(segs.map(q => q.y))].filter(y => y >= lowestPin && covers(segs, y, Math.min(...xs), Math.max(...xs))).sort((a, b) => a - b) : [];
  rel('return-rail-continuous', railYs.length > 0);
  const railY = railYs[0] ?? null;
  rel('single-reference-symbol', !!ref && ref.ports.filter(p => isGround(p.componentId)).length === 1);
  const pinsOf = (net) => [
    ...conv.chain.flatMap(e => [[e.id, e.fromPort], [e.id, e.toPort]]),
    ...branches.flatMap(({b}) => b.flatMap(p => [[p.id, p.topPort], [p.id, p.bottomPort]])),
    ...conv.taps.map(t => [t.id, t.port])].filter(([id, port]) => netAt(id, port) === net);
  const trunkOf = (name) => { const e = conv.chain.find(q => q.from === name || q.to === name); return e ? netAt(e.id, e.from === name ? e.fromPort : e.toPort) : null; };
  rel('trunks-continuous', conv.nets.every(name => {
    const net = trunkOf(name);
    if (!net) return false;
    const px = pinsOf(net).map(([id, port]) => pinAt(id, port).x);
    return covers(horizontals(net), rail, Math.min(...px), Math.max(...px));
  }));
  // a probe is on the trunk of its net, not on a net of its own
  rel('taps-on-trunk', conv.taps.every(t => { const n = netAt(t.id, t.port); return !!n && n === trunkOf(t.net); }));
  // no net label on ANY net that touches a power pin: the trunks, the return, the nets inside a branch and the nets of the probes
  const allPins = [...conv.chain.flatMap(e => [[e.id, e.fromPort], [e.id, e.toPort]]), ...branches.flatMap(({b}) => b.flatMap(p => [[p.id, p.topPort], [p.id, p.bottomPort]])), ...conv.taps.map(t => [t.id, t.port])];
  const touched = new Set(allPins.map(([id, port]) => netAt(id, port)));
  rel('no-power-labels', !touched.has(null) && [...touched].every(n => !(n.labels ?? []).length));
  const ok = results.filter(r => r.ok).length;
  return {score: ok, total: results.length, failed: results.filter(r => !r.ok).map(r => r.name), results, railY};
}
