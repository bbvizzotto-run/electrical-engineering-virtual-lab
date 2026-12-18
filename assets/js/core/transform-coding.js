/**
 * Block transform coding: orthonormal 8×8 DCT-II, JPEG quantization tables,
 * zigzag scan, JPEG-style run-length symbols and image distortion metrics.
 *
 * Pure ESM without DOM. Blocks are Float64Array/Array of length 64 in row-major
 * order (index = 8·row + column). Invalid input throws TypeError/RangeError.
 * See docs/API.md (Codificação por transformada) and docs/IMAGE-COMPRESSION.md.
 */

export const BLOCK = 8;

/** Orthonormal DCT-II matrix A (8×8, row-major): X = A x Aᵀ, x = Aᵀ X A. */
export const DCT_MATRIX = Object.freeze(Array.from({length: 64}, (_, i) => {
  const k = Math.floor(i / 8), n = i % 8;
  const scale = k === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8);
  return scale * Math.cos(((2 * n + 1) * k * Math.PI) / 16);
}));

function checkBlock(block, name = 'block') {
  if ((!Array.isArray(block) && !ArrayBuffer.isView(block)) || block.length !== 64) throw new TypeError(`${name} deve ter 64 elementos.`);
  for (let i = 0; i < 64; i++) if (typeof block[i] !== 'number' || !Number.isFinite(block[i])) throw new TypeError(`${name} deve conter números finitos.`);
}

// out = L · M · R for 8×8 matrices given as flat arrays; `lt`/`rt` select transposes.
function triple(L, M, R, lt, rt) {
  const tmp = new Float64Array(64), out = new Float64Array(64);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    let s = 0;
    for (let k = 0; k < 8; k++) s += (lt ? L[k * 8 + i] : L[i * 8 + k]) * M[k * 8 + j];
    tmp[i * 8 + j] = s;
  }
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    let s = 0;
    for (let k = 0; k < 8; k++) s += tmp[i * 8 + k] * (rt ? R[j * 8 + k] : R[k * 8 + j]);
    out[i * 8 + j] = s;
  }
  return out;
}

/** Forward 2-D orthonormal DCT-II of an 8×8 block (row-major). */
export function dct8x8(block) {
  checkBlock(block);
  return triple(DCT_MATRIX, block, DCT_MATRIX, false, true);
}

/** Inverse 2-D orthonormal DCT (DCT-III) of an 8×8 coefficient block. */
export function idct8x8(coefficients) {
  checkBlock(coefficients, 'coefficients');
  return triple(DCT_MATRIX, coefficients, DCT_MATRIX, true, false);
}

/** Basis image (8×8) for frequency pair (u, v): row u of A ⊗ row v of A. */
export function dctBasis(u, v) {
  if (![u, v].every(x => Number.isInteger(x) && x >= 0 && x < 8)) throw new RangeError('u e v devem ser inteiros em [0, 7].');
  return Float64Array.from({length: 64}, (_, i) => DCT_MATRIX[u * 8 + Math.floor(i / 8)] * DCT_MATRIX[v * 8 + (i % 8)]);
}

/** Zigzag scan order: ZIGZAG[k] is the row-major index of the k-th coefficient. */
export const ZIGZAG = Object.freeze((() => {
  const order = [];
  for (let s = 0; s < 15; s++) {
    const cells = [];
    for (let r = 0; r < 8; r++) { const c = s - r; if (c >= 0 && c < 8) cells.push(r * 8 + c); }
    order.push(...(s % 2 === 0 ? cells.reverse() : cells));
  }
  return order;
})());

/** JPEG luminance quantization table (ITU-T T.81, Annex K, Table K.1), row-major. */
export const JPEG_LUMINANCE_TABLE = Object.freeze([
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
]);

/**
 * Scale a base table with the quality factor Q ∈ [1, 100] (IJG libjpeg
 * convention): S = 5000/Q for Q < 50, S = 200 − 2Q otherwise;
 * q = clamp(⌊(S·T + 50)/100⌋, 1, 255).
 */
export function scaleQuantizationTable(quality, base = JPEG_LUMINANCE_TABLE) {
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new RangeError('quality deve ser inteiro em [1, 100].');
  checkBlock(base, 'base');
  const scale = quality < 50 ? 5000 / quality : 200 - 2 * quality;
  return Array.from(base, t => Math.min(255, Math.max(1, Math.floor((t * scale + 50) / 100))));
}

/** Uniform quantization with reconstruction: q = round(X/Δ), X̂ = q·Δ. */
export function quantizeBlock(coefficients, table) {
  checkBlock(coefficients, 'coefficients');
  checkBlock(table, 'table');
  if ([...table].some(t => t <= 0)) throw new RangeError('table deve ser positiva.');
  return Int32Array.from(coefficients, (c, i) => Math.round(c / table[i]));
}
export function dequantizeBlock(levels, table) {
  checkBlock(levels, 'levels');
  checkBlock(table, 'table');
  return Float64Array.from(levels, (q, i) => q * table[i]);
}

/** JPEG magnitude category: number of bits of |x| (0 for x = 0). */
export function sizeCategory(value) {
  if (!Number.isInteger(value)) throw new TypeError('value deve ser inteiro.');
  let a = Math.abs(value), s = 0;
  while (a > 0) { s++; a >>>= 1; }
  return s;
}

/**
 * JPEG baseline-style symbols for one quantized block (row-major levels).
 * DC: category of the difference to `previousDc`. AC (zigzag order):
 * (run, size) pairs as symbol 16·run + size, ZRL = 0xF0 for 16 zeros, EOB = 0x00.
 * Returns {dc:{difference, size}, ac:[{run, size, value, symbol}], eob, amplitudeBits}.
 */
export function blockSymbols(levels, previousDc = 0) {
  checkBlock(levels, 'levels');
  if (!Number.isInteger(previousDc)) throw new TypeError('previousDc deve ser inteiro.');
  const difference = levels[0] - previousDc;
  const dcSize = sizeCategory(difference);
  let amplitudeBits = dcSize, run = 0;
  const ac = [];
  let last = 0;
  for (let k = 63; k >= 1; k--) if (levels[ZIGZAG[k]] !== 0) { last = k; break; }
  for (let k = 1; k <= last; k++) {
    const value = levels[ZIGZAG[k]];
    if (value === 0) { run++; continue; }
    while (run > 15) { ac.push({run: 15, size: 0, value: 0, symbol: 0xf0}); run -= 16; }
    const size = sizeCategory(value);
    ac.push({run, size, value, symbol: 16 * run + size});
    amplitudeBits += size;
    run = 0;
  }
  const eob = last < 63;
  if (eob) ac.push({run: 0, size: 0, value: 0, symbol: 0x00});
  return {dc: {difference, size: dcSize}, ac, eob, amplitudeBits};
}

/** Mean squared error and PSNR (dB) between two equally sized 8-bit images. */
export function imageDistortion(reference, test, peak = 255) {
  if (!ArrayBuffer.isView(reference) && !Array.isArray(reference)) throw new TypeError('reference deve ser um vetor.');
  if (!test || test.length !== reference.length || !reference.length) throw new RangeError('As imagens devem ter o mesmo tamanho não nulo.');
  if (!(peak > 0)) throw new RangeError('peak deve ser positivo.');
  let sum = 0;
  for (let i = 0; i < reference.length; i++) { const d = reference[i] - test[i]; sum += d * d; }
  const mse = sum / reference.length;
  return {mse, psnr: mse === 0 ? Infinity : 10 * Math.log10((peak * peak) / mse)};
}
