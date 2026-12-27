// The counter-based PWM channel of the Simulated DSP: exact edge instants, duty, shadow register and reload instants.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPwmChannel} from '../assets/js/fastsim/dsp-pwm.js';

const run = (ch, tEnd, step, writes = {}) => {
  const edges = [];
  for (let k = 0, t = 0; t < tEnd - 1e-15; k++) {
    ch.advance(t, (e, l) => edges.push([e, l]));
    if (writes[k] !== undefined) ch.write(writes[k]);
    t = (k + 1) * step;
  }
  ch.advance(tEnd, (e, l) => edges.push([e, l]));
  return edges;
};
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-12, `${m}: ${a} vs ${b}`);

test('sawtooth: high from the start of the period for CMP/N of it, new duty from the next period', () => {
  const ch = createPwmChannel({fpwm: 1000, counts: 100, type: 'saw'});
  // the program writes 25 at t = 0 (first period stays low: the active register is 0), then 60 at t = 1 ms
  const e = run(ch, 3e-3, 1e-3, {0: 25, 1: 60});
  // period 1: [1 ms, 2 ms): high 0.25 ms; period 2: high 0.6 ms
  assert.equal(e.length, 5);   // the rise at 3 ms belongs to the window that ends there
  near(e[0][0], 1e-3, 'rise 1'); assert.equal(e[0][1], 1);
  near(e[1][0], 1.25e-3, 'fall 1'); assert.equal(e[1][1], 0);
  near(e[2][0], 2e-3, 'rise 2'); near(e[3][0], 2.6e-3, 'fall 2'); near(e[4][0], 3e-3, 'rise 3');
});
test('triangle: pulses centred on the valley, duty CMP/N, symmetric edges', () => {
  const ch = createPwmChannel({fpwm: 1000, counts: 200, type: 'triangle', reload: 'valley'});
  const e = run(ch, 3e-3, 0.5e-3, {0: 50});   // CMP = 50 of 200: duty 25 %
  // active from the second period (t = 1 ms): high on [1, 1.125) ms, low until 1.875 ms, high again from 1.875 to 2 ms (the valley at 2 ms), then [2, 2.125)...
  const rises = e.filter((x) => x[1] === 1).map((x) => x[0]), falls = e.filter((x) => x[1] === 0).map((x) => x[0]);
  near(rises[0], 1e-3, 'rise at the valley'); near(falls[0], 1e-3 + 0.125e-3, 'fall at count = CMP going up'); near(rises[1], 2e-3 - 0.125e-3, 'rise at count = CMP going down'); near(falls[1], 2e-3 + 0.125e-3, 'fall after the valley');
  // the high time around the valley at 2 ms is 2 * 0.125 ms = 25 % of the period
  near((2e-3 + 0.125e-3) - (2e-3 - 0.125e-3), 0.25e-3, 'width');
});
test('limits: 0 % stays low, 100 % stays high, with no spurious edges', () => {
  const lo = createPwmChannel({fpwm: 1000, counts: 10}), hi = createPwmChannel({fpwm: 1000, counts: 10});
  assert.equal(run(lo, 5e-3, 1e-4, {0: 0}).length, 0);
  const e = run(hi, 5e-3, 1e-4, {0: 10});
  assert.equal(e.length, 1); near(e[0][0], 1e-3, 'goes high at the first reload'); assert.equal(hi.level, 1);
});
test('reload instants: peak / both / immediate on a triangular carrier', () => {
  const make = (reload) => createPwmChannel({fpwm: 1000, counts: 100, type: 'triangle', reload});
  // write CMP = 50 at t = 0.1 ms: with `peak` it takes effect at the peak (0.5 ms), with `valley` only at 1 ms, with `immediate` at once
  const first = (reload) => { const ch = make(reload), e = []; ch.advance(0, null); ch.advance(0.1e-3, null); ch.write(50); ch.advance(2e-3, (t, l) => e.push([t, l])); return e; };
  near(first('immediate')[0][0], 0.1e-3, 'immediate: rises as soon as written (count 20 < CMP 50)');
  const peak = first('peak');   // loaded at the peak (0.5 ms): the down ramp starts at count N, crosses CMP at 0.5 + 0.25 ms
  near(peak[0][0], 0.75e-3, 'peak: first edge when the falling count reaches CMP');
  const valley = first('valley'); near(valley[0][0], 1e-3, 'valley: first edge is the rise at the next valley'); near(valley[1][0], 1.25e-3, 'valley: fall at count = CMP');
});
test('errors', () => {
  assert.throws(() => createPwmChannel({fpwm: 0, counts: 10}), /pwmFreq/);
  assert.throws(() => createPwmChannel({fpwm: 1e3, counts: 0.5}), /pwmCounts/);
  assert.throws(() => createPwmChannel({fpwm: 1e3, counts: 10, type: 'x'}), /pwmType/);
  assert.throws(() => createPwmChannel({fpwm: 1e3, counts: 10, reload: 'x'}), /pwmReload/);
});

test('quantization of the PWM: signal rounds the duty, carrier meets it at the next step of the staircase, none is an ideal compare', () => {
  const edge = (quant, v) => { const ch = createPwmChannel({fpwm: 1000, counts: 10, type: 'saw', quant}); ch.write(v); const ed = []; ch.advance(1.5e-3, (t, l) => ed.push([t, l])); return ed.find(([, l]) => l === 0)?.[0] * 1e4; };   // falling edge, in counts
  assert.ok(Math.abs(edge('signal', 3.4) - 3) < 1e-6);
  assert.ok(Math.abs(edge('signal', 3.6) - 4) < 1e-6);
  assert.ok(Math.abs(edge('carrier', 3.1) - 4) < 1e-6);
  assert.ok(Math.abs(edge('carrier', 3) - 3) < 1e-6);
  assert.ok(Math.abs(edge('none', 3.37) - 3.37) < 1e-6);
  assert.throws(() => createPwmChannel({fpwm: 1000, counts: 10, quant: 'x'}), /pwmQuant/);
});

test('immediate reload: the level shows the new compare at the instant of the write', () => {
  const ch = createPwmChannel({fpwm: 1000, counts: 100, type: 'saw', reload: 'immediate'});
  ch.advance(0.2e-3, () => {});                       // compare 0: low
  assert.equal(ch.level, 0);
  ch.write(50);                                       // counter at 20 < 50: high from now on
  assert.equal(ch.level, 1);
  const ed = []; ch.advance(0.9e-3, (t, l) => ed.push([t, l]));
  assert.equal(ch.level, 0); assert.ok(ed.some(([, l]) => l === 0));
});

test('immediate reload on the falling slope: a write exactly on the crossing keeps the edge (the count is already below CMP)', () => {
  const mk = () => createPwmChannel({fpwm: 1, counts: 100, type: 'triangle', reload: 'immediate'});
  const ch = mk(); ch.write(20); ch.advance(0.75); assert.equal(ch.level, 0);
  ch.write(50);   // the falling count is 50 at t = 0.75: right after, count < CMP
  const edges = []; ch.advance(0.9, (t, l) => edges.push([t, l]));
  assert.equal(ch.level, 1, 'high from the crossing on');
  assert.deepEqual(edges.map((e) => e[1]), [1]); assert.ok(Math.abs(edges[0][0] - 0.75) < 1e-9);
  // the same write one instant before and one after the crossing agree on the level at 0.9
  for (const t of [0.749, 0.751]) { const c = mk(); c.write(20); c.advance(t); c.write(50); c.advance(0.9); assert.equal(c.level, 1, String(t)); }
  // rising slope: the count is 50 at t = 0.25; a write of CMP = 50 exactly there turns the output low from that instant (count is no longer below CMP)
  const up = mk(); up.write(80); up.advance(0.25); assert.equal(up.level, 1);
  up.write(50); assert.equal(up.level, 0); up.advance(0.4); assert.equal(up.level, 0);
});
