import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchPage} from './lib/browser-page.mjs';
const page=await launchPage(), {ev,wait,runtimeErrors}=page;
const T='window.__fastSimTest';
// the button follows the state at the next frame: a click before that finds it disabled and does nothing
const runChosen=async()=>{await wait(()=>ev("(()=>{const b=document.querySelector('#scn-run');return !!b&&!b.disabled})()"),'run button enabled');await ev("document.querySelector('#scn-run').click()");};
try{
  await page.size(1440,900);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(()=>ev("document.documentElement.dataset.ready==='1'"),'ready');
  const src=readFileSync(new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm',import.meta.url),'utf8');
  await ev(`${T}.openModelText(${JSON.stringify(src)},'ieee33.evlm')`);
  await ev("document.querySelector('#tab-scenarios').click()");
  await wait(()=>ev("document.querySelectorAll('.fs-scn').length===33"),'33 scenarios');
  // the number of threads next to the button: the default is what runs (threads - 1, up to 8), at most threads - 1; the person may lower it
  const th=await ev("(()=>{const f=document.querySelector('#scn-threads');return {v:+f.value,max:+f.max,min:+f.min,hw:navigator.hardwareConcurrency}})()");
  assert.equal(th.max,Math.max(1,th.hw-1));assert.equal(th.v,th.max);   // the browser says 8 GB or more here: nothing reduces the number
  await ev("(()=>{const f=document.querySelector('#scn-threads');f.value='2';f.dispatchEvent(new Event('change',{bubbles:true}))})()");
  assert.equal(await ev("+document.querySelector('#scn-threads').value"),Math.min(2,th.max));
  await ev("(()=>{const f=document.querySelector('#scn-threads');f.value='99';f.dispatchEvent(new Event('change',{bubbles:true}))})()");
  assert.equal(await ev("+document.querySelector('#scn-threads').value"),th.max);
  await ev("(()=>{const f=document.querySelector('#scn-threads');f.value='2';f.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await runChosen();
  await wait(()=>ev(`!${T}.scenarioState().running && ${T}.scnResults.size===33`),'batch with 2 threads',60000);
  // Stop in the middle and run again: the second batch ends with every scenario (no time limit or Worker of the first is left)
  await ev(`${T}.scnResults.clear?.()`);
  await runChosen();await wait(()=>ev("!document.querySelector('#stop-sim').hidden"),'running');
  await ev("document.querySelector('#stop-sim').click()");await wait(()=>ev(`!${T}.scenarioState().running`),'stopped');
  await runChosen();
  await wait(()=>ev(`!${T}.scenarioState().running && ${T}.scnResults.size===33`),'batch after Stop',60000);
  await ev(`${T}.scnResults.clear?.()`);
  await ev(`${T}.scenarioActions.runSelected(${T}.scenarioState().scenarios.map(s=>s.name));true`);
  await wait(()=>ev(`!${T}.scenarioState().running && ${T}.scnResults.size===33`),'batch finished',60000);
  const actual=await ev(`${T}.scenarioState().scenarios.map(s=>{const m=${T}.scnResults.get(s.name).msg;return [s.name,m?.type,m?.results[0].buses.filter(b=>b.live).length,m?.results[0].totals.load.P]})`);
  assert.deepEqual(actual[0],['base','flowResult',33,3715000]);
  assert.deepEqual(actual[1],['n1_1_2','flowResult',1,0]);
  assert.ok(actual.every(a=>a[1]==='flowResult'));
  // N-1 panel: table of the 33 cases, ranking and the three charts; unavailable values are not zeros
  await ev("document.querySelector('#sep-n1').open=true");
  await wait(()=>ev("!document.querySelector('#sep-n1').hidden && document.querySelectorAll('#sep-n1 tbody tr').length===33"),'N-1 table');
  assert.equal(await ev("document.querySelectorAll('#sep-n1 svg.fs-n1-chart').length"),3);
  assert.equal(await ev("document.querySelectorAll('#sep-n1 .fs-n1-rank rect').length"),32);
  const first=await ev("[...document.querySelectorAll('#sep-n1 tbody tr')[1].children].map(td=>td.textContent)");
  assert.match(first[1],/LN1_2/); assert.match(first[2],/^1\/33$/);
  const rank=await ev("document.querySelector('#sep-n1 .fs-n1-rank text').textContent");
  assert.match(rank,/1.2/,'the first line outage interrupts the most');
  await ev("document.querySelector('#sep-n1 tbody tr:nth-child(5)').click()");
  assert.equal(await ev("document.querySelector('#sep-n1 select').value"),'n1_4_5');
  await ev(`${T}.openScenario('n1_1_2')`);
  assert.equal(await ev(`${T}.scenarioState().shown`),'n1_1_2');
  await ev(`${T}.openScenario('base')`);
  assert.equal(await ev(`${T}.scenarioState().shown`),'base');
  assert.deepEqual(runtimeErrors,[]);
  console.log('PASS IEEE 33: 33 operating point workers, independent scenarios and restored results');
}finally{await page.close();}
