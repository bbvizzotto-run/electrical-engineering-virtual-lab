// Conferência independente do AVR desenhado (blocos de sinal) na RMS: a máquina de 3ª ordem com saliência, ligada a uma rede de Thévenin, sofre um degrau de potência mecânica e o AVR proporcional
// Efd = Efd0 + Ka·(Vref − Vt) corrige a tensão. As equações (eixos d e q, fluxo E′q, balanço de torque e a lei do AVR) são integradas por RK4 escritas no teste, sem usar o motor de rede nem o da RMS.
// A conversão da tensão de campo (V) na fem (V) é a razão de regime Efd0/Vf0, da própria solução independente: a corrente de campo é Vf/Rf, linear.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-avrind-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const W = 2 * Math.PI * 60, Sb = 10e6, Vn = 13800, GRID = {Vn, Scc: 300e6, xr: 8}, LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3, len: 8};
const MP = {Rs: 0.01, Ls: 0.012, Ld: 0.012, Lq: 0.010, Maf: 0.08, Rf: 4, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: Vn}, KA = +(process.env.KA ?? 1.5);
const avr = (vf0, vref) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}), C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}), C('KA', 'gain', {u: 'err', y: 'ka'}, {K: KA}),
  C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'ka', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
const base = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, GRID), C('L1', 'line', {...abc('g'), ...abc('x', '2')}, LINE), C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, MP)];
const run = async (parts, pm1, tStop = 4) => {
  const model = {format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}};
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: ['EQ', 'L1', 'G'], Sbase: Sb, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop, step: 0.005, method: 'ode45', syncModel: 'transient'}}).region;
  return solveRegionRms(await resolveComponents(model, {}, {loader}), region, {events: [{time: 0.5, type: 'mechanicalPower', id: 'G', value: pm1}], maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
};

// ---- cálculo independente (SI, fase, valores eficazes) ------------------------------------------------------------------------------------------------------------
const cx = (re, im = 0) => ({re, im}), add = (a, b) => cx(a.re + b.re, a.im + b.im), mul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re), cj = (a) => cx(a.re, -a.im);
const ej = (t) => cx(Math.cos(t), Math.sin(t)), abs = (a) => Math.hypot(a.re, a.im), arg = (a) => Math.atan2(a.im, a.re);
const Zg = Vn ** 2 / GRID.Scc, th = Math.atan(GRID.xr), Zth = cx(Zg * Math.cos(th) + LINE.len * LINE.R1, Zg * Math.sin(th) + LINE.len * W * LINE.L1), Vinf = cx(Vn / Math.sqrt(3));
const Xd = W * MP.Ld, Xq = W * MP.Lq, Xdp = W * (MP.Ld - 1.5 * MP.Maf ** 2 / MP.Lf), Tdo = MP.Lf / MP.Rf, wm = W / MP.p, Jm = MP.J;
function network(delta, Epq, k) {   // corrente, potência elétrica (trifásica), tensão e Idm para (δ, E′q) com k = Xq − X′d
  const Z = add(Zth, cx(0, Xdp)), c = Math.cos(delta), s = Math.sin(delta), E = ej(delta), rhs = add(mul(E, cx(Epq)), cx(-Vinf.re, -Vinf.im));
  const A = [[Z.re - k * s * c, -Z.im - k * s * s], [Z.im + k * c * c, Z.re + k * c * s]], det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  const a = (rhs.re * A[1][1] - A[0][1] * rhs.im) / det, b = (A[0][0] * rhs.im - A[1][0] * rhs.re) / det, I = cx(a, b), Iq = a * c + b * s;
  const EF = add(mul(E, cx(Epq)), mul(cx(0, -k * Iq), E)), Ir = mul(I, ej(-delta));
  return {I, Pe: 3 * mul(EF, cj(I)).re, Vt: abs(add(Vinf, mul(Zth, I))), Idm: -Ir.im};
}
function equilibrium(P0, Vt0) {   // (I) tal que |V| = Vt0 e P = P0, depois E_Q, δ, E′q, Efd
  let I = cx(P0 / (3 * Vt0 / Math.sqrt(3)), 0);
  const f = (i) => { const V = add(Vinf, mul(Zth, i)); return [abs(V) - Vt0 / Math.sqrt(3), 3 * mul(V, cj(i)).re - P0]; };
  for (let it = 0; it < 50; it++) {
    const f0 = f(I), h = 1e-6 * Math.max(1, abs(I)), fa = f(cx(I.re + h, I.im)), fb = f(cx(I.re, I.im + h));
    const J = [[(fa[0] - f0[0]) / h, (fb[0] - f0[0]) / h], [(fa[1] - f0[1]) / h, (fb[1] - f0[1]) / h]], d = J[0][0] * J[1][1] - J[0][1] * J[1][0];
    I = cx(I.re - (f0[0] * J[1][1] - J[0][1] * f0[1]) / d, I.im - (J[0][0] * f0[1] - J[1][0] * f0[0]) / d);
  }
  const V = add(Vinf, mul(Zth, I)), EQ = add(V, mul(cx(0, Xq), I)), delta = arg(EQ), Idm = -mul(I, ej(-delta)).im, Epq = abs(EQ) - (Xq - Xdp) * Idm;
  return {delta, Epq, Efd: Epq + (Xd - Xdp) * Idm, Idm, vf0: Math.sqrt(2) * (Epq + (Xd - Xdp) * Idm) * MP.Rf / (W * MP.Maf)};
}
function integrate(P0, Vt0, Pm1, t1, tEnd, h, k, ka) {
  const q = equilibrium(P0, Vt0), Pm = (t) => (t >= t1 ? Pm1 : P0), Vref = Vt0 / Math.sqrt(3), vf0 = q.vf0, conv = q.Efd / vf0;   // fem por volt de campo
  let x = [q.delta, 0, q.Epq];
  const out = [];
  const efd = (n) => q.Efd + conv * ka * (Vref - n.Vt);   // Efd = Efd0 + conv·Ka·(Vref − Vt), Vt fase eficaz
  const f = (t, x) => {
    const n = network(x[0], x[2], k);
    return [W * x[1], (Pm(t) - n.Pe) / (Jm * wm * wm), (efd(n) - x[2] - (Xd - Xdp) * n.Idm) / Tdo];
  };
  for (let t = 0; t <= tEnd + 1e-12; t += h) {
    const n = network(x[0], x[2], k); out.push({t, delta: x[0], Pe: n.Pe, Vt: n.Vt, Epq: x[2], Idm: n.Idm, Efd: efd(n)});
    const k1 = f(t, x), k2 = f(t + h / 2, x.map((v, i) => v + h / 2 * k1[i])), k3 = f(t + h / 2, x.map((v, i) => v + h / 2 * k2[i])), k4 = f(t + h, x.map((v, i) => v + h * k3[i]));
    x = x.map((v, i) => v + h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  return {out, q};
}
const at = (out, t, h) => { const i = Math.min(out.length - 2, Math.floor(t / h + 1e-9)), a = out[i], b = out[i + 1], f = (t - a.t) / h; return Object.fromEntries(['delta', 'Pe', 'Vt', 'Epq', 'Idm', 'Efd'].map((k) => [k, a[k] + f * (b[k] - a[k])])); };

test('AVR desenhado (proporcional) na 3ª ordem: δ, Pe, Vt, E′q e Efd coincidem com o RK4 independente depois de um degrau de potência mecânica', async () => {
  const Vph = Vn / Math.sqrt(3), probe = await run([...base, ...avr(1, Vph)], 0.6);
  const vf0 = probe.diagnostics.find((x) => x.code === 'rms-control-init-command').expected;   // o valor de regime que o fluxo exige do campo
  const r = await run([...base, ...avr(vf0, Vph)], 0.6);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const P0 = r.signals['G.Pm'][0], Vt0 = r.signals['G.Vt'][0], Pm1 = r.signals['G.Pm'].at(-1), h = 1e-4, d0 = r.signals['G.delta'][0];
  const {out, q} = integrate(P0, Vt0, Pm1, 0.5, 4, h, Xq - Xdp, KA), E0 = r.signals['G.Efd'][0];
  assert.ok(Math.abs(q.vf0 - vf0) < 1e-3 * vf0, `Vf0 independente ${q.vf0} × ${vf0}`);
  let wD = 0, wP = 0, wV = 0, wE = 0, swing = 0, efdMove = 0;
  r.time.forEach((t, i) => {
    const s = at(out, t, h);
    wD = Math.max(wD, Math.abs((r.signals['G.delta'][i] - d0) - (s.delta - q.delta))); wP = Math.max(wP, Math.abs(r.signals['G.Pe'][i] - s.Pe) / Pm1);
    wV = Math.max(wV, Math.abs(r.signals['G.Vt'][i] - s.Vt * Math.sqrt(3)) / Vt0); wE = Math.max(wE, Math.abs(r.signals['G.Efd'][i] * Vph - s.Efd) / (E0 * Vph));
    swing = Math.max(swing, Math.abs(s.delta - q.delta)); efdMove = Math.max(efdMove, Math.abs(s.Efd - q.Efd) / q.Efd);
  });
  console.log(`oscilação ${swing.toFixed(3)} rad, Efd varia até ${(100 * efdMove).toFixed(1)} %; pior δ ${wD.toExponential(2)} rad, Pe ${wP.toExponential(2)}, Vt ${wV.toExponential(2)}, Efd ${wE.toExponential(2)}`);
  assert.ok(swing > 0.1 && efdMove > 0.01, 'o AVR atua de verdade');
  assert.ok(wD < 3e-4, `δ ${wD}`); assert.ok(wP < 1e-4, `Pe ${wP}`); assert.ok(wV < 2e-5, `Vt ${wV}`); assert.ok(wE < 1e-4, `Efd ${wE}`);
});
