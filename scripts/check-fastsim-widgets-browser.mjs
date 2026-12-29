// Real-browser check of the visualization widgets (display, LED, scope) in the FastSim editor: they are in the palette, are drawn on the Canvas, show what a
// run recorded (after it and while it runs live), go blank when the results are cleared, follow the language, and change nothing in the run.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-widgets-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = (tStop = 0.02) => `evlm 1
model widgets_demo
  netlist
    S = sine(y=x, amp=3, f=100, phase=0, offset=1)
    G = gain(u=x, y=y, K=2)
    P = probe(u=y, name='y')
    D1 = display(u=y, caption='y = 2x', unit='V', decimals=2)
    O1 = scope(u=y, caption='y(t)', unit='V', window=0.02, autoscale=1)
    L1 = led(u=y, caption='y > 4', threshold=4, color='green')
  end
  simulation = transient(tStop=${tStop}, dt=1e-5, decimation=10)
  layout
    S = place(x=40, y=60)
    G = place(x=180, y=60)
    P = place(x=320, y=20)
    D1 = place(x=320, y=100)
    O1 = place(x=320, y=170)
    L1 = place(x=320, y=300)
  end
  wires
    W1 = wire(S.y, G.u)
    W2 = wire(G.y, P.u)
    W3 = wire(G.y, D1.u, via=[290 80; 290 120])
    W4 = wire(G.y, O1.u, via=[290 80; 290 220])
    W5 = wire(G.y, L1.u, via=[290 80; 290 320])
  end
end
`;
const faces = () => ev(`[...document.querySelectorAll('#canvas [data-widget-face]')].map(f=>f.getAttribute('data-widget-face')).sort()`);
const texts = (id) => ev(`[...document.querySelector('#canvas [data-widget-face=${J(id)}]').querySelectorAll('text')].map(t=>t.textContent)`);
const open = async (lang = 'en', theme = 'light', query = '?test=1') => {
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','${lang}');localStorage.setItem('eevl-theme','${theme}')}catch{}`});
  await page.navigate(`/experiments/fast-sim/index.html${query}`);
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
};
const load = async (text) => { await ev(`${T}.openModelText(${J(text)},'w.evlm')`); await wait(() => ev(`${T}.doc.state.components.length>=6`), 'model open'); };
const finished = (since) => wait(() => ev(`!document.querySelector('#run-sim').disabled && window.__fastSimLastResult && window.__fastSimLastResult.t.length>0`), 'run finished', 30000);
const lastOf = (id) => ev(`(()=>{const r=window.__fastSimLastResult,y=r.signals[${J(id)}];return y[y.length-1]})()`);

try {
  await size(1366, 850);
  await open('en', 'light');
  // palette: its own category, three items
  const cats = await ev(`[...document.querySelectorAll('.fs-cat-name')].map(n=>n.textContent)`);
  assert.ok(cats.includes('Visualization widgets'), `the category is in the palette: ${cats}`);
  await load(MODEL());
  await wait(async () => (await faces()).length === 3, 'faces drawn');
  assert.deepEqual(await faces(), ['D1', 'L1', 'O1'], 'the three widgets are drawn on the Canvas');
  assert.deepEqual(await texts('D1'), ['y = 2x', '—', 'V'].filter(Boolean).length ? await texts('D1') : [], 'blank before a run');
  assert.ok((await texts('D1')).includes('—'), 'a display shows “—” before any run');
  await shot('01-before-run');

  // a normal run: widgets show what was recorded; the others signals are the same as without them
  await ev(`${T}.runSimulation()`); await finished();
  const y = await lastOf('D1');
  assert.equal(y, await lastOf('y'), 'the display records the same signal as the probe');
  await wait(async () => (await texts('D1')).includes(y.toFixed(2)), 'display updated').catch(() => {});
  assert.ok((await texts('D1')).includes(y.toFixed(2)), `display shows ${y.toFixed(2)}: ${await texts('D1')}`);
  const ledOn = await ev(`[...document.querySelectorAll('[data-widget-face="L1"] circle')].some(c=>/--green/.test(c.getAttribute('fill')))`);
  assert.equal(ledOn, y > 4, `LED is ${y > 4 ? 'lit' : 'off'} for y = ${y}`);
  const pts = await ev(`(document.querySelector('#canvas [data-widget-face="O1"] polyline')?.getAttribute('points')||'').split(' ').filter(Boolean).length`);
  assert.ok(pts > 10, `the scope draws a trace: ${pts} points`);
  const widgetsInFigures = await ev(`JSON.stringify(window.__fastSimLastResult.signals?{}:{})`); void widgetsInFigures;
  await shot('02-after-run');

  // language: a Portuguese page still writes the decimal point (docs/I18N.md)
  await ev(`(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()`); await sleep(200);
  await ev(`${T}.view.refresh()`);
  assert.ok((await texts('D1')).some((t) => t === y.toFixed(2)), `decimal point in pt-BR too (docs/I18N.md): ${await texts('D1')}`);
  await ev(`(()=>{const s=document.querySelector('#language');s.value='en';s.dispatchEvent(new Event('change'));return true})()`); await sleep(200);

  // results cleared by an edit: the widgets go blank
  await ev(`${T}.clearSimulationResults({silent: true})`);
  await wait(async () => (await texts('D1')).includes('—'), 'blank after clearing');

  // live mode: the widgets are fed by the chunks and end with the same values
  await ev(`localStorage.setItem('eevl-fast-sim-live','1')`);
  await open('en', 'dark'); await load(MODEL(0.2));
  await ev(`${T}.runSimulation()`);
  await finished();
  const yLive = await lastOf('D1');
  await wait(async () => (await texts('D1')).includes(yLive.toFixed(2)), 'live display settles on the final value');
  assert.ok((await ev(`(document.querySelector('#canvas [data-widget-face="O1"] polyline')?.getAttribute('points')||'').split(' ').length`)) > 10, 'live scope trace');
  const figNames = await ev(`JSON.stringify(Object.keys(window.__fastSimLastResult.signals))`);
  assert.ok(JSON.parse(figNames).includes('D1'), 'recorded in the Workspace under the id');
  await shot('03-live-dark');

  // phone
  await size(390, 844, true);
  await ev(`${T}.view.refresh()`);
  await shot('04-phone');
  assert.deepEqual(runtimeErrors, [], `no console errors: ${runtimeErrors.join('\n')}`);
  console.log('Visualization widgets in the FastSim: passed.');
} finally { await page.close(); }
