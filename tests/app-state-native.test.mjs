import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appStateHash,readAppState} from '../assets/js/app-state.js';
import * as dc from '../simulators/electrical-circuits/nodal-analysis/model.js';
import * as ac from '../simulators/electrical-circuits/nodal-analysis-ac/model.js';
import {presets as transient} from '../simulators/electrical-circuits/shared/model.js';
import {checkCircuitState} from '../simulators/electrical-circuits/shared/state.js';
import {traces} from '../simulators/electrical-circuits/shared/chart.js';
import * as minimum from '../simulators/numerical-methods/minimum-search/model.js';
import * as mrac from '../simulators/control-systems/mrac-design/model.js';
import * as dft from '../simulators/signal-processing/dft-spectrum/model.js';
import {presets as dftPresets} from '../simulators/signal-processing/dft-spectrum/presets.js';

async function roundTrip(id,check,state) {
 const app={id,version:1,check,read:()=>state},saved=appStateHash(app);
 const expected=check(state);
 for(const hash of [saved.now,await saved.short])assert.deepEqual(await readAppState(app,hash),expected,id);
 return expected;
}

test('nodal DC and AC preserve circuit parameters and reject duplicate/unsafe IDs',async()=>{
 for(const [id,model,solve] of [['nodal-analysis',dc,dc.solveNodalCircuit],['nodal-analysis-ac',ac,ac.solvePhasorCircuit]]) {
  for(const p of model.PRESETS){
   const state={...p,presetId:p.id},restored=await roundTrip(id,model.checkState,state);
   assert.deepEqual(solve(restored),solve(state));
  }
  const state={...model.PRESETS[0],presetId:''};
  assert.throws(()=>model.checkState({...state,components:state.components.map((c,i)=>({...c,id:i?'R2':'<svg>'}))}));
  assert.throws(()=>model.checkState({...state,components:state.components.map(c=>({...c,id:'R1'}))}));
 }
});

test('RC/RL and RLC preserve topology, traces and plot scales',async()=>{
 for(const [id,allowed] of [['rc-rl-first-order',['rc','rl']],['rlc-second-order',['series','parallel']]]){
  const check=s=>checkCircuitState(s,allowed);
  for(const topology of allowed){
   const state={parameters:{...transient[topology]},analytical:true,sampleIndex:17,
    visible:{voltage:traces(topology,'voltage'),current:traces(topology,'current')},scales:{[topology+':voltage']:[-1,10]}};
   const restored=await roundTrip(id,check,state);
   assert.deepEqual(restored,state);
   assert.throws(()=>check({...state,scales:{[topology+':voltage']:[10,-1]}}));
   assert.throws(()=>check({...state,parameters:{...state.parameters,topology:allowed[0]==='rc'?'series':'rc'}}));
  }
 }
});

test('minimum search keeps iteration and 2D/3D view; validates project bounds',async()=>{
 const state={parameters:{function:'rosenbrock',x0:-1,y0:1,tol:1e-6,maxIter:100,maxEval:500},view:'3d',index:4};
 assert.deepEqual(await roundTrip('minimum-search',minimum.checkState,state),state);
 assert.throws(()=>minimum.checkState({...state,index:101}));
 assert.throws(()=>minimum.checkState({...state,parameters:{...state.parameters,function:'square'}}));
});

test('MRAC stores configuration and interval, rejects invalid transfer functions or interval',async()=>{
 const state={parameters:{...mrac.DEFAULT_PARAMETERS},view:[0,.016]};
 const restored=await roundTrip('mrac-design',mrac.checkState,state);
 assert.deepEqual(restored,state);
 assert.throws(()=>mrac.checkState({...state,view:[0,100]}));
 assert.throws(()=>mrac.checkState({...state,parameters:{...state.parameters,pd:[0,0,0]}}));
});

test('DFT reproduces seeded synthetic input and never serializes imported samples',async()=>{
 const state={mode:'synthetic',parameters:dftPresets.example2,view:'half',showSamples:true,selectedK:10,preset:'example2',maxFrequency:50,
 scales:{time:{ref:[-3,3],cur:[-4,4]},amp:{ref:[0,2],cur:[0,3]}}};
 const restored=await roundTrip('dft-spectrum',dft.checkState,state);
 assert.deepEqual(dft.simulate(restored.parameters),dft.simulate(state.parameters));
 assert.throws(()=>dft.checkState({...state,mode:'data',values:[1,2,3]}));
 assert.throws(()=>dft.checkState({...state,selectedK:10000}));
});
