// Batch power-flow report from the same EVLM scenarios shown in FastSim.
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {partsOf, unfold, isOff, offId} from '../assets/js/fastsim/scenarios.js';
import {makeLoader} from '../tests/helpers/harness.mjs';
import {BUS, BR, VBASE} from './lib/ieee33-data.mjs';

const dir = mkdtempSync(join(tmpdir(), 'ieee33-'));
try {
  const {view} = createEvlmDocument(readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm', import.meta.url),'utf8'));
  const model = view.model, loader = makeLoader(dir), rows = [];
  const totalP = BUS.reduce((a,b)=>a+b[1],0), totalQ = BUS.reduce((a,b)=>a+b[2],0);
  for (const [i,s] of unfold(model.scenarios,partsOf(model.diagram)).entries()) {
    const m = structuredClone(model);
    for (const [k,off] of Object.entries(s.values)) if (isOff(k)) m.diagram.components.find(c=>c.id===offId(k)).disabled=off;
    const out = solveRegionFlow(await resolveComponents(m,{}, {loader}),regionsOfState(m.diagram).regions[0]);
    if (!out.ok) throw new Error(s.name+': '+JSON.stringify(out.diagnostics));
    const voltages = BUS.map(([b])=>{
      const v=out.buses.find(x=>x.pins.includes(b===1?'EQ1.a':`LD${b}.a`));
      if (!v) throw new Error(`Missing bus ${b}`);
      return v.live?v.V/VBASE:null;
    });
    const live=voltages.filter(v=>v!==null), p=out.totals.load.P/1000, q=out.totals.load.Q/1000;
    rows.push({scenario:s.name,from:BR[i-1]?.[0]??null,to:BR[i-1]?.[1]??null,buses_energized:live.length,buses_off:33-live.length,Pserved_kW:p,Qserved_kvar:q,Punserved_kW:totalP-p,Qunserved_kvar:totalQ-q,Vmin_pu:Math.min(...live),Vmax_pu:Math.max(...live),loss_kW:out.totals.loss.P/1000,voltages_pu:voltages});
  }
  if(process.argv.includes('--json')) console.log(JSON.stringify(rows,null,2));
  else {
    const keys=Object.keys(rows[0]).filter(k=>k!=='voltages_pu');
    console.log(keys.join(','));
    for(const row of rows) console.log(keys.map(k=>row[k]??'').join(','));
  }
} finally {rmSync(dir,{recursive:true,force:true});}
