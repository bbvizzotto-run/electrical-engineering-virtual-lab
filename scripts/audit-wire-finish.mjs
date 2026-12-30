// Inventory of the finishing of the FastSim and Spice examples (docs/VISUAL-EDITOR.md, "Acabamento dos exemplos"): per example, the loose ends, orphan wires,
// redundant bends, open pins and labels (by kind) of the drawing as the editor opens it, and what the optional candidate (assets/js/editor-tools/wire-cleanup.js)
// would do and why it refuses the rest. Read-only: nothing is written except the report asked with --out.
// Usage: node scripts/audit-wire-finish.mjs [--json] [--out file] [--max-wire 260]
import {readdirSync, writeFileSync} from 'node:fs';
import {fromJSON, createRegistry} from '../assets/js/editor/document.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {analyzeFinish, finishCounts} from '../assets/js/editor/wire-finish.js';
import {finishCandidate} from '../assets/js/editor-tools/wire-cleanup.js';
import {analyzeWires} from '../assets/js/editor/wire-quality.js';
import {settleDiagram, bodySize} from '../assets/js/fastsim/netlist-diagram.js';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {symbolBodyBox, isUserNodeName} from '../assets/js/editor/domains/analog-sync.js';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';
import {parseExample, EXAMPLES_DIR} from '../tests/helpers/fastsim-examples.mjs';
import {spice} from '../tests/helpers/editor-wire-quality-metrics.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const maxWire = Number(arg('--max-wire', 260));
const metrics = (state, registry, bodyOf) => { const q = analyzeWires(state, registry, {bodyOf}); return {crossings: q.crossings.length, uTurns: q.uTurns.length, bends: q.bends, length: q.length, throughBody: q.throughBody.length}; };
const rows = [];
const reasons = (r) => r.refused.reduce((m, x) => { const k = x.why.startsWith('route') ? 'route' : x.why; m[k] = (m[k] ?? 0) + 1; return m; }, {});
function row(kind, name, registry, document, bodyOf, settle, generatedNames) {
  const state = fromJSON(document, registry).state, a = analyzeFinish(state, registry);
  let r = null; try { r = finishCandidate({registry, document, bodyOf, settle, maxWire, generatedNames}); } catch (e) { r = {error: e.message, applied: [], refused: [], measures: null}; }
  const after = r.applied.length ? fromJSON(r.document, registry).state : state;
  rows.push({kind, name, components: state.components.length, wires: state.wires.length, before: finishCounts(a), metricsBefore: metrics(state, registry, bodyOf), after: finishCounts(analyzeFinish(after, registry)),
    metricsAfter: metrics(after, registry, bodyOf), applied: r.applied.length, refused: reasons(r), error: r.error ?? null});
}
for (const f of readdirSync(EXAMPLES_DIR, {withFileTypes: true}).filter((e) => e.isFile()).map((e) => e.name)) {
  const merged = mergeTextIntoModel(null, parseExample(f)), registry = createFastSimRegistry(merged.model.submodels ?? {});
  row('FastSim', f, registry, merged.model.diagram, (c) => { const b = boxOf(c, bodySize(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }, (x) => settleDiagram(x));
}
const sreg = createRegistry([analogDomain]);
for (const ex of EXAMPLES) { const st = spice(ex.id); row('Spice', ex.id, sreg, {format: 'eevl-editor-document', ...JSON.parse(JSON.stringify(st))}, (c) => symbolBodyBox(sreg, c), undefined, (n) => !isUserNodeName(n)); }   // Spice: the netlist's own rule for the names the editor makes (N001...)

const sum = (k, key) => rows.filter((r) => r.kind === k).reduce((s, r) => s + r.before[key], 0);
const md = [`# Inventário de acabamento dos exemplos`, '',
  `Gerado por \`node scripts/audit-wire-finish.mjs\` (limite de fio que substitui um par de rótulos: ${maxWire} px). Desenho como o editor abre o exemplo (FastSim: desenho guardado; SPICE: layout automático da netlist).`, '',
  '| Tipo | Exemplo | Comp. | Fios | Pontas livres | Fios órfãos | Curvas em junção | Pinos abertos | Rótulos na mesma ilha | Rótulos remotos | Rótulos únicos | Candidato aplica | Recusas |', '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|',
  ...rows.map((r) => `| ${r.kind} | ${r.name} | ${r.components} | ${r.wires} | ${r.before.freeEnds} | ${r.before.orphanWires} | ${r.before.redundantBends} | ${r.before.openPins} | ${r.before.labelsSameIsland} | ${r.before.labelsRemote} | ${r.before.labelsNamed} | ${r.applied} | ${r.error ? 'erro: ' + r.error : Object.entries(r.refused).map(([k, n]) => `${k}×${n}`).join(', ')} |`), '',
  `**Totais antes → depois do candidato.** FastSim: pontas livres ${sum('FastSim', 'freeEnds')}, fios órfãos ${sum('FastSim', 'orphanWires')}, curvas em junção ${sum('FastSim', 'redundantBends')}, rótulos remotos ${sum('FastSim', 'labelsRemote')} → ${rows.filter((r) => r.kind === 'FastSim').reduce((s, r) => s + r.after.labelsRemote, 0)}. `
  + `SPICE: pontas livres ${sum('Spice', 'freeEnds')}, fios órfãos ${sum('Spice', 'orphanWires')}, curvas em junção ${sum('Spice', 'redundantBends')}, rótulos remotos ${sum('Spice', 'labelsRemote')} → ${rows.filter((r) => r.kind === 'Spice').reduce((s, r) => s + r.after.labelsRemote, 0)}.`, ''].join('\n');
const failed = rows.filter((r) => r.error);
if (failed.length) { console.error(`audit failed for: ${failed.map((r) => `${r.name} (${r.error})`).join('; ')}`); process.exitCode = 1; }
if (arg('--json', false)) console.log(JSON.stringify(rows, null, 1)); else console.log(md);
const out = arg('--out', null); if (out && out !== true) writeFileSync(out, arg('--json', false) ? JSON.stringify(rows, null, 1) : md);
