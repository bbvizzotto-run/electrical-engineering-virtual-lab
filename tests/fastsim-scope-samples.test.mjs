import test from 'node:test';
import assert from 'node:assert/strict';
import {screenCurves, samplesCsv, pathCurve} from '../assets/js/fastsim/scope-samples.js';
import {createAcquisition} from '../assets/js/editor/widgets/acquisition.js';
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
test('a held window closed by a step the buffer did not store keeps its last point; repeated instants stay; a buffer that ends before does not cover it', () => {
  const one = (t, y) => ({t: Float64Array.from(t), y: [Float64Array.from(y)]}), of = (stored) => ({channels: ['a'], stored, capture: {n: 2, t0: 1, t1: 2, ...one([1.2], [9])}}), held = {n: 1, t0: 0, t1: 1, traces: [{t: [0, 0.6, 1], y: [5, 6, 7]}]};
  const r = screenCurves(of(one([0, 0.6, 1.2], [5, 6, 9])), held); assert.equal(r.reduced, false); assert.deepEqual([...r.curves[0].x], [0, 0.6, 1]); assert.deepEqual([...r.curves[0].y], [5, 6, 7]);
  assert.deepEqual([...screenCurves(of(one([0, 0.6, 1, 1, 1, 1.2], [5, 6, 7, 8, 7, 9])), held).curves[0].y], [5, 6, 7, 8, 7]);
  assert.equal(screenCurves(of(one([0, 0.6], [5, 6])), held).reduced, true);
});
test('a previous capture with a saving period that does not divide the window gives the same rows as the capture itself', () => {
  const q = createAcquisition({window: 1, depth: 4, savePeriod: 0.3, mode: 'normal', level: 0, position: 0.35}), caps = [];
  for (let k = 0; k <= 4000; k++) { q.step(k * 1e-3, [Math.sin(2 * Math.PI * (k * 1e-3) / 1.7 - 1)]); if (q.capture && q.capture.n !== caps.at(-1)?.n) { const c = q.capture; caps.push({n: c.n, t0: c.t0, t1: c.t1, t: c.t.slice(), y: c.y.map((v) => v.slice())}); } }
  assert.ok(caps.length >= 2); const old = caps.at(-2), r = screenCurves({channels: ['a'], stored: q.stored(), capture: caps.at(-1)}, {n: old.n, t0: old.t0, t1: old.t1, traces: [{t: old.t, y: old.y[0]}]});
  assert.equal(r.reduced, false); assert.deepEqual([...r.curves[0].x], [...old.t]); assert.deepEqual([...r.curves[0].y], [...old.y[0]]); assert.ok(r.curves[0].x.at(-1) >= old.t1 - 1e-12);
});
test('the figure opens at the interval of the screen and keeps the neighbours beside it', () => {
  const t = Float64Array.from([0, 1, 2]), r = screenCurves({channels: ['a'], stored: {t, y: [t]}, capture: {n: 1, t0: 0.25, t1: 1.75, t, y: [t]}}, {n: 1, t0: 0.25, t1: 1.75, traces: [{t, y: t}]});
  assert.deepEqual([...r.curves[0].x], [0, 1, 2]); assert.deepEqual(curvesSpec(r.curves, {xlim: [r.t0, r.t1]}).axes[0].xlim, [0.25, 1.75]);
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
test('the figure of an XY screen is one curve of matched pairs, reduced only past the limit of a trace', () => {
  const c = pathCurve(screenCurves(data()).curves, 'XY'); assert.equal(c.x.length, 50); assert.equal(c.decimated, 0); assert.ok(c.x.every((v, i) => c.y[i] === -v / 2));
  const big = pathCurve(screenCurves(data({stored: rows(0, 30000)})).curves, 'XY'), [ax] = curvesSpec([big], {xunit: null, equal: true, labels: {x: 'i', y: 'v'}}).axes;
  assert.equal(ax.traces[0].decimated, 30000); assert.ok(ax.traces[0].x.length <= 20000 && ax.traces[0].x.length > 10000); assert.equal(ax.equal, true); assert.equal(ax.legend.show, false);
});
test('XY: the figure breaks the line at a gap and the CSV keeps every row', () => {
  const t = Float64Array.of(0, 1, 2, 3, 4), stored = {t, y: [Float64Array.of(0, 1, NaN, 2, 3), Float64Array.of(0, 1, 5, 2, NaN)]}, d = {channels: ['XY.x', 'XY.y'], stored, capture: null};
  const c = pathCurve(screenCurves(d).curves, 'XY'), breaks = Array.from(c.x, (v, i) => !(Number.isFinite(v) && Number.isFinite(c.y[i])));
  assert.deepEqual(breaks, [false, false, true, false, true]); assert.equal(c.decimated, 0);
  const [line] = curvesSpec([c], {xunit: null}).axes[0].traces; assert.ok(Number.isNaN(line.x[2]) && Number.isNaN(line.y[4]));
  assert.equal(samplesCsv(d).trim().split('\n').length, 6);
});
