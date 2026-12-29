// Acquisition of the oscilloscope (assets/js/editor/widgets/acquisition.js): circular buffer, trigger, capture. Values known by hand; no engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRing, createTrigger, createAcquisition, acquisitionProblem, bufferLimit, rowBytes} from '../assets/js/editor/widgets/acquisition.js';

const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
/** Runs `n` steps of `dt`; `f(t)` gives the values. Returns the captures. */
const drive = (q, n, dt, f, k0 = 0) => { const out = []; for (let k = k0; k < k0 + n; k++) { const c = q.step(k * dt, f(k * dt, k)); if (c) out.push(c); } return out; };

test('the ring keeps the newest rows in time order after going round, and grows only up to its limit', () => {
  const r = createRing({channels: 2, rows: 1500});
  for (let k = 0; k < 4000; k++) r.push(k, [k * 2, -k]);
  const {t, y} = r.read();
  assert.equal(r.length, 1500); assert.equal(r.dropped, 2500); assert.equal(r.bytes, 1500 * rowBytes(2));
  assert.deepEqual([...t], Array.from({length: 1500}, (_, i) => 2500 + i)); assert.deepEqual([...y[0]], [...t].map((x) => 2 * x)); assert.deepEqual([...y[1]], [...t].map((x) => -x));
  assert.deepEqual([...r.read(3000, 3002).t], [3000, 3001, 3002]); assert.deepEqual([...r.read(3000.5, 3001.5, {beside: true}).t], [3000, 3001, 3002]);
  assert.equal(r.read(9000, 9001).t.length, 0); assert.equal(r.read(3001, 2990).t.length, 0); assert.equal(createRing({channels: 1, rows: 4}).read().t.length, 0);
});
test('by age, the ring keeps the last row at or before the oldest instant asked for; rows of the same instant stay together', () => {
  const r = createRing({channels: 1, rows: 100});
  for (const [t, v] of [[0, 1], [1, 2], [2, 3], [2, 4], [3, 5]]) r.push(t, [v], t - 1.5);
  assert.deepEqual([...r.read().t], [1, 2, 2, 3]); assert.equal(r.dropped, 0, 'an old row is not one lost to the limit');
  assert.deepEqual([...r.read(2, 2).y[0]], [3, 4]);
});
test('a row that its age already dismissed is not counted as lost to the limit; a buffer that is really short says so', () => {
  const run = (maxSamples) => { const q = createAcquisition({window: 1, depth: 2, maxSamples, mode: 'free'}); for (let t = 0; t < 50; t++) q.step(t, [t]); return q; };
  assert.equal(run(4).memory.limitedBy, null); assert.ok(run(4).memory.to - run(4).memory.from >= 2);
  const short = run(3); assert.equal(short.memory.limitedBy, 'samples'); assert.equal(short.memory.rows, 3);
});
test('the capture reaches the right side of the window when the saving period does not divide it, in every mode', () => {
  const q = createAcquisition({window: 1, savePeriod: 0.6, mode: 'free'}); q.step(0, [0]); q.step(0.6, [6]); const c = q.step(1, [10]);
  assert.deepEqual([...c.t], [0, 0.6, 1]); assert.deepEqual([...c.y[0]], [0, 6, 10]); assert.equal(q.stored().t.length, 2, 'the saving period does not change');
  for (const mode of ['free', 'auto', 'normal', 'single']) for (const position of [0, 0.35, 1]) for (const savePeriod of [0.07, 0.3, 0.6, 0.99]) {
    const a = createAcquisition({channels: 2, window: 1, depth: 2, savePeriod, mode, position}), caps = drive(a, 6000, 1e-3, (t) => [Math.sin(2 * Math.PI * (t - 1.3)), t]);
    assert.ok(caps.length >= 1); for (const k of caps) { assert.ok(k.t.at(-1) >= k.t1 && k.t.at(-1) < k.t1 + savePeriod + 2e-3, `${mode} ${position} ${savePeriod}`); assert.deepEqual([...k.y[1]], [...k.t]); assert.ok(k.partial || k.t[0] <= k.t0); }
  }
});
test('the limit of the buffer is the smaller of samples and memory', () => {
  assert.deepEqual(bufferLimit({channels: 3, maxSamples: 1000, maxBytes: 1e9}), {rows: 1000, limitedBy: 'samples'});
  assert.deepEqual(bufferLimit({channels: 3, maxSamples: 1e9, maxBytes: 3200}), {rows: 100, limitedBy: 'memory'});
});
test('the trigger finds the crossing between two steps, by edge, and respects the holdoff and gaps', () => {
  const up = createTrigger({level: 0.25}); assert.equal(up.feed(0, 0), null); near(up.feed(1, 1), 0.25); assert.equal(up.feed(2, 0), null);
  const down = createTrigger({level: 0.25, edge: 'falling'}); down.feed(0, 1); near(down.feed(1, 0), 0.75);
  const jump = createTrigger({level: 0.5}); jump.feed(1, 0); assert.equal(jump.feed(1, 1), 1, 'a jump inside one instant');
  const h = createTrigger({level: 0.5, holdoff: 3}); h.feed(0, 0); const a = h.feed(1, 1); h.accept(a); h.feed(2, 0); assert.equal(h.feed(3, 1), null); h.feed(4, 0); near(h.feed(5, 1), 4.5);
  const gap = createTrigger({level: 0.5}); gap.feed(0, 0); gap.feed(1, NaN); assert.equal(gap.feed(2, 1), null, 'no previous value to cross from');
});
test('normal: the window has the trigger at its position, with the raw samples of every channel at the same instants', () => {
  const q = createAcquisition({channels: 2, window: 1, position: 0.25, mode: 'normal', level: 0});
  const caps = drive(q, 5000, 1e-3, (t) => [Math.sin(2 * Math.PI * (t - 0.4)), t]);   // rises through 0 at 0.4, 1.4, 2.4...
  assert.ok(caps.length >= 3);
  for (const [i, c] of caps.entries()) {
    near(c.trigger, 0.4 + i, 1e-6); near(c.t0, c.trigger - 0.25); near(c.t1, c.t0 + 1); assert.equal(c.partial, false); assert.equal(c.n, i + 1);
    assert.ok(c.t[0] <= c.t0 && c.t.at(-1) >= c.t1, 'the trace reaches both sides'); assert.deepEqual([...c.y[1]], [...c.t], 'matched samples');
    assert.ok(c.t.length >= 1000 && c.t.length <= 1003);
  }
});
test('with a depth of exactly one window the start is not lost, for any position of the trigger and any step', () => {
  for (const position of [0, 0.3, 1]) for (const dt of [1e-3, 7e-3, 0.0301]) for (const savePeriod of [0, 0.02]) {
    const caps = drive(createAcquisition({window: 1, position, savePeriod, mode: 'normal'}), Math.ceil(6 / dt), dt, (t) => [Math.sin(2 * Math.PI * (t - 1.3))]);
    assert.ok(caps.length >= 2, `${position} ${dt}`); for (const c of caps.slice(1)) assert.equal(c.partial, false, `${position} ${dt} ${savePeriod}`);
  }
});
test('a trigger soon after the start gives a capture marked as partial, not an invented past', () => {
  const [c] = drive(createAcquisition({window: 1, position: 0.5, mode: 'single', level: 0.5}), 2000, 1e-3, (t) => [t >= 0.1 ? 1 : 0]);
  assert.equal(c.partial, true); assert.equal(c.t[0], 0); assert.ok(c.t0 < 0);
});
test('single stops the instrument, not the acquisition; arm waits for the next trigger', () => {
  const q = createAcquisition({window: 0.5, mode: 'single', depth: 2}), wave = (t) => [Math.sin(2 * Math.PI * t - 1)];
  const a = drive(q, 5000, 1e-3, wave); assert.equal(a.length, 1); assert.equal(q.state, 'stopped'); assert.equal(q.capture, a[0]);
  near(q.memory.to, 4.999); near(q.memory.from, 2.998, 2e-3);
  q.arm(); assert.equal(q.capture, a[0], 'still shown'); const b = drive(q, 5000, 1e-3, wave, 5000); assert.equal(b.length, 1); assert.ok(b[0].trigger >= 4.999); assert.equal(b[0].n, 2);
});
test('auto shows a window when no trigger comes, and follows the trigger when there is one; free needs none; normal waits', () => {
  const flat = () => [3], run = (mode, f) => drive(createAcquisition({window: 1, mode}), 10000, 1e-3, f);
  assert.equal(run('normal', flat).length, 0); assert.ok(run('auto', flat).length >= 5); assert.ok(run('auto', flat).every((c) => c.trigger === null));
  const free = run('free', flat); assert.equal(free.length, 9); free.forEach((c, i) => near(c.t0, i, 1e-9));
  assert.ok(run('auto', (t) => [Math.sin(2 * Math.PI * 3 * t - 1)]).every((c) => c.trigger !== null));
});
test('PWM: a pulse narrower than the saving period still triggers, and the capture stays aligned with the edge', () => {
  const q = createAcquisition({window: 0.2, savePeriod: 0.01, mode: 'normal', level: 0.5, position: 0.5});
  const caps = drive(q, 30000, 1e-4, (t, k) => [k % 5003 < 7 && k > 100 ? 1 : 0]);   // 0.7 ms pulses, saved every 10 ms
  assert.ok(caps.length >= 4); for (const c of caps) { const k = Math.round((c.trigger + 0.5e-4) * 1e4); assert.equal(k % 5003, 0); assert.ok(c.t.length <= 23); }
});
test('the saving period does not depend on the step: the instants kept are the first step of each period', () => {
  const q = createAcquisition({window: 1, depth: 10, savePeriod: 0.1, mode: 'free'}); drive(q, 1000, 3e-3, (t) => [t]);
  const {t} = q.stored(); assert.equal(t.length, 30); t.forEach((x, i) => assert.ok(x >= i * 0.1 - 1e-9 && x < i * 0.1 + 3e-3 + 1e-9, `${i}: ${x}`));
});
test('a long run holds a bounded buffer and says which limit cut it', () => {
  const q = createAcquisition({channels: 2, window: 0.1, depth: 100, mode: 'free', maxSamples: 5000}); drive(q, 200000, 1e-3, (t) => [t, -t]);
  const m = q.memory; assert.equal(m.rows, 5000); assert.equal(m.limitedBy, 'samples'); assert.equal(m.bytes, 5000 * 24); near(m.to - m.from, 4.999, 1e-6);
  const small = createAcquisition({window: 1, mode: 'normal', maxBytes: 100 * rowBytes(1)}), caps = drive(small, 5000, 1e-3, (t) => [Math.sin(2 * Math.PI * t - 1)]);
  assert.ok(caps.length && caps.every((c) => c.partial), 'a buffer shorter than the window is said, not hidden'); assert.equal(small.memory.limitedBy, 'memory');
});
test('a capture is a copy; the external trigger is not kept; a time that goes back is refused; bad settings are named', () => {
  const q = createAcquisition({window: 0.1, mode: 'normal', source: 'ext', level: 0.5}), caps = [];
  for (let k = 0; k < 1000; k++) { const c = q.step(k * 1e-3, [k], k % 300 >= 150 ? 1 : 0); if (c) caps.push(c); }
  assert.equal(caps.length, 3); assert.equal(caps[0].y.length, 1); const copy = [...caps[0].t]; for (let k = 1000; k < 3000; k++) q.step(k * 1e-3, [k], 0); assert.deepEqual([...caps[0].t], copy);
  assert.throws(() => q.step(0, [0]), /before/);
  for (const [o, param] of [[{window: 0}, 'window'], [{window: 1, depth: 0.5}, 'depth'], [{window: 1, savePeriod: 2}, 'savePeriod'], [{window: 1, position: 2}, 'position'], [{window: 1, mode: 'x'}, 'mode'], [{window: 1, level: NaN}, 'level'], [{window: 1, holdoff: -1}, 'holdoff'], [{window: 1, source: 3}, 'source'], [{window: 1, maxSamples: 0}, 'maxSamples']]) {
    assert.equal(acquisitionProblem(o)?.param, param); assert.throws(() => createAcquisition(o), RangeError);
  }
  assert.equal(acquisitionProblem({window: 1}), null);
});
