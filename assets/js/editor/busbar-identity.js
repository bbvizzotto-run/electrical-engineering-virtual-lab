// Identity of the busbars of a drawing (stage B4 of docs/BARRAMENTOS-PLANO.md): what must survive any repositioning of a bar.
// A busbar is only a drawing (its hidden pins `U<n>t|b` are the attachment points), so its identity is its CONNECTIVITY: the conductor set, what each hidden pin is
// wired to (directly or through junctions), which bars share a net, and the terminals that share a net with it. Position, rotation, length, the route of the wires and
// the ids of junctions are not part of it.
//
// What this signature does NOT guarantee (the adapter of stage B4.2 checks these explicitly, per conductor, on the real document): the electrical partition expanded
// by conductor (`ABC[N]`, `PN`, `PR`, `PMN`), the members of the SEP regions, the value and anchor of `bases` (they follow the pins of the components, not the bar),
// the parameters of the components and the angular reference. Same voltage base does not mean same net or zone: two bars with equal Vb stay two identities.
// Pure; no DOM.
import {computeNets} from './document.js?v=1.1.183';

const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const endKey = (e) => (e?.componentId !== undefined ? `p:${e.componentId}.${e.portId}` : e?.junctionId !== undefined ? `j:${e.junctionId}` : null);

/**
 * @returns {Array<{id:string, conductors:string, attached:string[], net:string[], joined:string[]}>} one entry per busbar, by id.
 *   `attached`: one entry per hidden pin wired on, `pin>T1+T2...` where the Ts are the terminals reached by following the wires and junctions from that pin
 *   (`Comp.pin`, or `Bar.pin` for another bar) without crossing a component; a pin wired to nothing gives `pin>`. The junctions are traversed, never named.
 *   `net`: every terminal `Comp.pin` that shares a net with the bar (bars excluded). `joined`: the other bars on the same net (a bar with no external
 *   terminal is still told apart from the bars it is, or is not, merged with). No temporary id of a net is used.
 */
export function busbarSignature(state, registry) {
  const bars = new Map(state.components.filter((c) => c.type === 'busbar').map((c) => [c.id, c]));
  if (!bars.size) return [];
  const out = new Map([...bars.keys()].sort(text).map((id) => [id, {id, conductors: String(bars.get(id).params?.conductors ?? 'ABC'), attached: [], net: new Set(), joined: new Set()}]));
  for (const net of computeNets(state, registry)) {
    const here = [...new Set(net.ports.filter((p) => bars.has(p.componentId)).map((p) => p.componentId))], others = net.ports.filter((p) => !bars.has(p.componentId));
    for (const b of here) {
      const e = out.get(b);
      for (const o of others) e.net.add(`${o.componentId}.${o.portId}`);
      for (const x of here) if (x !== b) e.joined.add(x);
    }
  }
  // the wire graph without crossing a component: junctions and wires are the nodes, ports are the leaves
  const adj = new Map(), link = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
  for (const w of state.wires) {
    const a = endKey(w.from), b = endKey(w.to), wk = `w:${w.id}`;
    for (const k of [a, b]) if (k) { link(wk, k); link(k, wk); }
  }
  const barPins = state.components.filter((c) => bars.has(c.id)).flatMap((c) => [...(adj.keys())].filter((k) => k.startsWith(`p:${c.id}.`)).map((k) => ({bar: c.id, key: k, pin: k.slice(k.indexOf('.') + 1)})));
  for (const {bar, key, pin} of barPins) {
    const seen = new Set([key]), reached = new Set(), stack = [...adj.get(key)];
    while (stack.length) {
      const k = stack.pop();
      if (seen.has(k)) continue;
      seen.add(k);
      if (k.startsWith('p:')) { reached.add(k.slice(2)); continue; }   // a terminal: a leaf
      for (const n of adj.get(k) ?? []) stack.push(n);
    }
    out.get(bar).attached.push(`${pin}>${[...reached].sort(text).join('+')}`);
  }
  return [...out.values()].map((e) => ({...e, attached: e.attached.sort(text), net: [...e.net].sort(text), joined: [...e.joined].sort(text)}));
}

/**
 * Differences between two signatures of the same circuit, empty when the identity is preserved: bars that appeared or vanished, a changed conductor set, bars that
 * were merged or separated, terminals that moved to another bar, and a terminal attached to another hidden pin. With `allowPinMove` (the move along the bar that a
 * repositioning may do) the hidden pin is ignored, and so is the hidden pin of another known bar at the far end, but not what the pin reaches: the multiset of
 * (terminals reached) per bar must be the same; the terminals of any other part are compared as they are.
 */
export function busbarIdentityDiff(before, after, {allowPinMove = false} = {}) {
  const diffs = [], a = new Map(before.map((e) => [e.id, e])), b = new Map(after.map((e) => [e.id, e]));
  for (const id of a.keys()) if (!b.has(id)) diffs.push(`${id}: missing`);
  for (const id of b.keys()) if (!a.has(id)) diffs.push(`${id}: new bar`);
  // relaxed mode: the local hidden pin is dropped, and so is the hidden pin of ANOTHER KNOWN BAR at the far end (`BB2.U4b` -> `BB2`; the multiplicity stays). A terminal of
  // any other part is never normalized: it is what the pin reaches.
  const known = new Set([...a.keys(), ...b.keys()]);
  const norm = (token) => { const i = token.indexOf('.'); return i > 0 && known.has(token.slice(0, i)) ? token.slice(0, i) : token; };
  const strip = (list) => list.map((x) => x.slice(x.indexOf('>') + 1).split('+').filter((t) => t !== '').map(norm).sort(text).join('+')).sort(text);
  for (const [id, x] of a) {
    const y = b.get(id);
    if (!y) continue;
    if (x.conductors !== y.conductors) diffs.push(`${id}: conductors ${x.conductors} -> ${y.conductors}`);
    if (JSON.stringify(x.joined) !== JSON.stringify(y.joined)) diffs.push(`${id}: bars on the same net changed`);
    if (JSON.stringify(x.net) !== JSON.stringify(y.net)) diffs.push(`${id}: terminals on the bar changed`);
    const same = allowPinMove ? JSON.stringify(strip(x.attached)) === JSON.stringify(strip(y.attached)) : JSON.stringify(x.attached) === JSON.stringify(y.attached);
    if (!same) diffs.push(`${id}: attachment to the hidden pins changed`);
  }
  return diffs;
}
