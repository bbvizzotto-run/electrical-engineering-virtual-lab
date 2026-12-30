// Acceptance trial of the widgets in the FastSim (ROADMAP): slider -> gain 2 -> display and scope, from 1 to 3 and so 2 to 6 at the recorded instant; the file
// written by the page gives the same signals to the core of `simulate()`, with and without visualization; switch and LED, touch, keyboard, limits, connections. A drawing that
// breaks a rule of the domains is refused, with the error, and its netlist still runs.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-acceptance-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchPage} from './lib/browser-page.mjs';
import {runEvlm} from '../assets/js/evlm/run.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {enclosedShaft} from '../tests/helpers/enclosed-shaft.mjs';
import {undrawnTrial} from './lib/fastsim-undrawn-trial.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model trial
  netlist
    S1 = cmd_slider(y=x, caption='input', min=0, max=10, step=1, initial=1)
    G = gain(u=x, y=y, K=2)
    D1 = display(u=y, caption='output', decimals=0)
    E1 = scope(u=y, caption='output')
    SW = cmd_switch(y=s, caption='on')
    L1 = led(u=s, caption='lamp')
    N1 = cmd_numeric(y=n, caption='set', min=0, max=5, step=1, initial=2)
    D2 = display(u=n, caption='set', decimals=0)
  end
  simulation = transient(tStop=300, dt=1e-5, decimation=30000)
  layout
    S1 = place(x=40, y=40)
    G = place(x=240, y=40)
    D1 = place(x=400, y=20)
    E1 = place(x=400, y=100)
    SW = place(x=40, y=140)
    L1 = place(x=240, y=140)
    N1 = place(x=40, y=240)
    D2 = place(x=240, y=240)
  end
  wires
    W1 = wire(S1.y, G.u)
    W2 = wire(G.y, D1.u)
    W3 = wire(G.y, E1.u)
    W4 = wire(SW.y, L1.u)
    W5 = wire(N1.y, D2.u)
  end
end
`;
const face = (id) => `document.querySelector('#canvas [data-widget-face=${J(id)}]')`;
const texts = (id) => ev(`[...${face(id)}.querySelectorAll('text')].map(t=>t.textContent)`);
const rect = (id) => ev(`(()=>{const r=${face(id)}.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
const key = async (k, code = k) => { for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', {type, key: k, code, windowsVirtualKeyCode: {ArrowRight: 39, Enter: 13, ' ': 32, End: 35}[k] ?? 0}); };
const mouse = async (x, y) => { await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y}); for (const [type, buttons] of [['mousePressed', 1], ['mouseReleased', 0]]) await cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons, clickCount: 1}); };
const tap = async (x, y) => { await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y, id: 1}]}); await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []}); };
const running = () => ev(`document.querySelector('#run-sim').disabled`);
const drawing = (id) => ev(`${face(id)}.innerHTML`);

try {
  await size(1366, 900);
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.setItem('eevl-fast-sim-live','1')}catch{}`});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  assert.equal(await ev(`document.querySelector('#layout-dev').hidden`), true, 'development selector hidden by default');
  // an output of a widget does not connect to an electrical pin
  await ev(`${T}.openModelText(${J(MODEL.replace("    D2 = display", '    R1 = resistor(R=10)\n    D2 = display').replace("    D2 = place", '    R1 = place(x=400, y=280)\n    D2 = place'))},'pins.evlm')`);
  await wait(() => ev(`!!${T}.doc.getComponent('R1')`), 'model with a resistor');
  const join = (a, b) => ev(`(()=>{const n=${T}.doc.state.wires.length;let code='';try{${T}.stack.addWire({from:${J(a)},to:${J(b)}})}catch(e){code=e.code||String(e)}return [code,${T}.doc.state.wires.length-n]})()`);
  const [code, added] = await join({componentId: 'N1', portId: 'y'}, {componentId: 'R1', portId: 'p'}); assert.ok(code, 'refused, with a code'); assert.equal(added, 0);
  assert.deepEqual(await join({componentId: 'N1', portId: 'y'}, {componentId: 'L1', portId: 'u'}).then(([c]) => !!c), true, 'two outputs in one net');

  await ev(`${T}.openModelText(${J(MODEL)},'trial.evlm')`);
  await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 7 && !(await ev(`!!${T}.doc.getComponent('R1')`)), 'seven widgets drawn');

  await ev(`document.querySelector('#canvas-mode').click()`);
  const off = await drawing('L1'), blank = await drawing('E1');
  await ev(`${T}.runSimulation()`);
  await wait(() => ev(`${T}.commandsOn`), 'live run'); await wait(async () => (await texts('D1')).includes('2'), 'display: 2');

  // keyboard: the slider goes from 1 to 3 in one command each
  await ev(`${face('S1')}.focus()`); await key('ArrowRight'); await wait(async () => (await texts('D1')).includes('4'), 'display: 4');
  await ev(`${face('S1')}.focus()`); await key('ArrowRight'); await wait(async () => (await texts('D1')).includes('6'), 'display: 6');
  assert.notEqual(await drawing('E1'), blank, 'the scope draws');

  // touch: the switch lights the LED
  await cdp('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 1});
  let r = await rect('SW'); await tap(r.x + r.w / 2, r.y + r.h / 2);
  await wait(async () => (await drawing('L1')) !== off, 'LED on');
  await cdp('Emulation.setTouchEmulationEnabled', {enabled: false});

  // limits: a value outside them is refused where it is typed, and nothing is sent
  await ev(`${face('N1')}.focus()`); await key('Enter');
  await wait(() => ev(`!!document.querySelector('.eevl-widget-input')`), 'field open');
  await ev(`document.querySelector('.eevl-widget-input').value='9'`); await key('Enter'); await sleep(150);
  assert.equal(await ev(`document.querySelector('.eevl-widget-input')?.getAttribute('aria-invalid')`), 'true', 'outside the limits');
  await ev(`document.querySelector('.eevl-widget-input').value='abc'`); await key('Enter'); await sleep(150);
  assert.ok((await texts('D2')).includes('2'), 'the value did not change');
  await ev(`document.querySelector('.eevl-widget-input').value='4'`); await key('Enter');
  await wait(async () => (await texts('D2')).includes('4'), 'typed value'); await shot('01-live');
  await wait(async () => !(await running()), 'run finished', 90000);

  // the instants of the log are the ones of the signals
  const live = JSON.parse(await ev(`(()=>{const m=window.__fastSimLastResult;return JSON.stringify({t:[...m.t],signals:Object.fromEntries(['D1','E1','L1','D2'].map(k=>[k,[...m.signals[k]]])),log:m.inputLog})})()`));
  assert.deepEqual(live.log.map((e) => [e.id, e.value]), [['S1', 2], ['S1', 3], ['SW', 1], ['N1', 4]]);
  for (const [i, before, after] of [[0, 2, 4], [1, 4, 6]]) { const k = live.t.findIndex((t) => t >= live.log[i].t); assert.equal(live.signals.D1[k - 1], before); assert.equal(live.signals.D1[k], after); }
  await shot('02-finished');

  // saved, and opened by the core of simulate(): the same signals; without the visualization widgets, the same output
  await ev(`document.querySelector('#tab-scenarios').click()`); await wait(() => ev(`!!document.querySelector('#scn-commands')`), 'commands to keep');
  await ev(`document.querySelector('#scn-commands').click()`); await ev(`(()=>{const i=document.querySelector('#scn-label');i.value='Trial';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#scn-add').click()})()`);
  const text = await ev(`${T}.modelEvlmText()`), loader = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`), run = (m, p, extra) => runModel(m, p, {loader, ...extra}), again = await runEvlm(text, {values: {scenario: 'trial'}, run});
  assert.equal(again.canSimulate, true, J(again.problems));
  assert.deepEqual([...again.t], live.t); for (const k of ['D1', 'E1', 'L1', 'D2']) assert.deepEqual([...again.signals[k]], live.signals[k], k);
  const bare = text.split('\n').filter((l) => !/^\s*(E1|L1|D2|W3|W4|W5) = /.test(l)).join('\n').replace(/D1 = display\([^\n]*\)/, "D1 = probe(u=y, name='y')");
  assert.notEqual(bare, text);
  const plain = await runEvlm(bare, {values: {scenario: 'trial'}, run}); assert.equal(plain.canSimulate, true, J(plain.problems));
  assert.deepEqual([...plain.signals.y], live.signals.D1, 'the visualization does not change the result');

  // a drawing that breaks a rule of the domains is not installed: over a drawing, the drawing stays and the netlist of the text runs; opened from a file, netlist mode
  const errors = () => ev(`[...document.querySelectorAll('#text-problems [data-kind=error]')].map(e=>e.textContent).join('\\n')`), warnLog = () => ev(`document.querySelector('#console-warn').textContent`);
  const drawing2 = () => ev(`JSON.stringify([${T}.doc.state.components.length,${T}.doc.state.wires])`);
  const simulate = async () => { await ev(`window.__fastSimLastResult=null;${T}.runSimulation()`); await wait(() => ev(`!!window.__fastSimLastResult`), 'result', 60000); return ev(`Array.from(window.__fastSimLastResult.signals.i).at(-1)`); };
  await ev(`${T}.openModelText(${J(enclosedShaft({inside: true}))}, 'cercado.evlm')`); await wait(async () => (await drawing2()) !== '[0,[]]', 'drawn');
  const kept = await drawing2(), apply = async (text) => { await ev(`(()=>{${T}.textEditor.setText(${J(text)});${T}.applyText()})()`); };
  assert.equal(await errors(), '');
  await apply(enclosedShaft({load: true, volts: 20}));
  assert.equal(await drawing2(), kept, 'the forbidden drawing is not installed');
  assert.match(await errors(), /line \d+.*Drawing not installed.*forbidden crossing/s); assert.match(await errors(), /J1/);
  assert.match(await warnLog(), /Drawing not installed/); assert.match(await ev(`document.querySelector('#run-status').textContent`), /previous diagram and model stay/);
  assert.equal(await ev(`${T}.textEditor.getText()`), enclosedShaft({load: true, volts: 20}), 'the text waits as typed'); await shot('03-refused');
  assert.ok(Math.abs(await simulate() - 2) < 1e-4, 'Simulate runs the netlist of the text'); assert.equal(await drawing2(), kept);
  await apply(enclosedShaft({inside: true, volts: 30}));
  assert.equal(await errors(), ''); assert.ok(Math.abs(await simulate() - 3) < 1e-9, 'corrected: applied and simulated');
  await ev(`${T}.openModelText(${J(enclosedShaft())}, 'impossivel.evlm')`); await wait(async () => (await drawing2()) === '[0,[]]', 'netlist mode');
  assert.match(await errors(), /Drawing not installed/); assert.equal(await ev(`document.querySelector('#text-notice').hidden`), false);
  assert.ok(Math.abs(await simulate() - 1) < 1e-9, 'and it runs');
  await undrawnTrial({ev, wait, cdp, sleep});

  await page.navigate('/experiments/fast-sim/index.html?test=1&devLayout=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'development ready');
  assert.equal(await ev(`document.querySelector('#layout-dev').hidden`), false);
  const stored = readFileSync(new URL('../experiments/fast-sim/examples/buck-live.evlm', import.meta.url), 'utf8');
  const bareBuck = stored.replace(/^  (?:layout|wires)\n[\s\S]*?^  end\n/gm, '');
  const openDev = (source, name) => ev(`${T}.openModelText(${J(source)},${J(name)})`);
  const geom = () => ev(`JSON.stringify(${T}.evlmDoc.view.model.diagram)`);
  await openDev(bareBuck, 'conventional.evlm');
  const conventional = await geom();
  const selectProfile = (value) => ev(`(()=>{const s=document.querySelector('#layout-dev-profile');s.value=${J(value)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await selectProfile('hierarchy');
  assert.equal(await geom(), conventional, 'selection does not redraw the open document');
  await openDev(bareBuck, 'hierarchy.evlm');
  assert.equal(await ev(`${T}.evlmDoc.view.layout.hierarchyTrials.some(x=>x.trial?.selected)`), true);
  assert.notEqual(await geom(), conventional);
  await shot('04-hierarchy-dev');
  await selectProfile('conventional');
  await openDev(bareBuck, 'conventional-again.evlm');
  assert.equal(await geom(), conventional);

  // Keep the profile even on tabs which do not have a text document yet.
  const activeTab = () => ev(`${T}.projectTabs.activeId`);
  const switchTab = (id) => ev(`${T}.projectTabs.switchTo(${J(id)})`);
  const newTab = () => ev(`document.querySelector('#act-new').click()`);
  const docProfile = () => ev(`${T}.evlmDoc?.hierarchy ?? null`);
  const out = () => ev(`document.querySelector('#console-out').textContent`);
  assert.match(await out(), /Hierarchical profile selected/);
  await newTab(); const blankConventional = await activeTab();
  assert.equal(await docProfile(), null);
  await selectProfile('hierarchy');
  await newTab(); const blankHierarchy = await activeTab();
  assert.notEqual(blankHierarchy, blankConventional);
  assert.equal(await docProfile(), null);
  await selectProfile('conventional');
  await switchTab(blankConventional);
  await switchTab(blankHierarchy);
  await apply(bareBuck);
  assert.equal(await docProfile(), true, 'blank hierarchy tab keeps its profile even after switching away and changing the selector');
  await selectProfile('hierarchy');
  await switchTab(blankConventional);
  await apply(bareBuck);
  assert.equal(await docProfile(), false, 'blank conventional tab keeps its profile');
  await switchTab(blankHierarchy);
  assert.equal(await docProfile(), true, 'existing EVLM tab keeps its profile');
  // JSON has a drawing but no EVLM document; generating its text must preserve the tab profile.
  const jsonSource = await ev(`JSON.stringify(${T}.buildModel())`);
  await openDev(jsonSource, 'legacy.json');
  assert.equal(await docProfile(), null);
  await selectProfile('conventional');
  await ev(`${T}.generateText()`);
  assert.equal(await docProfile(), true, 'JSON conversion uses the tab profile, not the selector');
  await selectProfile('hierarchy');
  const xy = readFileSync(new URL('../experiments/fast-sim/examples/widgets-xy.evlm', import.meta.url), 'utf8');
  await openDev(xy.replace(/^  (?:layout|wires)\n[\s\S]*?^  end\n/gm, ''), 'rejected.evlm');
  assert.match(await out(), /Hierarchical profile rejected/);
  // The exact already-ordered trial shape is covered in fastsim-autolayout.test.mjs.
  await ev(`${T}.reportLayout({layout:{hierarchyTrials:[{where:'ordered-test',trial:{selected:false,baselinePenalty:0,candidatePenalty:null,skipped:'ordered'}}]}})`);
  assert.match(await out(), /ordered-test: Hierarchical profile not evaluated/);
  assert.doesNotMatch(await out(), /ordered-test: Hierarchical profile rejected/);

  // "Regenerar layout / comparar perfis": a temporary copy from the connectivity alone; the open drawing (stored positions and wires) is not touched.
  await openDev(stored, 'stored-buck.evlm');
  const storedGeometry = await geom();
  await ev(`document.querySelector('#layout-dev-regen').click()`);
  await wait(() => ev(`!!window.__devLayoutRegeneration`), 'regeneration reported');
  const regen = JSON.parse(await ev(`JSON.stringify((({ok, source, profiles}) => ({ok, source, profiles: Object.fromEntries(Object.entries(profiles).map(([k, p]) => [k, {ok: p.ok, effective: p.verdict.effective, equal: p.differences.equal}]))}))(window.__devLayoutRegeneration))`));
  assert.deepEqual(regen, {ok: true, source: 'diagram', profiles: {conventional: {ok: true, effective: 'conventional', equal: true}, hierarchical: {ok: true, effective: regen.profiles.hierarchical.effective, equal: true}}});
  assert.equal(await geom(), storedGeometry, 'regeneration leaves the open drawing as it was');
  assert.match(await out(), /Profile hierarchical: drawing actually/);

  await page.navigate('/experiments/fast-sim/index.html?test=1&devLayout=hierarchy');
  await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'direct hierarchy ready');
  assert.equal(await ev(`document.querySelector('#layout-dev-profile').value`), 'hierarchy');
  await openDev(bareBuck, 'direct-hierarchy.evlm');
  assert.equal(await docProfile(), true);
  await page.navigate('/experiments/fast-sim/index.html?test=1&lesson=1&setup=1&devLayout=hierarchy');
  await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'Lecture ready');
  assert.equal(await ev(`document.querySelector('#layout-dev').hidden`), true, 'development selector hidden in Lecture setup');
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'normal use ready');
  assert.equal(await ev(`document.querySelector('#layout-dev').hidden`), true, 'regeneration is absent in normal use');
  assert.equal(await ev(`typeof window.__devLayoutRegeneration`), 'undefined');
  assert.deepEqual(runtimeErrors, [], `no console errors: ${runtimeErrors.join('\n')}`);
  console.log('Acceptance trial of the widgets in the FastSim: passed.');
} finally { await page.close(); }
