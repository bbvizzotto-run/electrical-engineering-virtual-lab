/**
 * FastSim adapter of the development tool "Regenerar layout / comparar perfis" (docs/VISUAL-EDITOR.md): draws a model again from its connectivity on a
 * temporary copy, with the conventional and the hierarchical profile from the SAME input, and says what each one gave. It never modifies the model it
 * receives, never installs a drawing and is only reachable under `?devLayout` (experiments/fast-sim/app.js). Uses the shared auto-layout through buildDiagram.
 * @module fastsim/layout-regeneration
 */
import {buildDiagram} from './netlist-diagram.js';
import {toNetlist} from './model.js';
import {createFastSimRegistry} from './submodel.js';
import {fromJSON, computeNets} from '../editor/document.js';
import {layoutMetrics, layoutMetricsByClass, completeParams} from '../editor/auto-layout.js';
import {connectivityDifferences, profileVerdict, pinPartition} from '../editor/layout-regeneration.js';
import {isVisualBlock} from './visual-blocks.js?v=1.1.183';
import {parseModelText, printModelText} from './text-model.js';

const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const GROUNDS = new Set(['ground', 'mech_ground', 'thermal_ground']);
/** Parameters compared with the defaults of the type filled in on both sides: the drawing writes a default that the text leaves out, and neither is a change of the circuit. */
function withParams(nl, registry) {
  const text = (v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
  const fill = (c) => { try { return Object.fromEntries(Object.entries(completeParams(registry, c.type, c.params ?? {})).map(([k, v]) => [k, text(v)])); } catch { return Object.fromEntries(Object.entries(c.params ?? {}).map(([k, v]) => [k, text(v)])); } };
  return {components: nl.components.map((c) => ({...c, params: fill(c)}))};
}
const withoutGrounds = (nl) => ({components: nl.components.filter((c) => !GROUNDS.has(c.type))});

/** Why a model cannot be regenerated as it is (empty: it can). Codes are stable; the interface translates them. */
export function regenerationRefusal(model) {
  const diagram = model?.diagram;
  if (!model || (!diagram && !model.netlist)) return [{code: 'no-source'}];
  const out = [];
  if (diagram?.components?.some((c) => isVisualBlock(c) || c.type === 'sep_region')) out.push({code: 'unsupported-drawing', detail: 'bundles, busbars or SEP regions'});
  if ((model.drawings ?? []).some((c) => c.type === 'sep_region') || (model.wiring?.blocks?.length ?? 0) > 0) out.push({code: 'unsupported-drawing', detail: 'SEP regions or visual blocks of the text'});
  return out;
}

const REFERENCES = new Set(['0', 'gnd', 'GND']);
/** Net names of a netlist with the reference merged: every net of a ground symbol, or named 0/gnd/GND, is the net '0' (the diagram draws one symbol per pin). */
function withReference(nl) {
  const ref = new Set(REFERENCES);
  for (const c of nl.components) if (GROUNDS.has(c.type)) for (const n of Object.values(c.ports ?? {})) ref.add(String(n));
  return {components: nl.components.filter((c) => !GROUNDS.has(c.type)).map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports ?? {}).map(([p, n]) => [p, ref.has(String(n)) ? '0' : String(n)]))}))};
}
/** The netlist as the text of the model writes it (names: reference, ports, labels, `netNames`, then n1, n2...): what a reader sees, and what the copy is drawn from. */
function textNetlist(model) {
  const printed = printModelText(model), parsed = parseModelText(printed);
  if (!parsed.ok) throw new Error(`the text of the model does not read back: ${parsed.errors?.[0]?.message ?? ''}`);
  return parsed.model.netlist;
}

/**
 * Canonical connectivity of a model, in text names. The wires of a drawing are the source when there is no netlist; when both exist and give different circuits
 * nothing is chosen silently: the result carries `diverge` with the differences.
 */
export function canonicalNetlist(model, registry) {
  if (model.diagram && model.netlist) {
    const d = connectivityDifferences(withReference(toNetlist({netlist: model.netlist}, registry)), withReference(toNetlist({diagram: model.diagram}, registry)));
    if (d.partition.length || d.components.length || d.pins.length || d.params.length) return {netlist: null, source: 'both', diverge: d};
  }
  const netlist = textNetlist(model);   // the same reading for both sources, so that parameters are compared with the same defaults
  return {netlist, source: model.netlist ? 'netlist' : 'diagram', diverge: null};
}

const stateOf = (diagram, registry) => fromJSON(diagram, registry).state;
function measure(diagram, registry) {
  const state = stateOf(diagram, registry);
  return {...layoutMetrics(state, registry), byClass: layoutMetricsByClass(state, registry), components: state.components.length};
}

/**
 * @param {object} model  FastSim model with `diagram` (the drawing on screen) and/or `netlist`. Never modified.
 * @param {{profiles?:string[]}} [opts]
 * @returns {{ok:boolean, refused?:object[], source?:string, published?:object, profiles?:object, differences?:object, timings:object}}
 */
export function regenerateLayout(model, opts = {}) {
  const t0 = Date.now(), timings = {};
  const refused = regenerationRefusal(model);
  if (refused.length) return {ok: false, refused, timings};
  const copy = clone(model), subs = copy.submodels ?? {}, registry = createFastSimRegistry(subs);
  let canon;
  try { canon = canonicalNetlist(copy, registry); } catch (e) { return {ok: false, refused: [{code: 'extraction-failed', detail: String(e.message)}], timings}; }
  if (!canon.netlist) return {ok: false, refused: [{code: 'sources-diverge', differences: canon.diverge}], timings};
  timings.extract = Date.now() - t0;
  const source = withoutGrounds(canon.netlist);   // netlist of the text: names as written
  // the copy carries everything but the presentation: no positions, no wires, no junctions
  const canonical = {...copy, netlist: {components: canon.netlist.components.filter((c) => !GROUNDS.has(c.type))}};
  delete canonical.diagram; delete canonical.layout; delete canonical.wiring; delete canonical.drawings;
  const published = copy.diagram ? {metrics: measure(copy.diagram, registry), diagram: copy.diagram} : null;
  const profiles = {};
  for (const name of opts.profiles ?? ['conventional', 'hierarchical']) {
    const t = Date.now();
    try {
      const r = buildDiagram({model: clone(canonical), subs: clone(subs), hierarchy: name === 'hierarchical'});
      timings[name] = Date.now() - t;
      const back = textNetlist({...clone(canonical), netlist: undefined, diagram: r.diagram});
      const differences = connectivityDifferences(withParams(source, registry), withParams(withoutGrounds(back), registry));
      const verdict = profileVerdict(name, r.stats.hierarchyTrial ?? null);
      const errors = r.diagnostics.filter((d) => d.severity === 'error');
      profiles[name] = {ok: differences.equal && !errors.length, differences, verdict, diagnostics: r.diagnostics, warnings: r.warnings, metrics: measure(r.diagram, registry),
        partition: pinPartition(withoutGrounds(back)).length, trial: r.stats.hierarchyTrial ?? null, topologyTrial: r.stats.topologyTrial ?? null, expansions: r.stats.expansions, diagram: r.diagram};
    } catch (e) {
      profiles[name] = {ok: false, error: String(e.message), code: e.code ?? null, verdict: profileVerdict(name, null)};
    }
  }
  timings.total = Date.now() - t0;
  const conv = profiles.conventional, hier = profiles.hierarchical;
  return {ok: true, source: canon.source, published, profiles, timings,
    same: !!(conv?.diagram && hier?.diagram) && JSON.stringify(conv.diagram) === JSON.stringify(hier.diagram)};
}

/** The report for the console, one line per fact; `tr(key, params)` translates (layout.dev* texts). */
export function regenerationReport(result, tr) {
  if (!result.ok) return result.refused.map((r) => tr('layout.devRegenRefused', {code: tr(`layout.devRefusal.${r.code}`) || r.code, detail: r.detail ?? (r.differences ? JSON.stringify(r.differences) : '')}));
  const m = (x) => (x ? `${x.metrics.length}/${x.metrics.bends}/${x.metrics.crossings}/${x.metrics.pinsOnWire}` : '-');
  const lines = [tr('layout.devRegenSource', {source: result.source})];
  if (result.published) lines.push(tr('layout.devRegenPublished', {metrics: m(result.published)}));
  for (const [name, p] of Object.entries(result.profiles)) {
    if (p.error) { lines.push(tr('layout.devRegenFailed', {profile: name, message: p.error})); continue; }
    lines.push(tr('layout.devRegenProfile', {profile: name, effective: p.verdict.effective, metrics: m(p), ok: p.ok ? 'OK' : 'FAIL', reasons: p.verdict.reasons.join(', ') || '-'}));
  }
  return lines;
}
