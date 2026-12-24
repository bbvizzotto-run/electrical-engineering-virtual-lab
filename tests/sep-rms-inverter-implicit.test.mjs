// Controle contínuo e rede resolvidos juntos (acoplamento implícito, docs/SEP-RMS-INVERTER.md): o comando da fonte shunt é função da medida do MESMO instante,
// também no meio de uma falta, e um ganho proporcional alto do controle (tensão direto para a corrente) não perde a estabilidade nem o regime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsimp-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const NET = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 13800, Scc: 300e6, xr: 8}), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8}),
  C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800, flowPm: -1.8e6}), C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 5})];
const BUS = 'L1.a2';
const DRAWN = [C('INV1', 'sep_shunt_current', {...abc('m'), ire: 'cre', iim: 'cim'}, {P0: 1.5e6, Q0: 0.3e6}), C('FM1', 'sep_phasor_meter', {...abc('m'), vre: 'mre', vim: 'mim'}, {})];
const run = async (blocks, rms = {}) => {
  const list = [...NET, ...DRAWN, ...blocks], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 1, step: 0.005, ...rms}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {events: rms.events ?? []});
};
const K = (id, y, value) => C(id, 'constant', {y}, {value});
/** I = I0 + Kp·(vre0 − vre): ganho proporcional da tensão para a corrente (sem estado), mais Iim constante. */
const loop = (Kp, i0, vre0) => [K('KI0', 'i0', i0.ire), K('KV0', 'v0', vre0), C('SE', 'sum', {u1: 'v0', u2: 'mre', y: 'ev'}, {signs: '+-'}), C('GK', 'gain', {u: 'ev', y: 'gv'}, {K: Kp}), C('SI', 'sum', {u1: 'i0', u2: 'gv', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', i0.iim)];
const start = async () => {   // o que o fluxo exige de cada comando e a tensão de partida
  const v = {ire: 0, iim: 0};
  let r;
  for (let i = 0; i < 4; i++) {
    r = await run([K('A', 'cre', v.ire), K('B', 'cim', v.iim)]);
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command');
    if (!d) break;
    v[d.component.split('.')[1]] = d.expected;
  }
  return {i0: v, vre0: r.signals['FM1.vre'][0]};
};
const FAULT = [{time: 0.2, type: 'shunt', id: BUS, value: {re: 5, im: 0}}, {time: 0.32, type: 'shunt', id: BUS, value: {re: 0, im: 0}}];

test('o comando é a função do controle aplicada à medida do mesmo instante, também no meio da falta', async () => {
  const {i0, vre0} = await start(), Kp = 2;
  const r = await run(loop(Kp, i0, vre0), {events: FAULT});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(!r.diagnostics.some((d) => d.code === 'rms-control-sampled' || d.code === 'rms-control-algebraic'), JSON.stringify(r.diagnostics));
  assert.ok(Math.min(...r.signals['INV1.vmag']) < 0.95 * r.signals['INV1.vmag'][0], 'a falta afunda a tensão');
  let worst = 0;
  r.time.forEach((t, k) => { worst = Math.max(worst, Math.abs(r.signals['INV1.itre'][k] - (i0.ire + Kp * (vre0 - r.signals['FM1.vre'][k])))); });
  assert.ok(worst < 1e-9, `Ire = I0 + Kp·(V0 − Vre) em todo instante (pior diferença ${worst})`);
});

test('ganho proporcional alto da tensão para a corrente: a malha fecha e volta ao regime depois da falta, sem aviso', async () => {
  const {i0, vre0} = await start();
  const r = await run(loop(6, i0, vre0), {events: FAULT, tStop: 3});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(!r.diagnostics.some((d) => d.code === 'rms-control-algebraic'), JSON.stringify(r.diagnostics));
  assert.ok(r.signals['INV1.vmag'].every(Number.isFinite));
  const n = r.time.length - 1;
  assert.ok(Math.abs(r.signals['INV1.vmag'][n] - r.signals['INV1.vmag'][0]) < 5e-3 * r.signals['INV1.vmag'][0] + 1e-3, 'tensão de volta ao regime');
});
