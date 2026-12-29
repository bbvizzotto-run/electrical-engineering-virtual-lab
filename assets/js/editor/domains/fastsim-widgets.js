// FastSim adapter of the visualization widgets of the shared Canvas (assets/js/editor/widgets/): the editor types of FASTSIM_SINK_TYPES.
// A visualization widget is a SINK of signal: in the engine it is a block with one signal input and no output that records the signal under its
// component id (like `to_file`, see assets/js/fastsim/blocks.js), so it never changes the step of the solver nor the equations. Pure data; the
// domain (fastsim.js) turns the specs into editor types and fastsim-view.js draws them with the shared symbols.
import {WIDGET_TYPES, resolveWidgetParams, widgetSize, widgetPorts, widgetChannels, initialValue, checkWidgetParams, rangeProblem, scopeSettings, selectorProblem, isScope} from '../widgets/contract.js?v=1.1.183';

/** Widgets that FastSim offers: visualization (sinks of a signal) and commands (sources: the engine block `input` carries what they command). */
export const FASTSIM_SINK_TYPES = Object.freeze(['display', 'led', 'scope', 'gauge', 'bar', 'xyscope']);
/** Editor types of the command widgets: `switch` and `button` already name FastSim components, so the commands are `cmd_<widget>`. */
export const FASTSIM_SOURCE_TYPES = Object.freeze(['cmd_slider', 'cmd_numeric', 'cmd_switch', 'cmd_button', 'cmd_knob', 'cmd_selector', 'cmd_xy']);
/** Type of the shared contract of an editor type (`cmd_slider` -> `slider`; the visualization widgets keep their names). */
export const contractTypeOf = (type) => (type.startsWith('cmd_') ? type.slice(4) : type);
export const FASTSIM_WIDGET_TYPES = Object.freeze([...FASTSIM_SOURCE_TYPES, ...FASTSIM_SINK_TYPES]);
export const isFastSimWidget = (type) => FASTSIM_WIDGET_TYPES.includes(type);
export const isFastSimCommand = (type) => FASTSIM_SOURCE_TYPES.includes(type);
const PREFIX = Object.freeze({cmd_slider: 'SLD', cmd_numeric: 'NUM', cmd_switch: 'SWT', cmd_button: 'BTN', cmd_knob: 'KNB', cmd_selector: 'SEL', cmd_xy: 'XY', display: 'DSP', led: 'LED', scope: 'SCP', xyscope: 'XYS', gauge: 'GAU', bar: 'BAR'});
/** FastSim names the text of a widget `caption` (the contract calls it `label`): `label` would be read as the name of a component. */
const TO_FASTSIM = Object.freeze({label: 'caption'});
const toFastSim = (k) => TO_FASTSIM[k] ?? k;
const isNumeric = (s) => s?.type === 'number' || s?.type === 'integer';
/** A numeric field of a FastSim component is text: a number or an expression of the model, evaluated when it runs (domains/fastsim.js). */
const fieldOf = (s) => (isNumeric(s) ? {type: 'string', default: String(s.default), ...(s.type === 'integer' ? {integer: true, min: s.min, max: s.max} : {}), ...(s.when ? {when: s.when} : {})} : {...s});
/** Parameters of the contract that FastSim does not offer yet: a vertical slider is 40 x 160 and would need the dynamic geometry of the Canvas (box and pin). */
const UNSUPPORTED = new Set(['cmd_slider.orientation']);

/** Editor spec of a widget type: {prefix, cat, sym, W, H, params, ports: [{id, offset}]}; the domain adds its port kind and domain. */
export function fastSimWidgetSpec(type) {
  const t = WIDGET_TYPES[contractTypeOf(type)];
  if (!t || !isFastSimWidget(type)) throw new RangeError(`Widget sem adaptador no FastSim: ${type}`);
  const {w, h} = widgetSize(contractTypeOf(type));
  const params = Object.fromEntries(Object.entries(t.params).filter(([k]) => !UNSUPPORTED.has(`${type}.${k}`)).map(([k, s]) => [toFastSim(k), fieldOf(s)]));
  return {prefix: PREFIX[type], cat: 'widgets', sym: 'widget', W: w, H: h, params, ports: type === 'cmd_xy' || type === 'xyscope' ? widgetPorts(contractTypeOf(type)).map((q) => ({id: q.id, dir: q.direction, offset: q.offset})) : isFastSimCommand(type) ? [{id: 'y', dir: 'out', offset: {x: w, y: h / 2}}] : [{id: 'u', dir: 'in', offset: {x: 0, y: h / 2}}]};
}
/** Parameters of the shared contract from the parameters of a FastSim component (`caption` is the `label`). */
export function contractParams(params = {}) {
  const out = {};
  for (const [k, v] of Object.entries(params)) out[Object.entries(TO_FASTSIM).find(([, f]) => f === k)?.[0] ?? k] = v;
  return out;
}
/**
 * Contract parameters of a FastSim widget component, to draw and operate its face. A numeric field may hold an expression of the model (`4*N`): its value is the one
 * of `run` (runWidgetParams of the last run) and, before a run, the default of the contract.
 */
export const widgetParamsOf = (component, run = null) => {
  const type = contractTypeOf(component.type), p = resolveWidgetParams(type, contractParams(component.params)), spec = WIDGET_TYPES[type].params;
  let open = false;
  for (const k of Object.keys(p)) if (isNumeric(spec[k]) && typeof p[k] !== 'number') {
    const n = String(p[k]).trim() ? Number(p[k]) : NaN;
    if (Number.isFinite(n)) p[k] = n; else { p[k] = run?.[k] ?? spec[k].default; open ||= run?.[k] === undefined; }
  }
  if (open) for (const [lo, hi] of [['min', 'max'], ['xmin', 'xmax'], ['ymin', 'ymax']]) if (p[hi] <= p[lo]) p[hi] = p[lo] + 1;   // a default beside a given limit: still a scale that can be drawn
  if (UNSUPPORTED.has(`${component.type}.orientation`)) p.orientation = 'horizontal';   // a file written with another value still draws and connects in the box the editor has
  return p;
};
/**
 * Cross-field rule of a widget in the Inspector (descriptor `check`): null or {param, key, message}. The fields hold numbers, their text or an expression of the model:
 * with an expression in a numeric field, only what does not depend on it is judged.
 */
export function checkFastSimWidget(type, params = {}) {
  const id = contractTypeOf(type), given = contractParams(params), p = {};
  let open = false;
  for (const [k, s] of Object.entries(WIDGET_TYPES[id].params)) {
    let v = given[k];
    if (v === undefined || UNSUPPORTED.has(`${type}.${k}`)) continue;
    if (s.type === 'number' || s.type === 'integer') { if (typeof v === 'string') { const n = Number(v); if (!v.trim() || !Number.isFinite(n)) { open = true; p[k] = NaN; continue; } v = n; } }
    else if (s.type === 'boolean') v = v === true || v === 1 || v === '1' || v === 'true';
    p[k] = v;
  }
  const r = open ? rangeProblem(id, p) : null, e = !open ? checkWidgetParams(id, p) : r ? {param: r.param, key: `widget.err.${r.rule}`, message: r.message} : id === 'selector' ? checkWidgetParams(id, {options: p.options}) : null;
  return e && {...e, param: toFastSim(e.param)};
}
/**
 * What makes the configuration of a widget not run, or null: {param, rule, item?, count?}, `rule` = number | options | option | range | step | initial | integerLimits.
 * An option left out, a position moved or limits that do not agree would silently command another value. A numeric parameter that is still an expression (its text,
 * or NaN) is judged later, with its value. `resolved`: the values are the ones of the run (the init of the block, blocks.js), so each must be a finite real number.
 * Of a visualization widget, its scale: the limits in use (a scope with automatic scale has none) must be finite and in order, or nothing could be drawn.
 */
export function widgetConfigProblem(type, params = {}, {resolved = false} = {}) {
  if (!isFastSimWidget(type)) return null;
  const id = contractTypeOf(type), spec = WIDGET_TYPES[id].params, p = resolveWidgetParams(id, contractParams(params));
  const truth = (v) => [true, 1, '1', 'true'].includes(v), used = (k) => !spec[k].when || Object.entries(spec[k].when).every(([q, ok]) => ok.includes(spec[q].type === 'boolean' ? truth(p[q]) : p[q]));
  if (resolved) for (const k of Object.keys(p)) if (isNumeric(spec[k]) && used(k) && !(typeof p[k] === 'number' && Number.isFinite(p[k]))) return {param: k, rule: 'number'};
  for (const k of Object.keys(p)) {
    if (isNumeric(spec[k]) && typeof p[k] !== 'number') p[k] = String(p[k]).trim() ? Number(p[k]) : NaN;
    else if (spec[k].type === 'boolean') p[k] = truth(p[k]);
    else if (spec[k].type === 'string' && typeof p[k] !== 'string') p[k] = spec[k].default;
  }
  if (id !== 'selector') { const e = rangeProblem(id, p); return e && {param: e.param, rule: e.rule}; }
  const e = selectorProblem(p);
  return !e || (e.param === 'initial' && Number.isNaN(p.initial)) ? null : {...e, rule: e.param === 'options' ? 'options' : 'option'};
}
/** Value of a command before its first command (and after a restart): the one the face shows, from the contract (`initialValue`: snapped to min, max and step). */
export const initialCommandValue = (type, params = {}) => initialValue(contractTypeOf(type), contractParams(params));
/** Values a run uses for the numeric parameters of its widgets, {id: {min, max, initial, ...}}, from components with resolved parameters. */
export const runWidgetParams = (components) => Object.fromEntries(components.filter((c) => isFastSimWidget(c.type)).map((c) => {
  const spec = WIDGET_TYPES[contractTypeOf(c.type)].params;
  return [c.id, Object.fromEntries(Object.entries(contractParams(c.params)).filter(([k, v]) => isNumeric(spec[k]) && Number.isFinite(v)))];
}));
/** Oscilloscopes of a run (fastsim/instruments.js) from the components with resolved parameters: each scope reads its own recorded signals, at every step; the XY one, as pairs (`xy`). */
export const scopeInstruments = (components) => components.filter((c) => isScope(c.type)).map((c) => ({id: c.id, signals: widgetSignalNames(c), ...(c.type === 'xyscope' ? {xy: true} : {}), settings: scopeSettings(resolveWidgetParams(c.type, c.params))}));
/** Names a run records the signals of a visualization widget under, one per input: its component id, or `<id>.x` and `<id>.y` for the XY scope. */
export const widgetSignalNames = (component) => widgetChannels(component.type, component.id);
/** The channels of a command widget in the engine: its component id (block `input`), or `<id>.x` and `<id>.y` for the XY control. */
export const commandChannels = (component) => widgetChannels(contractTypeOf(component.type), component.id);
/**
 * The commands recorded in a scenario ([[t, id, value], ...]) as the engine replays them, [{t, id, kind, value}]: a button gives events, the others levels.
 * `missing`: the names that are no command widget of `components` now (their commands are left out).
 */
export function scenarioCommands(rows, components) {
  const kinds = new Map((components ?? []).filter((c) => isFastSimCommand(c.type) && c.disabled !== true).flatMap((c) => commandChannels(c).map((ch) => [ch, contractTypeOf(c.type) === 'button' ? 'event' : 'level'])));
  const list = rows ?? [];
  return {commands: list.filter(([, id]) => kinds.has(id)).map(([t, id, value]) => ({t, id, kind: kinds.get(id), value})), missing: [...new Set(list.map(([, id]) => id).filter((id) => !kinds.has(id)))]};
}
