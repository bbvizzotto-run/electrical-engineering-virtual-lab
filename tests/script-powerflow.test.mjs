// powerflow do EEVL Scripts (runtime/fn-evlm.js, evlm/run.js powerflowEvlm): o mesmo solver da página para um cenário do .evlm, nos dois modos.
// O script didático docs/evlm/scripts/ieee33_n1.evls é conferido contra o relatório independente da contingência (sep-contingency.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import {runScript} from './helpers/run-script.mjs';
import {powerflowEvlm, validateEvlm} from '../assets/js/evlm/run.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-pf-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const MODEL = readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm', import.meta.url), 'utf8');
const SCRIPT = readFileSync(new URL('../docs/evlm/scripts/ieee33_n1.evls', import.meta.url), 'utf8');
const calls = [];
const evlm = async (req) => {
  calls.push(req.op);
  if (req.op !== 'powerflow') throw new Error('unexpected ' + req.op);
  const session = runtime.getSession(), sink = runtime.getOutputSink();   // in Node the solver shares the runtime with the script and swaps its hooks; the page runs it in another Worker
  try { return await powerflowEvlm(req.text, {...req, flow: async (model, params, regions) => {
    const comps = await resolveComponents(model, params, {loader}), t0 = performance.now();
    return {results: regions.map((r) => solveRegionFlow(comps, r)), ms: performance.now() - t0};
  }}); } finally { runtime.setSession(session); runtime.setOutputSink(sink); }
};
const files = {files: {'ieee33-contingencias.evlm': MODEL}, folder: 'proj'};

for (const mode of ['debug', 'fast']) {
  test(`powerflow: base and one outage, NaN where a bus has no voltage (${mode})`, async () => {
    const r = await runScript(`r = powerflow('ieee33-contingencias.evlm', 'scenario', 'n1_2_3');
fprintf('%d %d %d\\n', r.ok, numel(r.Vpu), sum(r.live));
fprintf('%.1f %.1f\\n', r.load.P/1e3, r.loss.P/1e3);
fprintf('%d\\n', sum(isnan(r.Vpu)));
b = powerflow('ieee33-contingencias.evlm');
fprintf('%.1f %.3f\\n', b.load.P/1e3, b.loss.P/1e3);`, {mode, files, evlm});
    assert.equal(r.error, null, r.error?.message);
    assert.equal(r.text, '1 33 6\n460.0 1.3\n27\n3715.0 202.677\n');
  });
}
test('powerflow: an unknown scenario and a model without a SEP region are errors that say why', async () => {
  const bad = await runScript("r = powerflow('ieee33-contingencias.evlm', 'scenario', 'nada');", {evlm, files});
  assert.match(bad.error?.message ?? '', /nada/);
  const rc = 'evlm 1\nmodel rc\n  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=gnd, R=1000)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n';
  const none = await runScript("r = powerflow('rc.evlm');", {evlm, files: {files: {'rc.evlm': rc}, folder: 'proj'}});
  assert.match(none.error?.message ?? '', /SEP|PF|flujo|fluxo|flow/i);
  assert.ok(validateEvlm(MODEL).ok);
});
for (const mode of ['debug', 'fast']) {
  test(`script didático ieee33_n1.evls (${mode}): ranking e valores da contingência 1-2`, async () => {
    const r = await runScript(SCRIPT, {mode, files, evlm});
    assert.equal(r.error, null, r.error?.message);
    assert.match(r.text, /Base: 33 barras, carga 3715 kW, perdas 202\.677 kW, Vmin 0\.9131 pu/);
    assert.match(r.text, / 1- 2  interrompida  3715\.0 kW  barras fora 32/);
  });
}

test('o ranking impresso pelo script didático é o do módulo de contingências (mesmos números do painel)', async () => {
  const {contingencyTable, rankByUnserved, openedBy} = await import('../assets/js/fastsim/sep-contingency.js');
  const {createEvlmDocument} = await import('../assets/js/evlm/edit.js');
  const {partsOf, unfold, isOff, offId} = await import('../assets/js/fastsim/scenarios.js');
  const {regionsOfState} = await import('../assets/js/editor/region-component.js');
  const model = createEvlmDocument(MODEL).view.model, list = unfold(model.scenarios, partsOf(model.diagram)), entries = [];
  for (const s of list) {
    const m = structuredClone(model);
    for (const [k, off] of Object.entries(s.values)) if (isOff(k)) m.diagram.components.find((c) => c.id === offId(k)).disabled = off;
    entries.push({name: s.name, label: s.label, open: openedBy(s, list[0]), result: solveRegionFlow(await resolveComponents(m, {}, {loader}), regionsOfState(m.diagram).regions[0])});
  }
  const top = rankByUnserved(contingencyTable(entries, 'base')).slice(0, 5);
  const r = await runScript(SCRIPT, {mode: 'fast', files, evlm});
  const printed = r.text.split('\n').filter((l) => /interrompida/.test(l)).map((l) => l.trim());
  assert.equal(printed.length, 5);
  top.forEach((row, i) => {
    const [, f, t] = row.name.match(/^n1_(\d+)_(\d+)$/), want = `${f.padStart(2)}-${t.padStart(2)}  interrompida ${row.unservedP.toFixed(1).padStart(7)} kW  barras fora ${String(row.deenergized).padStart(2)}`;
    assert.equal(printed[i], want.trim());
  });
});

test('powerflow: a drawing that reads component(\'cargas/rl.evlm\') keeps the dependency in the view that generates the regions (files and path)', async () => {
  const sub = 'evlm 1\nmodel rl\n  ports\n    p = electrical()\n    n = electrical()\n  end\n  netlist\n    R1 = resistor(p=p, n=n, R=1e6)\n  end\nend\n';
  const text = MODEL.replace('  netlist\n', "  parameters\n    Aux = param(component('cargas/rl.evlm'))\n  end\n  netlist\n    ZX = Aux(p=aux, n=gnd)\n    VX = vdc(p=aux, n=gnd, V=5)\n");
  let seen = null;
  const run = (files) => powerflowEvlm(text, {files, path: 'rede.evlm', values: {scenario: 'n1_2_3'}, flow: async (model, params, regions) => {
    seen = model; const comps = await resolveComponents(model, params, {loader}); return {results: regions.map((r) => solveRegionFlow(comps, r)), ms: 0};
  }});
  const ok = await run({'cargas/rl.evlm': sub});
  assert.equal(ok.ok, true, JSON.stringify(ok.problems)); assert.equal(ok.results[0].ok, true);
  assert.ok(JSON.stringify(seen).includes('ZX'), 'the generated drawing has the component read from the file');
  const lost = await run(null);
  assert.equal(lost.ok, false); assert.match(lost.problems.map((p) => p.message).join(' '), /cargas\/rl\.evlm/);
});
