// Identity of the busbars of a drawing (stage B4 of docs/BARRAMENTOS-PLANO.md): what must survive any repositioning of a bar.
// A busbar is only a drawing (its hidden pins `U<n>t|b` are the attachment points), so its identity is its CONNECTIVITY: the conductor set, which hidden pin each
// component is attached to, and the terminals that share a net with it. Position, rotation, length and the route of the wires are not part of it. The same value
// guards the `bases` data anchored in physical pins (busbar-base.js): they follow the pins of the components, never the position of the bar.
// Same voltage base does not mean same net or zone: two bars with equal Vb stay two identities. Pure; no DOM.
import {computeNets} from './document.js?v=1.1.183';

const text = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * @returns {Array<{id:string, conductors:string, attached:string[], net:string[]}>} one entry per busbar, by id. `attached`: `hiddenPin>Comp.pin` (sorted)
 *   for each wire that ends on a hidden pin of the bar and on a component terminal (wires through junctions count in `net` only); `net`: every terminal `Comp.pin` that shares a net with the bar (sorted, bars excluded).
 */
export function busbarSignature(state, registry) {
  const bars = new Map(state.components.filter((c) => c.type === 'busbar').map((c) => [c.id, c]));
  if (!bars.size) return [];
  const out = new Map([...bars.keys()].sort(text).map((id) => [id, {id, conductors: String(bars.get(id).params?.conductors ?? 'ABC'), attached: new Set(), net: new Set()}]));
  for (const net of computeNets(state, registry)) {
    const here = net.ports.filter((p) => bars.has(p.componentId)), others = net.ports.filter((p) => !bars.has(p.componentId));
    for (const b of here) for (const o of others) out.get(b.componentId).net.add(`${o.componentId}.${o.portId}`);
  }
  // the hidden pins of a bar are ONE net (a bar is a single network per conductor): which pin a wire uses is read from the wire itself, not from the net
  const ends = (w) => [[w.from, w.to], [w.to, w.from]];
  for (const w of state.wires) for (const [mine, far] of ends(w)) {
    if (!mine?.componentId || !bars.has(mine.componentId) || !far?.componentId) continue;
    out.get(mine.componentId).attached.add(`${mine.portId}>${far.componentId}.${far.portId}`);
  }
  return [...out.values()].map((e) => ({...e, attached: [...e.attached].sort(text), net: [...e.net].sort(text)}));
}

/**
 * Differences between two signatures of the same circuit, empty when the identity is preserved: bars that appeared or vanished, a changed conductor set, a terminal
 * attached to another hidden pin of the same bar (allowed only when `allowPinMove`, the move along the bar that a repositioning may do), terminals that moved to
 * another bar, and two bars that were merged into one net.
 */
export function busbarIdentityDiff(before, after, {allowPinMove = false} = {}) {
  const diffs = [], a = new Map(before.map((e) => [e.id, e])), b = new Map(after.map((e) => [e.id, e]));
  for (const id of a.keys()) if (!b.has(id)) diffs.push(`${id}: missing`);
  for (const id of b.keys()) if (!a.has(id)) diffs.push(`${id}: new bar`);
  for (const [id, x] of a) {
    const y = b.get(id);
    if (!y) continue;
    if (x.conductors !== y.conductors) diffs.push(`${id}: conductors ${x.conductors} -> ${y.conductors}`);
    if (JSON.stringify(x.net) !== JSON.stringify(y.net)) diffs.push(`${id}: terminals on the bar changed`);
    const strip = (list) => list.map((s) => s.slice(s.indexOf('>') + 1)).sort(text);
    if (JSON.stringify(allowPinMove ? strip(x.attached) : x.attached) !== JSON.stringify(allowPinMove ? strip(y.attached) : y.attached)) diffs.push(`${id}: attachment to the hidden pins changed`);
  }
  return diffs;
}
