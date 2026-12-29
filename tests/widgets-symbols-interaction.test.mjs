// Symbols (vector data, SVG text), scope trace and interaction rules of the widgets (assets/js/editor/widgets/), with no DOM and no engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {WIDGET_IDS, widgetPorts, resolveWidgetParams} from '../assets/js/editor/widgets/contract.js';
import {widgetSymbol, formatValue, limitTexts} from '../assets/js/editor/widgets/symbols.js';
import {widgetSvg, widgetSvgDocument} from '../assets/js/editor/widgets/svg.js';
import {minMaxDecimate, scopeTrace, screenLines, reducePath, xyScreen} from '../assets/js/editor/widgets/trace.js';
import {xyValueAt, knobValueAt, selectorPress, sliderValueAt, stepValue, keyCommand, parseTypedNumber, dragPosition, hitPart, nextMode, CANVAS_MODES} from '../assets/js/editor/widgets/interaction.js';

const inside = (s, q) => {
  const pad = 0.01;
  const pts = q.k === 'rect' ? [[q.x, q.y], [q.x + q.w, q.y + q.h]] : q.k === 'line' ? [[q.x1, q.y1], [q.x2, q.y2]] : q.k === 'circle' ? [[q.cx - q.r, q.cy - q.r], [q.cx + q.r, q.cy + q.r]] : q.k === 'polyline' ? q.pts : [[q.x, q.y]];
  return pts.every(([x, y]) => x >= -pad && y >= -pad && x <= s.width + pad && y <= s.height + pad);
};
test('every widget draws inside its box, with the ports of the contract, in default and extreme states', () => {
  for (const id of WIDGET_IDS) for (const params of [{}, {orientation: 'vertical'}]) for (const state of [{}, {value: 1e9}, {value: -1e9}, {value: NaN}, {pressed: true}, {enabled: false}]) {
    const s = widgetSymbol(id, params, state);
    assert.deepEqual(s.ports, widgetPorts(id, params));
    for (const q of s.prims) if (q.k !== 'text') assert.ok(inside(s, q), `${id} ${JSON.stringify(params)} ${JSON.stringify(state)} ${JSON.stringify(q)}`);
    for (const q of s.prims) if (q.k === 'text') assert.ok(q.x >= 0 && q.x <= s.width && q.y >= 0 && q.y <= s.height, `${id} text ${q.text}`);
  }
  assert.throws(() => widgetSymbol('nope'), RangeError);
});
test('a slider thumb follows the value; a vertical slider grows upward; disabled symbols are flagged', () => {
  const at = (v, orientation) => widgetSymbol('slider', {min: 0, max: 10, initial: 0, orientation}, {value: v}).parts.thumb;
  assert.ok(at(10, 'horizontal').x > at(5, 'horizontal').x && at(5, 'horizontal').x > at(0, 'horizontal').x);
  assert.ok(at(10, 'vertical').y < at(5, 'vertical').y && at(5, 'vertical').y < at(0, 'vertical').y);
  assert.equal(widgetSymbol('slider', {}, {enabled: false}).enabled, false); assert.equal(widgetSymbol('slider').enabled, true);
});
test('LED lights above its threshold, a switch shows its state, a button shows pressed, a display writes the value with fixed decimals', () => {
  const tones = (s) => s.prims.filter((q) => q.k === 'circle').map((q) => q.fill);
  assert.ok(tones(widgetSymbol('led', {color: 'red'}, {value: 1})).includes('red')); assert.ok(!tones(widgetSymbol('led', {color: 'red'}, {value: 0})).includes('red'));
  assert.ok(!tones(widgetSymbol('led', {threshold: 2}, {value: 2})).includes('ok'), 'strictly above the threshold');
  assert.ok(widgetSymbol('switch', {}, {value: 1}).prims.some((q) => q.k === 'rect' && q.fill === 'accent'));
  assert.ok(widgetSymbol('button', {}, {pressed: true}).prims.some((q) => q.k === 'rect' && q.fill === 'accent'));
  const txt = (s) => s.prims.filter((q) => q.k === 'text').map((q) => q.text);
  assert.ok(txt(widgetSymbol('display', {decimals: 2, unit: 'V'}, {value: 2})).includes('2.00')); assert.ok(txt(widgetSymbol('display', {}, {value: NaN})).includes('—'));
  for (const lang of ['pt-BR', 'es', 'en']) assert.equal(formatValue(1234.5, {decimals: 1}, lang), '1234.5', `decimal point in ${lang}`); assert.equal(formatValue(-0, {decimals: 1}), '0.0'); assert.equal(formatValue(Infinity), '∞');
  assert.equal(formatValue(0.5, {step: 0.1}), '0.5'); assert.equal(formatValue(3, {integer: true}), '3');
});
test('a gauge and a bar place the value on the scale, start at zero, and turn red past a limit with the real number', () => {
  const P = {min: -10, max: 10, decimals: 1, unit: 'V'}, needle = (v) => widgetSymbol('gauge', P, {value: v}).prims.filter((q) => q.k === 'line').at(-1);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ~ ${b}`);
  near(needle(0).x2, needle(0).x1); assert.ok(needle(0).y2 < needle(0).y1); assert.ok(needle(-10).x2 < needle(0).x2 && needle(10).x2 > needle(0).x2);
  const fill = (v, p = P) => widgetSymbol('bar', p, {value: v}).prims.filter((q) => q.k === 'rect')[1];
  assert.equal(fill(0), undefined, 'nothing at zero'); near(fill(5).x, 80); near(fill(5).w, 37); near(fill(-5).x, 43); near(fill(-5).w, 37); near(fill(15, {min: 10, max: 20}).x, 6);
  for (const type of ['gauge', 'bar']) {
    const s = (v) => widgetSymbol(type, P, {value: v}), txt = (v) => s(v).prims.filter((q) => q.k === 'text').map((q) => q.text), red = (v) => s(v).prims.some((q) => q.fill === 'red' || q.stroke === 'red');
    assert.ok(txt(25).includes('25.0 V')); assert.equal(red(25), true); assert.equal(red(10), false); assert.equal(red(-10.1), true); assert.ok(txt(NaN).includes('— V')); assert.equal(red(NaN), false); assert.ok(txt(1).includes('-10') && txt(1).includes('10'));
    assert.ok(widgetSymbol(type, P).prims.some((q) => q.text === '— V'), 'no number before a run');
    assert.ok(!/NaN|undefined/.test(widgetSvg(widgetSymbol(type, {min: 5, max: 5}, {value: 5}))), 'a scale without length still draws');
  }
});
test('a knob is dragged from where it is, up or right, without losing small moves; a selector steps, stops at the ends and goes around by its name', () => {
  const P = {min: 0, max: 10, step: 1, initial: 5}, from = {x: 40, y: 40, value: 5}, at = (x, y) => knobValueAt(P, from, {x, y});
  assert.equal(at(40, 40), 5); assert.equal(at(40, 25), 6); assert.equal(at(55, 40), 6); assert.equal(at(40, 55), 4); assert.equal(at(40, 36), 5); assert.equal(at(40, -500), 10); assert.equal(at(-500, 40), 0);
  assert.deepEqual(keyCommand('knob', P, 5, 'ArrowUp'), {value: 6}); assert.deepEqual(keyCommand('knob', P, 5, 'End'), {value: 10});
  const Q = {options: 'Low=0, Mid=0.5, High=1'};
  assert.equal(selectorPress(Q, 0, 'next'), 0.5); assert.equal(selectorPress(Q, 1, 'next'), 1); assert.equal(selectorPress(Q, 0, 'prev'), 0); assert.equal(selectorPress(Q, 1, 'field'), 0); assert.equal(selectorPress(Q, 1, null), null);
  assert.deepEqual(['ArrowRight', 'ArrowLeft', 'Home', 'End', ' '].map((k) => keyCommand('selector', Q, 0.5, k).value), [1, 0, 0, 1, 1]); assert.equal(keyCommand('selector', Q, 0.5, 'a'), null);
  assert.ok(widgetSymbol('selector', Q, {value: 0.5}).prims.some((q) => q.text === 'Mid')); assert.ok(widgetSymbol('selector', {options: 'a very long option name=1'}).prims.some((q) => q.text === 'a very lon…'));
});
test('the XY control follows the point of its pad, clamped and snapped, and the arrows move one axis', () => {
  const P = {xmin: 0, xmax: 10, ymin: -1, ymax: 1, step: 0.5}, s = (value) => widgetSymbol('xy', P, {value}), {pad} = s({x: 0, y: 0}).parts, dot = (v) => s(v).prims.find((q) => q.k === 'circle');
  assert.deepEqual(xyValueAt(P, pad, {x: pad.x, y: pad.y + pad.h}), {x: 0, y: -1}); assert.deepEqual(xyValueAt(P, pad, {x: pad.x + pad.w / 2, y: pad.y - 50}), {x: 5, y: 1});
  for (const v of [{x: 0, y: -1}, {x: 7.5, y: 0.5}, {x: 10, y: 1}]) { const c = dot(v); assert.deepEqual(xyValueAt(P, pad, {x: c.cx, y: c.cy}), v, 'the dot is where the value is'); }
  assert.deepEqual(['ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].map((k) => keyCommand('xy', {...P, x0: 2}, {x: 5, y: 1}, k).value), [{x: 5.5, y: 1}, {x: 5, y: 1}, {x: 5, y: 0.5}, {x: 2, y: 0}]); assert.equal(keyCommand('xy', P, {x: 0, y: 0}, 'a'), null);
});
test('limits of a scale never read the same, and long texts stay inside the gauge and do not overlap in the bar', () => {
  for (const [min, max, want] of [[0, 1, ['0', '1']], [0.0011, 0.0012, ['0.0011', '0.0012']], [100000, 100001, ['100000', '100001']], [-4, 8, ['-4', '8']], [0, 1 / 3, ['0', '0.333']]]) assert.deepEqual(limitTexts({min, max}), want);
  const box = (q) => { const w = 0.6 * q.size * q.text.length; return q.anchor === 'end' ? [q.x - w, q.x] : q.anchor === 'middle' ? [q.x - w / 2, q.x + w / 2] : [q.x, q.x + w]; };
  const long = {label: 'a title of the widget with forty letters', unit: 'abcdefghijkl', decimals: 9, min: 100000, max: 100001};
  for (const type of ['gauge', 'bar', 'knob']) for (const p of [long, {...long, label: 'y'}, {}, {min: -1, max: 1e6}]) {
    const s = widgetSymbol(type, p, {value: -1234.5}), t = s.prims.filter((q) => q.k === 'text' && q.text);
    for (const q of t) { const [a, b] = box(q); assert.ok(a >= -0.01 && b <= s.width + 0.01, `${type} ${q.text}: ${a}..${b}`); }
    for (const q of t) for (const r of t) if (q !== r && q.y === r.y && q.x <= r.x) assert.ok(box(q)[1] <= box(r)[0] + 0.01, `${type}: "${q.text}" over "${r.text}"`);
    assert.ok(t.some((q) => q.text.startsWith('-1234.5')), 'the value is never cut');
  }
});
test('SVG text is vector, themed with fallbacks, and escapes every text', () => {
  const s = widgetSymbol('display', {label: '<b>"&"</b>', unit: 'V'}, {value: 1.5}), svg = widgetSvg(s, {x: 10, y: 20, attrs: {'data-widget-id': 'a"b', 'bad name': 'x'}});
  assert.ok(!svg.includes('<b>')); assert.ok(svg.includes('&lt;b&gt;&quot;&amp;&quot;&lt;/b&gt;')); assert.ok(svg.includes('data-widget-id="a&quot;b"')); assert.ok(svg.includes('data-x="x"'));
  assert.ok(svg.includes('transform="translate(10 20)"')); assert.ok(/var\(--ink,#/.test(svg)); assert.ok(!/NaN|undefined/.test(svg));
  for (const id of WIDGET_IDS) { const doc = widgetSvgDocument(widgetSymbol(id)); assert.ok(doc.startsWith('<svg xmlns=') && doc.endsWith('</svg>') && !/NaN|undefined/.test(doc), id); }
  assert.ok(widgetSvg(widgetSymbol('slider', {}, {enabled: false})).includes('opacity="0.45"'));
});
test('the screen of a scope cuts the lines at the sides of the window, marks the trigger and has its button only during a run', () => {
  const box = {x: 0, y: 0, w: 100, h: 50}, seen = {t0: 1, t1: 3, trigger: 2, state: 'waiting', traces: [{t: [0, 2, 4], y: [0, 2, 4]}, {t: [0, 2, 4], y: [1, 1, 1]}]};
  const s = screenLines(seen.traces, seen, {autoscale: false, ymin: 0, ymax: 4}, box);
  assert.deepEqual(s.lines[0], [[0, 37.5], [50, 25], [100, 12.5]]); assert.equal(s.at(2), 50); assert.deepEqual(screenLines([{t: [], y: []}], seen, {autoscale: true}, box).lines, [[]]);
  const p = {window: 2, trigMode: 'normal', trigLevel: 1}, run = widgetSymbol('scope', p, {scope: seen, live: true}), idle = widgetSymbol('scope', p, {scope: seen});
  assert.equal(run.prims.filter((q) => q.k === 'polyline').length, 2); assert.ok(run.parts.hold); assert.deepEqual(idle.parts, {});
  assert.equal(run.prims.find((q) => q.k === 'circle').fill, 'muted'); assert.equal(widgetSymbol('scope', p, {scope: seen, live: true, frozen: true}).prims.find((q) => q.k === 'circle').fill, 'red');
  assert.ok(run.parts.hold.x + run.parts.hold.w <= run.width && run.parts.hold.y + run.parts.hold.h <= run.height);
});
test('min/max decimation keeps peaks and edges; a scope trace shows the last window, with fixed or automatic limits', () => {
  const n = 10000, t = Array.from({length: n}, (_, i) => i), y = t.map((i) => (i === 4321 ? 100 : i === 7777 ? -50 : 0));
  const d = minMaxDecimate(t, y, 200);
  assert.ok(d.t.length <= 200 && d.y.includes(100) && d.y.includes(-50));
  assert.ok(d.t.every((v, i) => i === 0 || v >= d.t[i - 1]), 'time order');
  assert.equal(minMaxDecimate([1, 2], [3, 4], 200).t.length, 2);
  const box = {x: 0, y: 0, w: 100, h: 50};
  const tr = scopeTrace({t: [0, 1, 2, 3, 4], y: [0, 1, 2, 3, 4]}, {window: 2, autoscale: false, ymin: 0, ymax: 4}, box);
  assert.equal(tr.pts.length, 3); assert.deepEqual(tr.pts[0], [0, 25]); assert.deepEqual(tr.pts[2], [100, 0]);
  const flat = scopeTrace({t: [0, 1], y: [5, 5]}, {window: 10, autoscale: true}, box);
  assert.ok(flat.ymax > flat.ymin); assert.deepEqual(scopeTrace(null, {window: 1, autoscale: true}, box).pts, []);
  const clipped = scopeTrace({t: [0, 1], y: [-100, 100]}, {window: 1, autoscale: false, ymin: 0, ymax: 1}, box);
  assert.ok(clipped.pts.every(([, py]) => py >= 0 && py <= 50));
  assert.ok(scopeTrace({t: [0, 1, 2], y: [0, NaN, 1]}, {window: 2, autoscale: true}, box).pts.every(([x, py]) => Number.isFinite(x) && Number.isFinite(py)));
});
test('the reduced trace covers the whole interval: the ends and their neighbours stay, within the budget', () => {
  const n = 12000, t = Array.from({length: n}, (_, i) => i / (n - 1));
  for (const f of [() => 1, (x) => ((x * 37) % 1 < 0.3 ? 1 : 0), (x) => x]) for (const max of [4, 5, 7, 8, 9, 200, 1200]) {
    const y = t.map(f), d = minMaxDecimate(t, y, max); assert.ok(d.t.length <= max, `${d.t.length} of ${max}`);
    assert.equal(d.t[0], 0); assert.equal(d.t.at(-1), 1); assert.equal(d.y.at(-1), y.at(-1)); assert.ok(d.t.every((v, i) => i === 0 || v > d.t[i - 1]), 'each instant once, in order');
    assert.equal(Math.max(...d.y), Math.max(...y)); assert.equal(Math.min(...d.y), Math.min(...y));
    if (max >= 8) { assert.deepEqual(d.t.slice(0, 2), t.slice(0, 2)); assert.deepEqual(d.t.slice(-2), t.slice(-2)); }
  }
});
test('the oscilloscope screen is filled from side to side after both reductions, with a constant and with sides between two samples', () => {
  const n = 12000, box = {x: 0, y: 0, w: 100, h: 50}, t = Array.from({length: n}, (_, i) => i / (n - 1)), h = t[1];
  for (const f of [() => 1, (x) => ((x * 37) % 1 < 0.3 ? 1 : 0)]) for (const seen of [{t0: 0, t1: 1}, {t0: h * 0.4, t1: 1 - h * 0.3}]) {
    const [pts] = screenLines([minMaxDecimate(t, t.map(f), 1200)], seen, {autoscale: true}, box).lines;
    assert.ok(Math.abs(pts[0][0]) < 1e-9 && Math.abs(pts.at(-1)[0] - 100) < 1e-9, `${pts[0][0]} ${pts.at(-1)[0]}`); assert.ok(pts.length <= 200);
  }
});
test('a path is reduced by the length walked, in matched pairs, with its ends and within the budget', () => {
  const n = 50000, x = Array.from({length: n}, (_, i) => Math.cos(i * 0.01)), y = x.map((_, i) => 1e-3 * Math.sin(i * 0.02)), at = reducePath(x, y, 1200);
  assert.ok(at.length <= 1200 && at.length > 600); assert.equal(at[0], 0); assert.equal(at.at(-1), n - 1); assert.ok(at.every((v, i) => i === 0 || v > at[i - 1]));
  const still = x.map((v, i) => (i < 40000 ? 1 : v)), kept = reducePath(still, y.map((v, i) => (i < 40000 ? 0 : v)), 1000); assert.ok(kept.filter((i) => i < 40000).length <= 2, 'a path that stops costs nothing');
  assert.deepEqual(reducePath([1, NaN, 2], [0, 0, 1], 10), [0, 1, 2]); assert.deepEqual(reducePath([], [], 10), []); assert.ok(reducePath(Array(50).fill(1), Array(50).fill(2), 10).length <= 2);
});
test('an XY screen cuts what leaves the box, widens an axis for equal scales and marks the present point', () => {
  const box = {x: 0, y: 0, w: 100, h: 50}, fixed = {autoscale: false, equal: false, xmin: 0, xmax: 10, ymin: 0, ymax: 10};
  assert.deepEqual(xyScreen([0, 10], [0, 10], fixed, box).lines, [[[0, 50], [100, 0]]]);
  const out = xyScreen([-5, 5, 15, 5, 5], [5, 5, 5, 20, 5], fixed, box); assert.ok(out.lines.flat().every(([a, b]) => a >= -1e-9 && a <= 100 + 1e-9 && b >= -1e-9 && b <= 50 + 1e-9)); assert.deepEqual(out.lines[0], [[0, 25], [50, 25], [100, 25]]); assert.equal(out.lines.length, 2); assert.deepEqual(out.last, [50, 25]);
  assert.equal(xyScreen([5, 50], [5, 5], fixed, box).last, null, 'the present point is outside');
  const e = xyScreen([-1, 1], [-1, 1], {autoscale: true, equal: true}, box); assert.ok(Math.abs((e.xmax - e.xmin) / 100 - (e.ymax - e.ymin) / 50) < 1e-12); assert.ok(e.ymin < -1 && e.xmax > 2);
  const p = xyScreen([3e-15, 4e-15], [7, 7], {autoscale: true, equal: false}, box); assert.ok(p.xmax < 1e-14, 'a small signal is not flat'); assert.deepEqual([p.ymin, p.ymax], [6.5, 7.5]); assert.deepEqual(xyScreen([], [], {autoscale: true}, box).lines, []);
  const seen = {traces: [{t: [0, 1], y: [0, 1]}, {t: [0, 1], y: [0, 1]}]}, run = widgetSymbol('xyscope', {}, {scope: seen, live: true}); assert.ok(run.parts.hold); assert.equal(widgetSymbol('xyscope', {}, {scope: seen}).parts.hold, undefined); assert.equal(run.prims.filter((q) => q.k === 'polyline').length, 1);
});
test('a slider maps a point of its track to a value, clamped and snapped, horizontal and vertical', () => {
  const p = {min: 0, max: 10, step: 1, initial: 0}, h = widgetSymbol('slider', p).parts.track, v = widgetSymbol('slider', {...p, orientation: 'vertical'}).parts.track;
  assert.equal(sliderValueAt(p, h, {x: h.from, y: 0}), 0); assert.equal(sliderValueAt(p, h, {x: h.to, y: 0}), 10); assert.equal(sliderValueAt(p, h, {x: (h.from + h.to) / 2, y: 0}), 5);
  assert.equal(sliderValueAt(p, h, {x: -500, y: 0}), 0); assert.equal(sliderValueAt(p, h, {x: 5000, y: 0}), 10);
  assert.equal(sliderValueAt(p, v, {x: 0, y: v.from}), 0); assert.equal(sliderValueAt(p, v, {x: 0, y: v.to}), 10);
});
test('keyboard: arrows step, PageUp / PageDown take 10 steps, Home / End the limits, clamped; continuous widgets move 1 % of the range', () => {
  const p = {min: 0, max: 10, step: 1};
  const k = (key, value) => keyCommand('slider', p, value, key)?.value;
  assert.equal(k('ArrowRight', 3), 4); assert.equal(k('ArrowUp', 3), 4); assert.equal(k('ArrowLeft', 3), 2); assert.equal(k('ArrowDown', 3), 2);
  assert.equal(k('ArrowRight', 10), 10); assert.equal(k('ArrowLeft', 0), 0); assert.equal(k('PageUp', 3), 10); assert.equal(k('PageDown', 8), 0); assert.equal(k('Home', 5), 0); assert.equal(k('End', 5), 10);
  assert.equal(keyCommand('slider', p, 3, 'a'), null); assert.equal(keyCommand('slider', p, 3, 'ArrowRight', {up: true}), null);
  assert.equal(stepValue({min: 0, max: 1, step: 0}, 0.5, +1), 0.51);
  assert.deepEqual(keyCommand('switch', {}, 0, ' '), {toggle: true}); assert.deepEqual(keyCommand('switch', {}, 0, 'Enter'), {toggle: true}); assert.equal(keyCommand('switch', {}, 0, ' ', {up: true}), null);
  assert.deepEqual(keyCommand('button', {}, 0, ' '), {press: true}); assert.deepEqual(keyCommand('button', {}, 0, ' ', {up: true}), {release: true}); assert.equal(keyCommand('button', {}, 0, 'x'), null);
  assert.equal(keyCommand('display', {}, 0, 'ArrowUp'), null, 'a sink takes no command');
});
test('typed numbers: one decimal mark (. or ,), no thousands separator, range is reported and not clamped', () => {
  const p = {min: -10, max: 10, step: 0.5, initial: 0};
  assert.deepEqual(parseTypedNumber('2,5', p), {ok: true, value: 2.5}); assert.deepEqual(parseTypedNumber(' 2.5 ', p), {ok: true, value: 2.5}); assert.deepEqual(parseTypedNumber('1e0', p), {ok: true, value: 1});
  assert.deepEqual(parseTypedNumber('2.26', p), {ok: true, value: 2.5}, 'snapped to the step');
  for (const bad of ['1,000.5', '1.000,5', '1 000', '--1', 'abc', '1,2,3', '0x10', 'Infinity']) assert.equal(parseTypedNumber(bad, p).reason, 'format', bad);
  assert.equal(parseTypedNumber('', p).reason, 'empty'); assert.equal(parseTypedNumber('11', p).reason, 'range'); assert.equal(parseTypedNumber('-10.5', p).reason, 'range');
  assert.equal(parseTypedNumber('2.5', {...p, integer: true, step: 1}).reason, 'format'); assert.deepEqual(parseTypedNumber('3', {...p, integer: true, step: 1}), {ok: true, value: 3});
});
test('drag snaps to the 10 px grid; hit testing finds the numeric parts; the mode toggles between edit and interact', () => {
  assert.deepEqual(dragPosition({x: 40, y: 60}, 13, -6), {x: 50, y: 50}); assert.deepEqual(dragPosition({x: 40, y: 60}, 4, 4), {x: 40, y: 60});
  const s = widgetSymbol('numeric');
  assert.equal(hitPart(s, {x: 5, y: 30}), 'minus'); assert.equal(hitPart(s, {x: 95, y: 30}), 'plus'); assert.equal(hitPart(s, {x: 50, y: 30}), 'field'); assert.equal(hitPart(s, {x: 50, y: 2}), null);
  assert.deepEqual(CANVAS_MODES, ['edit', 'interact']); assert.equal(nextMode('edit'), 'interact'); assert.equal(nextMode('interact'), 'edit');
  assert.equal(resolveWidgetParams('slider', {}).orientation, 'horizontal');
});

test('a whole-number widget with step 0 still moves with + / − and the arrows; Home, End, drag and typing share one quantization', () => {
  const p = {integer: true, min: 0, max: 10, step: 0, initial: 5};
  assert.equal(stepValue(p, 5, +1), 6); assert.equal(stepValue(p, 5, -1), 4);
  assert.equal(keyCommand('numeric', p, 5, 'ArrowUp').value, 6);
  const q = {min: 0, max: 1, step: 0.3};
  assert.equal(keyCommand('slider', q, 0.5, 'End').value, 0.9);
  assert.equal(sliderValueAt(q, {axis: 'x', from: 0, to: 100}, {x: 100, y: 0}), 0.9, 'dragging to the end gives the same value');
  assert.equal(keyCommand('slider', q, 0.5, 'Home').value, 0);
});
test('a pair that is not finite breaks the path of the XY screen, and the present point goes with it', () => {
  const fixed = {autoscale: false, equal: false, xmin: 0, xmax: 10, ymin: 0, ymax: 10}, box = {x: 0, y: 0, w: 100, h: 50};
  assert.deepEqual(reducePath([0, NaN, 2], [0, NaN, 2], 10), [0, 1, 2]); assert.deepEqual(reducePath([0, 1, 2, 3], [0, 1, Infinity, NaN], 10), [0, 1, 3]); assert.deepEqual(reducePath([NaN, 1, 2], [0, 1, 2], 10), [1, 2]); assert.deepEqual(reducePath([NaN], [NaN], 10), []);
  assert.deepEqual(xyScreen([0, NaN, 2], [0, NaN, 2], fixed, box).lines, [], 'two points alone draw no line');
  const two = xyScreen([0, 1, NaN, 1, 2], [0, 1, 0, 1, 2], fixed, box); assert.equal(two.lines.length, 2); assert.deepEqual(two.last, [20, 40]);
  assert.equal(xyScreen([0, 1, NaN], [0, 1, 1], fixed, box).last, null); assert.equal(xyScreen([0, 1, NaN], [0, 1, 1], fixed, box).lines.length, 1);
  // a reduced path keeps the stretches apart, within the limit of points, whatever the number of gaps
  for (const every of [2, 3, 50, 5000]) for (const tail of [false, true]) {
    const n = 20000, x = Array.from({length: n}, (_, i) => (i % every === every - 1 ? NaN : Math.cos(i * 0.01))), y = x.map((_, i) => Math.sin(i * 0.013)); x[n - 1] = tail ? NaN : 0.5;
    const at = reducePath(x, y, 1200); assert.ok(at.length <= 1200 && at.every((i, k) => !k || i > at[k - 1])); assert.equal(at.at(-1), n - 1);
    for (let k = 1; k < at.length; k++) if (Number.isFinite(x[at[k - 1]]) && Number.isFinite(x[at[k]])) assert.ok(x.slice(at[k - 1], at[k]).every(Number.isFinite), `${every}: joined over a gap`);
  }
});
