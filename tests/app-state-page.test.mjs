import assert from 'node:assert/strict';
import {test} from 'node:test';
import {registerPageState} from '../assets/js/app-state-page.js';
import {appStateHash,readAppState} from '../assets/js/app-state.js';
import {lectureAppProblem,EEVL_SITE} from '../assets/js/lecture/app.js';
import * as line from '../simulators/power-systems/transmission-line/model.js';
import * as adc from '../simulators/signal-processing/adc-sampling-quantization/model.js';
import * as electro from '../simulators/electromagnetics/electrostatics/model.js';
import * as mag from '../simulators/electromagnetics/magnetostatics/model.js';
import * as magState from '../simulators/electromagnetics/magnetostatics/state.js';
import * as pv from '../simulators/renewable-energy/photovoltaic/model.js';
import {checkState as pvCheck} from '../simulators/renewable-energy/photovoltaic/project.js';
import * as siso from '../simulators/control-systems/siso/model.js';

const config=siso.serializeConfig({
  funit:'Hz',plant:{domain:'c',Ts:.1,num:'1',den:'s^2+s+1',delay:0,pade:4,fnum:'1',fden:'1'},
  ctrl:{kdb:0,sign:1,kmin:-80,kmax:80,rows:[{en:true,type:'integrator',w:1,zeta:.707}]},
  req:{os:10,tr:'',ts:'',tstep:''},dist:{T:20,dt:.001,rows:[]},
});
const cases=[
 ['transmission-line',line.checkState,{parameters:{...line.defaults,lengthKm:600},experiment:'lesson',term:'bi',representation:'pi',quantity:'current',probe:50},v=>({...v,probe:401})],
 ['adc-sampling-quantization',adc.checkState,{parameters:{...adc.defaults,bits:6},preset:'nyquist',tab:'transfer',timeRange:[-5,5]},v=>({...v,parameters:{...v.parameters,bits:100}})],
 ['electrostatics',electro.checkState,{parameters:electro.createDefaults(),preset:'dipole',probe:{x:1,y:2},view:{coordinates:'cyl',density:15,vectors:true,heat:false,lines:true,equip:false}},v=>({...v,view:{...v.view,density:1e8}})],
 ['magnetostatics',magState.checkState,{parameters:{...mag.defaults,current:32},view:{...magState.defaultView,lines:false},probe:{x:.2,y:.4}},v=>({...v,view:{...v.view,heat:'true'}})],
 ['photovoltaic-curves',pvCheck,{model:'iec',preset:'custom',parameters:{...pv.defaults,irradiance:700}},v=>({...v,parameters:{...v.parameters,series:0}})],
 ['siso-design',siso.checkState,{config,tab:'ctrl'},v=>({...v,tab:'unknown'})],
];

test('six full-page simulators use the same versioned state, no Lecture-specific schema',async()=>{
 for(const [id,check,state,invalid] of cases){
  const app={id,version:1,check,read:()=>state},hash=appStateHash(app);
  const expected=check(state);
  for(const fragment of [hash.now,await hash.short])assert.deepEqual(await readAppState(app,fragment),expected,id);
  assert.equal(lectureAppProblem({attrs:{'data-app':id,'data-app-values':JSON.stringify(hash.values)},children:[{tag:'a',attrs:{href:EEVL_SITE+'simulators/a/'},children:['t']}]}),null,id);
  assert.throws(()=>check(invalid(state)),undefined,id);
 }
});

test('full-page setup sends state on input and restores prepared parameters, not results',async()=>{
 let value=10;
 const app={id:'test-app',version:1,read:()=>({value}),check:s=>{
  if(!Number.isFinite(s?.value)||s.value<0||s.value>100)throw RangeError();
  return {value:s.value};
 },write:s=>{value=s.value;}};
 const saved=appStateHash({...app,read:()=>({value:42})}).now;
 const messages=[],document=new EventTarget(),window=new EventTarget();
 document.getElementById=()=>null;
 window.parent={postMessage:message=>messages.push(message.eevlLessonApp)};
 window.location={search:'?setup=1',hash:saved};
 const control=await registerPageState(app,{document,window});
 assert.equal(value,42);
 assert.deepEqual(messages.at(-1),{app:'test-app',mode:'state',values:{version:1,state:{value:42}}});
 value=15;document.dispatchEvent(new Event('input'));
 assert.equal(messages.at(-1).values.state.value,15);
 value=-1;control.changed();
 assert.equal(messages.at(-1).values,null);
 assert.equal(control.reset(),true);
 assert.equal(value,42);
 assert.equal(messages.at(-1).values.state.value,42);
 window.location.hash='';window.dispatchEvent(new Event('hashchange'));
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(control.reset(),false);
});
