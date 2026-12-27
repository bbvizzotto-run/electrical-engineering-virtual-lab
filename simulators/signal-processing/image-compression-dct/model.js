/**
 * JPEG-style lossy image compression of a grayscale image: 8×8 DCT,
 * quantization with a quality-scaled table, zigzag/run-length symbols and an
 * entropy-coded rate estimate with optimal Huffman codes. Pure ESM without DOM.
 * Equations, assumptions and limits: docs/IMAGE-COMPRESSION.md.
 */
import {
  BLOCK, dct8x8, idct8x8, JPEG_LUMINANCE_TABLE, scaleQuantizationTable,
  quantizeBlock, dequantizeBlock, blockSymbols, imageDistortion
} from '../../../assets/js/core/transform-coding.js';
import {huffmanCode} from '../../../assets/js/core/source-coding.js';
import {mulberry32} from '../../../assets/js/core/random.js';

export const IMAGES = Object.freeze(['scene', 'gradient', 'edges', 'texture']);
export const TABLES = Object.freeze(['jpeg', 'uniform']);
export const FLAT_TABLE = Object.freeze(Array(64).fill(16));
export const RD_QUALITIES = Object.freeze([2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 98, 100]);

export const bounds = Object.freeze({quality: [1, 100], side: [8, 512], syntheticSize: 256});

export const presets = Object.freeze({
  typical: Object.freeze({image: 'scene', quality: 75, table: 'jpeg'}),
  blocking: Object.freeze({image: 'scene', quality: 8, table: 'jpeg'}),
  ringing: Object.freeze({image: 'edges', quality: 25, table: 'jpeg'}),
  smooth: Object.freeze({image: 'gradient', quality: 50, table: 'jpeg'}),
  uniform: Object.freeze({image: 'scene', quality: 50, table: 'uniform'})
});
export const defaults = presets.typical;

function fail(code) {
  const error = new RangeError(code);
  error.code = code;
  throw error;
}

const clamp8 = v => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** Deterministic 256×256 (by default) synthetic test images, 8-bit grayscale. */
export function syntheticImage(name, size = bounds.syntheticSize) {
  if (!IMAGES.includes(name)) fail('IMAGE');
  if (!Number.isInteger(size) || size < 16 || size > 512) fail('IMAGE_SIZE');
  const pixels = new Uint8ClampedArray(size * size), s = size / 256;
  const random = mulberry32(2026);
  if (name === 'texture') {
    // Smoothed seeded noise (two box-filter passes) plus a weave pattern.
    const noise = Float64Array.from({length: size * size}, () => random());
    const blur = src => {
      const out = new Float64Array(src.length);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let acc = 0, n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy >= 0 && yy < size && xx >= 0 && xx < size) { acc += src[yy * size + xx]; n++; }
        }
        out[y * size + x] = acc / n;
      }
      return out;
    };
    const smooth = blur(blur(noise));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const weave = 28 * Math.sin((2 * Math.PI * x) / (9 * s)) * Math.sin((2 * Math.PI * y) / (13 * s));
      pixels[y * size + x] = clamp8(128 + 420 * (smooth[y * size + x] - 0.5) + weave);
    }
    return {width: size, height: size, pixels};
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / s, v = y / s;
    let value;
    if (name === 'gradient') {
      const r = Math.hypot(u - 150, v - 110);
      value = 40 + 0.55 * u + 0.3 * v + 60 * Math.exp(-(r * r) / (2 * 55 * 55));
    } else if (name === 'edges') {
      // Hard edges not aligned with the 8×8 grid: tilted stripes, an 11-pixel
      // checkerboard, a disc and a thin diagonal line.
      if (v < 96) value = Math.floor((u + 0.55 * v + 3) / 7) % 2 ? 225 : 35;
      else if (v < 176) value = (Math.floor((u + 3) / 11) + Math.floor((v - 93) / 11)) % 2 ? 210 : 45;
      else {
        value = Math.hypot(u - 150, v - 216) < 31 ? 235 : (u < 61 ? 85 : 165);
        if (Math.abs(v - 176 - 0.5 * (u - 70)) < 1.6 && u > 70 && u < 230) value = 20;
      }
    } else {
      // "scene": sky gradient, sun, hills, house with window and a striped field.
      value = 200 - 0.35 * v;
      if (Math.hypot(u - 196, v - 52) < 22) value = 250;
      const hill = 150 + 18 * Math.sin(u / 23) + 10 * Math.sin(u / 9 + 1);
      if (v > hill) value = 105 + 0.15 * (v - hill) + 6 * Math.sin(u / 3.1 + v / 4.7);
      if (u > 40 && u < 112 && v > 120 && v < 190) {
        value = 175;
        if (u > 58 && u < 82 && v > 138 && v < 160) value = 60;
        if (u > 90 && u < 104 && v > 160) value = 85;
      }
      if (u >= 34 && u <= 118 && v > 120 - Math.min(u - 34, 118 - u) * 0.75 && v <= 120) value = 95;
      if (v > 200) value = (Math.floor(u / 4) % 2 ? 150 : 95) + 0.2 * (v - 200);
    }
    pixels[y * size + x] = clamp8(value);
  }
  return {width: size, height: size, pixels};
}

/** Validate an image {width, height, pixels} with 8-bit luminance in row-major order. */
export function validateImage(image) {
  if (!image || typeof image !== 'object') fail('IMAGE');
  const {width, height, pixels} = image;
  if (![width, height].every(n => Number.isInteger(n) && n >= bounds.side[0] && n <= bounds.side[1])) fail('IMAGE_SIZE');
  if ((!ArrayBuffer.isView(pixels) && !Array.isArray(pixels)) || pixels.length !== width * height) fail('IMAGE_DATA');
  for (let i = 0; i < pixels.length; i++) if (!(pixels[i] >= 0 && pixels[i] <= 255)) fail('IMAGE_DATA');
  return image;
}

/**
 * Level shift (−128), pad to multiples of 8 by edge replication and compute the
 * DCT of every block once; the result is reused for any quantization.
 */
export function analyzeImage(image) {
  const {width, height, pixels} = validateImage(image);
  const blocksX = Math.ceil(width / BLOCK), blocksY = Math.ceil(height / BLOCK);
  const coefficients = new Float64Array(blocksX * blocksY * 64);
  const block = new Float64Array(64);
  for (let by = 0; by < blocksY; by++) for (let bx = 0; bx < blocksX; bx++) {
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const y = Math.min(height - 1, by * 8 + r), x = Math.min(width - 1, bx * 8 + c);
      block[r * 8 + c] = pixels[y * width + x] - 128;
    }
    coefficients.set(dct8x8(block), (by * blocksX + bx) * 64);
  }
  return {width, height, pixels: Uint8ClampedArray.from(pixels), blocksX, blocksY, coefficients};
}

/**
 * State of the page in an address (assets/js/app-state.js): image, table, quality, the chosen experiment, '' for none, and the
 * inspected block. The pixels of an image that was sent do not fit in an address: 'custom' only says that there was one.
 */
export function checkState(state) {
  const {image, table, quality} = state;
  if (image !== 'custom' && !IMAGES.includes(image)) fail('IMAGE');
  quantizationTable(quality, table);
  const clean = {image, table, quality, preset: typeof state.preset === 'string' && Object.hasOwn(presets, state.preset) ? state.preset : ''};
  if (image === 'custom') return clean;
  const {bx, by} = state.block ?? {};
  if (![bx, by].every(n => Number.isInteger(n) && n >= 0 && n < bounds.syntheticSize / BLOCK)) fail('BLOCK');
  return {...clean, block: {bx, by}};
}

/** Quantization table for a quality factor and table shape ('jpeg' or 'uniform'). */
export function quantizationTable(quality, table = 'jpeg') {
  if (!Number.isInteger(quality) || quality < bounds.quality[0] || quality > bounds.quality[1]) fail('QUALITY');
  if (!TABLES.includes(table)) fail('TABLE');
  return scaleQuantizationTable(quality, table === 'jpeg' ? JPEG_LUMINANCE_TABLE : FLAT_TABLE);
}

function huffmanBits(counts) {
  const symbols = [...counts.keys()], weights = symbols.map(s => counts.get(s));
  if (!symbols.length) return {bits: 0, lengths: new Map()};
  const {lengths} = huffmanCode(weights);
  let bits = 0;
  const map = new Map();
  symbols.forEach((s, i) => { bits += lengths[i] * weights[i]; map.set(s, lengths[i]); });
  return {bits, lengths: map};
}

/**
 * Quantize, reconstruct and estimate the rate of an analyzed image.
 * Rate = optimal Huffman bits for DC size categories and AC (run, size)/EOB/ZRL
 * symbols + magnitude bits (JPEG baseline with optimized tables), without
 * headers, table transmission or the 16-bit code-length limit.
 */
export function encode(analysis, {quality, table = 'jpeg', reconstruct = true} = {}) {
  const q = quantizationTable(quality, table);
  const {width, height, blocksX, blocksY, coefficients} = analysis;
  const nBlocks = blocksX * blocksY;
  const levels = new Int32Array(nBlocks * 64);
  const dcCounts = new Map(), acCounts = new Map();
  let amplitudeBits = 0, previousDc = 0, zeros = 0;
  const reconstruction = reconstruct ? new Uint8ClampedArray(width * height) : null;
  for (let b = 0; b < nBlocks; b++) {
    const quantized = quantizeBlock(coefficients.subarray(b * 64, b * 64 + 64), q);
    levels.set(quantized, b * 64);
    for (let i = 0; i < 64; i++) if (quantized[i] === 0) zeros++;
    const symbols = blockSymbols(quantized, previousDc);
    previousDc = quantized[0];
    dcCounts.set(symbols.dc.size, (dcCounts.get(symbols.dc.size) ?? 0) + 1);
    for (const s of symbols.ac) acCounts.set(s.symbol, (acCounts.get(s.symbol) ?? 0) + 1);
    amplitudeBits += symbols.amplitudeBits;
    if (reconstruct) {
      const pixels = idct8x8(dequantizeBlock(quantized, q));
      const bx = b % blocksX, by = Math.floor(b / blocksX);
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const y = by * 8 + r, x = bx * 8 + c;
        if (y < height && x < width) reconstruction[y * width + x] = clamp8(pixels[r * 8 + c] + 128);
      }
    }
  }
  const dc = huffmanBits(dcCounts), ac = huffmanBits(acCounts);
  const bits = dc.bits + ac.bits + amplitudeBits;
  const pixelsCount = width * height;
  const result = {
    quality, tableName: table, table: q, levels,
    bits, bpp: bits / pixelsCount, compressionRatio: (8 * pixelsCount) / Math.max(bits, 1),
    breakdown: {dcHuffman: dc.bits, acHuffman: ac.bits, amplitude: amplitudeBits},
    zeroFraction: zeros / (nBlocks * 64),
    codeLengths: {dc: dc.lengths, ac: ac.lengths}
  };
  if (reconstruct) Object.assign(result, {reconstruction}, imageDistortion(analysis.pixels, reconstruction));
  return result;
}

/**
 * Limits of the PSNR axis, in dB. An image that comes back without error has an infinite PSNR and no place on it: when no point is
 * left, as in an image of a single colour, the axis has a usual range.
 */
export function psnrAxis(values) {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return {min: 20, max: 60};
  const min = Math.min(75, Math.max(0, Math.floor((Math.min(...finite) - 2) / 5) * 5));
  return {min, max: Math.max(min + 5, Math.min(80, Math.ceil((Math.max(...finite) + 2) / 5) * 5))};
}

/** PSNR and rate over a set of quality factors for one table shape. */
export function rateDistortion(analysis, table = 'jpeg', qualities = RD_QUALITIES) {
  return qualities.map(quality => {
    const r = encode(analysis, {quality, table});
    return {quality, bpp: r.bpp, psnr: r.psnr, mse: r.mse};
  });
}

/** Detailed view of one block for the inspector. */
export function inspectBlock(analysis, encoded, bx, by) {
  const {blocksX, blocksY, width, height, pixels} = analysis;
  if (!Number.isInteger(bx) || !Number.isInteger(by) || bx < 0 || by < 0 || bx >= blocksX || by >= blocksY) fail('BLOCK');
  const b = by * blocksX + bx;
  const original = Float64Array.from({length: 64}, (_, i) => pixels[Math.min(height - 1, by * 8 + Math.floor(i / 8)) * width + Math.min(width - 1, bx * 8 + (i % 8))]);
  const coefficients = analysis.coefficients.slice(b * 64, b * 64 + 64);
  const levels = encoded.levels.slice(b * 64, b * 64 + 64);
  const previousDc = b > 0 ? encoded.levels[(b - 1) * 64] : 0;
  const reconstructed = Float64Array.from(idct8x8(dequantizeBlock(levels, encoded.table)), v => clamp8(v + 128));
  const symbols = blockSymbols(levels, previousDc);
  const bits = (encoded.codeLengths.dc.get(symbols.dc.size) ?? 0) + symbols.amplitudeBits
    + symbols.ac.reduce((a, s) => a + (encoded.codeLengths.ac.get(s.symbol) ?? 0), 0);
  return {bx, by, original, coefficients, table: encoded.table, levels, reconstructed, symbols, previousDc, bits, nonzero: levels.filter(v => v !== 0).length};
}

/** Convenience: analyze + encode + rate-distortion curve for an input preset. */
export function simulate(input = defaults) {
  if (!input || !(typeof input.image === 'string' || typeof input.image === 'object')) fail('IMAGE');
  const image = typeof input.image === 'string' ? syntheticImage(input.image) : input.image;
  const analysis = analyzeImage(image);
  const encoded = encode(analysis, {quality: input.quality, table: input.table ?? 'jpeg'});
  return {analysis, encoded, curve: rateDistortion(analysis, input.table ?? 'jpeg')};
}
