// Real browser: Timer mode icons, domain, inherited Ts/readout and translations.
// CHROME=/usr/bin/chromium EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-timer-browser.mjs --shots=/tmp/eevl-timer
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';
const page=await launchPage({shots:process.argv.find(a=>a.startsWith('--shots='))?.slice(8)});
const {ev,wait,size,shot,runtimeErrors}=page;
const T='window.__fastSimTest',J=JSON.stringify;
const model=`evlm 1
model timer_ui
netlist
 U = step(y=u,t0=0.0001,before=0,after=1)
 A = sampler(u=u,y=s,Ts=0.000013)
 TM = timer(u=s,y=y,mode='ton',domain='continuous',T=0.00005,Ts=0.000013)
 P = probe(u=y,name='y')
end
simulation = transient(dt=0.00001,tStop=0.001,switchingEvents=true)
end
`;
const root='.eev-inspector';
const click=field=>ev(`document.querySelector(${J(root+' [data-field="'+field+'"]')}).click()`);
try {
  await size(1366,850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(()=>ev("document.documentElement.dataset.ready==='1'"),'ready');
  for(const [lang,rounded] of [['pt-BR','Duração arredondada'],['en','Rounded duration'],['es','Duración redondeada']]){
    await ev(`(()=>{const s=document.querySelector('#language');s.value=${J(lang)};s.dispatchEvent(new Event('change'));return true})()`);
    await ev(`${T}.openModelText(${J(model)},'timer_ui.evlm')`);
    await wait(()=>ev(`${T}.doc.state.components.some(c=>c.id==='TM')`),'timer model');
    await ev(`(()=>{${T}.view.selectComponents(['TM']);${T}.view.inspector.show('TM');return true})()`);
    const props=await ev(`(()=>{const r=document.querySelector('${root}'),m=r.querySelector('.eev-kind-row'),d=r.querySelector('.eev-segmented');return {icons:[...m.querySelectorAll('[role=radio]')].map(b=>[b.dataset.choice,!!b.querySelector('svg'),b.getAttribute('aria-label')]),above:m.getBoundingClientRect().bottom<=d.getBoundingClientRect().top,tsVisible:!!r.querySelector('[data-param=Ts]')?.getBoundingClientRect().height}})()`);
    assert.deepEqual(props.icons.map(x=>x.slice(0,2)),[['ton',true],['tof',true],['tp',true]]);
    assert.ok(props.above); assert.equal(props.tsVisible,false);
    assert.ok(props.icons.every(x=>x[2].length>3));
    await shot(lang+'-continuous');
    await click('icon:mode:tp');
    await wait(()=>ev(`${T}.doc.state.components.find(c=>c.id==='TM').params.mode==='tp'`),'TP');
    await click('seg:domain:discrete');
    await wait(()=>ev(`${T}.doc.state.components.find(c=>c.id==='TM').params.domain==='discrete'`),'discrete');
    const note=()=>ev(`[...document.querySelectorAll('${root} .eev-field-computed')].find(e=>e.textContent.includes('N = '))?.textContent`);
    await wait(async()=>String(await note()).includes('N = 4'),'effective duration');
    assert.ok((await note()).includes(rounded),await note());
    await shot(lang+'-discrete');
    await click('inherit-Ts');
    await wait(()=>ev(`String(${T}.doc.state.components.find(c=>c.id==='TM').params.Ts)==='-1'`),'inherited Ts');
    assert.ok((await note()).includes('N = 4'));
    await click('seg:domain:continuous');
    await wait(()=>ev(`${T}.doc.state.components.find(c=>c.id==='TM').params.domain==='continuous'`),'continuous');
    assert.ok(!await ev(`[...document.querySelectorAll('${root} .eev-field-computed')].some(e=>e.textContent.includes('N = ')&&!e.hidden)`));
    console.log('PASS '+lang+' — icons, order, domain, rounding and inheritance');
  }
  assert.deepEqual(runtimeErrors,[]);
} finally {await page.close();}
