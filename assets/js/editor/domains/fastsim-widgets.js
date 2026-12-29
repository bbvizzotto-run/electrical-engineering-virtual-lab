// FastSim adapter of the visualization widgets of the shared Canvas (assets/js/editor/widgets/): the editor types `display`, `led` and `scope`.
// A visualization widget is a SINK of signal: in the engine it is a block with one signal input and no output that records the signal under its
// component id (like `to_file`, see assets/js/fastsim/blocks.js), so it never changes the step of the solver nor the equations. Pure data; the
// domain (fastsim.js) turns the specs into editor types and fastsim-view.js draws them with the shared symbols.
import {WIDGET_TYPES, resolveWidgetParams, widgetSize} from '../widgets/contract.js?v=1.1.183';

/** Visualization widgets that FastSim offers (commands come in a later step: they need the run input channel). */
export const FASTSIM_WIDGET_TYPES = Object.freeze(['display', 'led', 'scope']);
export const isFastSimWidget = (type) => FASTSIM_WIDGET_TYPES.includes(type);
const PREFIX = Object.freeze({display: 'DSP', led: 'LED', scope: 'SCP'});
/** FastSim names the text of a widget `caption` (the contract calls it `label`): `label` would be read as the name of a component. */
const TO_FASTSIM = Object.freeze({label: 'caption'});
const toFastSim = (k) => TO_FASTSIM[k] ?? k;

/** Editor spec of a widget type: {prefix, cat, sym, W, H, params, ports: [{id, offset}]}; the domain adds its port kind and domain. */
export function fastSimWidgetSpec(type) {
  const t = WIDGET_TYPES[type];
  if (!t || !isFastSimWidget(type)) throw new RangeError(`Widget sem adaptador no FastSim: ${type}`);
  const {w, h} = widgetSize(type);
  const params = Object.fromEntries(Object.entries(t.params).map(([k, s]) => [toFastSim(k), {...s}]));
  return {prefix: PREFIX[type], cat: 'widgets', sym: 'widget', W: w, H: h, params, ports: [{id: 'u', offset: {x: 0, y: h / 2}}]};
}
/** Parameters of the shared contract from the parameters of a FastSim component (`caption` is the `label`). */
export function contractParams(params = {}) {
  const out = {};
  for (const [k, v] of Object.entries(params)) out[Object.entries(TO_FASTSIM).find(([, f]) => f === k)?.[0] ?? k] = v;
  return out;
}
/** Resolved contract parameters of a FastSim widget component (defaults filled in). */
export const widgetParamsOf = (component) => resolveWidgetParams(component.type, contractParams(component.params));
/** Name a run records the signal of a widget under: its component id. */
export const widgetSignalName = (component) => component.id;
