import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateLegacyState} from '../assets/js/legacy-app-state.js';
import {appStateHash,readAppState} from '../assets/js/app-state.js';

test('legacy schema accepts and copies exact JSON fields, without coercion', async () => {
  const schema={parameters:{vin:{range:[5,100]}},mode:['sw','avg'],enabled:'boolean'};
  const state={parameters:{vin:60},mode:'sw',enabled:true};
  const clean=validateLegacyState(state,schema);
  assert.deepEqual(clean,state);
  assert.notEqual(clean.parameters,state.parameters);
  for(const invalid of [
    {...state,parameters:{vin:Infinity}}, {...state,parameters:{vin:'60'}},
    {...state,parameters:{vin:101}}, {...state,parameters:{vin:60,other:1}},
    {...state,mode:'other'}, {...state,enabled:1}, {...state,extra:0},
    {...state,parameters:null}, {...state,parameters:[]}, JSON.parse('{"parameters":{"vin":60},"mode":"sw","__proto__":true}')
  ]) assert.throws(()=>validateLegacyState(invalid,schema),RangeError);
  const app={id:'buck-steady',version:1,check:s=>validateLegacyState(s,schema),read:()=>state};
  const hash=appStateHash(app);
  assert.deepEqual(await readAppState(app,hash.now),state);
  assert.deepEqual(await readAppState(app,await hash.short),state);
});
test('all nine archived simulations have explicit adapters and offline wrapper dependency', async()=>{
  const root=new URL('../',import.meta.url);
  const {files}=JSON.parse(await readFile(new URL('docs/provenance.json',root)));
  const manifest=JSON.parse(await readFile(new URL('data/offline-manifest.json',root)));
  assert.equal(files.length,9);
  for(const f of files){
    const html=await readFile(new URL(f.integrated,root),'utf8');
    assert.match(html,/window\.eevlLegacyState\s*=/);
    assert.ok(manifest.simulators[f.id].files.includes('assets/js/legacy-app-state.js'),f.id);
  }
});
