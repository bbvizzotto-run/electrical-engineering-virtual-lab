import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  IMAGES, presets, syntheticImage, analyzeImage, encode, psnrAxis, rateDistortion, inspectBlock,
  quantizationTable, validateImage, simulate, RD_QUALITIES
} from '../simulators/signal-processing/image-compression-dct/model.js';
import {huffmanCode} from '../assets/js/core/source-coding.js';
import {blockSymbols} from '../assets/js/core/transform-coding.js';

const analyses = Object.fromEntries(IMAGES.map(name => [name, analyzeImage(syntheticImage(name))]));

test('synthetic images are deterministic 8-bit 256×256 images', () => {
  for (const name of IMAGES) {
    const a = syntheticImage(name), b = syntheticImage(name);
    assert.equal(a.width, 256);
    assert.equal(a.pixels.length, 256 * 256);
    assert.deepEqual(a.pixels, b.pixels);
    assert.ok(new Set(a.pixels).size > 3, name);
  }
});

test('Q = 100 with the JPEG table gives near-lossless reconstruction', () => {
  for (const name of IMAGES) {
    const r = encode(analyses[name], {quality: 100});
    assert.ok(r.psnr > 55, `${name}: ${r.psnr}`);
  }
});

test('rate and quality grow with Q (rate–distortion monotonicity)', () => {
  for (const name of IMAGES) for (const table of ['jpeg', 'uniform']) {
    const curve = rateDistortion(analyses[name], table);
    assert.deepEqual(curve.map(p => p.quality), [...RD_QUALITIES]);
    for (let i = 1; i < curve.length; i++) {
      assert.ok(curve[i].bpp >= curve[i - 1].bpp - 1e-9, `${name}/${table} rate at Q=${curve[i].quality}`);
      assert.ok(curve[i].mse <= curve[i - 1].mse * 1.02 + 1e-9, `${name}/${table} MSE at Q=${curve[i].quality}`);
    }
  }
});

test('smooth content compresses better than edges and texture at the same Q', () => {
  const rate = name => encode(analyses[name], {quality: 50, reconstruct: false}).bpp;
  assert.ok(rate('gradient') < rate('scene'));
  assert.ok(rate('scene') < rate('edges'));
  assert.ok(rate('gradient') < rate('texture'));
});

test('a constant image needs about one bit per block for DC/EOB symbols and is exact', () => {
  const flat = {width: 64, height: 64, pixels: new Uint8ClampedArray(64 * 64).fill(78)};
  const r = encode(analyzeImage(flat), {quality: 50});
  assert.equal(r.mse, 0);
  assert.equal(r.psnr, Infinity);
  // X00 = 8·(78 − 128) = −400 = −25·16 is exactly representable at Q = 50; later DC differences are 0.
  assert.ok(r.bits < 64 * 3, `bits ${r.bits}`);
  assert.equal(r.zeroFraction > 0.98, true);
});

test('rate equals Huffman bits of the counted symbols plus amplitude bits', () => {
  const a = analyses.scene, r = encode(a, {quality: 40});
  const dc = new Map(), ac = new Map();
  let amplitude = 0, prev = 0;
  for (let b = 0; b < a.blocksX * a.blocksY; b++) {
    const s = blockSymbols(r.levels.subarray(b * 64, b * 64 + 64), prev);
    prev = r.levels[b * 64];
    dc.set(s.dc.size, (dc.get(s.dc.size) ?? 0) + 1);
    s.ac.forEach(x => ac.set(x.symbol, (ac.get(x.symbol) ?? 0) + 1));
    amplitude += s.amplitudeBits;
  }
  const bits = m => { const w = [...m.values()], {lengths} = huffmanCode(w); return w.reduce((t, c, i) => t + c * lengths[i], 0); };
  assert.equal(r.bits, bits(dc) + bits(ac) + amplitude);
  assert.equal(r.breakdown.amplitude, amplitude);
});

test('sizes that are not multiples of 8 are padded and cropped back', () => {
  const pixels = Uint8ClampedArray.from({length: 21 * 13}, (_, i) => (i * 7) % 256);
  const a = analyzeImage({width: 21, height: 13, pixels});
  assert.equal(a.blocksX, 3);
  assert.equal(a.blocksY, 2);
  const r = encode(a, {quality: 100});
  assert.equal(r.reconstruction.length, 21 * 13);
  assert.ok(r.psnr > 40);
});

test('block inspector is consistent with the encoder', () => {
  const a = analyses.edges, r = encode(a, {quality: 25});
  const info = inspectBlock(a, r, 5, 20);
  assert.deepEqual([...info.levels], [...r.levels.subarray((20 * a.blocksX + 5) * 64, (20 * a.blocksX + 5) * 64 + 64)]);
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    assert.equal(info.reconstructed[row * 8 + col], r.reconstruction[(20 * 8 + row) * a.width + 5 * 8 + col]);
  }
  assert.equal(info.nonzero, [...info.levels].filter(v => v !== 0).length);
  assert.throws(() => inspectBlock(a, r, 32, 0), e => e.code === 'BLOCK');
});

test('presets run and invalid inputs report codes', () => {
  for (const preset of Object.values(presets)) assert.ok(simulate(preset).encoded.bits > 0);
  const code = fn => { try { fn(); return null; } catch (e) { return e.code; } };
  assert.equal(code(() => quantizationTable(0)), 'QUALITY');
  assert.equal(code(() => quantizationTable(50, 'x')), 'TABLE');
  assert.equal(code(() => syntheticImage('cat')), 'IMAGE');
  assert.equal(code(() => validateImage({width: 4, height: 8, pixels: new Uint8Array(32)})), 'IMAGE_SIZE');
  assert.equal(code(() => validateImage({width: 8, height: 8, pixels: new Uint8Array(10)})), 'IMAGE_DATA');
  assert.equal(code(() => validateImage({width: 8, height: 8, pixels: Array(64).fill(300)})), 'IMAGE_DATA');
});

test('the PSNR axis has room for the points, and a usual range when every quality comes back without error', () => {
  assert.deepEqual(psnrAxis([31.2, 48.1, Infinity]), {min: 25, max: 55});
  assert.deepEqual(psnrAxis([48.1]), {min: 45, max: 55});
  for (const none of [[], [Infinity, Infinity]]) assert.deepEqual(psnrAxis(none), {min: 20, max: 60});
  // Above the limit of the axis the points stay on its top line, and the axis is not turned over.
  for (const values of [[96], [84.9, 120], [79, 99]]) {
    const {min, max} = psnrAxis(values);
    assert.ok(min >= 0 && max - min >= 5 && max <= 80, JSON.stringify([values, min, max]));
  }
  // One grey, equal to the level that the DCT subtracts: nothing is lost at any quality.
  const gray = analyzeImage({width: 64, height: 64, pixels: new Uint8ClampedArray(64 * 64).fill(128)});
  for (const table of ['jpeg', 'uniform']) assert.ok(rateDistortion(gray, table).every(({psnr}) => psnr === Infinity));
});

test('locales: same keys and placeholders in pt-BR, en and es', async () => {
  const locales = JSON.parse(await readFile(new URL('../simulators/signal-processing/image-compression-dct/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(locales.en).sort();
  const ph = s => (s.replace(/\$[^$]*\$/g, '').match(/\{\w+\}/g) || []).sort();
  for (const lang of ['pt-BR', 'es']) {
    assert.deepEqual(Object.keys(locales[lang]).sort(), keys, lang);
    for (const key of keys) {
      assert.deepEqual(ph(locales[lang][key]), ph(locales.en[key]), `${lang}/${key}`);
      assert.equal((locales[lang][key].match(/\$/g) || []).length % 2, 0, `unbalanced math ${lang}/${key}`);
    }
  }
});
