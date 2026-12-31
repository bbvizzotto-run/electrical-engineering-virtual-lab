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

// Three kinds of regeneration, never mixed in one figure: `accepted` (the hierarchical drawing was selected), `trial refused` (the trial ran and the
// conventional drawing stands: the "hierarchical" drawing of that example IS the conventional one) and `no trial` (the profile was not even tried:
// no interface to build, too large, or the whole regeneration refused). Each has its own median / p95 / worst, by phase too.
const KINDS = ['accepted', 'trial refused', 'no trial'];
const groups = Object.fromEntries(KINDS.map((k) => [k, { examples: 0, times: [], phases: {} }])), rows = [];
for (const f of files) {
  const model = evlmView(exampleText(f), { lang: 'en' }).model;
  const times = [], phaseRuns = [];
  let last = null, kind = 'no trial';
  for (let k = 0; k < runs; k++) {
    const t0 = performance.now();
    last = regenerateLayout(model, { phaseTimes: true });
    times.push(performance.now() - t0);
    phaseRuns.push(last.profiles?.hierarchical?.trial?.phaseMs ?? {});
  }
  const trial = last.profiles?.hierarchical?.trial;
  if (trial) kind = trial.selected ? 'accepted' : 'trial refused';
  const g = groups[kind]; g.examples++; g.times.push(...times);
  rows.push({ example: f, kind, ...stat(times), hierarchical: trial ? (trial.selected ? 'selected' : `refused: ${(trial.rejected ?? [trial.failure ?? trial.genericFailure]).join(',')}`) : (last.ok === false ? 'regeneration refused' : 'not tried'), drawn: kind === 'accepted' ? 'hierarchical' : 'conventional' });
  for (const ph of phaseRuns) for (const [name, ms] of Object.entries(ph)) (g.phases[name] ??= []).push(ms);
}
const summary = { examples: files.length, runs, byKind: Object.fromEntries(KINDS.map((k) => [k, { examples: groups[k].examples, ...(groups[k].times.length ? { total: stat(groups[k].times), phases: Object.fromEntries(Object.entries(groups[k].phases).map(([n, v]) => [n, stat(v)])) } : {}) }])) };
if (process.argv.includes('--json')) console.log(JSON.stringify({ summary, rows })); else { console.table(rows); console.log(JSON.stringify(summary, null, 1)); }
