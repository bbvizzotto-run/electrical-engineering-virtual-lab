import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchPage} from './lib/browser-page.mjs';
const page=await launchPage(), {ev,wait,runtimeErrors}=page;
const T='window.__fastSimTest';
try{
  await page.size(1440,900);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(()=>ev("document.documentElement.dataset.ready==='1'"),'ready');
  const src=readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm',import.meta.url),'utf8');
  await ev(`${T}.openModelText(${JSON.stringify(src)},'ieee33.evlm')`);
  await ev("document.querySelector('#tab-scenarios').click()");
  await wait(()=>ev("document.querySelectorAll('.fs-scn').length===33"),'33 scenarios');
  await ev(`${T}.scenarioActions.runSelected(${T}.scenarioState().scenarios.map(s=>s.name));true`);
  await wait(()=>ev(`!${T}.scenarioState().running && ${T}.scnResults.size===33`),'batch finished',60000);
  const actual=await ev(`${T}.scenarioState().scenarios.map(s=>{const m=${T}.scnResults.get(s.name).msg;return [s.name,m?.type,m?.results[0].buses.filter(b=>b.live).length,m?.results[0].totals.load.P]})`);
  assert.deepEqual(actual[0],['base','flowResult',33,3715000]);
  assert.deepEqual(actual[1],['n1_1_2','flowResult',1,0]);
  assert.ok(actual.every(a=>a[1]==='flowResult'));
  await ev(`${T}.openScenario('n1_1_2')`);
  assert.equal(await ev(`${T}.scenarioState().shown`),'n1_1_2');
  await ev(`${T}.openScenario('base')`);
  assert.equal(await ev(`${T}.scenarioState().shown`),'base');
  assert.deepEqual(runtimeErrors,[]);
  console.log('PASS IEEE 33: 33 operating point workers, independent scenarios and restored results');
}finally{await page.close();}
