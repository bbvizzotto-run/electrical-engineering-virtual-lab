/**
 * Shared pieces of the development tool that draws a circuit again from its connectivity alone (docs/VISUAL-EDITOR.md, "Regeneração de desenvolvimento").
 * Pure functions on canonical netlists ({components:[{id, ports:{pin: net}}]}) and on the report of a profile trial; the adapter of each application
 * (FastSim: fastsim/layout-regeneration.js) extracts the netlist, runs the shared auto-layout and uses these checks. Nothing here touches a document.
 * @module editor/layout-regeneration
 */

const pinsOf = (netlist) => (netlist?.components ?? []).flatMap((c) => Object.entries(c.ports ?? {}).map(([p, n]) => [`${c.id}.${p}`, String(n)]));

/** Pin -> net name of a canonical netlist. */
export const pinNets = (netlist) => new Map(pinsOf(netlist));

/** The partition of the pins into nets, with no names: the sorted pins of each net, nets sorted. */
export function pinPartition(netlist) {
  const nets = new Map();
  for (const [pin, net] of pinsOf(netlist)) nets.set(net, [...(nets.get(net) ?? []), pin]);
  return [...nets.values()].map((pins) => pins.sort().join(' ')).sort();
}

/**
 * What differs between two netlists of the same circuit: pins that exist in only one, nets that are joined or split (partition, names aside) and pins whose net has
 * another name. Empty lists mean that the second one is the same circuit with the same names. Components compare by id and type; parameters by value.
 */
export function connectivityDifferences(a, b) {
  const out = {components: [], params: [], pins: [], partition: [], names: []};
  const byId = (n) => new Map((n?.components ?? []).map((c) => [c.id, c]));
  const A = byId(a), B = byId(b);
  for (const [id, c] of A) {
    const d = B.get(id);
    if (!d || d.type !== c.type) out.components.push(id);
    else if (JSON.stringify(c.params ?? {}) !== JSON.stringify(d.params ?? {})) out.params.push(id);
  }
  for (const id of B.keys()) if (!A.has(id)) out.components.push(id);
  const pa = pinNets(a), pb = pinNets(b);
  for (const k of new Set([...pa.keys(), ...pb.keys()])) if (!pa.has(k) || !pb.has(k)) out.pins.push(k);
  const sa = pinPartition(a), sb = pinPartition(b), setB = new Set(sb), setA = new Set(sa);
  out.partition = [...sa.filter((s) => !setB.has(s)).map((s) => `-${s}`), ...sb.filter((s) => !setA.has(s)).map((s) => `+${s}`)];
  for (const [k, n] of pa) if (pb.has(k) && pb.get(k) !== n) out.names.push(`${k}: ${n} -> ${pb.get(k)}`);
  out.equal = Object.values(out).every((l) => !l.length);
  return out;
}

/**
 * Verdict of one profile request from the trial that the auto-layout records (`stats.hierarchyTrial`): which profile the drawing really is,
 * and why the other was refused. A fallback to the conventional drawing is never called a success of the requested profile.
 * @returns {{requested:string, effective:'conventional'|'hierarchical', evaluated:boolean, reasons:string[]}}
 */
export function profileVerdict(requested, trial) {
  if (requested !== 'hierarchical') return {requested, effective: 'conventional', evaluated: false, reasons: []};
  if (!trial) return {requested, effective: 'conventional', evaluated: false, reasons: ['not-evaluated']};
  if (trial.skipped) return {requested, effective: 'conventional', evaluated: false, reasons: [`skipped:${trial.skipped}`]};
  if (trial.selected) return {requested, effective: 'hierarchical', evaluated: true, reasons: []};
  const reasons = [];
  for (const part of [trial.originalTrial ?? trial, trial.interfaceTrial].filter(Boolean)) {
    if (part.failure) reasons.push(`failure:${part.failure}`);
    for (const r of part.rejected ?? []) reasons.push(`${part === trial.interfaceTrial ? 'aligned:' : ''}rejected:${r}`);
  }
  return {requested, effective: 'conventional', evaluated: true, reasons: [...new Set(reasons.length ? reasons : ['not-better'])]};
}

/** Median and worst case of timings (ms); `samples` sorted copy is not kept. */
export function timing(samples) {
  const s = [...samples].sort((x, y) => x - y);
  return {runs: s.length, median: s[Math.floor((s.length - 1) / 2)] ?? 0, worst: s.at(-1) ?? 0};
}
