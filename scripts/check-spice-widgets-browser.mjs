// Real-browser check of the visualization widgets in the EEVL Spice editor: palette, drawing, readings of the operating point and of the end of a transient, results cleared
// by an edit, configuration in the Inspector and in the netlist text.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-spice-widgets-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const H = 'window.__editorTestHook', J = JSON.stringify;
// RC charged by 10 V: 10 (1 - e^-1) = 6.32 V after one time constant; the ammeter gives the current to a widget as 1 V per A
const NET = `rc
V1 in 0 PULSE(0 10 0 1n 1n 1 2)
R1 in m 1k
VAM1 m out DC 0
HVAM1_o i 0 VAM1 1
C1 out 0 1u
RDSP1 out 0 1t
RGAU1 out 0 1t
RLED1 out 0 1t
RBAR1 i 0 1t
.tran 10u 1m
* @kind VAM1 ammeter output=1
* @kind RDSP1 w_display caption=vC unit=V decimals=2
* @kind RGAU1 w_gauge caption=vC unit=V max=10 decimals=1
* @kind RLED1 w_led caption=vC%20%3E%205 threshold=5
* @kind RBAR1 w_bar caption=i unit=A max=0.01 decimals=4
.end
`;
const text = (id) => ev(`document.querySelector('[data-widget-face="${id}"]')?.textContent ?? null`);
try {
  await size(1500, 950);
  await page.navigate('/experiments/circuit-editor/?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'editor ready');
  assert.deepEqual(await ev(`[...document.querySelectorAll('.ce-pal[data-group=widgets]')].map((b)=>[b.dataset.type,!!b.querySelector('svg'),!!b.title])`), ['w_display', 'w_led', 'w_gauge', 'w_bar'].map((t) => [t, true, true]), 'palette');
  await ev(`${H}.openNetlistText(${J(NET)},'rc.cir')`);
  await wait(() => ev(`document.querySelectorAll('#canvas [data-widget-face], svg [data-widget-face]').length>=4`), 'four faces');
  assert.match(await text('RDSP1'), /—/, 'blank before a run');

  await ev(`${H}.runOperatingPoint()`);
  await wait(async () => !/—/.test(await text('RDSP1')), 'reading of the operating point');
  assert.match(await text('RDSP1'), /0\.00/); await shot('01-operating-point');

  // the end of the transient
  await ev(`(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();return true})()`);
  await wait(async () => /6\.32/.test(await text('RDSP1')), 'reading of the end of the transient');
  assert.match(await text('RGAU1'), /6\.3/); assert.match(await text('RBAR1'), /0\.0037/);
  await shot('02-transient');

  // a change of the drawing clears the results; the text and the Inspector carry the configuration
  await ev(`${H}.stack.setParam('RGAU1','max',20);true`);
  assert.match(await text('RDSP1'), /—/, 'an edit clears the readings'); assert.match(await ev(`${H}.getNetlist()`), /^\* @kind RGAU1 w_gauge .*max=20/m);
  await ev(`${H}.view.selectComponents(['RLED1']);${H}.view.inspector.show('RLED1');true`);
  assert.match(await ev(`document.querySelector('.eev-inspector')?.textContent??document.body.textContent`), /Threshold[\s\S]*Color/); await shot('03-inspector');
  // a widget alone is enough reason to run a transient: no meter, no .meas, no figure
  await ev(`${H}.openNetlistText(${J('one\nV1 in 0 PULSE(0 10 0 1n 1n 1 2)\nR1 in out 1k\nC1 out 0 1u\nRDSP1 out 0 1t\n.tran 10u 1m\n* @kind RDSP1 w_display decimals=2\n.end\n')},'one.cir')`);
  await wait(async () => /—/.test((await text('RDSP1')) ?? ''), 'only a display');
  await ev(`(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change'));document.querySelector('#run-op').click();return true})()`);
  await wait(async () => /6\.32/.test(await text('RDSP1')), 'transient with only a display');
  assert.match(await ev(`document.querySelector('#an-status').textContent`), /widgets of the diagram/); assert.equal(await ev(`${H}.figures.exportState().figures.length`), 0, 'no figure');
  assert.deepEqual(runtimeErrors, []);
  console.log('Widgets in the EEVL Spice: passed.');
} finally { await page.close(); }
