import test from 'node:test';
import assert from 'node:assert/strict';
import { msolve, solveAugmented } from '../assets/js/core/matrix.js';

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
