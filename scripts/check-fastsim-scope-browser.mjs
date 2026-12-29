// Real-browser check of the oscilloscope widget in the FastSim: trigger, held screen, Single, pause, the raw samples at the end.
// Usage: EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-scope-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const {ev, wait, size, shot, runtimeErrors, cdp, sleep, ...page} = await launchPage({shots});
const T = 'window.__fastSimTest', J = JSON.stringify;
const model = (tStop) => `evlm 1
model scope_demo
  netlist
    M = constant(y=m, value=0.3)
    CR = carrier(y=c, f=1000, min=0, max=1)
    PW = pwm(m=m, c=c, g=g, gn=gn)
    F = tf(u=g, y=v, num='[1]', den='[3e-4 1]')
    X = mux(u1=g, u2=v, y=x, n=2)
    O1 = scope(u=x, caption='PWM', window=0.004, trigMode='normal', trigLevel=0.5, trigPos=25, depth=0.02)
    O2 = scope(u=v, caption='single', window=0.004, trigMode='single', trigLevel=0.3)
    O3 = scope(u=v, caption='free', window=0.004)
    O4 = scope(u=v, caption='never', window=0.004, trigMode='normal', trigLevel=9)
  end
  simulation = transient(tStop=${tStop}, dt=1e-6, decimation=1000)
end
`;
const XY = `evlm 1
model xy_demo
  netlist
    A = sine(y=a, amp=1, f=50)
    B = sine(y=b, amp=1, f=100, phase=90)
    C = sine(y=c, amp=2, f=50, phase=90)
    O1 = xyscope(x=a, y=b, caption='1:2', window=0.02, xlabel='i', ylabel='v')
    O2 = xyscope(x=a, y=c, caption='equal', window=0.02, equal=true)
  end
  simulation = transient(tStop=500, dt=1e-5, decimation=100)
end
`;
const face = (id) => `document.querySelector('#canvas [data-widget-face=${J(id)}]')`;
const lines = (id) => ev(`[...${face(id)}.querySelectorAll('polyline')].map(p=>p.getAttribute('points'))`);
const dot = (id) => ev(`${face(id)}.querySelector('circle')?.getAttribute('fill')||''`);
const rect = (id) => ev(`(()=>{const r=${face(id)}.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
const press = async (id) => {   // the button in the lower right corner
  const r = await rect(id), at = {x: r.x + r.w * 0.9, y: r.y + r.h * 0.9, button: 'left', clickCount: 1};
  await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', buttons: 1, ...at}); await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', buttons: 0, ...at});
};
const state = (id) => ev(`(()=>{const s=${T}.scopes.get(${J(id)});return s&&{state:s.state,frozen:s.frozen,n:s.view?.n??0,t1:s.view?.t1??0}})()`);
const running = () => ev(`document.querySelector('#run-sim').disabled`);

// the action of the context menu of a scope: the same as the button of the Inspector
const act = async (id, act) => { await ev(`${T}.view.selectComponents([${J(id)}]);${T}.view.inspector.show(${J(id)})`); await wait(() => ev(`!!document.querySelector('[data-act=${J(act)}]')`), 'the buttons of the scope'); await ev(`document.querySelector('[data-act=${J(act)}]').click()`); };
const figs = () => ev(`${T}.figures.exportState().figures.map(f=>{const s=f.spec??f;return {id:s.id,xlim:s.axes[0].xlim,title:s.axes[0].title,names:s.axes[0].traces.map(t=>t.name),n:s.axes[0].traces[0].x.length,from:s.axes[0].traces[0].x[0],to:s.axes[0].traces[0].x.at(-1)}})`);

try {
  await size(1366, 850);
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.setItem('eevl-fast-sim-live','1')}catch{}`});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  await ev(`${T}.openModelText(${J(model(900))},'s.evlm')`);
  await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 4, 'four scopes drawn');
  await ev(`document.querySelector('#canvas-mode').click()`);
  await ev(`${T}.runSimulation()`); await wait(async () => (await state('O1'))?.n > 2, 'the trigger closes windows');

  // stable picture: every window has the edge at the same place, so the trace of the gate does not move between captures
  const a = await lines('O1'); assert.equal(a.length, 2, 'one line per channel');
  const n = (await state('O1')).n; await wait(async () => (await state('O1')).n > n + 5, 'new captures');
  const xs = (s) => s.split(' ').map((q) => Number(q.split(',')[0])), edge = (s) => { const p = s.split(' ').map((q) => q.split(',').map(Number)); const i = p.findIndex((q, k) => k && q[1] < p[k - 1][1] - 20 && q[0] > 45); return p[i][0]; };
  const b = await lines('O1'); assert.ok(Math.abs(edge(a[0]) - edge(b[0])) <= 0.6, `still picture: ${edge(a[0])} ${edge(b[0])}`); assert.ok(Math.max(...xs(b[0])) > 150, 'the trace reaches the right side');
  await shot('01-running');

  // hold: the picture stays while the acquisition goes on; release: it follows again
  const free0 = await lines('O3'); await wait(async () => (await lines('O3'))[0] !== free0[0], 'free run moves');
  await press('O3'); assert.equal((await state('O3')).frozen, true); const held = await lines('O3'), t1 = (await state('O3')).t1; assert.match(await dot('O3'), /red/);
  await wait(async () => (await state('O3')).t1 > t1, 'the acquisition goes on'); assert.deepEqual(await lines('O3'), held);
  await press('O3'); await wait(async () => (await lines('O3'))[0] !== held[0], 'released');

  // single: stops with its picture; the button arms it again
  assert.equal((await state('O2')).state, 'stopped'); assert.equal((await state('O2')).n, 1); assert.match(await dot('O2'), /red/);
  await press('O2'); await wait(async () => (await state('O2')).n === 2, 'armed again, one more'); await wait(async () => (await state('O2')).state === 'stopped', 'stopped again');
  // no trigger: the last window is shown, with the dot of who waits
  assert.equal((await state('O4')).n, 0); assert.equal((await lines('O4')).length, 1); assert.match(await dot('O4'), /muted/);
  // the keyboard holds it too, also with the run paused
  await ev(`document.querySelector('#pause-sim').click()`); await sleep(200);
  await ev(`${face('O1')}.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`); assert.equal((await state('O1')).frozen, true); await shot('02-paused-held');
  // the held interval as a figure during the run: its raw samples come from the Worker; the depth (0.02 s) still has it or the picture says it is reduced
  const shown = await ev(`(()=>{const v=${T}.scopes.get('O1').still;return {t0:v.t0,t1:v.t1}})()`);
  await act('O1', 'scope-figure'); await wait(async () => (await figs()).some((f) => f.title === 'PWM'), 'figure of the held screen');
  const live = (await figs()).find((f) => f.title === 'PWM'); assert.deepEqual(live.names, ['O1(1)', 'O1(2)']); assert.ok(live.from >= shown.t0 - 2e-6 && live.to <= shown.t1 + 2e-6 && live.to - live.from > 0.0039 && live.xlim[0] === shown.t0 && live.xlim[1] === shown.t1, J({live, shown}));
  await ev(`document.querySelector('#stop-sim').click()`); await wait(async () => !(await running()), 'stopped');
  await wait(() => ev(`!!${T}.scopeData`), 'the samples of the stopped run'); assert.ok(await ev(`${T}.scopeData.O1.stored.t.length`) > 15000, 'every step of the stored time');
  assert.equal((await lines('O1')).length, 2, 'the picture stays after the run'); assert.equal(await dot('O1'), '', 'without the button');

  // a finished run, not live: the picture and the raw samples of every step
  await ev(`${T}.openModelText(${J(model(0.05))},'f.evlm')`); await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 4, 'second model');
  await ev(`${T}.runSimulation()`); await wait(() => ev(`!!window.__fastSimLastResult`), 'finished', 60000);
  const d = await ev(`(()=>{const q=${T}.scopeData.O1;return {ch:q.channels,n:q.stored.t.length,from:q.stored.t[0],to:q.stored.t[q.stored.t.length-1],inResult:'instruments' in window.__fastSimLastResult}})()`);
  assert.deepEqual(d.ch, ['O1(1)', 'O1(2)']); assert.ok(d.n >= 20000, `${d.n} raw samples`); assert.ok(Math.abs(d.to - 0.05) < 1e-9 && d.from <= 0.03 + 1e-6); assert.equal(d.inResult, false);
  assert.equal((await lines('O1')).length, 2); await shot('03-finished');
  // Stop with the report that carries the first capture still on its way (kept from the page here): the samples and the last screen come all the same
  await ev(`${T}.openModelText(${J(model(900))},'e.evlm')`); await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 4, 'third model');
  await ev(`(()=>{const W=window.Worker;window.Worker=class extends W{set onmessage(f){super.onmessage=(e)=>{if(e.data?.type==='instruments'){if(e.data.list.some((i)=>i.id==='O1'&&i.capture))window.__held=true;return}if(e.data?.type==='progress'||e.data?.type==='chunk')window.__steps=true;f(e)}}};window.__restoreWorker=()=>{window.Worker=W}})()`);
  await ev(`${T}.runSimulation()`); await wait(() => ev(`!!window.__steps&&!!window.__held`), 'the run has taken steps and sent a capture'); assert.equal(await state('O1'), undefined);
  await ev(`document.querySelector('#stop-sim').click()`); await wait(() => ev(`!!${T}.scopeData?.O1`), 'samples without any report'); assert.ok(await ev(`${T}.scopeData.O3.stored.t.length`) > 1000); assert.equal((await lines('O1')).length, 2, 'the last screen'); await ev(`window.__restoreWorker()`);
  await ev(`${T}.openModelText(${J(model(0.05))},'g.evlm')`); await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 4, 'fourth model');
  await ev(`window.__fastSimLastResult=null;${T}.runSimulation()`); await wait(() => ev(`!!window.__fastSimLastResult`), 'finished again', 60000);
  // figure and CSV of the finished run
  await act('O3', 'scope-figure'); await wait(async () => (await figs()).some((f) => f.title === 'free'), 'figure of the last window');
  const f3 = (await figs()).find((f) => f.title === 'free'); assert.ok(f3.n >= 3999 && f3.n <= 4002, `${f3.n} samples: every step of 4 ms`); assert.ok(Math.abs(f3.to - 0.05) < 1e-9); assert.ok(Math.abs(f3.xlim[0] - 0.046) < 1e-9 && Math.abs(f3.xlim[1] - 0.05) < 1e-9, J(f3.xlim));
  await ev(`(()=>{const make=URL.createObjectURL;window.__csv=null;URL.createObjectURL=(b)=>{b.text().then(t=>{window.__csv=t});return make.call(URL,b)}})()`);
  await act('O1', 'scope-csv'); await wait(() => ev(`!!window.__csv`), 'CSV'); const csv = await ev(`(()=>{const l=window.__csv.trim().split('\\n');return {head:l[0],n:l.length-1}})()`);
  assert.equal(csv.head, 't,O1(1),O1(2)'); assert.equal(csv.n, d.n); await shot('04-figure');
  // XY scope: the path during the run, held, and as a figure of matched pairs
  await ev(`${T}.view.inspector.hide()`);   // it lies over the Canvas
  await ev(`${T}.openModelText(${J(XY)},'xy.evlm')`); await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 2, 'XY model');
  await ev(`${T}.runSimulation()`); await wait(async () => (await state('O1'))?.t1 > 0.05, 'the path is live'); const path1 = await lines('O1'); assert.ok(path1.length >= 1 && path1[0].split(' ').length > 100);
  // whatever the placement, the instrument reads the right way up: the opening of the parabola is down, and the title above it
  const upright = () => ev(`(()=>{const f=${face('O1')},l=f.querySelector('polyline'),m=l.getScreenCTM(),t=[...f.querySelectorAll('text')].find(e=>e.textContent==='1:2').getBoundingClientRect(),b=l.getBoundingClientRect();return {m:[m.a,m.b,m.c,m.d].map(v=>Math.sign(Math.round(v*100))).join(),above:t.bottom<=b.top+2}})()`);
  const O1 = `${T}.doc.getComponent('O1')`; assert.deepEqual(await upright(), {m: '1,0,0,1', above: true}, `placement: ${await ev(`${O1}.rotation+' '+${O1}.mirror`)}`);
  await press('O1'); assert.equal((await state('O1')).frozen, true); const still = await lines('O1'); await sleep(400); assert.deepEqual(await lines('O1'), still); await shot('05-xy-running');
  await press('O1'); assert.equal((await state('O1')).frozen, false);
  await ev(`document.querySelector('#stop-sim').click()`); await wait(() => ev(`!!${T}.scopeData?.O1`), 'the samples of the XY scope');
  await act('O1', 'scope-figure'); await wait(async () => (await figs()).some((f) => f.title === '1:2'), 'XY figure');
  const err = await ev(`(()=>{const f=${T}.figures.exportState().figures.map(f=>f.spec??f).find(s=>s.axes[0].title==='1:2').axes[0],t=f.traces[0];return {n:t.x.length,e:Math.max(...t.x.map((v,i)=>Math.abs(t.y[i]-(1-2*v*v)))),x:f.xlabel}})()`);
  assert.ok(err.n > 1000 && err.e < 1e-9, J(err)); assert.match(err.x, /^i/); await shot('06-xy-figure');
  assert.deepEqual(runtimeErrors, [], `no console errors: ${runtimeErrors.join('\n')}`);
  console.log('Oscilloscope in the FastSim: passed.');
} finally { await page.close(); }
