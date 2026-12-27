// The converters of the Simulated DSP: the transfer function (same as the quantizer block), the error bounds and the SQNR of an ideal N-bit converter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeConverter, perChannel, adcChannels, dacChannels, adcRead, dacWrite, delaySteps} from '../assets/js/fastsim/dsp-peripherals.js';
import {BLOCKS} from '../assets/js/fastsim/blocks.js';

test('endpoints, saturation, LSB and the two rounding rules', () => {
  const c = makeConverter({bits: 3, lo: 0, hi: 7});
  assert.equal(c.lsb, 1); assert.equal(c.top, 7);
  assert.deepEqual([-5, 0, 0.49, 0.5, 3.2, 6.9, 7, 99, NaN].map(c.code), [0, 0, 0, 1, 3, 7, 7, 7, 0]);
  const f = makeConverter({bits: 3, lo: 0, hi: 7, rule: 'floor'});
  assert.deepEqual([0, 0.99, 1, 3.99, 7].map(f.code), [0, 0, 1, 3, 7]);
  assert.equal(c.volts(5), 5); assert.equal(c.volts(99), 7);
});
test('gain and offset errors move the transfer curve', () => {
  const c = makeConverter({bits: 8, lo: 0, hi: 255, gain: 1.01, offset: 2});
  assert.equal(c.code(100), 103);   // 1.01 * 100 + 2 = 103
});
test('the round rule gives the same value as the quantizer block (range mode)', () => {
  const Q = BLOCKS.quantizer, c = makeConverter({bits: 10, lo: -2, hi: 5});
  const s = Q.init({bits: 10, inMin: -2, inMax: 5, outMin: -2, outMax: 5}, {id: 'Q'}), out = [new Float64Array(1)];
  for (let i = -30; i <= 80; i++) { const v = i * 0.0937; Q.output(s, [Float64Array.of(v)], out); assert.equal(c.quantize(v), out[0][0], `v = ${v}`); }
});
test('error bounds and SQNR of an ideal converter (6.02 N + 1.76 dB for a full-scale sine)', () => {
  for (const [rule, bound] of [['round', 0.5], ['floor', 1]]) {
    const c = makeConverter({bits: 10, lo: -1, hi: 1, rule});
    for (let i = 0; i < 4000; i++) { const v = -1 + 2 * i / 3999, e = c.quantize(v) - v; assert.ok(rule === 'round' ? Math.abs(e) <= bound * c.lsb + 1e-12 : e <= 1e-12 && e > -bound * c.lsb - 1e-12, `${rule}: ${v} ${e}`); }
  }
  for (const bits of [8, 10, 12, 14]) {
    const c = makeConverter({bits, lo: -1, hi: 1}); let sig = 0, err = 0; const n = 100000, A = 1 - c.lsb / 2;
    for (let i = 0; i < n; i++) { const v = Math.sin(2 * Math.PI * 0.0123456789 * i) * A, e = c.quantize(v) - v; sig += v * v; err += e * e; }
    const sqnr = 10 * Math.log10(sig / err), exact = 10 * Math.log10((A * A / 2) / (c.lsb * c.lsb / 12)), ideal = 6.02 * bits + 1.76;
    assert.ok(Math.abs(sqnr - exact) < 0.6, `${bits} bits: ${sqnr.toFixed(2)} dB vs ${exact.toFixed(2)} dB`);
    assert.ok(Math.abs(sqnr - ideal) < 1.6, `${bits} bits: ${sqnr.toFixed(2)} dB vs the 6.02N + 1.76 rule ${ideal.toFixed(2)} dB`);
  }
});
test('channels: scalar or one value per channel, code or volts, DAC writes', () => {
  const adc = adcChannels({adcBits: Float64Array.of(8, 12), adcMin: 0, adcMax: Float64Array.of(255, 4095), adcPhys: Float64Array.of(0, 1)}, 2, 'D');
  assert.equal(adcRead(adc[0], 100.4), 100); assert.equal(adcRead(adc[1], 100.4), 100);
  const dac = dacChannels({dacBits: 8, dacMin: 0, dacMax: 255, dacPhys: Float64Array.of(0, 1)}, 2, 'D');
  assert.equal(dacWrite(dac[0], 300), 255); assert.equal(dacWrite(dac[0], -4), 0); assert.equal(dacWrite(dac[0], 12.6), 13); assert.equal(dacWrite(dac[1], 12.4), 12);
  assert.throws(() => perChannel([1, 2, 3], 2, 'adcBits', 'D', 12), /3 values for 2 channel/);
  assert.throws(() => makeConverter({bits: 0}), /bits/); assert.throws(() => makeConverter({lo: 1, hi: 1}), /greater/); assert.throws(() => makeConverter({rule: 'x'}), /rule/);
});
test('delay: whole steps, shorter than the period', () => {
  assert.equal(delaySteps(0, 0, 1e-5, 1e-4, 'D'), 0); assert.equal(delaySteps(2e-6, 3e-5, 1e-6, 1e-4, 'D'), 32);
  assert.throws(() => delaySteps(0, 1.5e-6, 1e-6, 1e-4, 'D'), /whole number/); assert.throws(() => delaySteps(0, 1e-4, 1e-6, 1e-4, 'D'), /shorter/);
});

test('DAC gain and offset must be finite; NaN into a converter reads as the lowest code', async () => {
  const {dacChannels, makeConverter, adcRead} = await import('../assets/js/fastsim/dsp-peripherals.js');
  assert.throws(() => dacChannels({dacGain: NaN}, 1, 'D'), /finite/);
  assert.throws(() => dacChannels({dacOffset: Infinity}, 1, 'D'), /finite/);
  const c = makeConverter({bits: 8, lo: 0, hi: 1});
  assert.equal(c.code(NaN), 0); assert.equal(c.code(-Infinity), 0); assert.equal(c.code(Infinity), 255);
});
