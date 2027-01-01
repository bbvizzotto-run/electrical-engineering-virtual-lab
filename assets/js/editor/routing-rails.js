// Recognition of the rails, returns and references of a circuit from the connectivity of its power terminals (stage B1 of docs/BARRAMENTOS-PLANO.md).
// Pure and shared by the editors: a netlist of `{id, type, ports}` goes in, a classification of nets comes out. Nothing reads names or geometry, nothing is drawn,
// and no editor calls this yet (the layout uses it from stage B2, in the development profile only).
//
// Two layers, kept apart on purpose:
//  1. Incidence: which nets the power terminals meet, and which of them are STRUCTURALLY connected (the `islands`: a graph of potential conduction paths through the
//     parts of `GALVANIC_PORTS`, whatever the state of a switch or a capacitor; a transformer, a bypass or a disabled part joins nothing). It gives no function: a node of degree three may be a
//     switched node, a filter node or a common branch, so the degree alone never makes a bus.
//  2. Function: evidence of what a net does: the terminals of a DC source, the output of a recognized non-isolated DC-DC converter (`findDcDcConverters`), the DC link
//     of a bridge (`findPowerBridges`). A net with no evidence, or with conflicting evidence, is `unknown`. A two-pin rail is a rail when the evidence says so.
//
// The position chosen for a net in a drawing never decides its polarity: `polarity` comes from the evidence (the output of an inverting buck-boost is `negative`
// with respect to the return, wherever it is drawn). A return may float: `reference` is only a QUALIFIER of a return (the caller declared that net as the reference),
// never an evidence by itself: a declared reference that no source, converter or bridge returns to stays `unknown`. `polarity` is the nominal orientation of the
// evidence (the positive port of a source), not a guarantee about the sign of a parametrized voltage.
//
// Scope of this first slice: DC, FastSim terminals (`GALVANIC_PORTS`). Missing: the Spice adapter (other terminal names and types), the conductors `ABC[N]` and the phase,
// neutral and midpoint roles (stage B3); the two sources in series of an NPC give conflicting evidence at the midpoint, which is reported `unknown`.
//
// Two different questions, two different predicates: `canGroup(a, b)` (may two nets be drawn as ONE conducting strip?) is true only for the same canonical net, because
// incidence never makes two nets one; `canAlign(a, b)` (may two DIFFERENT nets be drawn side by side, as rail and return, without being connected?) needs the same
// island and a function for both.
import {findDcDcConverters, findPowerBridges} from './routing-topology.js?v=1.1.183';

/** Power terminals that join their nets galvanically, by family. Gates, controls and signal ports are not listed: they do not carry power. */
export const GALVANIC_PORTS = Object.freeze({
  vdc: ['p', 'n'], resistor: ['p', 'n'], inductor: ['p', 'n'], capacitor: ['p', 'n'], ammeter: ['p', 'n'], switch: ['p', 'n'],
  diode: ['a', 'k'], thyristor: ['a', 'k'], mosfet: ['d', 's'], igbt: ['c', 'e'],
});
/** DC sources: the first port is the positive terminal. */
export const DC_SOURCES = Object.freeze({vdc: ['p', 'n']});

const orderText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * @param {Array<{id:string,type:string,ports:object}>} components  netlist of the editor (names of nets as the caller writes them; nothing is renamed here)
 * @param {{references?:string[], galvanic?:object, sources?:object}} [opts]  `references`: nets the caller declares as the reference (ground)
 * @returns {{nets:Object<string,{role:'supply'|'return'|'reference'|'unknown', polarity:'positive'|'negative'|null, evidence:string[], pins:string[], island:number, sources:string[]}>,
 *            islands:string[][], rails:string[], unknown:string[], canGroup:(a:string,b:string)=>boolean, canAlign:(a:string,b:string)=>boolean, refusals:string[]}}
 *   `nets` has no prototype (any identifier is a plain key, even `__proto__` or `toString`). `rails`: nets with a function; `unknown`: nets with no evidence or with
 *   conflicting evidence. `canGroup(a, b)`: true only for the same EXISTING net, whatever its role (an `unknown` net is still itself: this is identity, not recognition
 *   of a rail); two nets are never merged by incidence, not even the two poles of a source or two references tied by an impedance. `canAlign(a, b)`: two different nets
 *   of the same island, both with a function (never `unknown`). Both are false across islands and for nets that do not exist.
 */
export function analyzeRails(components, {references = [], galvanic = GALVANIC_PORTS, sources = DC_SOURCES} = {}) {
  const refs = new Set([...references].map(String)), refusals = [];
  const ids = new Set();
  for (const c of components) {
    if (typeof c.id !== 'string' || ids.has(c.id)) { refusals.push(`duplicate-or-missing-id:${c.id}`); return empty(refusals); }
    ids.add(c.id);
  }
  // 1. incidence and islands (union-find over the nets that one galvanic part joins)
  const pins = new Map(), parent = new Map();   // Maps: identifiers are arbitrary text, never object keys
  const find = (n) => { while (parent.get(n) !== n) { parent.set(n, parent.get(parent.get(n))); n = parent.get(n); } return n; };
  const touch = (n) => { if (!parent.has(n)) parent.set(n, n); };
  for (const c of components) {
    if (c.disabled || c.bypass) continue;
    const ports = Object.hasOwn(galvanic, c.type) ? galvanic[c.type] : null;
    if (!ports) continue;
    const here = [];
    for (const p of ports) {
      const n = c.ports?.[p];
      if (n == null) continue;
      const net = String(n); touch(net);
      if (!pins.has(net)) pins.set(net, []);
      pins.get(net).push(`${c.id}.${p}`); here.push(net);
    }
    for (let i = 1; i < here.length; i++) parent.set(find(here[i]), find(here[0]));
  }
  const names = [...pins.keys()].sort(orderText);
  const roots = [...new Set(names.map(find))].sort((a, b) => orderText(a, b));
  const islands = roots.map((r) => names.filter((n) => find(n) === r));
  const islandOf = new Map(); islands.forEach((g, i) => g.forEach((n) => islandOf.set(n, i)));

  // 2. evidence, per net
  const ev = new Map(names.map((n) => [n, []]));
  const add = (net, role, polarity, why, source = null) => { if (ev.has(net)) ev.get(net).push({role, polarity, why, source}); };
  for (const c of [...components].sort((a, b) => orderText(a.id, b.id))) {
    if (c.disabled || c.bypass || !Object.hasOwn(sources, c.type)) continue;
    const [pp, pn] = sources[c.type], p = c.ports?.[pp], n = c.ports?.[pn];
    if (p == null || n == null || String(p) === String(n)) continue;
    add(String(p), 'supply', 'positive', `dc-source:${c.id}`, c.id);
    add(String(n), 'return', null, `dc-source:${c.id}`, c.id);
  }
  for (const conv of findDcDcConverters(components, {references: [...refs]})) {
    const out = conv.nets[conv.nets.length - 1];
    add(out, 'supply', conv.kind === 'buck-boost' ? 'negative' : 'positive', `dcdc:${conv.kind}`, conv.source);
  }
  for (const br of findPowerBridges(components)) {
    add(br.top, 'supply', 'positive', `bridge-link:${br.family}`);
    add(br.bottom, 'return', null, `bridge-link:${br.family}`);
  }

  const nets = Object.create(null);
  for (const n of names) {
    const list = ev.get(n), roles = new Set(list.map((e) => (e.role === 'return' ? 'return' : e.role))), pol = new Set(list.map((e) => e.polarity).filter(Boolean));
    let role = 'unknown', polarity = null;
    if (roles.size === 1 && pol.size <= 1) {
      role = [...roles][0]; polarity = [...pol][0] ?? null;
      if (role === 'return' && refs.has(n)) role = 'reference';
    }
    // conflicting evidence (a net that is the positive terminal of one part and the return of another, or two polarities) stays unknown, with the reasons
    nets[n] = {role, polarity, evidence: [...new Set(list.map((e) => e.why))], pins: pins.get(n).slice().sort(orderText), island: islandOf.get(n)};
    nets[n].sources = [...new Set(list.map((e) => e.source).filter(Boolean))].sort(orderText);
  }
  const rails = names.filter((n) => nets[n].role !== 'unknown'), unknown = names.filter((n) => nets[n].role === 'unknown');
  const has = (n) => Object.hasOwn(nets, n);
  const canGroup = (a, b) => { a = String(a); b = String(b); return a === b && has(a); };
  const canAlign = (a, b) => { a = String(a); b = String(b); return a !== b && has(a) && has(b) && nets[a].island === nets[b].island && nets[a].role !== 'unknown' && nets[b].role !== 'unknown'; };
  return {nets, islands, rails, unknown, canGroup, canAlign, refusals};
}

function empty(refusals) { return {nets: Object.create(null), islands: [], rails: [], unknown: [], canGroup: () => false, canAlign: () => false, refusals}; }
