// Grupo misto (docs/SEP-RMS-INVERTER.md, "Controle e rede resolvidos juntos"): o mesmo sinal de tensão alimenta o AVR de uma máquina e o comando de uma fonte shunt.
// O comando da fonte é resolvido junto com a rede (mesmo instante); o da máquina continua retido um passo, e o aviso `rms-control-sampled` diz isso.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsmix-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const REGION = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, WF),
  C('L3', 'line', {...abc('x'), ...abc('y', '2')}, {lineModel: 'series', len: 5, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('INV1', 'sep_shunt_current', {...abc('y'), ire: 'cre', iim: 'cim', itre: 'it1'}, {P0: 0, Q0: 0}), C('FM1', 'sep_phasor_meter', {...abc('y'), vre: 'mre', vim: 'mim'}, {})];
const K = (id, y, value) => C(id, 'constant', {y}, {value});
const run = async (parts, o = {}) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, o);
};
const FAULT = [{time: 0.2, type: 'shunt', id: 'L3.a2', value: {re: 4, im: 0}}, {time: 0.3, type: 'shunt', id: 'L3.a2', value: {re: 0, im: 0}}];

test('AVR da máquina e comando da fonte no mesmo grupo: a fonte é implícita, a máquina fica retida e o aviso permanece', async () => {
  // regime exigido por cada comando (a partida diz o valor esperado)
  const v = {ire: 0, iim: 0, vf: 1};
  let r, vm0;
  const build = (Kp, Ka) => [...REGION, K('KIM', 'cim', v.iim), K('KI0', 'i0', v.ire - 0), C('GV', 'gain', {u: 'mre', y: 'vt'}, {K: 1}), K('V0', 'v0', vm0 ?? 1),
    C('SE', 'sum', {u1: 'v0', u2: 'vt', y: 'ev'}, {signs: '+-'}), C('GI', 'gain', {u: 'ev', y: 'gi'}, {K: Kp}), C('SI', 'sum', {u1: 'i0', u2: 'gi', y: 'cre'}, {signs: '++'}),
    C('GA', 'gain', {u: 'ev', y: 'ga'}, {K: Ka}), K('F0', 'vf0', v.vf), C('SF', 'sum', {u1: 'vf0', u2: 'ga', y: 'vf1'}, {signs: '++'}), C('GZ', 'gain', {u: 'it1', y: 'zz'}, {K: 0}), C('SF2', 'sum', {u1: 'vf1', u2: 'zz', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  for (let i = 0; i < 4; i++) {   // fonte: o fluxo diz o comando e a tensão de partida
    r = await run([...REGION, K('A', 'cre', v.ire), K('B', 'cim', v.iim)]);
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command');
    if (!d) break;
    v[d.component.split('.')[1]] = d.expected;
  }
  vm0 = r.signals['FM1.vre'][0];
  for (let i = 0; i < 3; i++) {   // campo: o AVR pede o regime
    r = await run(build(2, 0.05));
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command' && q.unit === 'V');
    if (!d) break;
    v.vf = d.expected;
  }
  r = await run(build(2, 0.05), {events: FAULT, tStop: 0.6, step: 0.002});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(r.diagnostics.some((d) => d.code === 'rms-control-sampled' && d.severity === 'warning'), 'o aviso do lado da máquina permanece');
  assert.ok(!r.diagnostics.some((d) => d.code === 'rms-control-algebraic'), JSON.stringify(r.diagnostics));
  let worst = 0, moved = 0;
  r.time.forEach((t, k) => {
    const want = v.ire + 2 * ((vm0) - r.signals['FM1.vre'][k]);
    worst = Math.max(worst, Math.abs(r.signals['INV1.itre'][k] - want)); moved = Math.max(moved, Math.abs(r.signals['FM1.vre'][k] - vm0));
  });
  assert.ok(moved > 0.05, 'a falta move a tensão');
  assert.ok(worst < 1e-6, `Ire = I0 + Kp·(V0 − Vre) no mesmo instante também com a máquina no grupo (pior diferença ${worst})`);
});

test('grupo que mede a corrente de uma fonte mas aciona só a máquina: roda, sem erro, com o aviso de atraso do lado da máquina e sem acoplamento implícito da fonte', async () => {
  // o campo da máquina vem de um AVR que também lê (com ganho zero) a corrente da fonte; a fonte é comandada por constantes (nada aqui comanda a fonte)
  const v = {ire: 0, iim: 0, vf: 1};
  let r, vm0;
  const build = () => [...REGION, K('KIM', 'cim', v.iim), K('KA', 'cre', v.ire), C('GV', 'gain', {u: 'mre', y: 'vt'}, {K: 1}), K('V0', 'v0', vm0 ?? 1),
    C('SE', 'sum', {u1: 'v0', u2: 'vt', y: 'ev'}, {signs: '+-'}), C('GA', 'gain', {u: 'ev', y: 'ga'}, {K: 0.05}), K('F0', 'vf0', v.vf), C('SF', 'sum', {u1: 'vf0', u2: 'ga', y: 'vf1'}, {signs: '++'}),
    C('GZ', 'gain', {u: 'it1', y: 'zz'}, {K: 0}), C('SF2', 'sum', {u1: 'vf1', u2: 'zz', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  for (let i = 0; i < 4; i++) {
    r = await run([...REGION, K('A', 'cre', v.ire), K('B', 'cim', v.iim)]);
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command'); if (!d) break;
    v[d.component.split('.')[1]] = d.expected;
  }
  vm0 = r.signals['FM1.vre'][0];
  for (let i = 0; i < 3; i++) {
    r = await run(build());
    const d = r.diagnostics.find((q) => q.code === 'rms-control-init-command' && q.unit === 'V'); if (!d) break;
    v.vf = d.expected;
  }
  const out = await run(build(), {events: FAULT, tStop: 0.6, step: 0.002});
  assert.ok(out.ok, JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(out.diagnostics.some((d) => d.code === 'rms-control-sampled'), 'o aviso do lado da máquina permanece');
  assert.ok(!out.diagnostics.some((d) => d.code === 'rms-control-algebraic'), JSON.stringify(out.diagnostics));
  assert.ok(Math.min(...out.signals['FM1.vre']) < 0.95 * vm0 && out.signals['G.Efd'].every(Number.isFinite), 'a falta afunda a tensão e o campo responde');
});
