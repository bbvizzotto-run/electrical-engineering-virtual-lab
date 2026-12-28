// IEEE 30-bus short-circuit validation, in an independent CI file to balance the full Node suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {BUS, SBASE} from '../scripts/lib/ieee30-data.mjs';
import {DISPATCH, FAULT_BUSES, VBUS} from '../scripts/lib/ieee30-example.mjs';
import {makeIeee30Fixture, pinsOfBuses, cx, ybus, solveLinear, newton, qlim, vset} from './helpers/ieee30-verification.mjs';

const {solve, dispose} = makeIeee30Fixture();
test.after(dispose);

// ---- curto-circuito: impedância de Thévenin por barra contra uma Zbus independente ------------------------------------------------------------
test('Z1 de cada barra (curto-circuito) igual à Zbus independente: ramos π, taps, cargas como admitâncias pré-falta, máquinas atrás de X\u2032d, referência ideal', async () => {
  const dg = {12: 10, 18: 6}, s = await solve({dispatch: DISPATCH, rs: 1e-5, dg: {12: 10e6, 18: 6e6}, faults: [12], faultOn: [12]}, {analysis: 'short-circuit'});
  assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  const ref = newton({pg: {2: 0.4, 5: 0.1, 8: 0.1, 11: 0.12, 13: 0.12}, dg: {12: 0.1, 18: 0.06}, vset, qlim}), n = 30, Y = ybus();
  const V = ref.vm.map((m, i) => [m * Math.cos(ref.th[i]), m * Math.sin(ref.th[i])]);
  for (const row of BUS) if (row[2] > 0) { const S = [row[2] / 100, row[3] / 100], y = cx.mul(cx.conj(S), [1 / ref.vm[row[0] - 1] ** 2, 0]); Y[row[0] - 1][row[0] - 1] = cx.add(Y[row[0] - 1][row[0] - 1], y); }
  void dg;
  const MVA = {2: 60, 5: 50, 8: 50, 11: 30, 13: 30};
  for (const [b, mva] of Object.entries(MVA)) Y[b - 1][b - 1] = cx.add(Y[b - 1][b - 1], cx.inv([1e-5 * 100 / mva, 0.3 * 100 / mva]));
  // Zbus sem a referência (barra 1, ideal): resolve Y z = e_k para cada barra
  const red = [...Array(n).keys()].slice(1), Re = red.map((i) => red.map((j) => Y[i][j][0])), Im = red.map((i) => red.map((j) => Y[i][j][1]));
  const A = [...Re.map((r, i) => [...r, ...Im[i].map((v) => -v)]), ...Im.map((r, i) => [...r, ...Re[i]])];   // [G -B; B G] [zr; zi] = [e; 0]
  let worst = 0;
  const pin = pinsOfBuses(s.els);
  for (let k = 1; k < n; k++) {
    const e = Array(2 * red.length).fill(0); e[k - 1] = 1; const z = solveLinear(A, e), zr = z[k - 1], zi = z[red.length + k - 1], Zb = VBUS(k + 1) ** 2 / SBASE, got = s.r.levels.find((l) => l.bus === pin.get(k + 1)).Z1;
    worst = Math.max(worst, Math.hypot(got.re / Zb - zr, got.im / Zb - zi) / Math.hypot(zr, zi));
  }
  console.log(`  [ieee30] Z1 por barra contra a Zbus independente: erro relativo máximo ${worst.toExponential(2)}`);
  assert.ok(worst < 2e-4, `${worst}`);
  assert.ok(s.r.levels.find((l) => l.bus === pin.get(1)).ideal, 'a barra da referência é fonte ideal');
  void V;
});

test('uma falta trifásica franca por vez: só a ligada age; a corrente cai com a distância da fonte e fica perto de V/Z1 (diferença da saliência das máquinas)', async () => {
  const cur = {};
  for (const b of FAULT_BUSES) {
    const s = await solve({dispatch: DISPATCH, dg: {12: 10e6, 18: 6e6}, faults: FAULT_BUSES, faultOn: [b]}, {analysis: 'short-circuit'});
    assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics)); assert.equal(s.r.faults.length, 1); assert.equal(s.r.faults[0].id, `FLT${b}`);
    const ph = s.r.faults[0].phases.map((p) => p.I); assert.ok(Math.max(...ph) - Math.min(...ph) < 1e-6 * ph[0], 'três fases iguais');
    cur[b] = ph[0];
    const lv = s.r.levels.find((l) => l.bus === pinsOfBuses(s.els).get(b)), pre = (await solve({dispatch: DISPATCH, dg: {12: 10e6, 18: 6e6}}, {analysis: 'power-flow'})).at(b).V / Math.sqrt(3), classic = pre / Math.hypot(lv.Z1.re + 0.001, lv.Z1.im);
    assert.ok(Math.abs(ph[0] / classic - 1) < 0.05, `barra ${b}: ${ph[0]} contra ${classic}`);
  }
  assert.ok(cur[2] * 132 > cur[12] * 33 * 0.3, 'ordem de grandeza coerente entre as tensões');
});
