import { BUS, BR, TIES, VBASE, SBASE, branchId, scenarioId } from './ieee33-data.mjs';
export const titles = {en: 'IEEE 33-bus feeder: N-1 contingencies (SEP region)', 'pt-BR': 'IEEE 33 barras: contingências N-1 (Região SEP)', es: 'IEEE 33 barras: contingencias N-1 (Región SEP)'};
const descriptions = {en: 'Baran–Wu radial feeder, 12.66 kV, 32 normally closed branches and five normally open ties. Select base or one of 32 independent line outages, then solve the power flow. Islands without a reference are de-energized, not a numerical failure.', 'pt-BR': 'Alimentador radial de Baran–Wu, 12,66 kV, 32 linhas normalmente fechadas e cinco interligações normalmente abertas. Selecione o caso base ou uma das 32 aberturas independentes e execute o fluxo de potência. Ilhas sem referência ficam desenergizadas, não representam uma falha numérica.', es: 'Alimentador radial de Baran–Wu, 12,66 kV, 32 líneas normalmente cerradas y cinco enlaces normalmente abiertos. Seleccione el caso base o una de las 32 aperturas independientes y ejecute el flujo de potencia. Las islas sin referencia quedan desenergizadas, no son un fallo numérico.'};
const quote = (s) => "'" + String(s).replaceAll("'", "''") + "'";
const list = (a) => '[' + a.map(quote).join(', ') + ']';
const localized = (a) => `text(en=${quote(a.en)}, pt_BR=${quote(a['pt-BR'])}, es=${quote(a.es)})`;
// The base and every N-1 scenario explicitly keep all five ties open.
export const scenarios = () => [{name:'base', label:'Base', disabled:TIES.map(branchId)}, ...BR.map((b)=>({name:scenarioId(b),label:`N-1: ${b[0]}–${b[1]}`,disabled:[...TIES.map(branchId),branchId(b)]}))];
import {portsOf} from '../../assets/js/editor/document.js';
import {createFastSimRegistry} from '../../assets/js/fastsim/submodel.js';
import {boxOf} from '../../assets/js/editor/auto-layout.js';
import {getSpec} from '../../assets/js/editor/domains/fastsim.js';

// ---- drawing -------------------------------------------------------------------------------------------------------------------------------------
// One-line diagram that follows docs/SEP-DESENHO-UNIFILAR.md without a single crossing: the trunk (buses 1-18) runs left to right at T; the feeder from bus 2 goes
// up (row R2), the ones from buses 3 and 6 go down (rows R3 and R6, R3 deeper); each bus is a vertical bar with its load hanging on the side of the row away from
// the lateral; the five normally open ties run in channels where nothing else is: 21-8 and 22-12 above the trunk (22-12 higher), 9-15 below the trunk, 18-33 along row R6
// and 25-29 from the end of R3 up to R6. All wires are straight or have explicit vias (no router at open time).
const reg = createFastSimRegistry();
const T = 1300, ROW = {2: T - 900, 3: T + 900, 6: T + 500}, STEP = 400, X0 = 600;
const params = (type, given) => ({...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...given});
const mk = (id, type, given = {}, rotation = 0, mirror = false) => ({id, type, domainId: reg.getType(type).domainId, position: {x: 0, y: 0}, rotation, mirror, params: params(type, given)});
const rel = (c, pin) => portsOf(reg, c).find((q) => q.id === pin).position;
/** Moves `c` so that its pin lands on `to`. */
const at = (c, pin, to) => { c.position = {x: 0, y: 0}; const q = rel(c, pin); c.position = {x: to.x - q.x, y: to.y - q.y}; return c; };
const pinAt = (c, pin) => rel(c, pin);   // portsOf already includes the position
/** The rotation (and mirror) of a two-pin symbol that puts pin `a` on the wanted side of pin `b`: dir 'right' (b to the right of a), 'down', 'up' or 'left'. */
function orient(c, a, b, dir) {
  for (const mirror of [false, true]) for (const rotation of [0, 90, 180, 270]) {
    c.rotation = rotation; c.mirror = mirror; c.position = {x: 0, y: 0};
    const pa = rel(c, a), pb = rel(c, b), dx = pb.x - pa.x, dy = pb.y - pa.y;
    if ((dir === 'right' && dy === 0 && dx > 0) || (dir === 'left' && dy === 0 && dx < 0) || (dir === 'down' && dx === 0 && dy > 0) || (dir === 'up' && dx === 0 && dy < 0)) return c;
  }
  throw new Error(`no orientation for ${c.id}`);
}

export function exampleText() {
  const net = [], layout = [], wires = [], members = [], placed = [];
  const bus = new Map();   // b -> {x: tap x, y0: top of the bar}
  const place = (b, x, y0) => bus.set(b, {x, y0});
  for (let b = 1; b <= 18; b++) place(b, X0 + (b - 1) * STEP, T);
  const lateral = (root, first, last, row, up) => { for (let b = first; b <= last; b++) place(b, bus.get(root).x + STEP * (b - first + 1), row); };
  lateral(2, 19, 22, ROW[2]); lateral(3, 23, 25, ROW[3]); lateral(6, 26, 33, ROW[6]);
  const tap = (b, k) => ({x: bus.get(b).x, y: bus.get(b).y0 + 10 * k});
  const add = (c, call) => { net.push(`    ${c.id} = ${call}`); layout.push(c); placed.push(c); members.push(c.id); return c; };
  const W = [];   // [pinA, pinB, via]
  const wire = (a, b, via = []) => W.push([a, b, via]);
  const tapName = (b, k, side) => `BB${b}.U${k}${side}`;
  const inRow = (b) => (b <= 18 ? 'trunk' : b <= 22 ? 'up' : 'down');

  // equivalent grid and its ground, left of bus 1
  const eq = add(mk('EQ1', 'equivalent_grid', {view: 'uni', Vn: VBASE, Scc: 600e6, xr: 10}), `equivalent_grid(S=n1, Sn=gnd, grounding=pin, view=uni, Vn=${VBASE}, Scc=600e6, xr=10, flowBus=slack, Vset=1)`);
  at(eq, 'S', {x: tap(1, 6).x - 200, y: tap(1, 6).y});
  const gn = add(mk('GN1', 'ground'), 'ground(p=gnd)');
  at(gn, 'p', {x: pinAt(eq, 'Sn').x, y: pinAt(eq, 'Sn').y + 40});
  wire('EQ1.S', tapName(1, 6, 't')); wire('EQ1.Sn', 'GN1.p');

  // loads: below the row (trunk, rows R3 and R6) or above it (row R2), on the left of the bar
  for (const [b, p, q] of BUS) {
    if (b === 1) continue;
    const up = inRow(b) === 'up', c = mk(`LD${b}`, 'cpl_ac3', {view: 'uni', P: p * 1000, Q: q * 1000, Imax: 1000, Vn: VBASE, angle: 'int'}, up ? 90 : 270);
    add(c, `cpl_ac3(S=n${b}, view=uni, P=${p * 1000}, Q=${q * 1000}, Imax=1000, Vn=${VBASE}, angle=int)`);
    const t = up ? tap(b, 1) : tap(b, 11), sx = t.x - 30, sy = up ? t.y - 110 : t.y + 90;
    at(c, 'S', {x: sx, y: sy});
    wire(`LD${b}.S`, tapName(b, up ? 1 : 11, 't'), [{x: sx, y: t.y}]);
  }

  // branches
  const lateralOf = new Map([[19, 2], [23, 3], [26, 6]]);
  const lineCall = ([f, t, r, x], tie) => `line(P=n${f}, Q=n${t}, lineModel=impedance, view=uni, R1t=${r}, X1t=${x}, fX=60${tie ? ', disabled=true' : ''})`;
  const mkLine = (br, tie) => add(mk(branchId(br), 'line', {lineModel: 'impedance', view: 'uni', R1t: br[2], X1t: br[3], fX: 60, ...(tie ? {disabled: true} : {})}), lineCall(br, tie));
  for (const br of BR) {
    const [f, t] = br, id = branchId(br), c = mkLine(br, false);
    if (lateralOf.get(t) === f) {   // the feeder leaves the trunk: down (or up for bus 2) at x + 200, through a vertical line
      const up = t === 19, k = up ? 1 : 11, a = tap(f, k), x = a.x + 200, side = 'b';
      orient(c, 'P', 'Q', up ? 'up' : 'down');
      at(c, 'P', {x, y: up ? a.y - 100 : a.y + 100});
      const row = bus.get(t), q = tap(t, 6);
      wire(`${id}.P`, tapName(f, k, side), [{x, y: a.y}]);
      wire(`${id}.Q`, tapName(t, 6, 't'), [{x, y: q.y}]);
    } else {   // along the row, between two buses at the same height
      const a = tap(f, 6);
      orient(c, 'P', 'Q', 'right'); at(c, 'P', {x: a.x + 180, y: a.y});
      wire(`${id}.P`, tapName(f, 6, 'b')); wire(`${id}.Q`, tapName(t, 6, 't'));
    }
  }

  // normally open ties, one channel each (see the header of this section)
  const tie = (br, route) => {
    const [f, t] = br, id = branchId(br), c = mkLine(br, true), fromP = route.p, fromQ = route.q;
    orient(c, 'P', 'Q', route.dir); at(c, 'P', route.at);
    // vias are given from the bus tap to the line; the wire runs from the line pin to the tap, so they go reversed
    wire(`${id}.P`, fromP.pin, [...fromP.via].reverse()); wire(`${id}.Q`, fromQ.pin, [...fromQ.via].reverse());
  };
  const lowT = T + 380, y21 = ROW[2] + 300, y22 = ROW[2] + 200, r6 = ROW[6] + 60, r3 = ROW[3] + 60;
  const X = (b) => bus.get(b).x;
  // 21-8 (P=21 on the left): down from bus 21, right along y21, down to the top of bus 8
  tie(TIES[0], {dir: 'right', at: {x: 2800, y: y21}, p: {pin: tapName(21, 11, 'b'), via: [{x: X(21) + 100, y: tap(21, 11).y}, {x: X(21) + 100, y: y21}]}, q: {pin: tapName(8, 1, 'b'), via: [{x: X(8) + 100, y: tap(8, 1).y}, {x: X(8) + 100, y: y21}]}});
  // 9-15: below the trunk, between the loads and row R6 (P=9 on the left)
  tie(TIES[1], {dir: 'right', at: {x: 4800, y: lowT}, p: {pin: tapName(9, 11, 'b'), via: [{x: X(9) + 100, y: tap(9, 11).y}, {x: X(9) + 100, y: lowT}]}, q: {pin: tapName(15, 11, 'b'), via: [{x: X(15) + 100, y: tap(15, 11).y}, {x: X(15) + 100, y: lowT}]}});
  // 12-22 (P=12 on the right): down from bus 22, right along y22 above the 21-8 channel, down to the top of bus 12
  tie(TIES[2], {dir: 'left', at: {x: 3800, y: y22}, p: {pin: tapName(12, 1, 'b'), via: [{x: X(12) + 100, y: tap(12, 1).y}, {x: X(12) + 100, y: y22}]}, q: {pin: tapName(22, 11, 'b'), via: [{x: X(22) + 100, y: tap(22, 11).y}, {x: X(22) + 100, y: y22}]}});
  // 18-33 (P=18 on the right): from bus 18 down to row R6 and left along it to the free tap of bus 33
  tie(TIES[3], {dir: 'left', at: {x: X(33) + 800, y: r6}, p: {pin: tapName(18, 11, 'b'), via: [{x: X(18) + 100, y: tap(18, 11).y}, {x: X(18) + 100, y: r6}]}, q: {pin: tapName(33, 6, 'b'), via: []}});
  // 25-29 (P=25 on the left): along row R3 to the right of bus 29, then up to its lower tap
  tie(TIES[4], {dir: 'right', at: {x: X(25) + 700, y: r3}, p: {pin: tapName(25, 6, 'b'), via: []}, q: {pin: tapName(29, 11, 'b'), via: [{x: X(29) + 100, y: tap(29, 11).y}, {x: X(29) + 100, y: r3}]}});

  // bounding box of the region
  const boxes = placed.map((c) => { const sp = getSpec(c.type, c.params), b = boxOf(c, {W: sp.W, H: sp.H}); return b; });
  const bars = [...bus].map(([, v]) => ({x0: v.x - 20, x1: v.x, y0: v.y0, y1: v.y0 + 120}));
  const vias = W.flatMap(([, , v]) => v);
  const xs = [...boxes.flatMap((b) => [b.x0, b.x1]), ...bars.flatMap((b) => [b.x0, b.x1]), ...vias.map((v) => v.x)], ys = [...boxes.flatMap((b) => [b.y0, b.y1]), ...bars.flatMap((b) => [b.y0, b.y1]), ...vias.map((v) => v.y)];
  const x0 = Math.floor((Math.min(...xs) - 120) / 10) * 10, y0 = Math.floor((Math.min(...ys) - 120) / 10) * 10, x1 = Math.ceil((Math.max(...xs) + 120) / 10) * 10, y1 = Math.ceil((Math.max(...ys) + 120) / 10) * 10;
  for (const [b] of bus) members.push(`BB${b}`);
  const layoutLines = placed.map((c) => `    ${c.id} = place(x=${c.position.x}, y=${c.position.y}${c.rotation ? `, rot=${c.rotation}` : ''}${c.mirror ? ', mirror=true' : ''})`);
  const barLines = [...bus].map(([b, v]) => `    BB${b} = busbar(x=${v.x + 20}, y=${v.y0}, rot=90)`);
  const wireLines = W.map(([a, b, via], i) => `    W${i + 1} = wire(${a}, ${b}${via.length ? `, via=[${via.map((p) => `${p.x} ${p.y}`).join('; ')}]` : ''})`);
  return ['evlm 1','% Generated by scripts/build-ieee33-example.mjs; data and assumptions in docs/SEP-IEEE33.md.','model ieee33_contingencias',
    '  title = '+localized(titles),'  description = '+localized(descriptions),
    "  references = works('Baran, M. E.; Wu, F. F. Network reconfiguration in distribution systems for loss reduction and load balancing. DOI: 10.1109/61.25627. Data: MATPOWER case33bw (BSD-3-Clause).')",
    '  scenarios',...scenarios().map(s=>`    ${s.name} = scenario(label=${quote(s.label)}, disabled=${list(s.disabled)})`),'  end',
    '  netlist',...net,'  end','  layout',...layoutLines,'  end','  wires',...barLines,...wireLines,'  end','  drawings',
    `    SEP1 = sep_region(label='IEEE 33', width=${x1 - x0}, height=${y1 - y0}, representation=positive, analysis='power-flow', S_base=${SBASE}, V_base=${VBASE}, anchor='EQ1.S', show_flow=true, members=${list(members)}, x=${x0}, y=${y0})`,
    '  end','end',''].join('\n');
}
