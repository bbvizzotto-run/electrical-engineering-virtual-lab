// OLTC na RMS: a sequência inteira de manobras (sentido, número do tap, instantes) contra uma previsão escrita no teste, para cima e para baixo.
// A previsão usa só o equilíbrio independente do circuito com cada tap (rede de Thévenin + máquina de fem constante) e a regra de banda morta e temporização do documento.
// Antes, conferências independentes do arquivo sep-rms-oltc.test.mjs:
//  1. o tap final e os instantes das manobras saem de um cálculo próprio (rede de Thévenin + máquina de fem constante, equilíbrio por bissecção em ângulo);
//  2. a tensão final bate com o fluxo de potência do mesmo circuito resolvido com o parâmetro `tap` do transformador (outro caminho de código).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-oltc-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const Sb = 5e6, W = 2 * Math.PI * 60, V1 = 13800, K = 0.3, V2 = V1 * K;   // relação nominal 1000:300
const GRID = {Vn: V1, Scc: 150e6, xr: 6, z0z1: 1}, TR = {n1: 1000, n2: 300, conn1: 'Y', conn2: 'Y', r1: 0, ll1: 0, r2: 0.05, ll2: 1.5e-3, lm: 0, rpar: 0, level: 'equivalent'};
const MP = {Rs: 0.05, Ls: 0.03, Ld: 0.03, Lq: 0.03, lambda: 30, p: 2, J: 400, B: 30, flowPm: -1.5e6}, PL = 2.2e6, QL = 0.9e6;
const parts = (tap = 1) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('T', 'transformer3ph', {A: 'ga', B: 'gb', C: 'gc', ...abc('s'), n: '0'}, {...TR, tap}),
  C('G', 'pmsm', {...abc('g'), shaft: 'sh'}, MP), C('CP', 'cpl_ac3', abc('s'), {pqmode: 'pq', P: PL, Q: QL, Imax: 1e5, Vmin: 100, loadModel: 'zip', V0: V2 * Math.SQRT2 / Math.sqrt(3), zp: 1, ip: 0, zq: 1, iq: 0})]   // carga de impedância constante: o mesmo circuito linear no fluxo e na dinâmica;
const region = (list, rms) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms}).region;
const rms = async (oltcs, tStop = 90, extra = {}) => { const l = parts(); return solveRegionRms(await resolveComponents(model(l), {}, {loader}), region(l, {tStop, step: 0.05, oltcs, ...extra}), {}); };


const predict = (flat, vref, db, step, steps, delay, tapDelay) => {   // sequência esperada: um passo por vez enquanto a tensão do equilíbrio estiver fora da banda
  const seq = []; let n = 0, t = delay;
  for (;;) {
    const v = independent(flat, n, step).V2, dir = v < vref - db ? 1 : v > vref + db ? -1 : 0;
    if (!dir || Math.abs(n + dir) > steps) break;
    n += dir; seq.push({n, time: t}); t += tapDelay;
  }
  return seq;
};
for (const [nome, shift] of [['para cima', +0.04], ['para baixo', -0.03]]) {
  test(`OLTC ${nome}: a sequência de manobras (tap e instante) é a prevista pelo cálculo independente`, async () => {
    const flat = await rms([], 5);
    assert.ok(flat.ok, JSON.stringify(flat.diagnostics));
    const vref = flat.signals['T.a.V'][0] / V2 + shift, db = 0.01, step = 0.0125, delay = 20, tapDelay = 4;
    const expected = predict(flat, vref, db, step, 8, delay, tapDelay);
    assert.ok(expected.length >= 2, `o caso exige ao menos duas manobras: ${JSON.stringify(expected)}`);
    const r = await rms([{id: 'OL1', transformer: 'T', vref, deadband: db, step, steps: 8, delay, tapDelay}], 90);
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.deepEqual(r.taps.map((m) => m.n), expected.map((m) => m.n), `taps ${JSON.stringify(r.taps)} × ${JSON.stringify(expected)}`);
    r.taps.forEach((m, i) => assert.ok(Math.abs(m.time - expected[i].time) <= 0.11, `manobra ${i + 1}: ${m.time} × ${expected[i].time}`));
    const final = r.signals['T.a.V'].at(-1) / V2;
    assert.ok(Math.abs(final - independent(flat, expected.at(-1).n, step).V2) < 1e-5, `tensão final ${final}`);
  });
}

/** Equilíbrio do circuito com o tap n, em pu do sistema: rede + máquina de fem constante no lado 1 (Thévenin Voc, Zpar), transformador k:1 com r2 + jx2 no lado 2 e a carga (impedância constante). */
function independent(flat, n, step) {
  const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), sub = (a, b) => cx(a.re - b.re, a.im - b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
  const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); }, ab = (a) => Math.hypot(a.re, a.im), cj = (a) => cx(a.re, -a.im), sc = (a, f) => cx(a.re * f, a.im * f);
  const Zb1 = V1 * V1 / Sb, Zb2 = V2 * V2 / Sb, zgAbs = V1 * V1 / GRID.Scc, rg = zgAbs / Math.sqrt(1 + GRID.xr ** 2), zg = cx(rg / Zb1, rg * GRID.xr / Zb1);   // xr = X/R
  const zt = cx(TR.r2 / Zb2, W * TR.ll2 / Zb2), k = 1 + n * step, xm = cx(0, W * MP.Ld / Zb1), jxm = xm;
  const yL = cx(PL / Sb, -QL / Sb);   // impedância constante: P = PL·(V/V0)², V0 = tensão nominal do lado 2
  const Em = flat.signals['G.Efd'][0], Pm = Math.abs(flat.signals['G.Pm'][0]) / Sb;
  const ypar = add(inv(zg), inv(jxm)), zpar = inv(ypar);
  const at = (d) => {
    const em = cx(Em * Math.cos(d), Em * Math.sin(d)), voc = mul(add(inv(zg), mul(em, inv(jxm))), zpar);   // fonte da rede em 1∠0 pu
    const voc2 = mul(add(inv(zg), mul(em, inv(jxm))), zpar);
    void voc;
    const v2 = mul(sc(voc2, k), inv(add(cx(1), mul(yL, add(sc(zpar, k * k), zt)))));   // V2 = k·Voc / (1 + yL (k²·Zpar + zt))
    const i1 = sc(mul(v2, yL), k), v1 = sub(voc2, mul(zpar, i1)), im = mul(sub(em, v1), inv(jxm));   // corrente do lado 1 = k·I2; corrente da máquina
    return {v2, Pe: mul(em, cj(im)).re};
  };
  // ângulo do equilíbrio: Pe(δ) = Pm no ramo estável (de 0 ao máximo de Pe)
  let lo = 0, hi = Math.PI / 2; for (let it = 0; it < 80; it++) { const mid = (lo + hi) / 2; (at(mid).Pe < Pm ? (lo = mid) : (hi = mid)); }
  return {V2: ab(at((lo + hi) / 2).v2), delta: (lo + hi) / 2};
}
