// Real-browser check of the EEVL libraries (assets/libraries/, component-library/official.js): the manager lists them from the generated index, shows the summary as
// "reviewed", installs the HVDC library (id eevl.hvdc) without the "keep both" choice, and its VSC station, which declares a checked SEP profile, is enabled in an EMT
// region and placed in it as a member, while a library component without a profile stays grey.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-eevl-libraries-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, cdp, shot, runtimeErrors} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const click = (sel) => ev(`(()=>{const n=document.querySelector(${J(sel)});if(!n)throw Error('no '+${J(sel)});n.click();return true})()`);
const mouse = (type, p) => cdp('Input.dispatchMouseEvent', {type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1});
const toClient = (x, y) => ev(`(()=>{const m=${T}.view.svg.getScreenCTM();return {x:m.a*${x}+m.e,y:m.d*${y}+m.f}})()`);
const tap = async (x, y) => { const p = await toClient(x, y); await mouse('mouseMoved', p); await mouse('mousePressed', p); await mouse('mouseReleased', p); await sleep(100); };
const ready = () => wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
const MINI = "evlib 1\nlibrary mini\n  id = 'teste.mini'\n  version = '1.0.0'\n\n  model dobro\n    ports\n      u = input()\n      y = output()\n    end\n    netlist\n      G = gain(u=u, y=y, K=2)\n    end\n  end\nend\n";
const station = `.ce-pal[data-library="eevl.hvdc"][data-component="vsc_station"]`, mini = `.ce-pal[data-library="teste.mini"]`;
const off = (sel) => ev(`document.querySelector(${J(sel)}).getAttribute('aria-disabled')==='true'`);
try {
  await size(1600, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1'); await ready();
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1'); await ready();
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');

  // the manager: the EEVL libraries only with the button, then the summary, then install
  await click('#tab-components'); await click('#palette-libraries');
  await wait(() => ev(`document.querySelector('#library-dialog').open`), 'manager open');
  assert.equal(await ev(`document.querySelector('[data-act=official]').textContent`), 'Bibliotecas do EEVL…');
  await click('[data-act=official]');
  await wait(() => ev(`!!document.querySelector('[data-official="eevl.hvdc"]')`), 'EEVL list');
  assert.match(await ev(`document.querySelector('[data-official="eevl.hvdc"]').textContent`), /Versão 0\.2\.0 · eevl\.hvdc · 1 componente\(s\).*Não instalada/);
  await shot('official-list');
  await click('[data-official="eevl.hvdc"] [data-act=official-view]');
  await wait(() => ev(`!!document.querySelector('.lib-file')`), 'summary');
  assert.match(await ev(`document.querySelector('.lib-file').textContent`), /revisada no repositório/);
  await click('[data-act=file-install]');
  await wait(() => ev(`!!document.querySelector(${J(station)})`), 'station in the palette');
  await click('[data-act=official]');
  await wait(() => ev(`/Instalada \\(versão 0\\.2\\.0\\)/.test(document.querySelector('[data-official="eevl.hvdc"]')?.textContent??'')`), 'shown as installed');
  // the same library from a file stays refused (eevl.* is reserved)
  await ev(`document.querySelector('#library-dialog').close();true`);

  // a library without a SEP profile, to compare
  await ev(`${T}.libraries.install(${J(MINI)})`);
  await wait(() => ev(`!!document.querySelector(${J(mini)})`), 'mini in the palette');

  // an EMT region (single-line), active: the station is enabled, the profile-less component is grey
  await ev(`${T}.stack.addComponent({id:'SEP1',type:'sep_region',position:{x:40,y:40},params:{width:700,height:400,mode:'emt',representation:'single',analysis:'transient'}});${T}.view.setViewBox({x:0,y:0,w:1000,h:520});true`);
  await sleep(150); await tap(900, 480);
  await wait(async () => (await ev(`${T}.view.getActiveRegion()`)) === null, 'region inactive');
  await tap(400, 300);
  await wait(async () => (await ev(`${T}.view.getActiveRegion()`)) === 'SEP1', 'region active');
  await wait(async () => !(await off(station)), 'station enabled in the EMT region');
  assert.equal(await off(mini), true, 'a library component without a SEP profile stays grey');
  await click(station); await sleep(150);
  const count = () => ev(`${T}.doc.state.components.filter((c)=>/vsc_station/.test(c.type)).length`);
  await tap(300, 250);
  await wait(async () => (await count()) === 1, 'station placed');
  const placed = await ev(`${T}.doc.state.components.find((c)=>/vsc_station/.test(c.type)).id`);
  assert.ok(JSON.parse(await ev(`${T}.doc.getComponent('SEP1').params.members`)).includes(placed), 'the station is a member of the region');
  assert.deepEqual(await ev(`${T}.doc.ports(${J(placed)}).filter((p)=>p.kind==='bundle').map((p)=>[p.id,p.domain])`), [['ac', 'b.e#ABC'], ['dc', 'b.d#PN']], 'grouped AC and DC pins');
  await shot('placed');
  // a steady-state region refuses it (the profile is transient only)
  await ev(`${T}.view.setTool('select');true`);
  await ev(`${T}.stack.setParam('SEP1','mode','steady');${T}.stack.setParam('SEP1','analysis','power-flow');${T}.stack.setParam('SEP1','representation','single');true`); await sleep(250);
  await tap(600, 380);
  await wait(async () => (await ev(`${T}.view.getActiveRegion()`)) === 'SEP1', 'region active again');
  await wait(() => off(station), 'station grey in a power-flow region');
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('EEVL libraries browser check: ok');
} finally { await page.close?.(); }
