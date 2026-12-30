// Compares the FastSim drawing with and without the series / parallel candidate on generated circuits (a source across two to four RLC branches).
// Development only: times depend on the machine. Usage: node scripts/compare-passive-branches.mjs [--circuits 60] [--runs 5] [--json]
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg('circuits', '60')), runs = Math.max(1, Number(arg('runs', '5')));
const c = (id, type, ports) => ({ id, type, params: {}, ports });
const TYPES = ['resistor', 'inductor', 'capacitor'];
export function circuit(k) {
  let s = 7; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  let comps;
  for (let i = 0; i <= k; i++) {
    comps = [c('V1', 'vdc', { p: 'a', n: 'gnd' })]; let id = 1;
    const nb = 2 + Math.floor(rnd() * 3), mid = rnd() < 0.5 ? 'z' : 'gnd';
    for (let b = 0; b < nb; b++) { const len = 1 + Math.floor(rnd() * 3); let prev = 'a'; for (let j = 0; j < len; j++) { const next = j === len - 1 ? mid : `n${b}_${j}`; comps.push(c(`P${id++}`, TYPES[Math.floor(rnd() * 3)], { p: prev, n: next })); prev = next; } }
    if (mid === 'z') comps.push(c('R9', 'resistor', { p: 'z', n: 'gnd' }));
    comps.push(c('G1', 'ground', { p: 'gnd' }));
  }
  return { components: comps };
}
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
const time = (fn) => { fn(); const t = []; for (let i = 0; i < runs; i++) { const t0 = performance.now(); fn(); t.push(performance.now() - t0); } t.sort((a, b) => a - b); return { median: at(t, 0.5), p95: at(t, 0.95) }; };
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
const rows = [];
for (let k = 0; k < N; k++) {
  const netlist = circuit(k), a = buildDiagram({ model: { netlist }, branches: false }), b = buildDiagram({ model: { netlist } });
  const m = (r) => ({ crossings: r.stats.crossings, bends: r.stats.bends, length: r.stats.length, labels: r.stats.labelsAdded, defects: r.stats.defects.reduce((x, y) => x + y, 0), legibility: r.stats.quality.at(-1) });
  rows.push({ k, parts: netlist.components.length, selected: !!b.stats.branchTrial?.selected, baseline: m(a), withCandidate: m(b), deterministic: JSON.stringify(b.diagram) === JSON.stringify(buildDiagram({ model: { netlist: structuredClone(netlist) } }).diagram) });
}
const chosen = rows.filter((r) => r.selected), sample = circuit(rows.findIndex((r) => r.selected) >= 0 ? rows.find((r) => r.selected).k : 0);
const timing = { baseline: time(() => buildDiagram({ model: { netlist: sample }, branches: false })), withCandidate: time(() => buildDiagram({ model: { netlist: sample } })) };
const summary = { circuits: N, chosen: chosen.length, deterministic: rows.every((r) => r.deterministic),
  chosenBaseline: { crossings: sum(chosen, (r) => r.baseline.crossings), bends: sum(chosen, (r) => r.baseline.bends), length: sum(chosen, (r) => r.baseline.length), labels: sum(chosen, (r) => r.baseline.labels), legibility: sum(chosen, (r) => r.baseline.legibility) },
  chosenWith: { crossings: sum(chosen, (r) => r.withCandidate.crossings), bends: sum(chosen, (r) => r.withCandidate.bends), length: sum(chosen, (r) => r.withCandidate.length), labels: sum(chosen, (r) => r.withCandidate.labels), legibility: sum(chosen, (r) => r.withCandidate.legibility) },
  worse: rows.filter((r) => r.withCandidate.legibility > r.baseline.legibility || r.withCandidate.defects > r.baseline.defects).length, timingMs: timing, node: process.version };
if (process.argv.includes('--json')) console.log(JSON.stringify({ summary, rows }, null, 1)); else console.log(JSON.stringify(summary, null, 1));
