// Real-browser check of the command widgets in the FastSim (slider, button): Interact mode of the shared Canvas, commands of a live run, pause, restart.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-commands-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model commands_demo
  netlist
    S1 = cmd_slider(y=x, caption='gain', min=0, max=10, step=1, initial=1)
    B1 = cmd_button(y=b, caption='go')
    G = gain(u=x, y=y, K=2)
    D1 = display(u=y, caption='y = 2x', decimals=0)
    D2 = display(u=b, caption='b', decimals=0)
  end
  simulation = transient(tStop=300, dt=1e-5, decimation=30000)
  layout
    S1 = place(x=40, y=60)
    B1 = place(x=40, y=160)
    G = place(x=260, y=60)
    D1 = place(x=420, y=60)
    D2 = place(x=420, y=160)
  end
  wires
    W1 = wire(S1.y, G.u)
    W2 = wire(G.y, D1.u)
    W3 = wire(B1.y, D2.u)
  end
end
`;
const face = (id) => `document.querySelector('#canvas [data-widget-face=${J(id)}]')`;
const texts = (id) => ev(`[...${face(id)}.querySelectorAll('text')].map(t=>t.textContent)`);
const rect = (id) => ev(`(()=>{const r=${face(id)}.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
const click = async (x, y, hold = 0) => { await mouse('mouseMoved', x, y, {buttons: 0}); await mouse('mousePressed', x, y); if (hold) await sleep(hold); await mouse('mouseReleased', x, y); };
const running = () => ev(`document.querySelector('#run-sim').disabled`);

try {
  await size(1366, 850);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.setItem('eevl-fast-sim-live','1')}catch{}`});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '');
  await ev(`${T}.openModelText(${J(MODEL)},'c.evlm')`);
  await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 4, 'four widgets drawn');
  const types = await ev(`${T}.doc.state.components.map(c=>c.type).join()`);
  assert.match(types, /cmd_slider,cmd_button/, types);

  // the palette offers the commands in the Widgets category
  assert.ok(await ev(`[...document.querySelectorAll('.fs-cat-name')].some(n=>n.textContent==='Widgets')`), 'category Widgets');

  // Interact mode: the toggle is in the toolbar; before a run the commands are disabled and say why
  assert.equal(await ev(`document.querySelector('#canvas-mode').dataset.mode`), 'edit');
  await ev(`document.querySelector('#canvas-mode').click()`);
  assert.equal(await ev(`document.querySelector('#canvas-mode').dataset.mode`), 'interact');
  let r = await rect('S1');
  await click(r.x + r.w * 0.8, r.y + r.h * 0.7);
  assert.ok((await texts('S1')).some((t) => t.startsWith('1')), `value untouched while stopped: ${await texts('S1')}`);
  assert.match(await ev(`document.querySelector('#run-status')?.textContent||''`), /Interact mode|live run/i);
  await shot('01-stopped-interact');

  // a live run (real time): the slider commands the gain
  await ev(`${T}.runSimulation()`);
  await wait(running, 'run started');
  await sleep(700);
  r = await rect('S1');
  await click(r.x + r.w * 0.8, r.y + r.h * 0.65);
  await wait(async () => { const t = await texts('S1'); return t.some((x) => /^[5-9]/.test(x) && Number(x.replace(/[^\d.]/g, '')) >= 5); }, 'slider shows the new value');
  const shown = Number((await texts('S1')).find((x) => /^\d/.test(x)).replace(/[^\d.]/g, ''));
  await wait(async () => (await texts('D1')).some((x) => Number(x) === 2 * shown), `display follows: 2 x ${shown}`);
  await shot('02-live-command');

  // a button: press and release are two events, the display sees the 1 while it is held
  const rb = await rect('B1');
  await mouse('mouseMoved', rb.x + rb.w / 2, rb.y + rb.h / 2, {buttons: 0});
  await mouse('mousePressed', rb.x + rb.w / 2, rb.y + rb.h / 2);
  await wait(async () => (await texts('D2')).includes('1'), 'display shows 1 while pressed');
  await mouse('mouseReleased', rb.x + rb.w / 2, rb.y + rb.h / 2);
  await wait(async () => (await texts('D2')).includes('0'), 'display back to 0 after release');

  // pause freezes the commands
  await ev(`document.querySelector('#pause-sim').click()`);
  await sleep(300);
  r = await rect('S1');
  const before = await texts('S1');
  await click(r.x + r.w * 0.2, r.y + r.h * 0.65);
  assert.deepEqual(await texts('S1'), before, 'a paused run does not take commands');
  await ev(`document.querySelector('#pause-sim').click()`);

  // end of the run: commands are logged with their effective step, and the widget returns to the initial value
  await wait(async () => !(await running()), 'run finished', 40000);
  const log = await ev(`JSON.stringify(window.__fastSimLastResult.inputLog||null)`);
  const entries = JSON.parse(log);
  assert.ok(entries && entries.length >= 3, `command log: ${log}`);
  assert.ok(entries.every((e) => Number.isInteger(e.step) && Number.isFinite(e.t) && e.id), 'step and instant recorded');
  const edges = entries.filter((e) => e.id === 'B1');
  assert.deepEqual(edges.map((e) => e.value), [1, 0]);
  assert.ok(edges[1].step > edges[0].step, 'press and release at different steps');
  assert.ok((await texts('S1')).some((t) => t.startsWith('1')), `initial value after the run: ${await texts('S1')}`);

  assert.deepEqual(runtimeErrors, [], `no console errors: ${runtimeErrors.join('\n')}`);
  console.log('Command widgets in the FastSim: passed.');
} finally { await page.close(); }
