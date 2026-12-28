// Independent IEEE-30 reference and per-file solver fixture; both flow and fault checks use the same mathematics.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../../assets/js/evlm/edit.js';
import {resolveComponents} from '../../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../../assets/js/editor/region-component.js';
import {BUS, GEN, BR} from '../../scripts/lib/ieee30-data.mjs';
import {VBUS, elements, line} from '../../scripts/lib/ieee30-example.mjs';
import {makeLoader} from './harness.mjs';

// ---- resolver ------------------------------------------------------------------------------------------------------------------------------------
const wrap = (els, extra = '') => ['evlm 1', 'model m', '  netlist', ...els.map(line), '  end', '  drawings',
  `    SEP1 = sep_region(label='x', width=6000, height=3000, representation=abc, S_base=100e6, V_base=132000, anchor='EQ1.S', ${extra}members=[${els.map((e) => `'${e.id}'`).join(', ')}], x=0, y=0)`, '  end', 'end', ''].join('\n');
const SFX = {line: {P: 'a', Q: 'a2'}, trafo: {H: 'A', X: 'a'}, shunt: {P: 'a'}, load: {S: 'a'}, slack: {S: 'a'}, gen: {S: 'a'}, dg: {S: 'a'}, fault: {F: 'a'}};
function pinsOfBuses(els) {
  const pin = new Map();
  for (const e of els) for (const [p, n] of Object.entries(e.ports)) if (/^b\d+$/.test(n) && SFX[e.role]?.[p] && !pin.has(+n.slice(1))) pin.set(+n.slice(1), `${e.id}.${SFX[e.role][p]}`);
  return pin;
}

export function makeIeee30Fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ieee30-')), loader = makeLoader(dir);
  async function solve(opts, region = {}, edit = (t) => t) {
    const els = elements(opts), {view} = createEvlmDocument(edit(wrap(els))), m = view.model;
    assert.deepEqual(view.problems.validation.filter((p) => p.code !== 'E110'), [], 'texto da rede'); // a rede sem a referência de terra só no teste
    const reg = regionsOfState(m.diagram).regions[0];
    const r = solveRegionFlow(await resolveComponents(m, {}, {loader}), {...reg, ...region});
    const pin = pinsOfBuses(els), at = (b) => r.buses.find((x) => x.pins.includes(pin.get(b)));
    return {r, els, at, el: (id) => r.elements.find((x) => x.id === id)};
  }
  return { loader, solve, dispose: () => rmSync(dir, {recursive: true, force: true}) };
}

// ---- Newton–Raphson independente (polar, Jacobiano numérico), com limites de potência reativa ------------------------------------------------------
const cx = {add: (a, b) => [a[0] + b[0], a[1] + b[1]], sub: (a, b) => [a[0] - b[0], a[1] - b[1]], mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], inv: (a) => { const d = a[0] * a[0] + a[1] * a[1]; return [a[0] / d, -a[1] / d]; }, conj: (a) => [a[0], -a[1]]};
function ybus(taps = true) {
  const n = 30, Y = Array.from({length: n}, () => Array.from({length: n}, () => [0, 0]));
  for (const [f, t, r, x, b, tap] of BR) {
    const ys = cx.inv([r, x]), tau = taps && tap ? tap : 1, i = f - 1, j = t - 1, bc = [0, b / 2];
    Y[i][i] = cx.add(Y[i][i], [(ys[0] + bc[0]) / tau ** 2, (ys[1] + bc[1]) / tau ** 2]); Y[j][j] = cx.add(Y[j][j], cx.add(ys, bc));
    Y[i][j] = cx.sub(Y[i][j], [ys[0] / tau, ys[1] / tau]); Y[j][i] = cx.sub(Y[j][i], [ys[0] / tau, ys[1] / tau]);
  }
  for (const row of BUS) Y[row[0] - 1][row[0] - 1] = cx.add(Y[row[0] - 1][row[0] - 1], [row[4] / 100, row[5] / 100]);
  return Y;
}
function solveLinear(A, b) {   // eliminação de Gauss com pivô parcial (real)
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}
/** @param {{pg:Object<number,number>, dg?:Object<number,number>, vset:Object<number,number>, qlim:Object<number,[number,number]>}} c  potências em pu de 100 MVA */
function newton(c) {
  const n = 30, Y = ybus(), pd = BUS.map((r) => r[2] / 100 - (c.dg?.[r[0]] ?? 0)), qd = BUS.map((r) => r[3] / 100), pq = new Set(BUS.map((r) => r[0]).filter((b) => b !== 1 && !(b in c.pg)));
  const th = Array(n).fill(0), vm = Array.from({length: n}, (_, i) => c.vset[i + 1] ?? 1), fixedQ = {};
  const mismatch = () => {
    const f = [];
    for (let i = 0; i < n; i++) {
      let s = [0, 0]; for (let j = 0; j < n; j++) { const v = cx.mul(Y[i][j], [vm[j] * Math.cos(th[j]), vm[j] * Math.sin(th[j])]); s = cx.add(s, v); }
      const S = cx.mul([vm[i] * Math.cos(th[i]), vm[i] * Math.sin(th[i])], cx.conj(s));
      if (i > 0) f.push((c.pg[i + 1] ?? 0) - pd[i] - S[0]);
      if (pq.has(i + 1)) f.push(-qd[i] + (fixedQ[i + 1] ?? 0) - S[1]);
    }
    return f;
  };
  const idx = [...Array(n).keys()].slice(1);
  let qi = [];   // barras PQ: refeito a cada passada externa, porque um gerador no limite vira PQ
  const pack = () => [...idx.map((i) => th[i]), ...qi.map((i) => vm[i])], unpack = (x) => { idx.forEach((i, k) => { th[i] = x[k]; }); qi.forEach((i, k) => { vm[i] = x[idx.length + k]; }); };
  for (let outer = 0; outer < 10; outer++) {
    qi = idx.filter((i) => pq.has(i + 1));
    for (let it = 0; it < 30; it++) {
      const f = mismatch(); if (Math.max(...f.map(Math.abs)) < 1e-12) break;
      const x0 = pack(), J = f.map(() => []);
      for (let k = 0; k < x0.length; k++) { const d = 1e-7, a = [...x0], b = [...x0]; a[k] += d; b[k] -= d; unpack(a); const fa = mismatch(); unpack(b); const fb = mismatch(); fa.forEach((v, r) => { J[r][k] = (v - fb[r]) / (2 * d); }); }
      unpack(x0); const dx = solveLinear(J, f.map((v) => -v)); unpack(x0.map((v, k) => v + dx[k]));
    }
    // potência reativa dos geradores e limites
    let changed = false;
    for (const [b, [qmin, qmax]] of Object.entries(c.qlim)) {
      const i = +b - 1; if (pq.has(+b) || +b === 1) continue;
      let s = [0, 0]; for (let j = 0; j < n; j++) s = cx.add(s, cx.mul(Y[i][j], [vm[j] * Math.cos(th[j]), vm[j] * Math.sin(th[j])]));
      const Q = cx.mul([vm[i] * Math.cos(th[i]), vm[i] * Math.sin(th[i])], cx.conj(s))[1] + qd[i];
      if (Q > qmax + 1e-9 || Q < qmin - 1e-9) { pq.add(+b); fixedQ[+b] = Math.min(Math.max(Q, qmin), qmax); changed = true; }
    }
    if (!changed) break;
  }
  return {vm, th, pq, fixedQ};
}
const qlim = Object.fromEntries(GEN.slice(1).map((g) => [g[0], [g[4] / 100, g[3] / 100]]));
const vset = Object.fromEntries(GEN.map((g) => [g[0], g[5]]));
const maxDiff = (a, ref) => { let dv = 0, da = 0; for (let b = 1; b <= 30; b++) { dv = Math.max(dv, Math.abs(a.at(b).V / VBUS(b) - ref.vm[b - 1])); da = Math.max(da, Math.abs(a.at(b).angle - ref.th[b - 1] * 180 / Math.PI)); } return {dv, da}; };

export {wrap, pinsOfBuses, cx, ybus, solveLinear, newton, qlim, vset, maxDiff};
