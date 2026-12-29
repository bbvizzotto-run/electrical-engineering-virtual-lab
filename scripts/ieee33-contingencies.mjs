// Batch power-flow report from the same EVLM scenarios shown in FastSim (docs/SEP-IEEE33.md). Table, ranking and CSV come from
// assets/js/fastsim/sep-contingency.js, the module the FastSim page uses: one set of numbers.
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {partsOf, unfold, isOff, offId} from '../assets/js/fastsim/scenarios.js';
import {contingencyTable, contingencyCsv, openedBy, voltageProfile, rankByUnserved} from '../assets/js/fastsim/sep-contingency.js';
import {makeLoader} from '../tests/helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ieee33-'));
try {
  const {view} = createEvlmDocument(readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm', import.meta.url),'utf8'));
  const model = view.model, loader = makeLoader(dir), scenarios = unfold(model.scenarios,partsOf(model.diagram)), entries = [];
  for (const s of scenarios) {
    const m = structuredClone(model), t0 = performance.now();
    for (const [k,off] of Object.entries(s.values)) if (isOff(k)) m.diagram.components.find(c=>c.id===offId(k)).disabled=off;
    const result = solveRegionFlow(await resolveComponents(m,{}, {loader}),regionsOfState(m.diagram).regions[0]);
    if (!result.ok) throw new Error(s.name+': '+JSON.stringify(result.diagnostics));   // a failed flow is an error here, not an outage
    entries.push({name:s.name, label:s.label ?? s.name, open:openedBy(s,scenarios[0]), result, ms:performance.now()-t0});
  }
  const rows = contingencyTable(entries, scenarios[0].name);
  if (process.argv.includes('--json')) console.log(JSON.stringify({rows, ranking: rankByUnserved(rows).map(r=>r.name), voltages_pu: Object.fromEntries(entries.map(e=>[e.name, voltageProfile(e.result).map(x=>x.pu)]))}, null, 2));
  else process.stdout.write(contingencyCsv(rows));
} finally {rmSync(dir,{recursive:true,force:true});}
