// Real-browser check of the hybrid AC/DC power flow from the drawn SEP region (docs/SEP-HYBRID-FLOW.md): two equivalent grids, two converter stations (single-line ports S and D) and a DC line in
// a steady-state positive-sequence region; the operating point fills the station, DC bus and DC line tables, the palette offers the station only in that region, and the time simulation refuses it.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-sep-hvdc-flow-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {portsOf} from '../assets/js/editor/document.js';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, sleep} = page, T = 'window.__fastSimTest', J = JSON.stringify;
const reg = createFastSimRegistry(), uni = (o) => ({...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])), view: 'uni'});
const comp = (id, type, x, y, params = {}) => ({id, type, domainId: reg.getType(type).domainId, position: {x, y}, rotation: 0, mirror: false,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const pin = reg.getType('ground').ports[0].offset, ground = (id, x, y) => comp(id, 'ground', x - pin.x, y - pin.y);
const STATION = {technology: 'mmc', Smax: 600e6, la: 1e5, lb: 20, lc: 0.5};
const components = [comp('EQ1', 'equivalent_grid', 60, 200, uni({Vn: 230e3, Scc: 5e9, xr: 10})), comp('S1', 'converter_station', 220, 175, uni({...STATION, control: 'p', Pref: 400e6, Qref: 50e6})),
  comp('L1', 'line_dc', 380, 180, uni({conductors: 'PN', lineModel: 'series', len: 100, R: 0.02, L: 1e-3, Lm: 0})), comp('S2', 'converter_station', 560, 175, uni({...STATION, control: 'vdc', Vdcref: 640e3})),
  comp('EQ2', 'equivalent_grid', 720, 200, uni({Vn: 230e3, Scc: 5e9, xr: 10}))];
const portAt = (r) => { const [id, p] = r.split('.'); return portsOf(reg, components.find((c) => c.id === id)).find((q) => q.id === p).position; };
const grounds = ['EQ1', 'EQ2'].map((id, k) => { const q = portAt(`${id}.Sn`); return ground(`GND${k + 1}`, q.x, q.y); });
components.push(comp('SEP1', 'sep_region', 30, 100, {members: J(components.map((c) => c.id)), S_base: 100e6, width: 900, height: 280, mode: 'steady', representation: 'positive', analysis: 'power-flow', unit_power: 'MVA', unit_voltage: 'kV'}), ...grounds);
const wires = [['EQ1.S', 'S1.S'], ['S1.D', 'L1.P'], ['L1.Q', 'S2.D'], ['S2.S', 'EQ2.S']].map(([p, q], k) => ({id: `W${k + 1}`, from: {componentId: p.split('.')[0], portId: p.split('.')[1]}, to: {componentId: q.split('.')[0], portId: q.split('.')[1]}, vertices: []}));
const MODEL = J({format: 'eevl-fastsim-model', version: 1, name: 'elo', simulation: {tStop: 0.05, dt: 2e-5},
  diagram: {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components, junctions: [], wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}}});
const rows = (id) => ev(`[...document.querySelectorAll('#${id} tbody tr')].map(r=>[...r.children].map(c=>c.textContent))`);
try {
  await size(1500, 900);
  await page.navigate('/experiments/fast-sim/index.html?clear=1&test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready');
  await ev(`localStorage.setItem('eevl-language','pt-BR');true`);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'fastsim ready (pt-BR)');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '', 'app boots');
  await ev(`document.querySelector('#tour-banner-no')?.click();${T}.openModelText(${J(MODEL)}, 'elo.json');true`); await sleep(800);

  await ev(`document.querySelector('.ce-sim-types [data-sim-type=op]').click();${T}.runSimulation();true`);
  await wait(() => ev(`!document.getElementById('run-sim').disabled`), 'run ended', 30000); await sleep(300);
  await ev(`${T}.view.setActiveRegion('SEP1');true`);
  await wait(() => ev(`!!document.querySelector('#sep-flow-stations')`), 'station table', 10000);
  const st = await rows('sep-flow-stations');
  assert.deepEqual(st.map((r) => [r[0], r[1]]), [['S1', 'p'], ['S2', 'vdc']], JSON.stringify(st));
  assert.equal(st[0][2], '400', 'P CA de S1 em MW');
  assert.equal(st[1][5], '640', 'tensão CC de S2 em kV');
  const dcb = await rows('sep-flow-dc-buses'), dcl = await rows('sep-flow-dc-lines');
  assert.equal(dcb.length, 2); assert.equal(dcl.length, 1); assert.match(dcl[0][0], /^L1 /);
  assert.equal(await ev(`document.querySelector('.fs-flow-state').dataset.state`), 'ok');
  assert.ok((await rows('sep-flow-totals')).some((r) => /Estações conversoras/.test(r[0])), 'o total das estações');
  await shot('hvdc-flow');
  // a estação só vale nesta região: em EMT, a paleta a recusa e a simulação no tempo explica por quê
  await ev(`${T}.stack.setParam('SEP1','mode','emt');${T}.stack.setParam('SEP1','analysis','transient');true`); await sleep(300);
  await ev(`${T}.view.setActiveRegion('SEP1');true`); await sleep(200);
  assert.equal(await ev(`document.querySelector('.fs-cat[data-cat="sep"] .ce-pal[data-type="converter_station"]')?.getAttribute('aria-disabled')`), 'true', 'cinza na região EMT');
  assert.deepEqual(runtimeErrors, [], 'sem erros de execução');
  console.log('SEP HVDC flow browser check: ok');
} finally { await page.close?.(); }
