#!/usr/bin/env node
// Benchmark of the automatic layout (docs/VISUAL-EDITOR.md, "Auto-layout"): p50 / p95 of the time and the cells expanded (deterministic) for
// synthetic FastSim netlists of 20, 100 and 200 parts. Not part of the tests: times depend on the machine.
// Usage: node scripts/bench-auto-layout.mjs [--runs 10] [--sizes 20,100,200] [--json]
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const runs = Math.max(1, Number(arg('runs', '10'))), sizes = arg('sizes', '20,100,200').split(',').map(Number);

/** `n` parts: an RLC ladder with a voltage sensor per section, whose signals go through a chain of gains and sums. Same netlist for the same (n, seed). */
export function syntheticNetlist(n, seed = 1) {
  let s = seed >>> 0;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const components = [{ id: 'V1', type: 'vdc', params: {}, ports: { p: 'n0', n: '0' } }], signals = [];
  for (let k = 0; components.length < n; k++) {
    const a = `n${2 * k}`, m = `n${2 * k + 1}`, b = `n${2 * k + 2}`, tap = rnd() < 0.3 && k > 2 ? `n${2 * Math.floor(rnd() * k)}` : '0';
    const section = [['R', 'resistor', { p: a, n: m }], ['L', 'inductor', { p: m, n: b }], ['C', 'capacitor', { p: b, n: tap === b ? '0' : tap }],
      ['VM', 'voltmeter', { p: b, n: '0', v: `v${k}` }], ['G', 'gain', { u: `v${k}`, y: `y${k}` }], ['SUM', 'sum', { u1: `y${k}`, u2: signals.at(-1) ?? 'v0', y: `z${k}` }]];
    signals.push(`z${k}`);
    for (const [prefix, type, ports] of section) if (components.length < n) components.push({ id: `${prefix}${k + 1}`, type, params: {}, ports });
  }
  return { components };
}
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
const rows = sizes.map((n) => {
  const times = [], last = {};
  buildDiagram({ model: { netlist: syntheticNetlist(n) } });   // warm-up
  for (let k = 0; k < runs; k++) {
    const netlist = syntheticNetlist(n, k + 1), t0 = performance.now(), r = buildDiagram({ model: { netlist } });
    times.push(performance.now() - t0);
    last.expansions = Math.max(last.expansions ?? 0, r.stats.expansions); last.crossings = r.stats.crossings; last.bends = r.stats.bends;
  }
  times.sort((a, b) => a - b);
  return { parts: n, runs, p50: Math.round(at(times, 0.5)), p95: Math.round(at(times, 0.95)), maxExpansions: last.expansions, crossings: last.crossings, bends: last.bends };
});
if (process.argv.includes('--json')) console.log(JSON.stringify(rows)); else console.table(rows);
