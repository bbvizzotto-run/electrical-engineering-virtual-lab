// Symbols of the widgets of the shared Canvas: geometry and drawing as DATA (no DOM, no engine), in px, y down, local frame of the widget, grid of 10 px.
// widgetSymbol(type, params, state) -> {width, height, ports, prims, parts}. `prims` are vector primitives (rect, line, circle, polyline, text) with
// theme TONES instead of colors; svg.js turns them into SVG (also for the vector export). `parts` are the interactive regions in the same frame.
// `state` is the RUN state, never saved in the document: {value, series, pressed, enabled}; of a scope during
// or after a run with acquisition, also {scope: {traces, t0, t1, trigger, state}, live, frozen}.
import {resolveWidgetParams, widgetSize, widgetPorts, widgetType, initialValue, axisOf, hasValue, selectorOptions, selectorIndex} from './contract.js?v=1.1.183';
import {scopeTrace, screenLines, xyScreen} from './trace.js?v=1.1.183';

/** Text of a value: a bool as 0 / 1 for a switch; fixed decimals for a display; the shortest exact text of a stepped number. The decimal mark is the point in every language (docs/I18N.md, formatNumber): `lang` is kept for the callers and changes nothing. */
export function formatValue(value, {decimals = null, step = 0, integer = false} = {}, lang = 'en') {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '−∞';
  let d = decimals;
  if (d === null) {
    if (integer) d = 0;
    else if (step > 0) { d = 0; while (d < 9 && Math.abs(Math.round(step * 10 ** d) / 10 ** d - step) > 1e-9 * Math.max(1, step)) d++; }
    else d = 3;
  }
  return new Intl.NumberFormat('en-US', {minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false}).format(Object.is(value, -0) ? 0 : value);
}

const text = (x, y, s, o = {}) => ({k: 'text', x, y, text: String(s), size: o.size ?? 10, anchor: o.anchor ?? 'start', fill: o.fill ?? 'ink', weight: o.weight ?? 400, mono: !!o.mono});
const rect = (x, y, w, h, o = {}) => ({k: 'rect', x, y, w, h, rx: o.rx ?? 0, fill: o.fill ?? 'none', stroke: o.stroke ?? 'none', sw: o.sw ?? 1});
const line = (x1, y1, x2, y2, o = {}) => ({k: 'line', x1, y1, x2, y2, stroke: o.stroke ?? 'ink', sw: o.sw ?? 1, ...(o.dash ? {dash: o.dash} : {}), ...(o.cap ? {cap: o.cap} : {})});
const circle = (cx, cy, r, o = {}) => ({k: 'circle', cx, cy, r, fill: o.fill ?? 'none', stroke: o.stroke ?? 'none', sw: o.sw ?? 1});
const polyline = (pts, o = {}) => ({k: 'polyline', pts, stroke: o.stroke ?? 'accent', sw: o.sw ?? 1.5});
/** Pieces of the run state with their defaults, so that a symbol can always be drawn. */
const runState = (type, p, st = {}) => ({value: st.value ?? initialValue(type, p), pressed: !!st.pressed, enabled: st.enabled !== false, series: st.series ?? null, scope: st.scope ?? null, live: !!st.live, frozen: !!st.frozen});
/** Font size that makes a text fit in `room` px, by the usual width of a character (0.6 of the size): a value is made smaller, never cut. */
const fitSize = (s, room, size) => Math.min(size, room / (0.6 * Math.max(1, String(s).length)));
/** A title in `room` px: smaller down to 7 px, then cut with an ellipsis. */
const title = (x, y, s, room, o = {}) => { const size = Math.max(7, fitSize(s, room, 9)), n = Math.floor(room / (0.6 * size) + 1e-9); return text(x, y, s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s, {size, fill: 'muted', ...o}); };
const labelText = (p, w) => (p.label ? [title(w / 2, 9, p.label, w, {anchor: 'middle'})] : []);

/** Place of a value on the scale [min, max]: `t` in 0..1 (null when it is not a number or the scale is not valid) and whether it lies outside. */
function onScale(p, v) {
  const span = p.max - p.min;
  if (Number.isNaN(v) || !(span > 0)) return {t: null, out: false};
  return {t: Math.min(1, Math.max(0, (v - p.min) / span)), out: v < p.min || v > p.max};
}
/** Texts of the limits of a scale: the fewest digits (3 or more) that keep each one within 1 % of the range, so two different limits never read the same. */
export function limitTexts({min, max}) {
  const at = (v, d) => Number(Number(v).toPrecision(d)), tol = Math.abs(max - min) / 100;
  let d = 3; while (d < 15 && (Math.abs(at(min, d) - min) > tol || Math.abs(at(max, d) - max) > tol)) d++;
  return [String(at(min, d)), String(at(max, d))];
}

/** The value with its unit, as a scale writes it. */
const readout = (p, st, lang) => formatValue(st.value, {decimals: p.decimals}, lang) + (p.unit ? ` ${p.unit}` : '');

/** During a run, the lower right corner of a scope: a dot with the state (green: showing; muted: waiting for the trigger; red: still) and the button that holds the screen or lets it go on. */
function holdButton(p, st, w, h) {
  const out = [], still = st.frozen || st.scope?.state === 'stopped', bx = w - 26, by = h - 18;
  out.push(circle(bx - 8, by + 8, 3, {fill: still ? 'red' : p.trigMode !== 'free' && st.scope?.state === 'waiting' ? 'muted' : 'ok'}), rect(bx + 0.5, by + 0.5, 21, 15, {rx: 3, fill: 'soft', stroke: 'line'}));
  if (still) out.push(polyline([[bx + 8, by + 4], [bx + 15, by + 8], [bx + 8, by + 12], [bx + 8, by + 4]], {stroke: 'ink'})); else out.push(line(bx + 8.5, by + 4, bx + 8.5, by + 12, {sw: 2}), line(bx + 13.5, by + 4, bx + 13.5, by + 12, {sw: 2}));
  return out;
}
const holdPart = (w, h) => ({x: w - 50, y: h - 30, w: 50, h: 30});
/** Colors of the channels of a scope, in order. */
const CHANNEL_TONES = ['accent', 'red', 'ok', 'ink', 'muted'];
/** A window of time with 3 significant digits, however short. */
const windowText = (v) => String(Number(Number(v).toPrecision(3)));

const DRAW = {
  slider(p, st, {w, h}, lang) {
    const vertical = p.orientation === 'vertical', prims = [], span = p.max - p.min, t = span > 0 && Number.isFinite(st.value) ? Math.min(1, Math.max(0, (st.value - p.min) / span)) : 0;   // a value outside the range (or NaN) is drawn at the end of the track
    const val = formatValue(st.value, {step: p.step}, lang) + (p.unit ? ` ${p.unit}` : '');
    if (!vertical) {
      const x0 = 12, x1 = w - 12, y = 28, x = x0 + t * (x1 - x0);
      prims.push(text(4, 10, p.label, {size: 9, fill: 'muted'}), text(w - 4, 10, val, {size: 10, anchor: 'end', mono: true}),
        line(x0, y, x1, y, {stroke: 'line', sw: 4, cap: 'round'}), line(x0, y, x, y, {stroke: 'accent', sw: 4, cap: 'round'}),
        circle(x, y, 7, {fill: 'surface', stroke: 'accent', sw: 2}));
      return {prims, parts: {track: {x: x0, y: y - 10, w: x1 - x0, h: 20, axis: 'x', from: x0, to: x1}, thumb: {x: x - 8, y: y - 8, w: 16, h: 16}}};
    }
    const x = 14, y0 = 22, y1 = h - 12, yv = y1 - t * (y1 - y0);
    prims.push(text(0, 9, p.label, {size: 9, fill: 'muted'}), text(w - 2, 9, val, {size: 9, anchor: 'end', mono: true}),
      line(x, y1, x, y0, {stroke: 'line', sw: 4, cap: 'round'}), line(x, y1, x, yv, {stroke: 'accent', sw: 4, cap: 'round'}),
      circle(x, yv, 7, {fill: 'surface', stroke: 'accent', sw: 2}));
    return {prims, parts: {track: {x: x - 10, y: y0, w: 20, h: y1 - y0, axis: 'y', from: y1, to: y0}, thumb: {x: x - 8, y: yv - 8, w: 16, h: 16}}};
  },
  numeric(p, st, {w, h}, lang) {
    const val = formatValue(st.value, {step: p.step, integer: p.integer}, lang);
    return {prims: [...labelText(p, w), rect(0.5, 14.5, w - 1, h - 15, {rx: 4, fill: 'surface', stroke: 'line'}),
      rect(1, 15, 24, h - 16, {rx: 3, fill: 'soft'}), rect(w - 25, 15, 24, h - 16, {rx: 3, fill: 'soft'}),
      text(13, 33, '−', {size: 14, anchor: 'middle', weight: 600}), text(w - 13, 33, '+', {size: 14, anchor: 'middle', weight: 600}),
      text(w / 2, 31, val, {size: 11, anchor: 'middle', mono: true}), ...(p.unit ? [text(w / 2, 22, p.unit, {size: 7, anchor: 'middle', fill: 'muted'})] : [])],
    parts: {minus: {x: 0, y: 14, w: 26, h: h - 14}, plus: {x: w - 26, y: 14, w: 26, h: h - 14}, field: {x: 26, y: 14, w: w - 52, h: h - 14}}};
  },
  knob(p, st, {w, h}, lang) {   // 270 degrees, min at the lower left
    const cx = w / 2, cy = 40, r = 24, t = onScale(p, st.value).t ?? 0;
    const at = (u, q) => { const a = Math.PI * (1.25 - 1.5 * u); return [cx + q * Math.cos(a), cy - q * Math.sin(a)]; };
    const arc = (b) => { const n = Math.max(1, Math.ceil(30 * b)); return Array.from({length: n + 1}, (_, i) => at((b * i) / n, r)); };
    const [x1, y1] = at(t, 7), [x2, y2] = at(t, 15);
    const [lo, hi] = limitTexts(p), val = formatValue(st.value, {step: p.step}, lang) + (p.unit ? ` ${p.unit}` : '');
    return {prims: [...labelText(p, w), polyline(arc(1), {stroke: 'line', sw: 4}), ...(t > 0 ? [polyline(arc(t), {stroke: 'accent', sw: 4})] : []),
      circle(cx, cy, 17, {fill: 'surface', stroke: 'accent', sw: 2}), line(x1, y1, x2, y2, {stroke: 'accent', sw: 3, cap: 'round'}),
      text(3, 66, lo, {size: fitSize(lo, 34, 7), fill: 'muted', mono: true}), text(w - 3, 66, hi, {size: fitSize(hi, 34, 7), anchor: 'end', fill: 'muted', mono: true}),
      text(cx, h - 3, val, {size: fitSize(val, w - 4, 11), anchor: 'middle', mono: true})],
    parts: {body: {x: cx - 28, y: cy - 28, w: 56, h: 56}}};
  },
  xy(p, st, {w, h}, lang) {   // the pad, its axes through zero when they are inside, and the point; the outputs x and y are at the right
    const box = {x: 6, y: 13, w: w - 24, h: h - 28}, v = hasValue('xy', st.value) ? st.value : initialValue('xy', p), X = axisOf(p, 'x'), Y = axisOf(p, 'y');
    const px = (u) => box.x + (onScale(X, u).t ?? 0) * box.w, py = (u) => box.y + box.h - (onScale(Y, u).t ?? 0) * box.h, x = px(v.x), y = py(v.y);
    const val = ['x', 'y'].map((a) => formatValue(v[a], {step: p.step}, lang)).join(', ');
    const inside = (A) => A.min < 0 && A.max > 0, axis = {stroke: 'line', sw: 1};
    return {prims: [...(p.label ? [title(box.x + box.w / 2, 9, p.label, box.w, {anchor: 'middle'})] : []), rect(box.x, box.y, box.w, box.h, {rx: 3, fill: 'surface', stroke: 'line', sw: 1.5}),
      ...(inside(X) ? [line(px(0), box.y, px(0), box.y + box.h, axis)] : []), ...(inside(Y) ? [line(box.x, py(0), box.x + box.w, py(0), axis)] : []),
      line(x, box.y, x, box.y + box.h, {stroke: 'accent', sw: 0.8, dash: '2 2'}), line(box.x, y, box.x + box.w, y, {stroke: 'accent', sw: 0.8, dash: '2 2'}),
      circle(x, y, 5, {fill: 'accent', stroke: 'surface', sw: 1.5}), text(w - 10, 43, 'x', {size: 9, anchor: 'middle', fill: 'muted'}), text(w - 10, 83, 'y', {size: 9, anchor: 'middle', fill: 'muted'}),
      text(box.x + box.w / 2, h - 4, val, {size: fitSize(val, w - 12, 10), anchor: 'middle', mono: true})],
    parts: {pad: box}};
  },
  selector(p, st, {w, h}) {
    const list = selectorOptions(p), i = selectorIndex(list, st.value), name = list[i].label, room = 11;
    return {prims: [...labelText(p, w), rect(0.5, 14.5, w - 1, h - 15, {rx: 4, fill: 'surface', stroke: 'line'}),
      rect(1, 15, 24, h - 16, {rx: 3, fill: 'soft'}), rect(w - 25, 15, 24, h - 16, {rx: 3, fill: 'soft'}),
      polyline([[15, 21], [10, 27], [15, 33]], {stroke: i > 0 ? 'ink' : 'line'}), polyline([[w - 15, 21], [w - 10, 27], [w - 15, 33]], {stroke: i < list.length - 1 ? 'ink' : 'line'}),
      text(w / 2, 30, name.length > room ? `${name.slice(0, room - 1)}…` : name, {size: 10, anchor: 'middle', weight: 600})],
    parts: {prev: {x: 0, y: 14, w: 26, h: h - 14}, next: {x: w - 26, y: 14, w: 26, h: h - 14}, field: {x: 26, y: 14, w: w - 52, h: h - 14}}};
  },
  switch(p, st, {w, h}) {
    const on = st.value >= 0.5, x0 = (w - 36) / 2;
    return {prims: [...labelText(p, w), rect(x0, 18, 36, 18, {rx: 9, fill: on ? 'accent' : 'soft', stroke: on ? 'accent' : 'line', sw: 1.5}),
      circle(on ? x0 + 27 : x0 + 9, 27, 6.5, {fill: 'surface', stroke: on ? 'accent' : 'muted', sw: 1.5}),
      text(on ? x0 + 9 : x0 + 27, 30.5, on ? '1' : '0', {size: 8, anchor: 'middle', fill: on ? 'surface' : 'muted', mono: true})],
    parts: {body: {x: x0 - 4, y: 14, w: 44, h: 26}}};
  },
  button(p, st, {w, h}) {
    return {prims: [rect(8.5, 8.5, w - 17, h - 17, {rx: 7, fill: st.pressed ? 'accent' : 'soft', stroke: st.pressed ? 'accent' : 'line', sw: 1.5}),
      text(w / 2, h / 2 + 3.5, p.label || '●', {size: 11, anchor: 'middle', weight: 600, fill: st.pressed ? 'surface' : 'ink'})],
    parts: {body: {x: 8, y: 8, w: w - 16, h: h - 16}}};
  },
  display(p, st, {w, h}, lang) {
    const val = formatValue(st.value, {decimals: p.decimals}, lang);
    return {prims: [...labelText(p, w), rect(0.5, 13.5, w - 1, h - 14, {rx: 4, fill: 'surface', stroke: 'line'}),
      text(w - 6 - (p.unit ? 4 + 6 * p.unit.length : 0), 33, val, {size: 13, anchor: 'end', mono: true}), ...(p.unit ? [text(w - 5, 33, p.unit, {size: 9, anchor: 'end', fill: 'muted'})] : [])], parts: {}};
  },
  led(p, st, {w, h}) {
    const on = Number.isFinite(st.value) && st.value > p.threshold, tone = p.color === 'red' ? 'red' : p.color === 'blue' ? 'accent' : 'ok';
    return {prims: [circle(w / 2, 16, 10, {fill: on ? tone : 'soft', stroke: on ? tone : 'line', sw: 1.5}), ...(on ? [circle(w / 2 - 3, 12, 2.5, {fill: 'surface'})] : []),
      ...(p.label ? [text(w / 2, 36, p.label, {size: 8, anchor: 'middle', fill: 'muted'})] : [])], parts: {}};
  },
  gauge(p, st, {w, h}, lang) {   // semicircle, min on the left; past a limit the needle stays at the end and turns red, and the text keeps the real value
    const cx = w / 2, cy = 56, r = 38, {t, out} = onScale(p, st.value), tone = out ? 'red' : 'accent';
    const [lo, hi] = limitTexts(p), val = readout(p, st, lang);
    const at = (u, q) => [cx - q * Math.cos(Math.PI * u), cy - q * Math.sin(Math.PI * u)];
    const arc = (a, b) => { const n = Math.max(1, Math.ceil(24 * Math.abs(b - a))); return Array.from({length: n + 1}, (_, i) => at(a + ((b - a) * i) / n, r)); };
    const zero = onScale(p, 0).t ?? 0, prims = [...labelText(p, w), polyline(arc(0, 1), {stroke: 'line', sw: 5})];
    if (t !== null && t !== zero) prims.push(polyline(arc(zero, t), {stroke: tone, sw: 5}));
    for (let i = 0; i <= 4; i++) { const [x1, y1] = at(i / 4, r - 9), [x2, y2] = at(i / 4, r - 5); prims.push(line(x1, y1, x2, y2, {stroke: 'muted', sw: 1})); }
    if (t !== null) { const [x, y] = at(t, r - 7); prims.push(line(cx, cy, x, y, {stroke: out ? 'red' : 'ink', sw: 2, cap: 'round'})); }
    prims.push(circle(cx, cy, 3, {fill: 'ink'}), text(3, 66, lo, {size: fitSize(lo, 44, 7), fill: 'muted', mono: true}), text(w - 3, 66, hi, {size: fitSize(hi, 44, 7), anchor: 'end', fill: 'muted', mono: true}),
      text(cx, h - 4, val, {size: fitSize(val, w - 4, 11), anchor: 'middle', mono: true, fill: out ? 'red' : 'ink'}));
    return {prims, parts: {}};
  },
  bar(p, st, {w}, lang) {   // fills from zero when zero is inside the scale, else from the nearest limit
    const x0 = 6, bw = w - 12, y = 15, bh = 11, {t, out} = onScale(p, st.value), zero = onScale(p, 0).t ?? 0, xz = x0 + zero * bw;
    const [lo, hi] = limitTexts(p), val = readout(p, st, lang), size = fitSize(val, p.label ? bw * 0.65 : bw, 10), room = bw - 0.6 * size * val.length - 4;   // the title takes what the value leaves
    const prims = [...(p.label ? [title(x0, 10, p.label, room)] : []), text(w - 6, 10, val, {size, anchor: 'end', mono: true, fill: out ? 'red' : 'ink'}),
      rect(x0, y, bw, bh, {rx: 2, fill: 'soft', stroke: 'line'})];
    if (t !== null && t !== zero) prims.push(rect(x0 + Math.min(zero, t) * bw, y, Math.abs(t - zero) * bw, bh, {fill: out ? 'red' : 'accent'}));
    if (zero > 0 && zero < 1) prims.push(line(xz, y - 2, xz, y + bh + 2, {stroke: 'ink', sw: 1}), ...(xz - x0 > 4.2 * lo.length + 6 && x0 + bw - xz > 4.2 * hi.length + 6 ? [text(xz, 36, '0', {size: 7, anchor: 'middle', fill: 'muted', mono: true})] : []));
    prims.push(text(x0, 36, lo, {size: 7, fill: 'muted', mono: true}), text(w - 6, 36, hi, {size: 7, anchor: 'end', fill: 'muted', mono: true}));
    return {prims, parts: {}};
  },
  scope(p, st, {w, h}, lang) {
    const box = {x: 30, y: 16, w: w - 38, h: h - 36}, seen = st.scope, tr = seen ? screenLines(seen.traces, seen, p, box) : scopeTrace(st.series, p, box), prims = [...labelText(p, w), rect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1, {fill: 'surface', stroke: 'line'})];
    for (let i = 1; i < 4; i++) prims.push(line(box.x + (box.w * i) / 4, box.y, box.x + (box.w * i) / 4, box.y + box.h, {stroke: 'line', sw: 0.5, dash: '2 3'}));
    for (let i = 1; i < 2; i++) prims.push(line(box.x, box.y + (box.h * i) / 2, box.x + box.w, box.y + (box.h * i) / 2, {stroke: 'line', sw: 0.5, dash: '2 3'}));
    if (seen) {
      if (p.trigMode !== 'free') {   // the level on the left side; the instant of the trigger, when this window has one
        const y = tr.yOf(p.trigLevel); prims.push(line(box.x, y, box.x + 6, y, {stroke: 'red', sw: 2}));
        if (Number.isFinite(seen.trigger)) { const x = tr.at(seen.trigger); prims.push(line(x, box.y, x, box.y + 6, {stroke: 'red', sw: 2})); }
      }
      tr.lines.forEach((pts, i) => { if (pts.length) prims.push(polyline(pts, {stroke: CHANNEL_TONES[i % CHANNEL_TONES.length]})); });
    } else if (tr.pts.length) prims.push(polyline(tr.pts));
    const f = (v) => formatValue(v, {decimals: Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2}, lang);
    prims.push(text(box.x - 3, box.y + 7, f(tr.ymax), {size: 7, anchor: 'end', fill: 'muted', mono: true}), text(box.x - 3, box.y + box.h, f(tr.ymin), {size: 7, anchor: 'end', fill: 'muted', mono: true}),
      text(box.x, h - 5, `${windowText(p.window)} s${p.unit ? ` · ${p.unit}` : ''}`, {size: 7, fill: 'muted'}));
    if (!st.live) return {prims, parts: {}};
    return {prims: [...prims, ...holdButton(p, st, w, h)], parts: {hold: holdPart(w, h)}};
  },
  xyscope(p, st, {w, h}, lang) {
    const box = {x: 32, y: 14, w: 100, h: 100}, T = st.scope?.traces, tr = xyScreen(T?.[0]?.y ?? [], T?.[1]?.y ?? [], p, box), prims = [...labelText(p, w), rect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1, {fill: 'surface', stroke: 'line'})];
    for (let i = 1; i < 4; i++) prims.push(line(box.x + 25 * i, box.y, box.x + 25 * i, box.y + box.h, {stroke: 'line', sw: 0.5, dash: '2 3'}), line(box.x, box.y + 25 * i, box.x + box.w, box.y + 25 * i, {stroke: 'line', sw: 0.5, dash: '2 3'}));
    for (const pts of tr.lines) prims.push(polyline(pts));
    if (tr.last) prims.push(circle(tr.last[0], tr.last[1], 2.5, {fill: 'red'}));   // where the path is now
    const [x0, x1] = limitTexts({min: tr.xmin, max: tr.xmax}), [y0, y1] = limitTexts({min: tr.ymin, max: tr.ymax}), end = (x, y, s) => text(x, y, s, {size: fitSize(s, box.x - 4, 7), anchor: 'end', fill: 'muted', mono: true}), name = (x, y, s, anchor) => title(x, y, s, 28, {anchor, size: fitSize(s, 28, 8), fill: 'ink'});
    prims.push(end(box.x - 3, box.y + 7, y1), end(box.x - 3, box.y + box.h, y0), text(box.x, 123, x0, {size: fitSize(x0, 34, 7), fill: 'muted', mono: true}), text(box.x + box.w, 123, x1, {size: fitSize(x1, 34, 7), anchor: 'end', fill: 'muted', mono: true}),
      name(box.x + box.w / 2, 123, p.xlabel, 'middle'), name(box.x - 3, box.y + box.h / 2 + 3, p.ylabel, 'end'), text(box.x, h - 7, `${windowText(p.window)} s`, {size: 7, fill: 'muted'}));
    return st.live ? {prims: [...prims, ...holdButton({trigMode: 'free'}, st, w, h)], parts: {hold: holdPart(w, h)}} : {prims, parts: {}};
  },
};

/** Symbol of a widget with its parameters and run state: {type, width, height, ports, prims, parts, enabled}. Throws for an unknown type. */
export function widgetSymbol(type, params = {}, state = {}, lang = 'en') {
  if (!widgetType(type)) throw new RangeError(`Tipo de widget desconhecido: ${type}`);
  const p = resolveWidgetParams(type, params), size = widgetSize(type, p), st = runState(type, p, state), d = DRAW[type](p, st, size, lang);
  return {type, width: size.w, height: size.h, ports: widgetPorts(type, p), prims: d.prims, parts: d.parts, enabled: st.enabled};
}
