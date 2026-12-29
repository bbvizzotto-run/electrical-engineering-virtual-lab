// EEVL Spice adapter of the widgets of the shared Canvas (assets/js/editor/widgets/), docs/WIDGETS-CANVAS-PLANO.md 3.4 (W6).
// A visualization widget is a voltmeter referred to ground: ONE electrical pin and the card `R<id> node 0 1t`, so the solver needs nothing special and the
// circuit is not loaded. `* @kind <id> <type> key=value` keeps what the card cannot say; without that line the card is an ordinary resistor.
// A measured current is shown by connecting the widget to the signal output of an ammeter (1 V per A).
// A command widget is an explicit DC source referred to ground: the card `V<id> node 0 DC <value>` holds what it commands (its parameter `value`), and `@kind` the rest
// (limits, step, title). Analyses run in batch: a command changes the card, and whoever hosts the diagram runs the analysis again. There is no push button and no XY
// control: a press has no instant in a batch run, and one card holds one voltage. Pure data: no DOM, no solver.
import {WIDGET_TYPES, resolveWidgetParams, widgetSize, checkWidgetParams, readSelectorOptions} from '../widgets/contract.js?v=1.1.183';

/** Editor type -> widget of the shared contract. The prefix `w_` leaves the names of the drawing-only symbols alone (`led`). */
const SINKS = Object.freeze({w_display: 'display', w_led: 'led', w_gauge: 'gauge', w_bar: 'bar'});
const COMMANDS = Object.freeze({w_slider: 'slider', w_knob: 'knob', w_numeric: 'numeric', w_switch: 'switch', w_selector: 'selector'});
const WIDGETS = Object.freeze({...COMMANDS, ...SINKS});
const PREFIX = Object.freeze({w_slider: 'VSLD', w_knob: 'VKNB', w_numeric: 'VNUM', w_switch: 'VSWT', w_selector: 'VSEL', w_display: 'RDSP', w_led: 'RLED', w_gauge: 'RGAU', w_bar: 'RBAR'});
export const SPICE_WIDGET_TYPES = Object.freeze(Object.keys(WIDGETS));
export const SPICE_SINK_TYPES = Object.freeze(Object.keys(SINKS));
export const SPICE_COMMAND_TYPES = Object.freeze(Object.keys(COMMANDS));
/** Commands whose voltage may be the source of a DC sweep: the ones that hold a number of a range. */
export const SPICE_SWEEP_TYPES = Object.freeze(['w_slider', 'w_knob', 'w_numeric']);
/** Types a reading of the results takes as voltmeters (circuits/meter-signals.js metersOf). */
export const SPICE_WIDGET_KINDS = Object.freeze(Object.fromEntries(Object.keys(SINKS).map((t) => [t, 'volt'])));
export const isSpiceWidget = (type) => Object.prototype.hasOwnProperty.call(WIDGETS, type);
export const isSpiceCommand = (type) => Object.prototype.hasOwnProperty.call(COMMANDS, type);
/** Length of the lead between the pin and the drawing of the instrument, px. */
export const WIDGET_LEAD = Object.freeze({w_slider: 5, w_knob: 16, w_numeric: 0, w_switch: 12, w_selector: 0, w_display: 0, w_led: 9, w_gauge: 13, w_bar: 6});
export const spiceWidgetOf = (type) => WIDGETS[type];
/** The text of a widget is its `caption`, as in the FastSim (the contract calls it `label`); what a command supplies is its `value` (`initial` in the contract). */
const toSpice = (k) => ({label: 'caption', initial: 'value'}[k] ?? k), toContract = (k) => ({caption: 'label', value: 'initial'}[k] ?? k);
/** Voltage of a switch that is on, V: only the Spice needs it (in the contract a switch supplies a bool). */
const EXTRA = Object.freeze({w_switch: {high: {type: 'number', default: 1}}});
/** The box of the editor is fixed: a vertical slider would change it. */
const UNSUPPORTED = new Set(['orientation']);
const contractParams = (p = {}) => Object.fromEntries(Object.entries(p).map(([k, v]) => [toContract(k), v]));
/** Parameter of the contract as a field of the analog domain (domains/analog.js, parameterSchema). */
function fieldOf(s) {
  if (s.type === 'enum') return {type: 'enum', values: [...s.options], default: s.default, since: true};
  if (s.type === 'boolean') return {type: 'boolean', default: s.default, since: true};
  if (s.type === 'string') return {type: 'string', default: s.default, optional: true, since: true, validate: (v) => typeof v === 'string' && v.length <= (s.max ?? Infinity)};
  return {type: 'number', unit: '', default: s.default, since: true, min: s.min ?? -1e15, max: s.max ?? 1e15, ...(s.type === 'integer' ? {integer: true} : {})};
}
const specsOf = (type) => [...Object.entries(WIDGET_TYPES[WIDGETS[type]].params).filter(([k]) => !UNSUPPORTED.has(k)).map(([k, s]) => [toSpice(k), s]), ...Object.entries(EXTRA[type] ?? {})];
/** Contract parameters of a component, with the defaults, to draw its face. */
export const spiceWidgetParams = (component) => resolveWidgetParams(WIDGETS[component.type], contractParams(component.params));
/** A card holds a number to a relative 1e-14 (SPICE_FORMAT_RELTOL of domains/analog.js): two voltages closer than twice that may read as one. The bounds leave room for the rounding of the comparison. */
const CARD_TOL = 1.01e-14;
const within = (a, b, tol) => a === b || Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));
/** Rules of a widget between its parameters: null or {param, key, message}. */
function checkSpiceWidget(type, params) {
  if (type === 'w_switch' && !(Number.isFinite(params.high ?? 1) && (params.high ?? 1) !== 0)) return {param: 'high', key: 'widget.err.high', message: 'high must be a finite voltage different from 0.'};
  const e = checkWidgetParams(WIDGETS[type], contractParams(params));
  if (!e && type === 'w_selector') {
    // The card is what says which option is chosen, so it must tell them apart.
    const list = readSelectorOptions(contractParams(params)).options.map((o) => o.value).sort((a, b) => a - b), i = list.findIndex((v, k) => k > 0 && within(v, list[k - 1], 2.1 * CARD_TOL));
    if (i > 0) return {param: 'options', key: 'widget.err.sameVolts', message: `the options of ${list[i - 1]} V and ${list[i]} V are too close: the card cannot tell them apart.`};
  }
  return e && {...e, param: toSpice(e.param)};
}
/** Value of a command as its face works with it (state.value of the symbol): the number, the value of the option, 1 or 0 for a switch. It is the exact one, also when it is off the step. */
export function spiceCommandValue(component) {
  const p = spiceWidgetParams(component);
  if (component.type === 'w_switch') return p.initial ? 1 : 0;
  return component.type === 'w_selector' ? readSelectorOptions(p).options[p.initial - 1]?.value ?? NaN : p.initial;
}
/** The parameter `value` that a value of the face gives (the position of the option in a selector). */
export function spiceCommandParam(component, value) {
  if (component.type === 'w_switch') return value >= 0.5;
  return component.type === 'w_selector' ? readSelectorOptions(spiceWidgetParams(component)).options.findIndex((o) => o.value === value) + 1 : value;
}
/** Voltage of a command widget, V: the DC of its card. */
export const spiceCommandVolts = (type, params) => { const v = spiceCommandValue({type, params}); return type === 'w_switch' ? v * (params.high ?? 1) : v; };
/**
 * Parameters of a command widget with the voltage of its card: {params} or {error} when the widget cannot be at that voltage. The card is the truth: a switch or a selector
 * takes only a voltage it can write back (the precision of the number in the card), and never the nearest one. The rules of the selector keep its options apart, so one at most fits.
 */
export function commandCardParams(type, params, volts) {
  const near = (a) => within(a, volts, CARD_TOL), high = params.high ?? 1;
  let value = volts;
  if (type === 'w_switch') { if (!near(0) && !near(high)) return {error: `a switch is at 0 or ${high} V`}; value = near(high); }
  else if (type === 'w_selector') { value = readSelectorOptions(spiceWidgetParams({type, params})).options.findIndex((o) => near(o.value)) + 1; if (!value) return {error: `no option is ${volts} V`}; }
  const out = {...params, value}, e = checkSpiceWidget(type, out);
  return e ? {error: e.message.replace(/\.$/, '')} : {params: out};
}

/** Descriptor of each widget for the analog domain; `port` and `sim` are its own builders. */
export const spiceWidgetDescriptorSpecs = ({port, solver}) => SPICE_WIDGET_TYPES.map((type) => {
  const {w, h} = widgetSize(WIDGETS[type]), params = specsOf(type), command = isSpiceCommand(type);
  return {id: type, nameKey: `editor.analog.${type}`, name: `Widget: ${WIDGETS[type]}`, category: 'widgets',
    netlist: {kind: 'card', prefix: PREFIX[type], ...(command ? {letter: 'V', command: true} : {letter: 'R', meter: 'volt'}), tag: true, groundMinus: true, widget: true},
    ports: [command ? port('out', '', 'r', w, h / 2) : port('u', '', 'l', 0, h / 2)], center: {x: Math.floor(w / 20) * 10, y: h / 2}, symbol: {renderer: 'widget', width: w, height: h}, layoutParams: params.map(([k]) => k),
    parameterSchema: Object.fromEntries(params.map(([k, s]) => [k, fieldOf(s)])), fixedLabel: true, solver,
    check: (p) => checkSpiceWidget(type, p)};
});

/** Parameters that go in the `@kind` line: all but what the card says (the value of a command). */
const kindSpecs = (type) => specsOf(type).filter(([k]) => !(isSpiceCommand(type) && k === 'value'));
/** Options of a widget in its `* @kind <id> <type>` line: the parameters that are not the default, with the text percent-encoded. */
export function widgetKindText(type, params = {}) {
  return kindSpecs(type).filter(([k, s]) => params[k] !== undefined && params[k] !== s.default).map(([k]) => ` ${k}=${encodeURIComponent(String(params[k]))}`).join('');
}
/** Options of a `* @kind` line ({key: text}) -> {params} or {error}: every key must exist and the values must agree with the rules of the widget (a command is judged with its card, commandCardParams). */
export function widgetKindParams(type, kv = {}) {
  const specs = new Map(kindSpecs(type)), params = {};
  for (const [k, raw] of Object.entries(kv)) {
    const s = specs.get(k);
    if (!s) return {error: `unknown option ${k}`};
    let text; try { text = decodeURIComponent(raw ?? ''); } catch { return {error: `${k}: bad text`}; }
    if (s.type === 'boolean' && !['true', 'false'].includes(text)) return {error: `${k} must be true or false`};
    params[k] = s.type === 'boolean' ? text === 'true' : s.type === 'number' || s.type === 'integer' ? (text.trim() ? Number(text) : NaN) : text;
  }
  const e = isSpiceCommand(type) ? null : checkSpiceWidget(type, params);
  return e ? {error: e.message.replace(/\.$/, '')} : {params};
}
