// Real-browser check of a block's own symbol (docs/evlm/README.md, `external`): drawn in the Canvas and in the palette of a library, in the ink of the
// theme, rotated with upright text, stretched with the instance, and exported as vectors. Numbers only: no markup of the file reaches the page.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-symbol-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const PORTS = 'ports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n';
const BUCK = `model buck\n${PORTS}external\nsymbol = box(width=120, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nW1 = line(points=[36 20; 44 20])\nS1 = line(points=[44 20; 58 11])\nW2 = line(points=[60 20; 84 20])\nD1 = pen(points=[66 48; 72 36; 78 48; 66 48])\nD2 = line(points=[66 36; 78 36])\nW3 = line(points=[72 20; 72 60])\nW4 = line(points=[36 60; 100 60], color='#d11a2a', strokeWidth=2)\nT1 = note(text='<b>L</b>', size=11, x=86, y=8)\nend\nend\n`;
const MAIN = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = buck(vi=a, ref=gnd, vo=o)\nY = plain(vi=a, ref=gnd, vo=o2)\nR1 = resistor(p=o, n=gnd, R=1)\nR3 = resistor(p=o2, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${BUCK}model plain\n${PORTS}end\nend\n`;
const X = (body) => ev(`(()=>{const c=[...document.querySelectorAll('#canvas .eev-comp')].find(n=>n.dataset.id==='X'||n.dataset.component==='X');if(!c)throw Error('no X');${body}})()`);
try {
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  await ev("(()=>{const s=document.querySelector('#language');s.value='pt-BR';s.dispatchEvent(new Event('change'));return true})()");
  await ev(`${T}.openModelText(${J(MAIN)},'t.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.buck`), 'open'); await sleep(200);
  assert.equal(await X("return c.querySelectorAll('[data-symbol-drawing]').length"), 8);
  assert.equal(await X("return c.querySelectorAll('b,foreignObject,script').length"), 0, 'text is text');
  assert.match(await X("return c.querySelector('[data-symbol-drawing=T1]').textContent"), /<b>L<\/b>/);
  const stroke = (id) => X(`return getComputedStyle(c.querySelector('[data-symbol-drawing=${id}] line,[data-symbol-drawing=${id}] polyline')).stroke`), ink = () => X("return getComputedStyle(c).color");
  assert.equal(await stroke('W1'), await ink(), 'no colour: the ink of the symbol'); assert.equal(await stroke('W4'), 'rgb(209, 26, 42)');
  await shot('claro');
  const light = await ink();
  await ev("(()=>{const s=document.querySelector('#theme');s.value='dark';s.dispatchEvent(new Event('change'));return true})()"); await sleep(100);
  assert.notEqual(await ink(), light); assert.equal(await stroke('W1'), await ink(), 'and in the dark theme'); await shot('escuro');
  await ev("(()=>{const s=document.querySelector('#theme');s.value='light';s.dispatchEvent(new Event('change'));return true})()");
  console.log('PASS  the drawing shows with the theme ink, its own colours and text as text');

  const box = () => X("const r=c.querySelector('[data-symbol-drawing=W4]').getBoundingClientRect(),t=c.querySelector('[data-symbol-drawing=T1]').getBoundingClientRect();return {w:r.width,h:r.height,tw:t.width,th:t.height}");
  const flat = await box(); assert.ok(flat.w > flat.h * 3, J(flat));
  await ev(`${T}.stack.rotate(['X'], 90)`); await sleep(100);
  const up = await box(); assert.ok(up.h > up.w * 3, J(up)); assert.ok(up.tw > up.th, `text upright ${J(up)}`); await shot('girado');
  await ev(`${T}.stack.rotate(['X'], 270)`); await sleep(100);
  await ev(`${T}.stack.setParam('X','symbolCols',9)`); await sleep(100);
  const wide = await box(); assert.ok(Math.abs(wide.w / flat.w - 1.5) < 0.1, `${wide.w} of ${flat.w}`);
  await shot('largo');
  console.log('PASS  it turns with upright text and stretches with the instance');
  // S2a: colours by role that follow the theme, drawings of one type only (`when=`) and a pin in a written place
  const CONV = `model conv\n${PORTS}parameters\ntipo = param('buck', choices=['buck', 'boost'])\nend\nexternal\nsymbol = box(width=100, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', y=50)\nL1 = line(points=[20 20; 80 20], color='muted')\nC1 = circle(points=[40 30; 60 50], color='accent', fill='fill')\nC3 = circle(points=[70 30; 80 40], color='#d11a2a', fill='fill')\nN1 = note(text='buck', size=10, x=40, y=56, when=tipo == 'buck')\nN2 = note(text='boost', size=10, x=40, y=56, when=tipo == 'boost')\nend\nend\n`;
  await ev(`${T}.openModelText(${J(MAIN.replace('X = buck(', 'X = conv(').replace(BUCK, CONV))},'s2.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.conv`), 'open'); await sleep(200);
  const drawn = () => X("return [...c.querySelectorAll('[data-symbol-drawing]')].map(n=>n.dataset.symbolDrawing).join()");
  assert.equal(await drawn(), 'L1,C1,C3,N1');
  const css = (v) => ev(`(()=>{const d=document.createElement('div');d.style.color='var(${v})';document.body.append(d);const c=getComputedStyle(d).color;d.remove();return c})()`);
  const tone = (id) => X(`return getComputedStyle(c.querySelector('[data-symbol-drawing=${id}] line,[data-symbol-drawing=${id}] polyline,[data-symbol-drawing=${id}] ellipse,[data-symbol-drawing=${id}] circle')).stroke`);
  assert.equal(await tone('L1'), await css('--muted')); assert.equal(await tone('C1'), await css('--blue'));
  assert.equal(await X("return c.querySelector('[data-symbol-drawing=C1] [fill-opacity]')?.getAttribute('fill')"), 'currentColor', 'a light fill of the line colour');
  assert.equal(await X("return c.querySelector('[data-symbol-drawing=C3] [fill-opacity]')?.getAttribute('fill')"), '#d11a2a', 'of its own colour too');
  const pinY = () => X("const p=c.querySelector('[data-pin=vo]'),f=c.querySelector('[data-pin=vi]');return Math.round(+p.getAttribute('cy')-(+f.getAttribute('cy')))");
  assert.equal(await pinY(), 30, 'vo at y=50, vi at y=20');
  await shot('papeis-claro');
  await ev("(()=>{const s=document.querySelector('#theme');s.value='dark';s.dispatchEvent(new Event('change'));return true})()"); await sleep(100);
  assert.equal(await tone('L1'), await css('--muted'), 'muted follows the dark theme'); await shot('papeis-escuro');
  await ev("(()=>{const s=document.querySelector('#theme');s.value='light';s.dispatchEvent(new Event('change'));return true})()");
  await ev(`${T}.stack.setParam('X','tipo',"'boost'")`); await sleep(100);
  assert.equal(await drawn(), 'L1,C1,C3,N2', 'the drawing of the other type'); await shot('papeis-boost');
  console.log('PASS  colours by role follow the theme, each type shows its drawings, a pin sits where it is written');
  // S2b: a catalog component drawn in the symbol (glyph), and a text with the value of a parameter
  const GL = `model conv\n${PORTS}parameters\ntipo = param('buck', choices=['buck', 'boost'])\nfsw = param(20e3)\nend\nexternal\nsymbol = box(width=120, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nS = glyph('igbt', x=30, y=6)\nD = glyph('diode', x=70, y=20, rot=90, color='muted', when=tipo == 'boost')\nN1 = note(text='$f_{s}$ = {fsw}', size=10, x=30, y=58)\nend\nend\n`;
  await ev(`${T}.openModelText(${J(MAIN.replace('X = buck(', 'X = conv(').replace(BUCK, GL))},'s2b.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.conv`), 'open'); await sleep(300);
  assert.equal(await drawn(), 'S,N1');
  assert.ok(await X("return c.querySelectorAll('[data-symbol-drawing=S] path,[data-symbol-drawing=S] line,[data-symbol-drawing=S] polyline').length") > 2, 'the IGBT is drawn');
  assert.equal(await X("return c.querySelectorAll('[data-symbol-drawing=S] .fs-port,[data-symbol-drawing=S] [data-pin]').length"), 0, 'without its own pins');
  assert.equal(await X("return [...c.querySelectorAll('[data-pin]')].map(p=>p.dataset.pin).sort().join()"), 'ref,vi,vo', 'the pins are the block\'s');
  const note = () => X("return c.querySelector('[data-symbol-drawing=N1]').textContent");
  assert.match(await note(), /20000|2e\+?4|20e3/, 'the value of fsw'); assert.doesNotMatch(await note(), /\{fsw\}/);
  await shot('glyph-buck');
  await ev(`${T}.stack.setParam('X','tipo',"'boost'")`); await ev(`${T}.stack.setParam('X','fsw','50e3')`); await sleep(150);
  assert.equal(await drawn(), 'S,D,N1', 'the diode of the boost');
  assert.equal(await X("return getComputedStyle(c.querySelector('[data-symbol-drawing=D] path,[data-symbol-drawing=D] line,[data-symbol-drawing=D] polygon,[data-symbol-drawing=D] polyline')).stroke"), await css('--muted'));
  assert.match(await note(), /50e3|50000/, 'the value this instance gives');
  await shot('glyph-boost');
  console.log('PASS  a catalog component inside the symbol, without its pins; a text shows the value of a parameter of each instance');
  // D13: the one-line frame (`single = box(...)`, drawings with view='single'), drawn by an instance with view=uni; the other keeps the symbol
  const SG = `model conv\n${PORTS}external\nsymbol = box(width=120, height=80, label='Buck')\nsingle = box(width=40, height=40, label='CC')\nZ1 = line(points=[10 30; 30 10], view='single')\nL1 = line(points=[20 60; 100 60])\nend\nend\n`;
  await ev(`${T}.openModelText(${J(MAIN.replace('X = buck(vi=a, ref=gnd, vo=o)', 'X = conv(vi=a, ref=gnd, vo=o, view=uni)').replace('Y = plain(', 'Y = conv(').replace(BUCK, SG))},'single.evlm')`);
  await wait(() => ev(`!!${T}.model.submodels.conv`), 'open'); await sleep(300);
  const frameOf = (id) => ev(`(()=>{const c=[...document.querySelectorAll('#canvas .eev-comp')].find(n=>n.dataset.id===${J(id)}||n.dataset.component===${J(id)});const r=c.querySelector('rect.fs-submodel').getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),d:[...c.querySelectorAll('[data-symbol-drawing]')].map(n=>n.dataset.symbolDrawing).join()}})()`);
  const xs = await frameOf('X'), ys = await frameOf('Y');
  assert.equal(xs.d, 'Z1', 'X draws the one-line frame'); assert.equal(ys.d, 'L1', 'Y keeps the symbol');
  assert.ok(ys.w > xs.w * 2, `frames ${J(xs)} ${J(ys)}`);
  await shot('single');
  await ev(`${T}.stack.setParam('Y','view','uni')`); await sleep(150);
  assert.equal((await frameOf('Y')).d, 'Z1', 'Y in the one-line view too');
  assert.match(await (async () => { await ev(`${T}.generateText();true`); await sleep(300); return ev(`${T}.evlmDoc.text`); })(), /Y = conv\([^)]*view=uni/);
  console.log('PASS  the one-line frame: drawn by the instances with view=uni, written in the text');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
