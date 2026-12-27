import test from 'node:test';
import assert from 'node:assert/strict';
import { expm, expmTaylor } from '../assets/js/core/matrix.js';
import { c2d, c2dSlope, c2dWithSlope } from '../assets/js/core/control.js';
import { expmReference } from '../scripts/validation/fastsim-expm-trajectories.mjs';

// expmTaylor (Taylor de grau 16, discretização do FastSim) e c2dWithSlope (uma exponencial para Ad, Bd, Bs e Bq).
const relative = (A, R) => { let e = 0, m = 0; R.forEach((r, i) => r.forEach((v, j) => { e = Math.max(e, Math.abs(A[i][j] - v)); m = Math.max(m, Math.abs(v)); })); return m ? e / m : e; };
let seed = 99;
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };
const random = (n, m, scale) => Array.from({ length: n }, () => Array.from({ length: m }, () => rnd() * scale));

test('casos analíticos: zero, nilpotente (exata), rotação, diagonal e vazia', () => {
  assert.deepEqual(expmTaylor([]), []);
  assert.deepEqual(expmTaylor([[0, 0], [0, 0]]), [[1, 0], [0, 1]]);
  assert.deepEqual(expmTaylor([[0, 0.5, 0], [0, 0, 0.5], [0, 0, 0]]), [[1, 0.5, 0.125], [0, 1, 0.5], [0, 0, 1]]);
  for (const t of [1e-9, 0.7, 3, 50]) assert.ok(relative(expmTaylor([[0, -t], [t, 0]]), [[Math.cos(t), -Math.sin(t)], [Math.sin(t), Math.cos(t)]]) < 1e-13 * Math.max(1, t), `t = ${t}`);
  assert.ok(relative(expmTaylor([[1, 0], [0, -2]]), [[Math.E, 0], [0, Math.exp(-2)]]) < 1e-15);
});

test('concorda com expm (Padé) em matrizes aleatórias e satisfaz E(A)·E(-A) = I', () => {
  for (const n of [2, 5, 12, 30]) for (const scale of [1e-6, 0.5, 4]) {
    const A = random(n, n, scale), E = expmTaylor(A), F = expmTaylor(A.map((r) => r.map((v) => -v)));
    assert.ok(relative(E, expm(A)) < 1e-11, `${n} ${scale}`);
    const P = E.map((r) => F[0].map((_, j) => r.reduce((s, v, k) => s + v * F[k][j], 0)));
    P.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - (i === j)) < 1e-6)));
  }
});

test('modo muito mais rápido que o passo: o modo rápido some e o lento fica com o ganho estático', () => {
  // x1' = -1e9(x1 - x2), x2' = -x2 com h = 1: x1 acompanha x2 → e^-1·(1 + 1e-9)
  const E = expmTaylor([[-1e9, 1e9], [0, -1]]);
  assert.ok(Math.abs(E[0][0]) < 1e-12 && Math.abs(E[1][1] - Math.exp(-1)) < 1e-6 && Math.abs(E[0][1] - Math.exp(-1)) < 1e-6, JSON.stringify(E));
});

test('entradas enormes terminam e entradas não finitas são recusadas', () => {
  assert.equal(expmTaylor([[1e300, 1], [1, -1e300]]).length, 2);
  assert.equal(expmTaylor([[1e308, 1e308], [1e308, 1e308]]).length, 2);
  assert.throws(() => expmTaylor([[NaN]]), RangeError);
  assert.throws(() => expmTaylor([[1, 2]]));
});

test('c2dWithSlope: iguais a c2d e a c2dSlope nas colunas pedidas, em qualquer ordem, e só c2d com a lista vazia', () => {
  for (const [n, m, idx] of [[1, 1, [0]], [3, 4, [2, 0]], [8, 3, [0, 1, 2]], [6, 5, []]]) {
    const A = random(n, n, 200), B = random(n, m, 50), h = 1e-2, r = c2dWithSlope(A, B, idx, h), d = c2d(A, B, h);
    assert.ok(relative(r.Ad, d.Ad) < 1e-11 && relative(r.Bd, d.Bd) < 1e-11, `${n}x${m}`);
    if (!idx.length) { assert.deepEqual(r.Bs, A.map(() => [])); continue; }
    const s = c2dSlope(A, B.map((row) => idx.map((j) => row[j])), h);
    assert.ok(relative(r.Bs, s.Bs) < 1e-9 && relative(r.Bq, s.Bq) < 1e-9, `${n}x${m}: ${relative(r.Bs, s.Bs)} ${relative(r.Bq, s.Bq)}`);
  }
  assert.deepEqual(c2dWithSlope([], [], [], 1), { Ad: [], Bd: [], Bs: [], Bq: [] });
  assert.throws(() => c2dWithSlope([[1]], [[1]], [1], 1), RangeError);
  assert.throws(() => c2dWithSlope([[1]], [[1, 2]], [0, 0], 1), RangeError);
  assert.throws(() => c2dWithSlope([[1]], [[1]], [0], 0), RangeError);
});

test('integrador com entrada em parábola: x(h) exato', () => {
  // x' = u, u = um + b·s' + k·s'²: ∫ = h(um + k/12)
  const h = 0.1, { Ad, Bd, Bs, Bq } = c2dWithSlope([[0]], [[1]], [0], h);
  assert.deepEqual(Ad, [[1]]);
  assert.ok(Math.abs(Bd[0][0] - h) < 1e-16 && Math.abs(Bs[0][0]) < 1e-16 && Math.abs(Bq[0][0] - h / 12) < 1e-16);
});

test('rede rígida: contra a exponencial em dupla-dupla, erro menor que o de expm (docs/validation/fastsim-expm.md)', () => {
  // casos fechados da própria referência: [[-a, a], [0, -1]] tem e^-1 no modo lento e a/(a-1)·(e^-1 - e^-a) no acoplamento
  for (const a of [100, 1e4, 1e6]) {
    const A = [[-a, a], [0, -1]], R = [[Math.exp(-a), a / (a - 1) * (Math.exp(-1) - Math.exp(-a))], [0, Math.exp(-1)]];
    assert.ok(relative(expmReference(A), R) < 4e-16, `referência, a = ${a}`);
  }
  let taylor = 0, pade = 0;
  for (let k = 0; k < 20; k++) {   // modos de 1 a 1e7, acoplados
    const n = 6, A = Array.from({ length: n }, (_, i) => { const w = 10 ** (7 * i / (n - 1)), r = Array.from({ length: n }, () => rnd() * w); r[i] = -w * (i ? n : 0.5); return r; }), E = expmReference(A);
    taylor = Math.max(taylor, relative(expmTaylor(A), E)); pade = Math.max(pade, relative(expm(A), E));
  }
  assert.ok(taylor < 1e-7, String(taylor)); assert.ok(taylor < pade, `${taylor} ${pade}`);
});
