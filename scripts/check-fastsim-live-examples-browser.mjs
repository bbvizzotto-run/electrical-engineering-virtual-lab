// Real-browser check of the FastSim examples with command widgets: opened as a new reader would, ▶ alone starts a live
// run, the controls move the instruments, and no other model (nor the choice kept in the browser) changes.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-live-examples-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const J = JSON.stringify, T = 'window.__fastSimTest';
const face = (w) => `document.querySelector('#canvas [data-widget-face="${w}"]')`;
const texts = (w) => ev(`[...${face(w)}.querySelectorAll('text')].map((t) => t.textContent)`);
const number = async (w) => Number((await texts(w)).find((t) => /^-?\d+(\.\d+)?$/.test(t)) ?? NaN);
const mouse = (type, x, y, buttons) => cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons, clickCount: 1});
/** Presses a widget at a fraction of its box, and drags to another one when `to` is given. */
async function operate(w, from, to = from) {
  const [l, t, width, height] = await ev(`((r) => [r.left, r.top, r.width, r.height])(${face(w)}.getBoundingClientRect())`), at = (f) => [l + width * f[0], t + height * f[1]];
  await mouse('mouseMoved', ...at(from), 0); await mouse('mousePressed', ...at(from), 1);
  for (let i = 1; i <= 6; i++) await mouse('mouseMoved', ...at([0, 1].map((k) => from[k] + (to[k] - from[k]) * i / 6)), 1);
  await mouse('mouseReleased', ...at(to), 0);
}
const settings = () => ev(`({continuous: document.getElementById('sim-continuous').checked, realtime: document.getElementById('sim-realtime').checked, mode: document.getElementById('canvas-mode').dataset.mode})`);
const kept = () => ev("['live', 'continuous', 'realtime', 'window'].map((k) => localStorage.getItem('eevl-fast-sim-' + k))");
const LIVE = {continuous: true, realtime: true, mode: 'interact'}, READER = {continuous: false, realtime: false, mode: 'edit'};

const cases = {
  'buck-live': async () => {
    await wait(async () => Math.abs(await number('DV') - 23.3) < 0.5, 'the output voltage at 50 %');
    await operate('KD', [0.5, 0.5], [0.5, 0.1]);
    await wait(async () => await number('DV') > 27, 'the knob raises the output voltage');
    const before = await number('DI'); await operate('SX', [0.5, 0.55]);
    await wait(async () => await number('DI') > before + 3, 'the extra load raises the current');
  },
  'inverter-motor-live': async () => {
    await wait(async () => Math.abs(await number('DSP1') - 100) < 1, 'the speed at the initial reference', 60000);
    await operate('XY1', [0.8, 0.5]);
    const wanted = await wait(async () => { const [x] = (await texts('XY1')).at(-1).split(',').map(Number); return x > 120 && x; }, 'a reference above 120 rad/s');
    await wait(async () => Math.abs(await number('DSP1') - wanted) < 1, 'the motor follows the reference', 60000);
  },
  'pv-generator-live': async () => {
    await wait(async () => Math.abs(await number('DP') - 504) < 5, 'the power at 1000 W/m2');
    await operate('SG', [0.4, 0.65]);
    await wait(async () => await number('DP') < 250, 'less irradiance, less power');
  },
  'widgets-xy': async () => {
    const path = () => ev(`[...${face('XY')}.querySelectorAll('path, polyline')].map((p) => p.getAttribute('d') ?? p.getAttribute('points') ?? '').sort((a, b) => b.length - a.length)[0]`);
    const extent = async () => { const n = [...(await path()).matchAll(/-?\d+(?:\.\d+)?/g)].map(Number), xs = n.filter((_, i) => i % 2 === 0); return Math.max(...xs) - Math.min(...xs); };
    await wait(async () => (await path()).length > 200, 'the path of the vector');
    await sleep(300); const circle = await extent();
    await operate('H5', [0.8, 0.65]);
    await wait(async () => Math.abs(await extent() - circle) > 0.05 * circle, 'the fifth harmonic changes the path');
  },
};

try {
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: "try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');}catch{}"});
  await size(1500, 950);
  const live = EXAMPLES.filter((e) => e.run).map((e) => e.id);
  assert.deepEqual(live, Object.keys(cases), 'every example that runs live is checked');
  for (const id of live) {
    await page.navigate(`/experiments/fast-sim/index.html?example=${id}&test=1`);
    await wait(() => ev(`document.documentElement.dataset.ready === '1' && document.querySelectorAll('#canvas [data-widget-face]').length > 0`), `${id} open`, 60000);
    assert.deepEqual(await settings(), LIVE, `${id}: ready to run live`);
    await sleep(500);   // the view settles
    await ev("(document.getElementById('run-sim').click(), true)");
    await wait(() => ev(`${T}.commandsOn`), `${id}: ▶ starts a live run`, 60000);
    await cases[id]();
    await wait(() => ev(`(${T}.figures.exportState()?.figures?.[0]?.spec.axes[0].traces[0].y.length ?? 0) > 1`), `${id}: the live figure`);
    await shot(id);
    await ev("(document.getElementById('stop-sim').click(), true)");
    await wait(() => ev(`!${T}.commandsOn`), `${id}: stopped`);
    assert.deepEqual(await kept(), [null, null, null, null], `${id}: the choice of the reader is not touched`);
    console.log(`PASS  ${id}: ▶ alone runs it live and the controls work`);
  }
  // Another model beside it runs as the reader chose, and coming back to the example finds it as it was left.
  await ev(`(${T}.openModelText(${J(`evlm 1
model plain
  netlist
    S1 = cmd_slider(y=x, initial=1)
    D1 = display(u=x)
  end
  simulation = transient(tStop=0.01, dt=1e-5)
end
`)}, 'plain.evlm'), true)`);
  await wait(() => ev(`!!${face('S1')}`), 'the other model');
  assert.deepEqual(await settings(), READER, 'another model keeps the choice of the reader, even with commands');
  await ev("(document.getElementById('run-sim').click(), true)");
  await wait(() => ev('!!window.__fastSimLastResult'), 'an ordinary run, which ends');
  const tab = (i) => ev(`(document.querySelectorAll('.eev-tab')[${i}].click(), true)`);
  await tab(0);
  assert.deepEqual(await settings(), LIVE, 'back in the example');
  await ev("(document.getElementById('sim-realtime').click(), true)");
  await tab(1); assert.deepEqual(await settings(), READER);
  await tab(0); assert.deepEqual(await settings(), {...LIVE, realtime: false}, 'what was changed in the tab of the example stays there');
  assert.deepEqual(await kept(), [null, null, null, null]);
  // Edit or Interact, too: what the reader chose in the other model is there after a visit to an example, open already or opened now.
  await tab(1); await ev("(document.getElementById('canvas-mode').click(), true)");
  assert.equal((await settings()).mode, 'interact');
  await tab(0); await ev("(document.getElementById('canvas-mode').click(), true)"); assert.equal((await settings()).mode, 'edit', 'the example in Edit');
  await tab(1); assert.deepEqual(await settings(), {...READER, mode: 'interact'}, 'the other model still in Interact');
  await tab(0); assert.equal((await settings()).mode, 'edit', 'and the example still in Edit'); await tab(1);
  await ev(`(${T}.openExample('widgets-xy'), true)`);
  await wait(() => ev(`!!${face('XY')}`), 'another example from the model in Interact'); assert.deepEqual(await settings(), LIVE);
  await tab(1); assert.deepEqual(await settings(), {...READER, mode: 'interact'}, 'the mode of the reader after an example opened from it');
  await ev("(document.getElementById('canvas-mode').click(), true)");
  // The analysis chosen in another model does not reach the example, and comes back with that model.
  await tab(1); await ev("((s) => { s.value = 'op'; s.dispatchEvent(new Event('change', {bubbles: true})); return true; })(document.getElementById('sim-type'))");
  const analysis = () => ev("document.getElementById('sim-type').value");
  assert.equal(await analysis(), 'op'); await tab(0); assert.equal(await analysis(), 'tran', 'the example runs in time');
  await tab(1); assert.equal(await analysis(), 'op', 'the analysis of the reader');
  console.log('PASS  the other models and the choice of the reader do not change');
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join('\n'));
} finally {
  await page.close();
}
