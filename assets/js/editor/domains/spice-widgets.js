// EEVL Spice adapter of the widgets of the shared Canvas (assets/js/editor/widgets/), docs/WIDGETS-CANVAS-PLANO.md 3.4 (W6).
// A visualization widget is a voltmeter referred to ground: ONE electrical pin and the card `R<id> node 0 1t`, so the solver needs nothing special and the
// circuit is not loaded. `* @kind <id> <type> key=value` keeps what the card cannot say; without that line the card is an ordinary resistor.
// A measured current is shown by connecting the widget to the signal output of an ammeter (1 V per A). Pure data: no DOM, no solver.
import {WIDGET_TYPES, resolveWidgetParams, widgetSize, checkWidgetParams} from '../widgets/contract.js?v=1.1.183';

/** Editor type -> widget of the shared contract. The prefix `w_` leaves the names of the drawing-only symbols alone (`led`). */
const SINKS = Object.freeze({w_display: 'display', w_led: 'led', w_gauge: 'gauge', w_bar: 'bar'});
const PREFIX = Object.freeze({w_display: 'RDSP', w_led: 'RLED', w_gauge: 'RGAU', w_bar: 'RBAR'});
export const SPICE_WIDGET_TYPES = Object.freeze(Object.keys(SINKS));
/** Types a reading of the results takes as voltmeters (circuits/meter-signals.js metersOf). */
export const SPICE_WIDGET_KINDS = Object.freeze(Object.fromEntries(Object.keys(SINKS).map((t) => [t, 'volt'])));
export const isSpiceWidget = (type) => Object.prototype.hasOwnProperty.call(SINKS, type);
/** Length of the lead between the pin and the drawing of the instrument, px. */
export const WIDGET_LEAD = Object.freeze({w_display: 0, w_led: 9, w_gauge: 13, w_bar: 6});
export const spiceWidgetOf = (type) => SINKS[type];
/** The text of a widget is its `caption`, as in the FastSim (the contract calls it `label`). */
const toSpice = (k) => (k === 'label' ? 'caption' : k), toContract = (k) => (k === 'caption' ? 'label' : k);
const contractParams = (p = {}) => Object.fromEntries(Object.entries(p).map(([k, v]) => [toContract(k), v]));
/** Parameter of the contract as a field of the analog domain (domains/analog.js, parameterSchema). */
function fieldOf(s) {
  if (s.type === 'enum') return {type: 'enum', values: [...s.options], default: s.default, since: true};
  if (s.type === 'string') return {type: 'string', default: s.default, optional: true, since: true, validate: (v) => typeof v === 'string' && v.length <= (s.max ?? Infinity)};
  return {type: 'number', unit: '', default: s.default, since: true, min: s.min ?? -1e15, max: s.max ?? 1e15, ...(s.type === 'integer' ? {integer: true} : {})};
}
const specsOf = (type) => Object.entries(WIDGET_TYPES[SINKS[type]].params).map(([k, s]) => [toSpice(k), s]);
/** Contract parameters of a component, with the defaults, to draw its face. */
export const spiceWidgetParams = (component) => resolveWidgetParams(SINKS[component.type], contractParams(component.params));

/** Descriptor of each widget for the analog domain; `port` and `sim` are its own builders. */
export const spiceWidgetDescriptorSpecs = ({port, solver}) => SPICE_WIDGET_TYPES.map((type) => {
  const {w, h} = widgetSize(SINKS[type]), params = specsOf(type);
  return {id: type, nameKey: `editor.analog.${type}`, name: `Widget: ${SINKS[type]}`, category: 'widgets', netlist: {kind: 'card', prefix: PREFIX[type], letter: 'R', meter: 'volt', tag: true, groundMinus: true, widget: true},
    ports: [port('u', '', 'l', 0, h / 2)], center: {x: Math.floor(w / 20) * 10, y: h / 2}, symbol: {renderer: 'widget', width: w, height: h}, layoutParams: params.map(([k]) => k),
    parameterSchema: Object.fromEntries(params.map(([k, s]) => [k, fieldOf(s)])), fixedLabel: true, solver,
    check: (p) => { const e = checkWidgetParams(SINKS[type], contractParams(p)); return e && {...e, param: toSpice(e.param)}; }};
});

/** Options of a widget in its `* @kind <id> <type>` line: the parameters that are not the default, with the text percent-encoded. */
export function widgetKindText(type, params = {}) {
  return specsOf(type).filter(([k, s]) => params[k] !== undefined && params[k] !== s.default).map(([k]) => ` ${k}=${encodeURIComponent(String(params[k]))}`).join('');
}
/** Options of a `* @kind` line ({key: text}) -> {params} or {error}: every key must exist and the values must agree with the rules of the widget. */
export function widgetKindParams(type, kv = {}) {
  const specs = new Map(specsOf(type)), params = {};
  for (const [k, raw] of Object.entries(kv)) {
    const s = specs.get(k);
    if (!s) return {error: `unknown option ${k}`};
    let text; try { text = decodeURIComponent(raw ?? ''); } catch { return {error: `${k}: bad text`}; }
    params[k] = s.type === 'number' || s.type === 'integer' ? (text.trim() ? Number(text) : NaN) : text;
  }
  const e = checkWidgetParams(SINKS[type], contractParams(params));
  return e ? {error: e.message.replace(/\.$/, '')} : {params};
}
