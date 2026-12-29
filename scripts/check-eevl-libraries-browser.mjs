// Real-browser check of the library catalog (assets/libraries/, component-library/official.js): an older EEVL version gets the update notice when the manager opens;
// the catalog lists the EEVL libraries from the generated index, with search, shows the summary as
// "reviewed", installs the HVDC library (id eevl.hvdc) without the "keep both" choice, and its VSC station, which declares a checked SEP profile, is enabled in an EMT
// region and placed in it as a member, while a library component without a profile stays grey. The installed EEVL library is read only.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-eevl-libraries-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchPage, sleep} from './lib/browser-page.mjs';
import {sha256Text} from '../assets/js/evlm/sha256.js';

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

  // an older EEVL version installed: opening the manager compares with the catalog and offers the update, which replaces after the summary
  const OLD = readFileSync(new URL('../assets/libraries/hvdc.evlib', import.meta.url), 'utf8').replace("version = '0.2.1'", "version = '0.1.0'");
  await ev(`${T}.libraries.install(${J(OLD)}, {official: {id: 'eevl.hvdc', sha256: ${J(sha256Text(OLD))}}})`);
  await click('#tab-components'); await click('#palette-libraries');
  await wait(() => ev(`!!document.querySelector('[data-catalog-update="eevl.hvdc"]')`), 'update notice');
  assert.match(await ev(`document.querySelector('[data-catalog-update="eevl.hvdc"]').textContent`), /versão 0\.2\.1 no catálogo/);
  await click('[data-catalog-update="eevl.hvdc"] [data-act=catalog-update]');
  await wait(() => ev(`!!document.querySelector('.lib-file')`), 'update summary');
  assert.equal(await ev(`!!document.querySelector('[data-act=file-copy]')`), false, 'no keep both for an EEVL library');
  await click('[data-act=file-replace]');
  await wait(() => ev(`${T}.libraries.entries.find((e)=>e.id==='eevl.hvdc')?.library?.version==='0.2.1'`), 'updated');
  assert.equal(await ev(`!!document.querySelector('[data-catalog-update]')`), false, 'notice gone');
  await ev(`${T}.libraries.remove('eevl.hvdc')`);
  await ev(`document.querySelector('#library-dialog').close();true`);

  // closed and opened again before the browser tells about the closing (the `close` event comes later): the catalog that was opened stays
  await ev(`(()=>{const d=document.querySelector('#library-dialog'),q=(s)=>document.querySelector(s);q('#palette-libraries').click();q('[data-act=official]').click();d.close();
    q('#palette-libraries').click();window.__reopened=!q('.lib-official');q('[data-act=official]').click();return new Promise((r)=>d.addEventListener('close',()=>setTimeout(()=>r(true),0),{once:true}));})()`);
  assert.equal(await ev('window.__reopened'), true, 'the window opens again without what was open before');
  await sleep(300);   // the index answers and the window is drawn again
  assert.equal(await ev(`!!document.querySelector('[data-official="eevl.hvdc"]')`), true, 'a late close event does not close the catalog');
  await ev(`document.querySelector('#library-dialog').close();true`);

  // the catalog: only with the button; search; the summary; install
  await click('#tab-components'); await click('#palette-libraries');
  await wait(() => ev(`document.querySelector('#library-dialog').open`), 'manager open');
  await wait(() => ev(`!!document.querySelector('[data-act=official]')`), 'manager rendered');   // the dialog opens before its content is drawn: reading the button right away raced on a slow runner
  assert.equal(await ev(`document.querySelector('[data-act=official]').textContent`), 'Catálogo de bibliotecas…');
  await click('[data-act=official]');
  await wait(() => ev(`!!document.querySelector('[data-official="eevl.hvdc"]')`), 'catalog list');
  assert.match(await ev(`document.querySelector('[data-official="eevl.hvdc"]').textContent`), /Versão 0\.2\.1 · eevl\.hvdc · 1 componente\(s\).*power-systems · HVDC.*Não instalada/);
  assert.match(await ev(`document.querySelector('.lib-catalog-group').textContent`), /Do EEVL/);
  const search = async (q) => { await ev(`(()=>{const s=document.querySelector('#lib-catalog-search');s.value=${J(q)};s.dispatchEvent(new Event('input'));return true})()`); await sleep(80); return ev(`[...document.querySelectorAll('[data-official]')].map((n)=>n.dataset.official)`); };
  assert.deepEqual(await search('estacao conversora'), ['eevl.hvdc'], 'search without accents');
  assert.equal(await ev(`document.activeElement.id`), 'lib-catalog-search', 'the focus stays in the search');
  assert.deepEqual(await search('xyz nada'), [], 'no match');
  assert.match(await ev(`document.querySelector('.lib-official').textContent`), /Nenhuma biblioteca do catálogo tem essas palavras/);
  await search('');
  await shot('official-list');
  await click('[data-official="eevl.hvdc"] [data-act=official-view]');
  await wait(() => ev(`!!document.querySelector('.lib-file')`), 'summary');
  assert.match(await ev(`document.querySelector('.lib-file').textContent`), /revisada no repositório/);
  await click('[data-act=file-install]');
  await wait(() => ev(`!!document.querySelector(${J(station)})`), 'station in the palette');
  await click('[data-act=official]');
  await wait(() => ev(`/Instalada \\(versão 0\\.2\\.1\\)/.test(document.querySelector('[data-official="eevl.hvdc"]')?.textContent??'')`), 'shown as installed');
  assert.equal(await ev(`!!document.querySelector('[data-catalog-update]')`), false, 'no update notice for the current version');
  // without reloading the page: a version published later shows up when the window opens again; offline, nothing breaks, and back online it is found
  await ev(`document.querySelector('#library-dialog').close();true`);
  await ev(`(()=>{const real=window.fetch;window.__realFetch=real;window.__catalogMode='newer';window.fetch=(u,o)=>{if(!String(u).endsWith('/index.json'))return real(u,o);if(window.__catalogMode==='offline')return Promise.reject(new TypeError('offline'));return real(u,o).then((r)=>r.json()).then((j)=>{if(window.__catalogMode==='newer')j.libraries.find((e)=>e.id==='eevl.hvdc').version='9.9.9';return new Response(JSON.stringify(j))})};return true})()`);
  await click('#palette-libraries');
  await wait(() => ev(`/versão 9\\.9\\.9 no catálogo/.test(document.querySelector('[data-catalog-update="eevl.hvdc"]')?.textContent??'')`), 'newer version seen on reopening');
  await ev(`document.querySelector('#library-dialog').close();window.__catalogMode='offline';true`);
  await click('#palette-libraries'); await sleep(300);
  assert.equal(await ev(`document.querySelector('#library-dialog').open`), true, 'opens offline');
  await ev(`document.querySelector('#library-dialog').close();window.__catalogMode='newer';true`);
  await click('#palette-libraries');
  await wait(() => ev(`!!document.querySelector('[data-catalog-update="eevl.hvdc"]')`), 'back online, found again');
  await ev(`document.querySelector('#library-dialog').close();window.__catalogMode='same';true`);
  await click('#palette-libraries');
  await wait(() => ev(`!document.querySelector('[data-catalog-update]')`), 'index read again: no notice when the catalog has the installed version');
  await ev(`document.querySelector('#library-dialog').close();window.fetch=window.__realFetch;true`);
  await click('#palette-libraries'); await click('[data-act=official]');
  await wait(() => ev(`!!document.querySelector('[data-official="eevl.hvdc"]')`), 'catalog again');
  await ev(`document.querySelector('#library-dialog').close();true`);

  // a library without a SEP profile, to compare
  await ev(`${T}.libraries.install(${J(MINI)})`);
  await wait(() => ev(`!!document.querySelector(${J(mini)})`), 'mini in the palette');

  // the EEVL library is read only: no rename, details or component edits; a copy goes FROM it to a library of yours, never TO it; the add dialog leaves it out
  await click('#palette-libraries');
  await wait(() => ev(`!!document.querySelector('.lib-item[data-library="eevl.hvdc"]')`), 'manager with both');
  await ev(`for(const d of document.querySelectorAll('.lib-item details'))d.open=true;true`); await sleep(100);
  const acts = (lib) => ev(`[...document.querySelectorAll('.lib-item[data-library="${lib}"] [data-act]')].map((n)=>n.dataset.act)`);
  const hv = await acts('eevl.hvdc');
  for (const a of ['rename', 'details', 'up', 'down', 'about', 'remove']) assert.equal(hv.includes(a), false, `no ${a} on the EEVL library`);
  for (const a of ['export', 'delete', 'enabled', 'copy']) assert.equal(hv.includes(a), true, `${a} stays`);
  assert.match(await ev(`document.querySelector('.lib-item[data-library="eevl.hvdc"] [data-read-only]').textContent`), /só leitura/);
  assert.deepEqual(await ev(`[...document.querySelectorAll('.lib-item[data-library="eevl.hvdc"] select[data-act=copy] option')].map((o)=>o.value)`), ['', 'teste.mini'], 'copy only to a library of yours');
  assert.equal(await ev(`document.querySelectorAll('.lib-item[data-library="teste.mini"] select[data-act=copy]').length`), 0, 'nothing is copied into the EEVL library (no other destination)');
  await ev(`(()=>{const s=document.querySelector('.lib-item[data-library="eevl.hvdc"] select[data-act=copy]');s.value='teste.mini';s.dispatchEvent(new Event('change'));return true})()`);
  await wait(() => ev(`${T}.libraries.entries.find((e)=>e.id==='teste.mini').library.components.some((c)=>c.name==='vsc_station')`), 'copied to the personal library');
  await assert.rejects(ev(`${T}.libraries.edit('eevl.hvdc',(l)=>l)`), /readOnly/, 'the catalog refuses an edit, not only the buttons');
  await click('[data-act=official]');
  await wait(() => ev(`/Instalada \\(versão 0\\.2\\.1\\)/.test(document.querySelector('[data-official="eevl.hvdc"]')?.textContent??'')`), 'still intact after the copy');
  await ev(`document.querySelector('#library-dialog').close();true`);
  await ev(`${T}.libraryPanel.openAdd({name:'x', make:()=>''});true`);
  assert.deepEqual(await ev(`[...document.querySelectorAll('#lib-add-to option')].map((o)=>o.value)`), ['teste.mini', ''], 'the add dialog leaves the EEVL library out');
  await ev(`document.querySelector('#library-add').close();true`);

  // the DC-DC library (B1): installed from the catalog, its five converters enter the palette
  await click('#palette-libraries'); await click('[data-act=official]');
  await wait(() => ev(`!!document.querySelector('[data-official="eevl.cc_cc"]')`), 'DC-DC library in the catalog');
  await click('[data-official="eevl.cc_cc"] [data-act=official-view]');
  await wait(() => ev(`!!document.querySelector('.lib-file')`), 'DC-DC summary');
  // the dialog is closed, and the catalog opened again, before the installation ends: its end must not close what was opened meanwhile
  // the end is noted when it is written: opening the catalog clears the status line, so an installation that ends just before that leaves nothing to read later
  await ev(`(()=>{window.__installEnded=false;const s=document.querySelector('.lib-status');new MutationObserver(()=>{if(/instalada/.test(s.textContent))window.__installEnded=true}).observe(s,{childList:true,characterData:true,subtree:true});return true})()`);
  await ev(`(()=>{document.querySelector('[data-act=file-install]').click();const d=document.querySelector('#library-dialog');return new Promise((r)=>{d.addEventListener('close',()=>{document.querySelector('#palette-libraries').click();document.querySelector('[data-act=official]').click();r(true)},{once:true});d.close()})})()`);
  for (const name of ['buck', 'boost', 'buck_boost', 'bidirectional', 'h_bridge']) await wait(() => ev(`!!document.querySelector('.ce-pal[data-library="eevl.cc_cc"][data-component="${name}"]')`), `${name} in the palette`);
  await wait(() => ev(`window.__installEnded`), 'installation ended');

  // the inverter library: installed from the catalog, its two inverters enter the palette
  await wait(() => ev(`!!document.querySelector('[data-official="eevl.inversores"]')`), 'inverter library in the catalog');
  await click('[data-official="eevl.inversores"] [data-act=official-view]');
  await wait(() => ev(`!!document.querySelector('.lib-file')`), 'inverter summary');
  await click('[data-act=file-install]');
  for (const name of ['inverter_2l', 'inverter_npc']) await wait(() => ev(`!!document.querySelector('.ce-pal[data-library="eevl.inversores"][data-component="${name}"]')`), `${name} in the palette`);
  await ev(`document.querySelector('#library-dialog')?.close();true`);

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
