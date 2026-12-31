import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {inspectorParamOrder} from '../assets/js/editor/view/inspector.js';

const dir=mkdtempSync(join(tmpdir(),'eevl-timer-model-')), loader=makeLoader(dir);
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const probe=C('P','probe',{u:'y'},{name:'y'});
const run=(components,simulation={},onLog)=>runModel({format:'eevl-fastsim-model',version:1,name:'timer',netlist:{components:[...components,probe]},simulation:{tStop:8e-4,dt:1e-4,decimation:1,...simulation}}, {},{loader,onLog});
const cmd=C('U','step',{y:'u'},{t0:2e-4,before:0,after:1});
const time=(r,name='y')=>Array.from(r.times?.[name]??r.t);
const values=r=>Array.from(r.signals.y.length===1?r.signals.y[0]:r.signals.y);
const near=(a,b)=>{assert.equal(a.length,b.length);a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-12));};

test('discrete Timer runs through fixed clock, rounds duration, warns once and retains bool',async()=>{
  const logs=[];
  const r=await run([cmd,C('TM','timer',{u:'u',y:'y'},{mode:'ton',domain:'discrete',T:3e-4,Ts:2e-4})],{},x=>logs.push(x));
  near(time(r),[0,2e-4,4e-4,6e-4,8e-4]);
  assert.deepEqual(values(r),[0,0,0,1,1]);
  assert.equal(r.rates.y.Ts,2e-4);
  assert.equal(logs.filter(x=>x.includes('arredondamento de T=')).length,1);
});
test('non-grid discrete clock and inherited offset match explicit Ts',async()=>{
  const Ts=1.5e-4, offset=5e-5, T=3e-4;
  const sampled=C('A','sampler',{u:'u',y:'s'},{Ts,offset});
  const explicit=await run([cmd,sampled,C('TM','timer',{u:'s',y:'y'},{domain:'discrete',T,Ts,offset})],{switchingEvents:true});
  const inherited=await run([cmd,sampled,C('TM','timer',{u:'s',y:'y'},{domain:'discrete',T,Ts:-1})],{switchingEvents:true});
  near(time(explicit),[5e-5,2e-4,3.5e-4,5e-4,6.5e-4,8e-4]);
  assert.deepEqual(values(explicit),[0,0,0,1,1,1]);
  assert.deepEqual(values(explicit),values(inherited)); near(time(explicit),time(inherited));
});
test('continuous fallback has no sampling rate; ignored Ts expression and warning',async()=>{
  const logs=[];
  const r=await run([cmd,C('TM','timer',{u:'u',y:'y'},{mode:'ton',domain:'continuous',T:2.5e-4,Ts:'unknownUnused'})],{},x=>logs.push(x));
  assert.deepEqual(values(r),[0,0,0,0,0,1,1,1,1]);
  assert.ok(!r.rates.y);
  assert.ok(logs.some(x=>x.includes('subpasso')));
});
test('discrete Timer refuses inherited continuous source and invalid widths',async()=>{
  await assert.rejects(()=>run([cmd,C('TM','timer',{u:'u',y:'y'},{domain:'discrete',T:1e-4,Ts:-1})]),/herdar/);
  await assert.rejects(()=>run([C('K','constant',{y:'u'},{value:'[1 0]'}),C('TM','timer',{u:'u',y:'y'},{T:1e-4})]),/escalar/);
});
test('Timer inspector has mode before domain',()=>{
  assert.deepEqual(inspectorParamOrder('timer',['domain','T','mode','Ts']),['mode','domain','T','Ts']);
});

test('readout matches engine quantization, inherited period and unresolved expressions',async()=>{
  const {timerReadoutText}=await import('../experiments/fast-sim/inherit-ts-panel.js');
  const t=k=>k;
  assert.match(timerReadoutText('50e-6','13e-6',null,t),/^N = 4 · Tₑ = .*timer.rounded$/);
  assert.match(timerReadoutText('50e-6','-1',{Ts:13e-6},t),/^N = 4/);
  assert.equal(timerReadoutText('delayDuration','1e-5',null,t),'timer.atRun');
  assert.equal(timerReadoutText('1e-5','-1',{unknown:true},t),'timer.atRun');
  assert.match(timerReadoutText('1e-6','1e-5',null,t),/timer.roundedZero/);
});
test('text and diagram roundtrip keeps timer mode, domain, T and inherited Ts',async()=>{
  const {printModelText,parseModelText,mergeTextIntoModel}=await import('../assets/js/fastsim/text-model.js');
  const {toNetlist}=await import('../assets/js/fastsim/model.js');
  const {createFastSimRegistry}=await import('../assets/js/fastsim/submodel.js');
  const m={format:'eevl-fastsim-model',version:1,name:'timer',netlist:{components:[cmd,C('A','sampler',{u:'u',y:'s'},{Ts:1e-4}),C('TM','timer',{u:'s',y:'y'},{mode:'tp',domain:'discrete',T:0.0003,Ts:-1}),probe]}};
  const text=printModelText(m), parsed=parseModelText(text);
  assert.ok(parsed.ok,JSON.stringify(parsed.errors));
  const diagram=mergeTextIntoModel(null,parsed).model;
  const c=toNetlist(diagram,createFastSimRegistry()).components.find(c=>c.id==='TM');
  assert.equal(c.params.mode,'tp');assert.equal(c.params.domain,'discrete');
  assert.equal(Number(c.params.T),0.0003);assert.equal(Number(c.params.Ts),-1);
});

test('continuous timer event cuts switch a physical load for a pulse shorter than dt',async()=>{
  const start=21e-6,T=5e-6,period=1e-4, logs=[];
  const r=await run([
    C('G','ground',{p:'0'}),
    C('V','vdc',{p:'a',n:'0'},{V:1}),
    C('S','switch',{p:'a',n:'b',g:'y'},{Ron:1e-6,Roff:1e9,analysisSwitch:true}),
    C('R','resistor',{p:'b',n:'0'},{R:10}),
    C('VM','voltmeter',{p:'b',n:'0',v:'v'},{analysisMean:true,analysisPeriod:period}),
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('TM','timer',{u:'u',y:'y'},{mode:'tp',domain:'continuous',T}),
  ],{switchingEvents:true,tStop:period,dt:period},x=>logs.push(x));
  assert.equal(r.stats.timerCuts,2);
  assert.ok(!logs.some(x=>x.includes('subpasso não localizado')));
  const mean=r.signals.analysis_VM_mean;
  assert.ok(Math.abs(mean[0]-T/period)<1e-6,JSON.stringify(mean));

});
test('continuous traceable cascade cuts exactly at two delays and ignores canceled TON deadline',async()=>{
  const start=21e-6,T=5e-6;
  const r=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('A','timer',{u:'u',y:'a'},{mode:'ton',T}),
    C('B','timer',{u:'a',y:'y'},{mode:'ton',T}),
  ],{switchingEvents:true,tStop:1e-4,dt:1e-4});
  assert.equal(r.stats.timerCuts,3);
  assert.deepEqual(values(r),[0,1]);
  const r2=await run([
    C('U','step',{y:'u'},{t0:start,before:0,after:1}),
    C('Z','step',{y:'z'},{t0:start+T,before:1,after:0}),
    C('AND','logic',{u1:'u',u2:'z',y:'a'},{op:'and'}),
    C('TM','timer',{u:'a',y:'y'},{mode:'ton',T}),
  ],{switchingEvents:true,tStop:1e-4,dt:1e-4});
  assert.equal(r2.stats.timerCuts,2);
  assert.deepEqual(values(r2),[0,0]);
});

test('continuous substeps preserve the aligned discrete Timer clock',async()=>{
  const r=await run([
    C('U','step',{y:'u'},{t0:21e-6,before:0,after:1}),
    C('A','timer',{u:'u',y:'a'},{mode:'tp',T:5e-6}),
    C('PA','probe',{u:'a'},{name:'a'}),
    C('B','timer',{u:'u',y:'y'},{mode:'ton',domain:'discrete',Ts:1e-4,T:2e-4}),
  ],{switchingEvents:true,tStop:4e-4,dt:1e-4});
  assert.equal(r.stats.timerCuts,2);
  near(time(r),[0,1e-4,2e-4,3e-4,4e-4]);
  assert.deepEqual(values(r),[0,0,0,1,1]);
});
