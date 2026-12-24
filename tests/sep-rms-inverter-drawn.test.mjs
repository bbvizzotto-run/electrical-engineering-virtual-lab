// Fonte shunt e medidor de fasor desenhados na região (sep_shunt_current, sep_shunt_voltage, sep_phasor_meter): os pinos de sinal ligam a região aos blocos fora dela,
// e o resultado é o mesmo da configuração em texto (rms_inverters), já conferida contra o cálculo independente em sep-rms-inverter.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsdrawn-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const NET = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 13800, Scc: 300e6, xr: 8}), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8}),
  C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800, flowPm: -1.8e6}), C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 5})];
const solve = async (extra, inverters) => {
  const list = [...NET, ...extra], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 1, step: 0.005}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, inverters ? {inverters} : {});
};

test('fonte de corrente desenhada: pinos ire/iim ligados a constantes e medidor de fasor na mesma barra', async () => {
  const sig = {ire: 'sre', iim: 'sim', itre: 'tre', ipt: 'ipn', P: 'ppn'};
  const extra = (v) => [C('INV1', 'sep_shunt_current', {...abc('m'), ...sig}, {P0: 1.5e6, Q0: 3e5}), C('K1', 'constant', {y: 'sre'}, {value: v.ire}), C('K2', 'constant', {y: 'sim'}, {value: v.iim}),
    C('FM1', 'sep_phasor_meter', {...abc('m'), vre: 'mre', vim: 'mim'}, {})];
  // a verificação da partida aponta um comando por vez: corrige e roda de novo
  const v = {ire: 0, iim: 0};
  let r;
  for (let i = 0; i < 4; i++) {
    r = await solve(extra(v));
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command');
    if (!d) break;
    v[d.component.split('.')[1]] = d.expected;
  }
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const text = await solve([C('K1', 'constant', {y: 'INV1_ire'}, {value: v.ire}), C('K2', 'constant', {y: 'INV1_iim'}, {value: v.iim})], [{id: 'INV1', bus: 'L1.a2', kind: 'current', P: 1.5e6, Q: 3e5}]);
  assert.ok(text.ok, JSON.stringify(text.diagnostics));
  for (const k of ['G.delta', 'INV1.P', 'INV1.vmag', 'INV1.vre']) r.signals[k].forEach((q, i) => assert.ok(Math.abs(q - text.signals[k][i]) < 1e-9, `${k}[${i}]`));
  assert.ok(Math.abs(r.signals['INV1.P'][0] - 1.5e6) < 1 && Math.abs(r.signals['INV1.Q'][0] - 3e5) < 1);
  assert.ok(r.signals['FM1.vre'] && Math.abs(r.signals['FM1.vre'][0] - r.signals['INV1.vre'][0]) < 1e-12, 'o medidor lê o mesmo fasor da barra');
});

test('erros: dois pinos de comando de referenciais diferentes, fonte na barra da máquina e fonte de tensão sem impedância', async () => {
  const K = [C('K1', 'constant', {y: 'sa'}, {value: 0}), C('K2', 'constant', {y: 'sb'}, {value: 0})];
  const bad = await solve([...K, C('INV1', 'sep_shunt_current', {...abc('x'), ire: 'sa', iim: 'sb'}, {P0: 1e6})]);
  assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'rms-load-on-machine-bus'), JSON.stringify(bad.diagnostics));
  const noZ = await solve([...K, C('INV1', 'sep_shunt_voltage', {...abc('m'), ere: 'sa', eim: 'sb'}, {P0: 1e6, r: 0, x: 0})]);
  assert.ok(!noZ.ok && noZ.diagnostics.some((d) => d.code === 'rms-inverter' && /r\/x/.test(d.reason)), JSON.stringify(noZ.diagnostics));
});

test('duas fontes desenhadas na mesma barra (corrente e tensão): cada uma parte da sua P0/Q0 e o conjunto é o mesmo no fluxo', async () => {
  const sigA = {ire: 'sa1', iim: 'sa2'}, sigB = {ere: 'sb1', eim: 'sb2'};
  const extra = (v) => [C('IA', 'sep_shunt_current', {...abc('m'), ...sigA, ipt: 'ia', iqt: 'iqa'}, {P0: 1.0e6, Q0: 2e5}), C('VB', 'sep_shunt_voltage', {...abc('m'), ...sigB}, {P0: 0.5e6, Q0: 1e5, r: 0.5, x: 5}),
    C('KA1', 'constant', {y: 'sa1'}, {value: v.IA_ire ?? 0}), C('KA2', 'constant', {y: 'sa2'}, {value: v.IA_iim ?? 0}), C('KB1', 'constant', {y: 'sb1'}, {value: v.VB_ere ?? 0}), C('KB2', 'constant', {y: 'sb2'}, {value: v.VB_eim ?? 0})];
  const v = {};
  let r;
  for (let i = 0; i < 8; i++) {
    r = await solve(extra(v));
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command');
    if (!d) break;
    const name = {ire: 'IA_ire', iim: 'IA_iim', ere: 'VB_ere', eim: 'VB_eim'}[d.component.split('.')[1]];
    v[name] = d.expected;
  }
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(Math.abs(r.signals['IA.P'][0] - 1.0e6) < 1 && Math.abs(r.signals['IA.Q'][0] - 2e5) < 1, 'IA parte da sua P0/Q0');
  assert.ok(Math.abs(r.signals['VB.P'][0] - 0.5e6) < 1 && Math.abs(r.signals['VB.Q'][0] - 1e5) < 1, 'VB parte da sua P0/Q0');
  const n = r.signals['IA.P'].length - 1;
  assert.ok(Math.abs(r.signals['IA.P'][n] - 1.0e6) < 1, 'sem perturbação nada se move');
});
