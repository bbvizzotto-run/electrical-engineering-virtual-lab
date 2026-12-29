// Widgets of the shared Canvas (docs/WIDGETS-CANVAS-PLANO.md, W0). Pure data and rules, without DOM, simulation engine or domain:
// a workspace adapter (FastSim, later EEVL Spice) turns a widget into its own ports and signals. Nothing here is evaluated by an engine.
//
// A widget is a COMMAND (`source`: it supplies a signal) or a VISUALIZATION (`sink`: it reads one). Command channels:
//   - `level`: the widget holds a value (slider, numeric input, switch); only the latest value matters;
//   - `event`: the widget emits transitions (momentary button: press and release); none may be lost (see command-queue.js).
// Geometry is on the 10 px editor grid: every pin is a multiple of 10 (heights are multiples of 20, so the middle pin is too).

import {acquisitionProblem} from './acquisition.js?v=1.1.183';

export const WIDGET_GRID = 10;
/** Signal types a widget can supply or read (typed signals of the FastSim; the SPICE adapter maps them to voltages). */
export const SIGNAL_TYPES = Object.freeze(['real', 'int', 'bool']);

const num = (def, extra = {}) => ({type: 'number', default: def, ...extra});
const str = (def = '', extra = {}) => ({type: 'string', default: def, ...extra});
const bool = (def) => ({type: 'boolean', default: def});
const int = (def, min, max) => ({type: 'integer', default: def, min, max});
const enumOf = (options, def) => ({type: 'enum', options, default: def});
const LABEL = str('', {max: 40}), UNIT = str('', {max: 12});
/** Range parameters shared by the widgets that pick a number. */
const RANGE = {min: num(0), max: num(1), step: num(0.1, {min: 0}), initial: num(0)};

/** Fields that only matter with a fixed vertical scale, or with a trigger (`when`: the values of another parameter that show this one). */
const FIXED_SCALE = {when: {autoscale: [false]}}, TRIGGERED = {when: {trigMode: ['auto', 'normal', 'single']}};
/** Parameters of the visualizations that place a number on a scale (gauge, bar). */
const SCALE = {min: num(0), max: num(1), decimals: int(2, 0, 9)};

/**
 * Widget catalog. `role`: source | sink; `channel` (sources): level | event; `signal` (type of the signal the widget supplies or reads; a
 * function of the parameters when it depends on them); `w`/`h` in px; `first`: part of the first set of the ROADMAP (docs/WIDGETS-CANVAS-PLANO.md).
 */
export const WIDGET_TYPES = Object.freeze({
  slider: {role: 'source', channel: 'level', signal: 'real', w: 160, h: 40, first: true,
    params: {label: LABEL, unit: UNIT, ...RANGE, orientation: enumOf(['horizontal', 'vertical'], 'horizontal')}},
  numeric: {role: 'source', channel: 'level', signal: (p) => (p.integer ? 'int' : 'real'), w: 100, h: 40, first: true,
    params: {label: LABEL, unit: UNIT, ...RANGE, integer: bool(false)}},
  switch: {role: 'source', channel: 'level', signal: 'bool', w: 60, h: 40, first: true,
    params: {label: LABEL, initial: bool(false)}},
  button: {role: 'source', channel: 'event', signal: 'bool', w: 60, h: 40, first: true,
    params: {label: LABEL}},
  display: {role: 'sink', signal: 'real', w: 80, h: 40, first: true,
    params: {label: LABEL, unit: UNIT, decimals: int(3, 0, 9)}},
  led: {role: 'sink', signal: 'bool', w: 40, h: 40, first: true,
    params: {label: LABEL, threshold: num(0.5), color: enumOf(['green', 'red', 'blue'], 'green')}},
  scope: {role: 'sink', signal: 'real', w: 160, h: 100, first: true,
    params: {label: LABEL, unit: UNIT, window: num(1, {min: 1e-9}), autoscale: bool(true), ymin: num(-1, FIXED_SCALE), ymax: num(1, FIXED_SCALE),
      trigMode: enumOf(['free', 'auto', 'normal', 'single'], 'free'), trigEdge: {...enumOf(['rising', 'falling'], 'rising'), ...TRIGGERED}, trigLevel: num(0, TRIGGERED), trigChannel: {...int(1, 1, 16), ...TRIGGERED},
      trigPos: num(50, {min: 0, ...TRIGGERED}), holdoff: num(0, {min: 0, ...TRIGGERED}), depth: num(0, {min: 0}), savePeriod: num(0, {min: 0}), maxSamples: int(1000000, 100, 10000000)}},
  xyscope: {role: 'sink', signal: 'real', w: 140, h: 160,   // two signals, x and y, always read at the same instant
    params: {label: LABEL, xlabel: str('x', {max: 12}), ylabel: str('y', {max: 12}), window: num(1, {min: 1e-9}), autoscale: bool(true), xmin: num(-1, FIXED_SCALE), xmax: num(1, FIXED_SCALE), ymin: num(-1, FIXED_SCALE), ymax: num(1, FIXED_SCALE),
      equal: bool(false), depth: num(0, {min: 0}), savePeriod: num(0, {min: 0}), maxSamples: int(1000000, 100, 10000000)}},
  knob: {role: 'source', channel: 'level', signal: 'real', w: 80, h: 80, params: {label: LABEL, unit: UNIT, ...RANGE}},
  selector: {role: 'source', channel: 'level', signal: 'real', w: 120, h: 40, params: {label: LABEL, options: str('A=1, B=2, C=3', {max: 400}), initial: int(1, 1, 99)}},
  xy: {role: 'source', channel: 'level', signal: 'real', w: 120, h: 120,   // two signals, the outputs x and y, commanded together
    params: {label: LABEL, xmin: num(-1), xmax: num(1), x0: num(0), ymin: num(-1), ymax: num(1), y0: num(0), step: num(0.1, {min: 0})}},
  gauge: {role: 'sink', signal: 'real', w: 100, h: 80, params: {label: LABEL, unit: UNIT, ...SCALE}},
  bar: {role: 'sink', signal: 'real', w: 160, h: 40, params: {label: LABEL, unit: UNIT, ...SCALE}},
});
export const WIDGET_IDS = Object.freeze(Object.keys(WIDGET_TYPES));
/** The widgets fed by an acquisition of raw samples (acquisition.js), with a screen that can be held. */
export const isScope = (id) => id === 'scope' || id === 'xyscope';
export const widgetType = (id) => (Object.prototype.hasOwnProperty.call(WIDGET_TYPES, id) ? WIDGET_TYPES[id] : null);
const must = (id) => { const t = widgetType(id); if (!t) throw new RangeError(`Tipo de widget desconhecido: ${id}`); return t; };

/** The parameters of a widget with the defaults filled in; unknown names are dropped. Values are NOT judged here (see checkWidgetParams). */
export function resolveWidgetParams(id, params = {}) {
  const t = must(id), out = {};
  for (const [k, s] of Object.entries(t.params)) out[k] = Object.prototype.hasOwnProperty.call(params ?? {}, k) && params[k] !== undefined ? params[k] : s.default;
  return out;
}
/** Signal type the widget supplies (source) or reads (sink): `real`, `int` or `bool`. */
export function widgetSignalType(id, params = {}) {
  const s = must(id).signal;
  return typeof s === 'function' ? s(resolveWidgetParams(id, params)) : s;
}
/** Does a signal of type `from` fit a port that takes `to`? Same type; a bool may feed an int or a real (0 / 1); an int may feed a real. A real never feeds a bool or an int. */
export function signalCompatible(from, to) {
  if (!SIGNAL_TYPES.includes(from) || !SIGNAL_TYPES.includes(to)) return false;
  return from === to || (from === 'bool' && to !== 'bool') || (from === 'int' && to === 'real');
}
/**
 * Connection rule of a widget with the other end of a wire: `other` is the signal type of the other port and its direction (`out` supplies, `in` reads).
 * A source connects to a reading port, a sink to a supplying port; the signal types must fit. Returns {ok, reason?}.
 */
export function checkWidgetConnection(id, params, other) {
  const t = must(id), mine = widgetSignalType(id, params);
  if (!other || !SIGNAL_TYPES.includes(other.signal) || !['in', 'out'].includes(other.direction)) return {ok: false, reason: 'invalid-port'};
  if (t.role === 'source') {
    if (other.direction !== 'in') return {ok: false, reason: 'direction'};
    return signalCompatible(mine, other.signal) ? {ok: true} : {ok: false, reason: 'signal-type'};
  }
  if (other.direction !== 'out') return {ok: false, reason: 'direction'};
  // a sink reads every type: bool and int as 0 / 1 / the integer, so the other port only has to be a signal
  return {ok: true};
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const err = (param, key, message) => ({param, key, message});
/** Ranges of a widget: the names of its limits and of the initial value inside them (the XY control has one per axis). */
const rangesOf = (id) => (id === 'xy' ? ['x', 'y'].map((a) => [`${a}min`, `${a}max`, `${a}0`]) : 'max' in must(id).params ? [['min', 'max', 'initial']] : []);
/**
 * What is wrong between the limits, the step and the initial value, or null: {param, rule: 'range' | 'step' | 'initial' | 'integerLimits', message}. NaN is a value
 * not known yet (an expression before the run): a rule that needs it is not judged.
 */
export function rangeProblem(id, params = {}) {
  const has = must(id).params, p = resolveWidgetParams(id, params), bad = (param, rule, message) => ({param, rule, message});
  for (const [lo, hi, first] of rangesOf(id)) {
    if (p[lo] >= p[hi] || [p[lo], p[hi]].some((v) => Math.abs(v) === Infinity)) return bad(hi, 'range', `${hi} must be greater than ${lo}, both finite.`);
    if ('step' in has && (p.step < 0 || p.step > p[hi] - p[lo])) return bad('step', 'step', `step must be between 0 and the range (${lo} to ${hi}).`);
    if (first in has && (p[first] < p[lo] || p[first] > p[hi])) return bad(first, 'initial', `${first} must be inside [${lo}, ${hi}].`);
    if (p.integer === true && [p[lo], p[hi], p[first], p.step].some((v) => !Number.isNaN(v) && !Number.isInteger(v))) return bad('integer', 'integerLimits', 'With integer values the limits, the step and the initial value must be integers.');
  }
  return null;
}
/**
 * Cross-field rule of the parameters (run before applying, like the `check` of the editor descriptors): null, or {param, key, message}.
 * Limits must be finite and ordered, the step non-negative and not larger than the range (0 = continuous), the initial value inside the range.
 */
export function checkWidgetParams(id, params = {}) {
  const t = must(id), p = resolveWidgetParams(id, params);
  for (const [k, s] of Object.entries(t.params)) {
    const v = p[k];
    if (s.type === 'number' && !finite(v)) return err(k, 'widget.err.notNumber', `${k} must be a finite number.`);
    if (s.type === 'number' && s.min !== undefined && v < s.min) return err(k, 'widget.err.belowMin', `${k} must be ≥ ${s.min}.`);
    if (s.type === 'integer' && !(Number.isInteger(v) && v >= s.min && v <= s.max)) return err(k, 'widget.err.notInteger', `${k} must be an integer in ${s.min}..${s.max}.`);
    if (s.type === 'enum' && !s.options.includes(v)) return err(k, 'widget.err.notOption', `${k} must be one of ${s.options.join(', ')}.`);
    if (s.type === 'string' && (typeof v !== 'string' || (s.max !== undefined && v.length > s.max))) return err(k, 'widget.err.badText', `${k} must be text of up to ${s.max ?? 'any'} characters.`);
    if (s.type === 'boolean' && typeof v !== 'boolean') return err(k, 'widget.err.notBoolean', `${k} must be true or false.`);
  }
  const r = rangeProblem(id, p);
  if (r) return err(r.param, `widget.err.${r.rule}`, r.message);
  if (id === 'selector') {
    const e = selectorProblem(p);
    if (e?.param === 'options') return err('options', 'widget.err.options', 'Each option is name=number, with values that do not repeat.');
    if (e) return err('initial', 'widget.err.option', 'The initial option must be the position of one of the options.');
  }
  if (isScope(id)) {
    for (const [lo, hi] of id === 'scope' ? [['ymin', 'ymax']] : [['xmin', 'xmax'], ['ymin', 'ymax']]) if (!p.autoscale && !(p[lo] < p[hi])) return err(hi, 'widget.err.range', `${hi} must be greater than ${lo}.`);
    if (id === 'scope' && p.trigMode !== 'free' && p.trigPos > 100) return err('trigPos', 'widget.err.percent', 'The position of the trigger goes from 0 to 100 %.');
    const e = acquisitionProblem({...scopeSettings(p), channels: 16});
    if (e) return e.param === 'depth' ? err('depth', 'widget.err.depth', 'The stored time must be 0 (one window) or at least the window.') : err(e.param, 'widget.err.save', 'The saving period must be shorter than the window.');
  }
  return null;
}

/**
 * Reads the options of a selector from its text: items separated by commas, each `name=number`, a bare number (its own name) or a bare name (its value is its
 * position, from 1). Returns {options: [{label, value}], bad: the texts of the items that are not valid or repeat a value} (the value tells the options apart).
 */
export function readSelectorOptions(params = {}) {
  const options = [], bad = [];
  String(params.options ?? '').split(',').forEach((item, i) => {
    const s = item.trim(), k = s.lastIndexOf('='), label = (k >= 0 ? s.slice(0, k) : s).trim(), tail = k >= 0 ? s.slice(k + 1).trim() : s;
    if (!s) return;
    const value = tail !== '' && Number.isFinite(Number(tail)) ? Number(tail) : k >= 0 ? NaN : i + 1;
    if (Number.isFinite(value) && !options.some((o) => o.value === value)) options.push({label: label || tail, value}); else bad.push(s);
  });
  return {options, bad};
}
/** What is wrong with a selector, or null: {param: 'options', item} (an item, '' when there is none) or {param: 'initial', count}. A run is refused with it, never adjusted. */
export function selectorProblem(params = {}) {
  const {options, bad} = readSelectorOptions(params), initial = params.initial ?? 1;
  if (bad.length || !options.length) return {param: 'options', item: bad[0] ?? ''};
  return Number.isInteger(initial) && initial >= 1 && initial <= options.length ? null : {param: 'initial', count: options.length};
}
/** Options to DRAW a selector and operate it: a dash when its text has none, so the face always has something to show. */
export const selectorOptions = (params) => { const {options} = readSelectorOptions(params); return options.length ? options : [{label: '—', value: 0}]; };
/** Position (from 0) of the option with a value; the first one when no option has it. */
export const selectorIndex = (options, value) => Math.max(0, options.findIndex((o) => o.value === value));

/** Size of the symbol in px: the catalog size; a vertical slider swaps width and height (its middle pin stays on the grid). */
export function widgetSize(id, params = {}) {
  const t = must(id), p = resolveWidgetParams(id, params);
  return id === 'slider' && p.orientation === 'vertical' ? {w: t.h, h: t.w} : {w: t.w, h: t.h};
}
/** Ports of a widget (ids stable): a source has `out` on the right, a sink `in` on the left, both in the middle of the side, on the grid. The XY control has two outputs, `x` and `y`; the XY scope, two inputs with these names. */
export function widgetPorts(id, params = {}) {
  const t = must(id), signal = widgetSignalType(id, params), {w, h} = widgetSize(id, params);
  if (id === 'xy') return [['x', 40], ['y', 80]].map(([q, y]) => ({id: q, kind: 'signal-out', direction: 'out', signal, side: 'r', offset: {x: w, y}}));
  if (id === 'xyscope') return [['x', 40], ['y', 120]].map(([q, y]) => ({id: q, kind: 'signal-in', direction: 'in', signal, side: 'l', offset: {x: 0, y}}));
  return t.role === 'source'
    ? [{id: 'out', kind: 'signal-out', direction: 'out', signal, side: 'r', offset: {x: w, y: h / 2}}]
    : [{id: 'in', kind: 'signal-in', direction: 'in', signal, side: 'l', offset: {x: 0, y: h / 2}}];
}

/** Limits and step of one axis (`x` or `y`) of the XY control, as snapValue takes them. */
export const axisOf = (p, a) => ({min: p[`${a}min`], max: p[`${a}max`], step: p.step});
/**
 * Command channels of a widget: its id, or `<id>.x` and `<id>.y` for the XY control, whose value is {x, y} (and the names of the signals of the XY scope). The host sends the channels of one gesture together,
 * so that both reach the same step.
 */
export const widgetChannels = (type, id) => (type === 'xy' || type === 'xyscope' ? [`${id}.x`, `${id}.y`] : [id]);
/** [{id: channel, value}] of the axes of an XY value that changed. */
export const changedChannels = (id, before, after) => ['x', 'y'].filter((a) => before?.[a] !== after[a]).map((a) => ({id: `${id}.${a}`, value: after[a]}));
/** The widget and the axis of a channel: {id, axis: 'x' | 'y' | null}. */
export const channelOf = (channel) => { const m = /^(.+)\.([xy])$/.exec(channel); return m ? {id: m[1], axis: m[2]} : {id: channel, axis: null}; };
/** Is `v` a value this widget can show or hold? */
export const hasValue = (type, v) => (type === 'xy' ? Number.isFinite(v?.x) && Number.isFinite(v?.y) : Number.isFinite(v));
export const sameValue = (type, a, b) => (type === 'xy' ? a?.x === b?.x && a?.y === b?.y : a === b);

/** Value a level widget supplies before the first command: the initial value (`switch`: 1 or 0), quantized and clamped into the range. */
export function initialValue(id, params = {}) {
  const t = must(id), p = resolveWidgetParams(id, params);
  if (t.role === 'sink') return NaN;   // a visualization has no value before a run
  if (t.channel === 'event') return 0;
  if (id === 'xy') return {x: snapValue(axisOf(p, 'x'), p.x0), y: snapValue(axisOf(p, 'y'), p.y0)};
  if (id === 'switch') return p.initial ? 1 : 0;
  if (id === 'selector') { const list = selectorOptions(p); return list[Math.min(list.length, Math.max(1, Math.round(Number(p.initial)) || 1)) - 1].value; }
  return snapValue(p, p.initial);
}
/**
 * Settings of the acquisition (acquisition.js) from the parameters of a scope: a stored time of 0 is one window, the position of the trigger is in % of the window.
 * In free run the parameters of the trigger are hidden and unused: they stay in the model as they were chosen, but are left out here, so they cannot stop a run.
 */
export const scopeSettings = (p) => ({window: p.window, depth: p.depth > 0 ? p.depth : p.window, savePeriod: p.savePeriod, maxSamples: p.maxSamples, mode: p.trigMode ?? 'free',   // the XY scope has no trigger
  ...((p.trigMode ?? 'free') === 'free' ? {} : {edge: p.trigEdge, level: p.trigLevel, position: p.trigPos / 100, holdoff: p.holdoff, source: p.trigChannel - 1})});
/** Clamp `v` into [min, max] and round it to the step (counted from min); 0 step = continuous. Non-finite -> the lower limit. */
export function snapValue(p, v) {
  const min = p.min, max = p.max;
  let x = Number(v);
  if (!Number.isFinite(x)) return min;
  x = Math.min(max, Math.max(min, x));
  if (p.step > 0) { x = min + Math.round((x - min) / p.step) * p.step; x = Math.min(max, Math.max(min, x)); x = Number(x.toPrecision(12)); }
  return p.integer ? Math.round(x) : x;
}
