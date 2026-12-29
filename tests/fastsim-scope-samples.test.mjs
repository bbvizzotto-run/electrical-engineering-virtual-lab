import test from 'node:test';
import assert from 'node:assert/strict';
import {screenCurves, samplesCsv} from '../assets/js/fastsim/scope-samples.js';
import {curvesSpec} from '../assets/js/circuits/analysis-figures.js';

const rows = (from, n) => { const t = Float64Array.from({length: n}, (_, k) => from + k); return {t, y: [t.map((v) => 2 * v), t.map((v) => -v)]}; };
const data = (extra = {}) => ({channels: ['a', 'b'], stored: rows(100, 50), capture: null, ...extra});
const view = (t0, t1, step = 2) => { const t = []; for (let v = t0; v <= t1; v += step) t.push(v); return {t0, t1, traces: [{t, y: t.map((v) => 2 * v)}, {t, y: t.map((v) => -v)}]}; };

test('the interval of the screen comes with every stored sample, both ends included', () => {
  const r = screenCurves(data(), view(110, 120)); assert.equal(r.reduced, false); assert.deepEqual([...r.curves[0].x], Array.from({length: 11}, (_, k) => 110 + k));
  assert.deepEqual(r.curves.map((c) => c.name), ['a', 'b']); assert.equal(r.curves[1].y[3], -113);
  const whole = screenCurves(data(), view(100, 149, 7)); assert.equal(whole.curves[0].x[0], 100);
  assert.equal(screenCurves(data({stored: rows(0, 5)}), {t0: -10, t1: 4, traces: view(0, 4).traces}).curves[0].x.length, 5, 'the window starts before the run: what there is');
});
test('an interval that left the buffer comes from its own capture, else from the reduced picture, never from another interval', () => {
  const capture = {n: 3, ...rows(20, 11)};
  const same = screenCurves(data({capture}), {n: 3, ...view(20, 30)}); assert.equal(same.reduced, false); assert.equal(same.curves[0].x.length, 11);
  const old = screenCurves(data({capture}), {n: 2, ...view(0, 10)}); assert.equal(old.reduced, true); assert.deepEqual([...old.curves[0].x], [0, 2, 4, 6, 8, 10]);
  assert.equal(screenCurves(data(), view(90, 110)).reduced, true, 'the start of the interval was lost');
});
test('without a picture: the last capture, else all; without samples: null', () => {
  assert.equal(screenCurves(data({capture: {n: 1, ...rows(120, 4)}})).curves[0].x.length, 4); assert.equal(screenCurves(data()).curves[0].x.length, 50);
  assert.equal(screenCurves(data({stored: rows(0, 0)})), null); assert.equal(screenCurves(), null); assert.equal(screenCurves(data(), {t0: 0, t1: 1, traces: [{t: [], y: []}]}), null);
  assert.equal(samplesCsv(data({stored: rows(0, 0)})), null); assert.equal(samplesCsv(), null);
});
test('the CSV has all that is stored; the figure has one line per channel', () => {
  assert.equal(samplesCsv(data({stored: rows(1, 2)})), 't,a,b\n1,2,-1\n2,4,-2\n');
  const spec = curvesSpec(screenCurves(data()).curves, {id: 4, labels: {x: 't (s)', y: 'V', title: 'S'}}); assert.equal(spec.id, 4); const [ax] = spec.axes;
  assert.deepEqual(ax.traces.map((t) => [t.kind, t.name, t.x.length]), [['line', 'a', 50], ['line', 'b', 50]]); assert.equal(ax.legend.show, true); assert.equal(ax.ylabel, 'V');
});
