import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AUGMENTED_WASM_MIN, msolve, solveAugmented } from '../assets/js/core/matrix.js';
import { activeKernels, initKernels, useJavaScriptKernels } from '../assets/js/core/wasm-kernels.js';

// solveAugmented (engine.js, coupledEmf): mesma conta de msolve, sem criar arrays.
let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };
const solve = (A, b) => { const n = b.length, M = Float64Array.from(A.flatMap((r, i) => [...r, b[i]])); return [...solveAugmented(M, n, new Float64Array(n), new Int32Array(n))]; };

test('solveAugmented: idêntico bit a bit a msolve, com pivotamento e zeros', () => {
  for (let k = 0; k < 400; k++) {
    const n = 1 + k % 16, sparse = k % 3 === 0;
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (sparse && i !== (j + 1) % n && rnd() > 0 ? 0 : rnd() * 10 ** (k % 7 - 3)))), b = Array.from({ length: n }, rnd);
    let want; try { want = msolve(A, b.map((v) => [v])).map((r) => r[0]); } catch (e) { assert.equal(e.code, 'SINGULAR_MATRIX'); assert.throws(() => solve(A, b), { code: 'SINGULAR_MATRIX' }); continue; }
    assert.ok(solve(A, b).every((v, i) => Object.is(v, want[i])), `caso ${k}`);
  }
});

test('solveAugmented: recusa matriz singular e valores não finitos, como msolve', () => {
  assert.throws(() => solve([[1, 2], [2, 4]], [1, 1]), { code: 'SINGULAR_MATRIX' });
  assert.throws(() => solve([[1, NaN], [2, 4]], [1, 1]), RangeError);
  assert.throws(() => solve([[1, 0], [2, 4]], [1, Infinity]), RangeError);
});

const bytes = readFileSync(new URL('../assets/wasm/eevl-kernels.wasm', import.meta.url));
for (const mode of ['js', 'wasm']) test(`solveAugmented (${mode}): vetores reaproveitados, com pivôs trocados e depois de uma recusa`, async () => {
  useJavaScriptKernels();
  // referência sempre em JavaScript
  const cases = [];
  for (const n of [1, 3, AUGMENTED_WASM_MIN - 1, AUGMENTED_WASM_MIN, AUGMENTED_WASM_MIN + 1, 33]) for (let k = 0; k < 8; k++) {
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => rnd() + (j === (i * 2 + k) % n ? n : 0))), b = Array.from({ length: n }, rnd);
    let want; try { want = msolve(A, b.map((v) => [v])).map((r) => r[0]); } catch { want = null; }
    cases.push({ n, A, b, want });
  }
  assert.ok(cases.filter((q) => q.want).length > 30);
  try {
    if (mode === 'wasm') { await initKernels({ mode: 'wasm', bytes }); assert.ok(activeKernels()); }
    const work = new Map();
    for (const { n, A, b, want } of cases) {
      if (!work.has(n)) work.set(n, { M: new Float64Array(n * (n + 1)), x: new Float64Array(n), off: new Int32Array(n) });
      const { M, x, off } = work.get(n), run = (A, b) => { A.forEach((r, i) => { M.set(r, i * (n + 1)); M[i * (n + 1) + n] = b[i]; }); return solveAugmented(M, n, x, off); };
      x.fill(7);
      assert.throws(() => run(A.map((r) => r.map(() => 0)), b), { code: 'SINGULAR_MATRIX' });
      assert.throws(() => run(A, b.map(() => NaN)), RangeError);
      assert.ok(x.every((v) => v === 7), 'uma recusa não altera x');
      if (!want) { assert.throws(() => run(A, b), { code: 'SINGULAR_MATRIX' }); continue; }
      assert.equal(run(A, b), x);
      assert.ok(x.every((v, i) => Object.is(v, want[i])), `n = ${n}`);
    }
  } finally { useJavaScriptKernels(); }
});
