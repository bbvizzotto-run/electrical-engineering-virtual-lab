import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {partsOf, unfold, isOff, offId} from '../assets/js/fastsim/scenarios.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {makeLoader} from './helpers/harness.mjs';
import {BUS, BR, TIES, VBASE, SBASE, branchId, scenarioId} from '../scripts/lib/ieee33-data.mjs';
import {exampleText} from '../scripts/lib/ieee33-example.mjs';
const dir=mkdtempSync(join(tmpdir(),'eevl-ieee33-')), loader=makeLoader(dir);
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const text=readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm',import.meta.url),'utf8'), {view}=createEvlmDocument(text), model=view.model;
const scenarios=unfold(model.scenarios,partsOf(model.diagram));
const idOf=(b)=>b===1?'EQ1.a':`LD${b}.a`;
// Independent radial backward/forward sweep in physical units (phase phasors).
// Walk from the source without the opened edge. No EEVL numerical modules used.
function reference(open) {
  const parent=new Map([[1,null]]), order=[1], z=new Map();
  for(let k=0;k<order.length;k++) for(const branch of BR) {
    const [f,t,r,x]=branch;if(branchId(branch)===open)continue;
    const a=order[k], b=f===a?t:t===a?f:null;
    if(b!==null&&!parent.has(b)){parent.set(b,a);order.push(b);z.set(b,[r,x]);}
  }
  const mul=([a,b],[c,d])=>[a*c-b*d,a*d+b*c], sub=([a,b],[c,d])=>[a-c,b-d], add=([a,b],[c,d])=>[a+c,b+d];
  const slack=VBASE/Math.sqrt(3), v=new Map(order.map(b=>[b,[slack,0]]));
  let curr, converged=false;
  for(let it=0;it<100;it++){
    curr=new Map(order.map(b=>{const [a,c]=v.get(b),[,p,q]=BUS[b-1],d=a*a+c*c;return [b,[(p*a+q*c)*1000/(3*d),(p*c-q*a)*1000/(3*d)]];}));
    for(const b of order.slice(1).reverse()){const a=parent.get(b);curr.set(a,add(curr.get(a),curr.get(b)));}
    let err=0;
    for(const b of order.slice(1)){const next=sub(v.get(parent.get(b)),mul(z.get(b),curr.get(b)));err=Math.max(err,Math.hypot(...sub(next,v.get(b))));v.set(b,next);}
    if(err<1e-8){converged=true;break;}
  }
  assert.ok(converged);
  const loss=order.slice(1).reduce((s,b)=>s+3*z.get(b)[0]*Math.hypot(...curr.get(b))**2,0);
  return{live:new Set(order),v,loss};
}
test('registered example, canonical text and 33 independent scenarios',()=>{
  assert.ok(EXAMPLES.some(e=>e.id==='ieee33-contingencias'));
  const loc=JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json',import.meta.url),'utf8'));
  for(const lang of ['pt-BR','en','es'])assert.ok(loc[lang]['example.name.ieee33-contingencias']);
  assert.deepEqual(view.problems,{syntax:[],validation:[],engine:[]});
  const generated=printEvlmModel(createEvlmDocument(exampleText()).view.model);
  assert.equal(typeof generated==='string'?generated:generated.text,text);
  assert.equal(scenarios.length,33);assert.equal(new Set(scenarios.map(s=>s.name)).size,33);
  assert.deepEqual(model.diagram.components.filter(c=>c.disabled).map(c=>c.id).sort(),TIES.map(branchId).sort());
  assert.equal(regionsOfState(model.diagram).regions[0].Sbase,SBASE);
  assert.equal(BUS.reduce((s,b)=>s+b[1],0),3715);assert.equal(BUS.reduce((s,b)=>s+b[2],0),2300);
  for(const [i,s] of scenarios.entries()){
    const off=Object.entries(s.values).filter(([k,v])=>isOff(k)&&v).map(([k])=>offId(k)).sort();
    assert.deepEqual(off,[...TIES.map(branchId),...(i?[branchId(BR[i-1])]:[])].sort());
    assert.equal(s.name,i?scenarioId(BR[i-1]):'base');
  }
});
test('all 32 outages: independent connectivity, PQ served, voltage and loss against independent sweep',async()=>{
  const m=structuredClone(model), region=regionsOfState(m.diagram).regions[0];
  let worstV=0,worstLoss=0;
  // Deliberately use the same edited model across scenarios: unfold sets every varying component, so openings cannot accumulate.
  for(const [i,s] of [...scenarios,scenarios[0]].entries()){
    for(const [k,off] of Object.entries(s.values))if(isOff(k)) m.diagram.components.find(c=>c.id===offId(k)).disabled=off;
    const ref=reference(i>0&&i<=BR.length?branchId(BR[i-1]):null);
    const r=solveRegionFlow(await resolveComponents(m,{}, {loader}),region);
    assert.ok(r.ok,`${s.name}: ${JSON.stringify(r.diagnostics)}`);
    assert.equal(r.buses.length,33,s.name);
    assert.equal(r.islands.length,i>0&&i<=BR.length?2:1,s.name);
    for(const [b] of BUS){
      const a=r.buses.find(x=>x.pins.includes(idOf(b)));assert.ok(a,`${s.name}: bus ${b}`);
      assert.equal(a.live,ref.live.has(b),`${s.name}: bus ${b}`);
      if(a.live)worstV=Math.max(worstV,Math.abs(a.V/VBASE-Math.hypot(...ref.v.get(b))*Math.sqrt(3)/VBASE));
      else assert.equal(a.V,null);
    }
    for(const [k,j] of [['P',1],['Q',2]]){
      const served=BUS.filter(b=>ref.live.has(b[0])).reduce((n,b)=>n+b[j]*1000,0);
      assert.ok(Math.abs(r.totals.load[k]-served)<1e-3,`${s.name}: served ${k}`);
      assert.ok(Math.abs(r.totals.source[k]-r.totals.load[k]-r.totals.loss[k])<1,`${s.name}: balance ${k}`);
    }
    worstLoss=Math.max(worstLoss,Math.abs(r.totals.loss.P-ref.loss));
    if(i===1){assert.equal(r.totals.load.P,0);assert.equal(r.totals.loss.P,0);}
    if(i===0){assert.ok(Math.abs(r.totals.loss.P/1000-202.677)<.001);console.log('base Vmin pu',Math.min(...r.buses.map(b=>b.V/VBASE)));}
  }
  console.log('worst independent sweep comparison:',worstV,'pu;',worstLoss,'W loss');
  assert.ok(worstV<1e-7);assert.ok(worstLoss<.05);
});
