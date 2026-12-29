// Interaction rules of the widgets, as pure functions (no DOM, no engine): what a point, a key or a typed text means for a command widget.
// dom.js binds them to pointer, touch and keyboard events; the tests call them directly.
import {resolveWidgetParams, snapValue, widgetType, axisOf, initialValue, selectorOptions, selectorIndex} from './contract.js?v=1.1.183';

/** Modes of the Canvas (button Edit / Interact, docs/WIDGETS-CANVAS-PLANO.md 7.1): Edit moves and configures the widgets; Interact operates the controls. */
export const CANVAS_MODES = Object.freeze(['edit', 'interact']);
export const nextMode = (mode) => (mode === 'edit' ? 'interact' : 'edit');

/** Name of the interactive part of a symbol under a local point, or null. Parts are checked in the order of the symbol. */
export function hitPart(symbol, point) {
  for (const [name, r] of Object.entries(symbol.parts ?? {})) {
    if (point.x >= r.x && point.x <= r.x + r.w && point.y >= r.y && point.y <= r.y + r.h) return name;
  }
  return null;
}

/** Value of a slider for a local point of its track (projected on the track axis, clamped, snapped to the step). */
export function sliderValueAt(params, track, point) {
  const p = resolveWidgetParams('slider', params), pos = track.axis === 'x' ? point.x : point.y;
  const t = Math.min(1, Math.max(0, (pos - track.from) / (track.to - track.from)));
  return snapValue(p, p.min + t * (p.max - p.min));
}

/** Value {x, y} of the XY control for a local point of its pad: projected on each axis, clamped and snapped; up increases y. */
export function xyValueAt(params, pad, point) {
  const p = resolveWidgetParams('xy', params), at = (a, t) => { const A = axisOf(p, a); return snapValue(A, A.min + Math.min(1, Math.max(0, t)) * (A.max - A.min)); };
  return {x: at('x', (point.x - pad.x) / pad.w), y: at('y', (pad.y + pad.h - point.y) / pad.h)};
}
/** Drag of a knob, in px of the symbol, that covers its whole range. */
export const KNOB_TRAVEL = 150;
/** Value of a knob dragged from `start` ({x, y, value}) to `point`: up or right increases. Measured from the start, so small moves add up past the step. */
export function knobValueAt(params, start, point) {
  const p = resolveWidgetParams('knob', params);
  return snapValue(p, start.value + (((point.x - start.x) + (start.y - point.y)) / KNOB_TRAVEL) * (p.max - p.min));
}
/** Value of the option `direction` places from the one with `value`; stops at the ends, or goes around with `wrap`. */
export function selectorStep(params, value, direction, wrap = false) {
  const list = selectorOptions(resolveWidgetParams('selector', params)), n = list.length, i = selectorIndex(list, value) + direction;
  return list[wrap ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i))].value;
}
/** What a press on a part of a selector chooses: the arrows step and stop at the ends, the name goes to the next one and around. null outside the parts. */
export const selectorPress = (params, value, part) => (part === 'prev' ? selectorStep(params, value, -1) : part === 'next' ? selectorStep(params, value, +1) : part === 'field' ? selectorStep(params, value, +1, true) : null);

/** The step of a keyboard or button increment: the parameter, or 1 % of the range when the widget is continuous. */
export const incrementOf = (p) => (p.integer ? Math.max(1, Math.round(p.step > 0 ? p.step : 1)) : p.step > 0 ? p.step : (p.max - p.min) / 100);   // a whole-number widget always moves by at least 1: a 1 % step would round back to the same value

/** New value after `direction` (+1 / -1) times `multiple` steps, clamped and snapped. */
export function stepValue(params, value, direction, multiple = 1) {
  const p = resolveWidgetParams('numeric', params);   // only min, max, step and integer are read: slider and numeric share them
  return snapValue(p, (Number.isFinite(value) ? value : p.min) + direction * multiple * incrementOf(p));
}

/**
 * What a key does to a command widget. Returns null (ignored) or {value} (a level), {toggle: true} (a switch) or {press: true} / {release: true} (a button).
 * XY: left / right move x, up / down move y, Home goes back to the initial point.
 * Selector: arrows to the neighbor, Home / End the first and the last, Space or Enter the next one and around.
 * Slider, knob and numeric input: arrows ±step, PageUp / PageDown ±10 steps, Home / End the limits. Switch: Space or Enter. Button: Space or Enter (press on key down, release on key up).
 */
export function keyCommand(type, params, value, key, {up = false} = {}) {
  const t = widgetType(type);
  if (!t || t.role !== 'source') return null;
  if (type === 'switch') return !up && (key === ' ' || key === 'Enter') ? {toggle: true} : null;
  if (type === 'button') return key === ' ' || key === 'Enter' ? (up ? {release: true} : {press: true}) : null;
  if (up) return null;
  if (type === 'xy') {
    const p = resolveWidgetParams(type, params), d = {ArrowRight: ['x', 1], ArrowLeft: ['x', -1], ArrowUp: ['y', 1], ArrowDown: ['y', -1]}[key];
    if (key === 'Home') return {value: initialValue(type, params)};
    if (!d) return null;
    const A = axisOf(p, d[0]);
    return {value: {...value, [d[0]]: snapValue(A, value[d[0]] + d[1] * incrementOf(A))}};
  }
  if (type === 'selector') {
    const d = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -Infinity, End: Infinity}[key];
    if (key === ' ' || key === 'Enter') return {value: selectorStep(params, value, +1, true)};
    return d === undefined ? null : {value: selectorStep(params, value, d)};
  }
  const p = resolveWidgetParams(type, params);
  switch (key) {
    case 'ArrowRight': case 'ArrowUp': return {value: stepValue(p, value, +1)};
    case 'ArrowLeft': case 'ArrowDown': return {value: stepValue(p, value, -1)};
    case 'PageUp': return {value: stepValue(p, value, +1, 10)};
    case 'PageDown': return {value: stepValue(p, value, -1, 10)};
    case 'Home': return {value: snapValue(p, p.min)};
    case 'End': return {value: snapValue(p, p.max)};   // the same quantization as dragging to the end: with step 0.3 in [0, 1] the largest value is 0.9
    default: return null;
  }
}

/**
 * A number typed in a numeric input. The decimal mark is "." or ","; there is NO thousands separator (a second mark is an error, never removed).
 * Returns {ok: true, value} (clamped and snapped) or {ok: false, reason: 'empty' | 'format' | 'range'}; `range` is reported, not clamped silently,
 * when the typed value lies outside [min, max].
 */
export function parseTypedNumber(textValue, params) {
  const p = resolveWidgetParams('numeric', params), s = String(textValue ?? '').trim();
  if (!s) return {ok: false, reason: 'empty'};
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(s)) return {ok: false, reason: 'format'};
  const x = Number(s.replace(',', '.'));
  if (!Number.isFinite(x)) return {ok: false, reason: 'format'};
  if (x < p.min || x > p.max) return {ok: false, reason: 'range'};
  if (p.integer && !Number.isInteger(x)) return {ok: false, reason: 'format'};
  return {ok: true, value: snapValue(p, x)};
}

/** Position of a widget after a drag of (dx, dy) from its start: snapped to the 10 px grid. */
export const dragPosition = (start, dx, dy, grid = 10) => ({x: Math.round((start.x + dx) / grid) * grid, y: Math.round((start.y + dy) / grid) * grid});
