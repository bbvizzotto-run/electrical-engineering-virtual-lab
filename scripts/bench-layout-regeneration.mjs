#!/usr/bin/env node
// Benchmark of the dev-mode layout regeneration on the FastSim catalog (docs/VISUAL-EDITOR.md, "Validação visual e desempenho").
// For every example it regenerates the layout `--runs` times with the hierarchical profile on a temporary copy, and reports the median, p95 and
// worst time of the whole call and of each phase of the hierarchy trial (route, soundness, refine, lateRepair, textRepair), plus how many
// examples the hierarchical profile selects. Not part of the tests: times depend on the machine.
// Usage: node scripts/bench-layout-regeneration.mjs [--runs 5] [--only name,name] [--json]
import { readdirSync } from 'node:fs';
import { exampleText } from '../tests/helpers/fastsim-examples.mjs';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { regenerateLayout } from '../assets/js/fastsim/layout-regeneration.js';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const runs = Math.max(1, Number(arg('runs', '5'))), only = arg('only', '') ? arg('only').split(',') : null;
const files = readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).filter((f) => /\.(evlm|json)$/.test(f) && (!only || only.some((o) => f.includes(o)))).sort();
const at = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
const stat = (xs) => { const s = [...xs].sort((a, b) => a - b); return { median: Math.round(at(s, 0.5)), p95: Math.round(at(s, 0.95)), worst: Math.round(s.at(-1)) }; };

const total = [], phases = {}, rows = [];
let selected = 0, considered = 0;
for (const f of files) {
  const model = evlmView(exampleText(f), { lang: 'en' }).model;
  const times = [];
  let last = null;
  for (let k = 0; k < runs; k++) {
    const t0 = performance.now();
    last = regenerateLayout(model, { phaseTimes: true });
    times.push(performance.now() - t0);
    const ph = last.profiles?.hierarchical?.trial?.phaseMs;
    for (const [name, ms] of Object.entries(ph ?? {})) (phases[name] ??= []).push(ms);
  }
  total.push(...times);
  const trial = last.profiles?.hierarchical?.trial;
  considered++; if (trial?.selected) selected++;
  rows.push({ example: f, ...stat(times), hierarchical: trial ? (trial.selected ? 'selected' : `refused: ${(trial.rejected ?? [trial.failure ?? trial.genericFailure]).join(',')}`) : 'not tried' });
}
const summary = { examples: files.length, runs, total: stat(total), phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, stat(v)])), hierarchicalSelected: `${selected}/${considered}` };
if (process.argv.includes('--json')) console.log(JSON.stringify({ summary, rows })); else { console.table(rows); console.log(JSON.stringify(summary, null, 1)); }
