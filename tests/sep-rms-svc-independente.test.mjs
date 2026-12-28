// CER na RMS contra um integrador independente escrito no teste (RK4): susceptância com inclinação, limites e atraso de primeira ordem, numa barra de rede de Thévenin.
// Circuito: rede (Scc, X/R) → linha 1 → barra X ← linha 2 ← máquina síncrona clássica (fem constante atrás de X′d) com P = 0 e a tensão da rede, então a fem é a da rede, δ = 0 e não circula corrente.
// A barra X é vista por duas fontes iguais em paralelo: V(B) = Vinf / (1 + Zth·(Ysh + jB)), com Zth = Za ∥ Zb. Um degrau de carga indutiva em 0,5 s leva o CER aos limites e à lei de inclinação.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-svcind-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, Sb = 10e6, Vn = 13800, GRID = {Vn, Scc: 150e6, xr: 10}, LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: 0, flowExc: 'voltage', flowV: Vn};
const parts = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, GRID), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE), C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 4}),
  C('G', 'wfsm', {...abc('m'), shaft: 'sh', f: 'f1', fn: '0'}, WF)];
const run = async (svcs, events, o = {}) => {
  const model = {format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}};
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 3, step: 0.002, method: 'ode45', syncModel: 'classic'}}).region;
  return solveRegionRms(await resolveComponents(model, {}, {loader}), region, {svcs, events, maxStep: 0.002, relTol: 1e-9, absTol: 1e-11, ...o});
};
// ---- cálculo independente (SI, por fase) -------------------------------------------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), abs = (a) => Math.hypot(a.re, a.im);
const inv = (a) => { const d = a.re * a.re + a.im * a.im; return cx(a.re / d, -a.im / d); };
const th = Math.atan(GRID.xr), Zg = Vn ** 2 / GRID.Scc, Za = add(cx(Zg * Math.cos(th), Zg * Math.sin(th)), cx(LINE.len * LINE.R1, W * LINE.len * LINE.L1));
const Xdp = W * (WF.Ld - 1.5 * WF.Maf ** 2 / WF.Lf), Zb = add(cx(4 * LINE.R1, W * 4 * LINE.L1), cx(WF.Rs, Xdp)), Zth = inv(add(inv(Za), inv(Zb))), Yb = Sb / Vn ** 2, Vinf = Vn / Math.sqrt(3);
const vpu = (B, yEv) => abs(mul(cx(Vinf), inv(add(cx(1), mul(Zth, cx(yEv.re * Yb, (yEv.im + B) * Yb)))))) * Math.sqrt(3) / Vn;   // tensão da barra X, pu de Vn
function cer({qcap, qind, droop, T}, yEv, t1, tEnd, h) {
  const Bmax = qcap / Sb, Bmin = -qind / Sb, vref = vpu(0, cx(0)), y = (t) => (t >= t1 ? yEv : cx(0)), out = [];
  const bref = (v) => { const e = (vref - v) / droop; return Math.min(Bmax, Math.max(Bmin, e >= 0 ? e * Bmax : e * -Bmin)); };
  let B = 0;
  const f = (t, b) => (bref(vpu(b, y(t))) - b) / T;
  for (let t = 0; t <= tEnd + 1e-12; t += h) {
    out.push({t, B, V: vpu(B, y(t))});
    const k1 = f(t, B), k2 = f(t + h / 2, B + h / 2 * k1), k3 = f(t + h / 2, B + h / 2 * k2), k4 = f(t + h, B + h * k3);
    B += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  return {out, vref};
}
const at = (out, t, h) => { const i = Math.min(out.length - 2, Math.floor(t / h + 1e-9)), a = out[i], b = out[i + 1], f = (t - a.t) / h; return {B: a.B + f * (b.B - a.B), V: a.V + f * (b.V - a.V)}; };

for (const [nome, cfg, yEv, saturates] of [['degrau indutivo, dentro dos limites', {qcap: 2e6, qind: 1e6, droop: 0.05, T: 0.05}, cx(0, -0.1), false], ['degrau pesado, o CER satura no limite capacitivo', {qcap: 3e5, qind: 1e6, droop: 0.005, T: 0.1}, cx(0, -0.12), true]]) {
  test(`CER: ${nome} — B e V coincidem com o RK4 independente`, async () => {
    const bus = 'L1.a2', events = [{time: 0.5, type: 'shunt', id: bus, value: yEv}];
    const r = await run([{id: 'CER1', bus, ...cfg}], events);
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const h = 1e-4, {out, vref} = cer(cfg, yEv, 0.5, 3, h);
    assert.ok(Math.abs(r.signals[`${bus}.V`][0] / Vn - vref) < 1e-6, `Vref independente ${vref} × fluxo ${r.signals[`${bus}.V`][0] / Vn}`);
    let wB = 0, wV = 0, bMax = 0, sat = false;
    r.time.forEach((t, i) => {
      if (Math.abs(t - 0.5) < 1e-6) return;   // no instante do degrau a tensão é descontínua: a amostra pode ser o limite de um lado ou do outro
      const s = at(out, t, h); wB = Math.max(wB, Math.abs(r.signals['CER1.B'][i] - s.B)); wV = Math.max(wV, Math.abs(r.signals[`${bus}.V`][i] / Vn - s.V)); bMax = Math.max(bMax, Math.abs(s.B));
      if (Math.abs(s.B - cfg.qcap / Sb) < 1e-9) sat = true;
    });
    console.log(`${nome}: B até ${bMax.toFixed(4)} pu; pior B ${wB.toExponential(2)}, V ${wV.toExponential(2)}${sat ? ' (saturou)' : ''}`);
    assert.ok(bMax > 0.02, 'o CER atua de verdade'); assert.equal(sat, saturates, 'saturação como esperado');
    assert.ok(wB < 2e-4, `B ${wB}`); assert.ok(wV < 5e-5, `V ${wV}`);
  });
}
