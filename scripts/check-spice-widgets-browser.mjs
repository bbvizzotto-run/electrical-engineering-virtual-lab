// Real-browser check of the widgets in the EEVL Spice editor: palette, drawing, readings of the operating point and of the end of a transient, results cleared
// by an edit, configuration in the Inspector and in the netlist text; commands by mouse and keyboard in Interact mode, which change the DC of the card and run the analysis again; a run that another command or another tab replaced shows nothing.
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
// command widgets: a slider feeds a divider by 2, a switch another node
const CMD = `commands
VSLD1 a 0 DC 2
R1 a m 1k
R2 m 0 1k
VSWT1 s 0 DC 0
R3 s 0 1k
VSEL1 e 0 DC 5
R4 e 0 1k
VNUM1 n 0 DC 1
R5 n 0 1k
VKNB1 k 0 DC 3
R6 k 0 1k
RDSP1 m 0 1t
RLED1 s 0 1t
* @kind VSLD1 w_slider caption=Vin unit=V max=10 step=1
* @kind VSWT1 w_switch caption=S high=5
* @kind VSEL1 w_selector caption=Modo options=3.3%20V%3D3.3%2C5%20V%3D5
* @kind VNUM1 w_numeric caption=N max=10 step=1
* @kind VKNB1 w_knob caption=k max=10 step=1
* @kind RDSP1 w_display caption=Vm unit=V decimals=2
* @kind RLED1 w_led caption=S threshold=2
.end
`;
const text = (id) => ev(`document.querySelector('[data-widget-face="${id}"]')?.textContent ?? null`);
try {
  await size(1500, 950);
  await page.navigate('/experiments/circuit-editor/?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'editor ready');
  assert.deepEqual(await ev(`[...document.querySelectorAll('.ce-pal[data-group=widgets]')].map((b)=>[b.dataset.type,!!b.querySelector('svg'),!!b.title])`), ['w_slider', 'w_knob', 'w_numeric', 'w_switch', 'w_selector', 'w_display', 'w_led', 'w_gauge', 'w_bar'].map((t) => [t, true, true]), 'palette');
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

  // ---------- commands ----------
  assert.equal(await ev(`document.querySelector('#canvas-tools').hidden`), true, 'no Edit / Interact button without a command widget');
  await ev(`(()=>{const s=document.querySelector('#sim-type');s.value='op';s.dispatchEvent(new Event('change'));return true})()`);
  await ev(`${H}.view.inspector.hide();${H}.openNetlistText(${J(CMD)},'cmd.cir')`);
  await wait(() => ev(`!!document.querySelector('[data-widget-face="VSLD1"]')&&!document.querySelector('#canvas-tools').hidden`), 'the button appears');
  const box = (id) => ev(`(()=>{const r=document.querySelector('[data-widget-face="${id}"]').getScreenCTM();return {x:r.e,y:r.f,s:r.a}})()`);
  const mouse = async (type, x, y, buttons = 1) => page.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons, clickCount: 1});
  const at = async (id, x, y) => { const b = await box(id); return [b.x + x * b.s, b.y + y * b.s]; };
  const click = async (id, x, y) => { const [X, Y] = await at(id, x, y); await mouse('mousePressed', X, Y); await mouse('mouseReleased', X, Y, 0); };
  const dc = (id) => ev(`${H}.getNetlist().match(/^${id} \\S+ 0 DC (\\S+)$/m)?.[1]??null`);
  // Edit mode: pressing the switch selects it and commands nothing
  await click('VSWT1', 30, 27); assert.equal(await dc('VSWT1'), '0', 'Edit mode does not command');
  await ev(`document.querySelector('#canvas-mode').click();true`); assert.equal(await ev(`document.querySelector('#canvas').dataset.canvasMode`), 'interact');
  assert.deepEqual(await ev(`${H}.view.getSelection()`), [], 'nothing stays selected');
  // a drag of the slider: one change of the document at its end, and the analysis runs by itself
  const undo0 = await ev(`${H}.stack.undoDepth??null`), [x0, y0] = await at('VSLD1', 12 + 0.2 * 136, 28), [x1] = await at('VSLD1', 12 + 0.8 * 136, 28);
  await mouse('mousePressed', x0, y0); for (let i = 1; i <= 6; i++) await mouse('mouseMoved', x0 + ((x1 - x0) * i) / 6, y0);
  assert.equal(await dc('VSLD1'), '2', 'the card waits for the end of the gesture'); assert.match(await text('VSLD1'), /8 V/, 'the face follows the pointer');
  await mouse('mouseReleased', x1, y0, 0); assert.equal(await dc('VSLD1'), '8');
  await wait(async () => /4\.00/.test(await text('RDSP1')), 'the analysis ran again with 8 V');
  if (undo0 !== null) assert.equal(await ev(`${H}.stack.undoDepth`), undo0 + 1, 'one entry of the history');
  // switch, selector, numeric input and keyboard
  await click('VSWT1', 30, 27); assert.equal(await dc('VSWT1'), '5'); await click('VSEL1', 13, 27); assert.equal(await dc('VSEL1'), '3.3'); await click('VNUM1', 87, 27); assert.equal(await dc('VNUM1'), '2');
  await click('VNUM1', 50, 27); await wait(() => ev(`document.activeElement?.className==='eevl-widget-input'`), 'field');
  await page.cdp('Input.insertText', {text: '7'}); await page.cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13}); assert.equal(await dc('VNUM1'), '7', 'typed value');
  await ev(`document.querySelector('[data-widget-face="VKNB1"]').focus();true`);
  for (let i = 0; i < 3; i++) await page.cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38});
  assert.equal(await dc('VKNB1'), '6', 'three keys: the focus stays on the widget'); assert.equal(await ev(`document.activeElement.getAttribute('aria-valuenow')`), '6');
  await wait(async () => /4\.00/.test(await text('RDSP1')), 'the last run finished'); await shot('04-commands');
  // undo goes back to the card before; the DC sweep offers the widgets that hold a number
  await ev(`${H}.stack.undo();true`); assert.equal(await dc('VKNB1'), '5');
  assert.deepEqual(await ev(`[...document.querySelector('#sim-dc-source').options].map((o)=>o.value).filter(Boolean).sort()`), ['VKNB1', 'VNUM1', 'VSLD1']);
  // the transient is run again too
  await ev(`(()=>{const s=document.querySelector('#sim-type');s.value='tran';s.dispatchEvent(new Event('change'));${H}.stack.setParam('R2','measureV',true);return true})()`);
  await click('VSLD1', 12 + 0.4 * 136, 28); await wait(async () => /2\.00/.test(await text('RDSP1')), 'transient run by the widget');
  // ---------- a run is one from the moment it is asked for: a slow initial script never lets an old run answer ----------
  // The answers of the Worker of the initial script wait in window.__held until the test frees them, in any order.
  // __live counts the ones that were not terminated.
  await ev(`(()=>{const W=window.Worker;window.__held=[];window.__live=0;window.__hold=true;window.Worker=class extends W{constructor(u,o){super(u,o);this.slow=window.__hold&&String(u).includes('workspace-worker');if(this.slow)window.__live++;}
    set onmessage(f){super.onmessage=this.slow?(e)=>window.__held.push(()=>f(e)):f;}get onmessage(){return super.onmessage;}
    terminate(){if(this.slow&&!this.over){this.over=true;window.__live--;}super.terminate();}};return true})()`);
  const held = (n) => wait(() => ev(`window.__held.length===${n}`), `${n} preparations waiting`), free = (i) => ev(`(window.__held[${i}](),true)`);
  const stopShown = () => ev(`!document.querySelector('#stop-sim').hidden`);
  const setType = (t) => ev(`(()=>{const s=document.querySelector('#sim-type');s.value='${t}';s.dispatchEvent(new Event('change'));return true})()`);
  const slide = async (v) => { await click('VSLD1', 12 + (v / 10) * 136, 28); assert.equal(await dc('VSLD1'), String(v)); };
  await ev(`${H}.view.setScriptText('init','Rl = 1000;');true`);
  for (const kind of ['tran', 'op']) {
    await setType(kind); await ev('(window.__held.length=0,true)');
    await slide(2); await held(1); assert.equal(await stopShown(), true, `${kind}: a run being prepared can be stopped`);
    await slide(6); await held(2); assert.equal(await ev('window.__live'), 1, `${kind}: the Worker of the first command ended`);
    await free(0); await page.sleep(400); assert.match(await text('RDSP1'), /—/, `${kind}: the first command answers nothing after the second`); assert.equal(await stopShown(), true, `${kind}: the second run is still on`);
    await free(1); await wait(async () => /3\.00/.test(await text('RDSP1')), `${kind}: the second command`);
    // the other order: the late one changes nothing
    await ev('(window.__held.length=0,true)'); await slide(4); await held(1); await slide(8); await held(2);
    await free(1); await wait(async () => /4\.00/.test(await text('RDSP1')), `${kind}: the last command`);
    await free(0); await page.sleep(400); assert.match(await text('RDSP1'), /4\.00/, `${kind}: a late preparation covers nothing`);
    // an edit, and Stop, end the Worker at once and give the ▶ back, without waiting for the script
    for (const end of [`${H}.stack.setParam('R1','value',1100);${H}.stack.undo();`, `document.querySelector('#stop-sim').click();`]) {
      await ev('(window.__held.length=0,true)'); await ev(`(document.querySelector('#run-op').click(),true)`); await held(1); assert.equal(await ev('window.__live'), 1);
      await ev(`${end}true`); await wait(async () => (await ev('window.__live')) === 0 && !(await stopShown()) && !(await ev(`document.querySelector('#run-op').disabled`)), `${kind}: ended at once`);
      await free(0); await page.sleep(200); assert.match(await text('RDSP1'), /—/, `${kind}: nothing shown after it ended`);
    }
    // another tab while the run is being prepared
    await ev('(window.__held.length=0,true)'); await slide(3); await held(1);
    const tab = await ev(`${H}.projectTabs.activeId`);
    await ev(`${H}.openNetlistText(${J(CMD.replace('VSLD1 in 0 DC 2', 'VSLD1 in 0 DC 5'))},'other-${kind}.cir')`);
    await free(0); await page.sleep(400);
    assert.match(await text('RDSP1'), /—/, `${kind}: the run of the tab that was left shows nothing here`); assert.equal(await stopShown(), false);
    await ev(`${H}.projectTabs.switchTo(${J(tab)})`); await wait(async () => (await dc('VSLD1')) === '3', 'back to the first tab'); await ev(`(()=>{const b=document.querySelector('#canvas-mode');if(b.dataset.mode==='edit')b.click();return true})()`);   // a tab opens in Edit mode
  }
  await ev(`(window.__hold=false,true)`); await setType('tran');
  // on a phone the canvas stays in view after a command, and the button is large enough
  await size(390, 844, true); await ev(`${H}.mobile.showPanel('canvas');${H}.view.fitInitial?.();true`); await page.sleep(300); await click('VSEL1', 107, 27); await wait(async () => (await dc('VSEL1')) === '5' && !/—/.test(await text('RDSP1')), 'command on the phone');
  assert.equal(await ev(`document.querySelector('#canvas').getBoundingClientRect().width>0`), true, 'the canvas is still shown'); await shot('05-phone');
  assert.deepEqual(runtimeErrors, []);
  console.log('Widgets in the EEVL Spice: passed.');
} finally { await page.close(); }
