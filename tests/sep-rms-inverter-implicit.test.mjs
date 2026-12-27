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
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {events: rms.events ?? [], controlStrict: rms.controlStrict});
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

/** PI: I = I0 + Kp·e + Ki·∫e, e = V0 − Vre. A parte algébrica (Kp·e) é implícita no instante; o estado do integrador avança na grade do controlador. */
const pi = (Kp, Ki, i0, vre0) => [K('KI0', 'i0', i0.ire), K('KV0', 'v0', vre0), C('SE', 'sum', {u1: 'v0', u2: 'mre', y: 'ev'}, {signs: '+-'}), C('GK', 'gain', {u: 'ev', y: 'gv'}, {K: Kp}),
  C('IN', 'integrator', {u: 'ev', y: 'gi'}, {ki: Ki}), C('S3', 'sum', {u1: 'gv', u2: 'gi', y: 'gs'}, {signs: '++'}), C('SI', 'sum', {u1: 'i0', u2: 'gs', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', i0.iim)];

test('PI: refinar o passo e o passo do controlador aproxima uma só solução (a diferença cai a cada refinamento)', async () => {
  const {i0, vre0} = await start();
  const at = async (h) => {
    const r = await run(pi(1, 8, i0, vre0), {events: FAULT, tStop: 1, step: h, controlDt: h});
    assert.ok(r.ok && !r.diagnostics.some((d) => d.code === 'rms-control-algebraic'), JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
    return (t) => { const k = Math.round(t / h); return r.signals['INV1.vmag'][k]; };
  };
  const ref = await at(0.00025), grid = [0.001, 0.002, 0.004], err = [];
  for (const h of grid) {
    const f = await at(h);
    err.push(Math.max(...[0.25, 0.3, 0.4, 0.6, 1].map((t) => Math.abs(f(t) - ref(t)))));
  }
  assert.ok(err[0] < err[1] && err[1] < err[2], `a diferença cai com o refinamento: ${err}`);
  assert.ok(err[2] / err[0] > 2.5, `convergência pelo menos de primeira ordem: ${err}`);
  assert.ok(err[0] < 2e-3, `o passo fino fica perto da referência: ${err[0]}`);
});

// laço sem ponto fixo: o comando muda de sinal conforme a tensão fica acima ou abaixo da de partida, com saltos maiores que a sensibilidade da rede
const noFixedPoint = (i0, vre0) => [K('IT0', 'it0', vre0), C('SD', 'sum', {u1: 'mre', u2: 'it0', y: 'd'}, {signs: '+-'}), C('SG', 'mathfn', {u: 'd', y: 'sg'}, {fn: 'sign'}), C('GA', 'gain', {u: 'sg', y: 'g'}, {K: -5}),
  K('KI0', 'i0', i0.ire), C('SI', 'sum', {u1: 'i0', u2: 'g', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', i0.iim)];

test('laço que não fecha: o resultado é marcado como não confiável, com contagem e resíduo; o modo estrito aborta', async () => {
  const {i0, vre0} = await start();
  const r = await run(noFixedPoint(i0, vre0), {events: FAULT, tStop: 0.5});
  assert.equal(r.controlUnreliable, true, 'resultado marcado como não confiável');
  const w = r.diagnostics.filter((d) => d.code === 'rms-control-algebraic');
  assert.ok(w.length > 0 && w.length <= 20 && w.every((d) => d.severity === 'warning' && d.residual > 1e-9 && d.count >= w.length), JSON.stringify(w.slice(0, 2)));
  const strict = await run(noFixedPoint(i0, vre0), {events: FAULT, tStop: 0.5, controlStrict: true});
  assert.equal(strict.ok, false, 'no modo estrito a simulação aborta');
  // um laço que fecha não é marcado
  const good = await run(loop(2, i0, vre0), {events: FAULT});
  assert.ok(good.ok && !good.controlUnreliable);
});

test('fonte medida mas comandada por outro grupo (a corrente dela alimenta o controle de B): sem erro e o comando de B segue a função do controle', async () => {
  const INV2 = C('INV2', 'sep_shunt_current', {...abc('m'), ire: 'cre2', iim: 'cim2', itre: 'it2'}, {P0: 1e6, Q0: 0});
  const withInv2 = async (blocks, rms = {}) => {
    const list = [...NET, ...DRAWN, INV2, ...blocks], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 1, step: 0.005, ...rms}}).region;
    return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {events: rms.events ?? []});
  };
  // regimes dos comandos: INV2 é comandada por um grupo só de constantes; INV1 pelo controle que mede a corrente de INV2
  const v = {INV1: {ire: 0, iim: 0}, INV2: {ire: 0, iim: 0}}; let r;
  // o grupo de INV2 tem um retentor (período próprio): é amostrado, não implícito; INV1 é implícita e só MEDE a corrente de INV2
  const probe = (blocksOf) => [K('A2', 'ca2', v.INV2.ire), C('H2', 'zoh', {u: 'ca2', y: 'cre2'}, {Ts: 0.005}), K('B2', 'cim2', v.INV2.iim), ...blocksOf];
  for (let i = 0; i < 6; i++) {
    r = await withInv2(probe([K('A', 'cre', v.INV1.ire), K('B', 'cim', v.INV1.iim), C('ZZ', 'gain', {u: 'it2', y: 'zz'}, {K: 0}), C('SZ', 'sum', {u1: 'zz', u2: 'zz', y: 'zs'}, {signs: '++'})]));
    const ds = r.diagnostics.filter((q) => q.code === 'rms-control-init-command'); if (!ds.length) break;
    for (const d of ds) { const [id, pin] = d.component.split('.'); v[id][pin] = d.expected; }
  }
  const it20 = r.signals['INV2.itre'][0], vm0 = r.signals['FM1.vre'][0];
  const blocks = probe([K('KI0', 'i0', v.INV1.ire), K('KT0', 't0', it20), C('ST', 'sum', {u1: 'it2', u2: 't0', y: 'dt'}, {signs: '+-'}), C('GT', 'gain', {u: 'dt', y: 'gt'}, {K: 0.5}),
    K('KV0', 'v0', vm0), C('SE', 'sum', {u1: 'v0', u2: 'mre', y: 'ev'}, {signs: '+-'}), C('GK', 'gain', {u: 'ev', y: 'gv'}, {K: 2}), C('S3', 'sum', {u1: 'gt', u2: 'gv', y: 'gs'}, {signs: '++'}),
    C('SI', 'sum', {u1: 'i0', u2: 'gs', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', v.INV1.iim)]);
  const out = await withInv2(blocks, {events: FAULT});
  assert.ok(out.ok, JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(!out.diagnostics.some((d) => d.code === 'rms-control-algebraic'), JSON.stringify(out.diagnostics));
  assert.ok(Math.min(...out.signals['FM1.vre']) < 0.95 * vm0, 'a falta afunda a tensão');
  // INV1 (implícita) reage à falta e à corrente medida de INV2 (grupo amostrado); INV2 só segura o comando
  const i1 = out.signals['INV1.itre'], i2 = out.signals['INV2.itre'];
  assert.ok(i1.every(Number.isFinite) && i2.every(Number.isFinite));
  assert.ok(Math.max(...i1) - Math.min(...i1) > 1e-3, 'o comando de B segue a tensão na falta');
  assert.ok(out.diagnostics.some((d) => d.code === 'rms-control-sampled'), 'o grupo amostrado de INV2 continua avisado');
});

test('duas fontes no mesmo grupo implícito, uma medindo a corrente da outra: cada comando é a função completa do controle no mesmo instante', async () => {
  const INV2 = C('INV2', 'sep_shunt_current', {...abc('m'), ire: 'cre2', iim: 'cim2', itre: 'it2'}, {P0: 1e6, Q0: 0});
  const withInv2 = async (blocks, rms = {}) => {
    const list = [...NET, ...DRAWN, INV2, ...blocks], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 1, step: 0.005, ...rms}}).region;
    return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {events: rms.events ?? []});
  };
  // I2 = I20 + 0,3·(V0 − Vre);  I1 = I10 + 0,5·(I2 − I2(0)) + 2·(V0 − Vre): o comando de INV1 usa a corrente de INV2 do mesmo instante
  const law = (v, vm0, it20) => [K('KE', 'v0', vm0), C('SE', 'sum', {u1: 'v0', u2: 'mre', y: 'ev'}, {signs: '+-'}), K('K20', 'i20', v.INV2.ire), C('G2', 'gain', {u: 'ev', y: 'g2'}, {K: 0.3}), C('S2', 'sum', {u1: 'i20', u2: 'g2', y: 'cre2'}, {signs: '++'}),
    K('K10', 'i10', v.INV1.ire), K('KT', 't0', it20), C('ST', 'sum', {u1: 'it2', u2: 't0', y: 'dt'}, {signs: '+-'}), C('GT', 'gain', {u: 'dt', y: 'gt'}, {K: 0.5}), C('G1', 'gain', {u: 'ev', y: 'g1'}, {K: 2}),
    C('S3', 'sum', {u1: 'gt', u2: 'g1', y: 'gs'}, {signs: '++'}), C('S1', 'sum', {u1: 'i10', u2: 'gs', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', v.INV1.iim), K('KIM2', 'cim2', v.INV2.iim)];
  const v = {INV1: {ire: 0, iim: 0}, INV2: {ire: 0, iim: 0}}; let r;
  for (let i = 0; i < 6; i++) {   // regime pedido por cada comando (constantes), de onde vêm a tensão e a corrente de partida
    r = await withInv2([K('A', 'cre', v.INV1.ire), K('B', 'cim', v.INV1.iim), K('A2', 'cre2', v.INV2.ire), K('B2', 'cim2', v.INV2.iim), C('ZZ', 'gain', {u: 'it2', y: 'zz'}, {K: 0})]);
    const ds = r.diagnostics.filter((q) => q.code === 'rms-control-init-command'); if (!ds.length) break;
    for (const d of ds) { const [id, pin] = d.component.split('.'); v[id][pin] = d.expected; }
  }
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const vm0 = r.signals['FM1.vre'][0], it20 = r.signals['INV2.itre'][0];
  const out = await withInv2(law(v, vm0, it20), {events: FAULT});
  assert.ok(out.ok, JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(!out.diagnostics.some((d) => d.code === 'rms-control-sampled' || d.code === 'rms-control-algebraic'), JSON.stringify(out.diagnostics));
  assert.ok(Math.min(...out.signals['FM1.vre']) < 0.95 * vm0, 'a falta afunda a tensão');
  let worst = 0;
  out.time.forEach((t, k) => {
    const vr = out.signals['FM1.vre'][k], i2 = v.INV2.ire + 0.3 * (vm0 - vr), i1 = v.INV1.ire + 0.5 * (out.signals['INV2.itre'][k] - it20) + 2 * (vm0 - vr);
    worst = Math.max(worst, Math.abs(out.signals['INV2.itre'][k] - i2), Math.abs(out.signals['INV1.itre'][k] - i1));
  });
  assert.ok(worst < 1e-9, `os dois comandos são a função completa do controle em todo instante (pior ${worst})`);
});
