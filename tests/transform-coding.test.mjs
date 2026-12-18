import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DCT_MATRIX, dct8x8, idct8x8, dctBasis, ZIGZAG, JPEG_LUMINANCE_TABLE, scaleQuantizationTable,
  quantizeBlock, dequantizeBlock, sizeCategory, blockSymbols, imageDistortion
} from '../assets/js/core/transform-coding.js';
import {mulberry32} from '../assets/js/core/random.js';

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (tol ${tol})`);

test('DCT matrix is orthonormal', () => {
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    let s = 0;
    for (let k = 0; k < 8; k++) s += DCT_MATRIX[i * 8 + k] * DCT_MATRIX[j * 8 + k];
    close(s, i === j ? 1 : 0, 1e-14);
  }
});

test('DCT: perfect reconstruction, energy preservation and analytical DC', () => {
  const random = mulberry32(3);
  for (let trial = 0; trial < 50; trial++) {
    const x = Array.from({length: 64}, () => Math.round(255 * random()) - 128);
    const X = dct8x8(x), y = idct8x8(X);
    x.forEach((v, i) => close(y[i], v, 1e-9));
    close(X.reduce((a, v) => a + v * v, 0), x.reduce((a, v) => a + v * v, 0), 1e-6);
  }
  const constant = dct8x8(Array(64).fill(10));
  close(constant[0], 80, 1e-12); // X00 = 8·c for the orthonormal DCT
  for (let i = 1; i < 64; i++) close(constant[i], 0, 1e-12);
});

test('DCT basis functions: the transform of a basis image is a unit impulse', () => {
  for (const [u, v] of [[0, 0], [0, 3], [5, 1], [7, 7]]) {
    const X = dct8x8(dctBasis(u, v));
    for (let i = 0; i < 64; i++) close(X[i], i === u * 8 + v ? 1 : 0, 1e-12);
  }
  assert.throws(() => dctBasis(8, 0), RangeError);
});

test('zigzag scan matches ITU-T T.81 Figure 5', () => {
  assert.deepEqual(ZIGZAG.slice(0, 15), [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4]);
  assert.deepEqual(ZIGZAG.slice(-4), [47, 55, 62, 63]);
  assert.equal(new Set(ZIGZAG).size, 64);
});

test('quality scaling follows the IJG convention', () => {
  assert.deepEqual(scaleQuantizationTable(50), [...JPEG_LUMINANCE_TABLE]);
  assert.ok(scaleQuantizationTable(100).every(v => v === 1));
  assert.deepEqual(scaleQuantizationTable(10).slice(0, 4), [80, 55, 50, 80]); // S = 500
  assert.deepEqual(scaleQuantizationTable(75).slice(0, 4), [8, 6, 5, 8]); // S = 50
  assert.ok(scaleQuantizationTable(1).every(v => v <= 255 && v >= 1));
  assert.throws(() => scaleQuantizationTable(0), RangeError);
  assert.throws(() => scaleQuantizationTable(50.5), RangeError);
});

test('quantization: error bounded by half a step', () => {
  const table = scaleQuantizationTable(30), random = mulberry32(9);
  const X = Array.from({length: 64}, () => 400 * (random() - 0.5));
  const levels = quantizeBlock(X, table), Xhat = dequantizeBlock(levels, table);
  X.forEach((v, i) => assert.ok(Math.abs(v - Xhat[i]) <= table[i] / 2 + 1e-12));
});

test('JPEG magnitude categories and run-length symbols', () => {
  assert.deepEqual([0, 1, -1, 2, 3, -4, 7, 8, 255, -1023].map(sizeCategory), [0, 1, 1, 2, 2, 3, 3, 4, 8, 10]);
  const levels = new Array(64).fill(0);
  levels[0] = 12; levels[ZIGZAG[1]] = -3; levels[ZIGZAG[20]] = 1;
  const s = blockSymbols(levels, 10);
  assert.deepEqual(s.dc, {difference: 2, size: 2});
  assert.deepEqual(s.ac.map(a => a.symbol), [0x02, 0xf0, 0x21, 0x00]); // 18 zeros = ZRL + run 2
  assert.equal(s.amplitudeBits, 2 + 2 + 1);
  levels[ZIGZAG[63]] = 5;
  assert.equal(blockSymbols(levels, 12).eob, false);
  assert.deepEqual(blockSymbols(new Array(64).fill(0)).ac.map(a => a.symbol), [0x00]);
});

test('distortion metrics', () => {
  const a = Uint8Array.from([0, 10, 20, 30]), b = Uint8Array.from([0, 12, 20, 26]);
  const {mse, psnr} = imageDistortion(a, b);
  close(mse, 5);
  close(psnr, 10 * Math.log10(255 * 255 / 5), 1e-12);
  assert.equal(imageDistortion(a, a).psnr, Infinity);
  assert.throws(() => imageDistortion(a, b.slice(1)), RangeError);
});
