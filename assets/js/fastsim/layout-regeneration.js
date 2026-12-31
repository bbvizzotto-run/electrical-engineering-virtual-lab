/**
 * FastSim adapter of the development tool "Regenerar layout / comparar perfis" (docs/VISUAL-EDITOR.md): draws a model again from its connectivity on a
 * temporary copy, with the conventional and the hierarchical profile from the SAME input, and says what each one gave. It never modifies the model it
 * receives, never installs a drawing and is only reachable under `?devLayout` (experiments/fast-sim/app.js). Uses the shared auto-layout through buildDiagram.
 * @module fastsim/layout-regeneration
 */
import {buildDiagram} from './netlist-diagram.js';
import {toNetlist} from './model.js';
import {createFastSimRegistry} from './submodel.js';
import {fromJSON, computeNets} from '../editor/document.js?v=1.1.183';
import {layoutMetrics, layoutMetricsByClass, completeParams} from '../editor/auto-layout.js';
import {connectivityDifferences, profileVerdict, pinPartition, pinNets, stable} from '../editor/layout-regeneration.js';
import {isVisualBlock} from './visual-blocks.js?v=1.1.183';
import {parseModelText, printModelText} from './text-model.js?v=1.1.183';

const clone = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const GROUNDS = new Set(['ground', 'mech_ground', 'thermal_ground']);
/** Parameters compared with the defaults of the type filled in on both sides: the drawing writes a default that the text leaves out, and neither is a change of the circuit. */
export function withParams(nl, registry) {
  const text = (v) => (typeof v === 'object' && v !== null ? stable(v) : String(v));   // nested values by structure: the order of the keys does not matter at any depth
  const fill = (c) => { try { return Object.fromEntries(Object.entries(completeParams(registry, c.type, c.params ?? {})).map(([k, v]) => [k, text(v)])); } catch { return Object.fromEntries(Object.entries(c.params ?? {}).map(([k, v]) => [k, text(v)])); } };
  return {components: nl.components.map((c) => ({...c, params: fill(c)}))};
}
/** The text of a model does not carry disabled / bypass / group (they are properties of the components): they are read from the source itself and put back on the canonical netlist, and from the result drawing for the comparison. */
const flagMap = (components) => new Map(components.filter((c) => c.disabled === true || c.bypass === true || c.group).map((c) => [c.id, {...(c.disabled === true ? {disabled: true} : {}), ...(c.bypass === true ? {bypass: true} : {}), ...(c.group ? {group: c.group} : {})}]));
const withFlags = (nl, flags) => ({components: nl.components.map((c) => { const {disabled, bypass, group, ...rest} = c; return {...rest, ...(flags.get(c.id) ?? {})}; })});
const withoutGrounds = (nl) => ({components: nl.components.filter((c) => !GROUNDS.has(c.type))});
const REFERENCE_DOMAINS = {ground: 'electrical', mech_ground: 'mechanical', thermal_ground: 'thermal'};

/** Why a model cannot be regenerated as it is (empty: it can). Codes are stable; the interface translates them. */
export function regenerationRefusal(model) {
  const diagram = model?.diagram;
  if (!model || (!diagram && !model.netlist)) return [{code: 'no-source'}];
  const out = [];
  if (diagram?.components?.some((c) => isVisualBlock(c) || c.type === 'sep_region')) out.push({code: 'unsupported-drawing', detail: 'bundles, busbars or SEP regions'});
  if ((model.drawings ?? []).some((c) => c.type === 'sep_region') || (model.wiring?.blocks?.length ?? 0) > 0) out.push({code: 'unsupported-drawing', detail: 'SEP regions or visual blocks of the text'});
  return out;
}

const REFERENCE_NAMES = {ground: '0', mech_ground: '@m', thermal_ground: '@th'};
const REFERENCES = {'0': '0', gnd: '0', GND: '0'};
/**
 * Net names of a netlist with each domain's reference merged: every net of a reference symbol, and the electrical nets named 0/gnd/GND, take the name of that
 * reference (the diagram draws one symbol per pin and names the net 0). The reference symbols stay, so that the condition of reference of each net is compared.
 */
function withReference(nl) {
  const ref = new Map(Object.entries(REFERENCES));
  for (const c of nl.components) if (REFERENCE_NAMES[c.type]) for (const n of Object.values(c.ports ?? {})) ref.set(String(n), REFERENCE_NAMES[c.type]);
  const components = nl.components.map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports ?? {}).map(([p, n]) => [p, ref.get(String(n)) ?? String(n)]))}));
  // a net named 0/gnd/GND is the reference by its name, with or without a symbol: it counts as a reference of the electrical domain
  if (nl.components.some((c) => Object.values(c.ports ?? {}).some((n) => REFERENCES[String(n)]))) components.push({id: '@reference', type: 'ground', params: {}, ports: {p: '0'}});
  return {components};
}
/** The netlist as the text of the model writes it (names: reference, ports, labels, `netNames`, then n1, n2...): what a reader sees, and what the copy is drawn from. */
function textNetlist(model) {
  const printed = printModelText(model), parsed = parseModelText(printed);
  if (!parsed.ok) throw new Error(`the text of the model does not read back: ${parsed.errors?.[0]?.message ?? ''}`);
  return parsed.model.netlist;
}

/**
 * The names that a person chose in a drawing, pin by pin: net labels, names kept apart from the drawing (`netNames`) and ports (what `nameDiagramNets` of the text
 * claims before it invents n1, n2...). The origin decides, not the spelling: a label called "n1" is a chosen name, an invented n1 is not.
 */
function chosenNamesOfDiagram(diagram, registry) {
  const {state} = fromJSON(diagram, registry), pins = new Map();
  for (const n of computeNets(state, registry)) {
    const names = new Set([...(n.labels ?? []).map((l) => l.name), ...(n.names ?? [])]);
    for (const p of n.ports) {
      const c = state.components.find((x) => x.id === p.componentId);
      if (c?.type === 'port' && c.params?.name) names.add(String(c.params.name));
    }
    for (const p of n.ports) pins.set(`${p.componentId}.${p.portId}`, names);
  }
  return pins;
}
/**
 * Names of the netlist (all written by a person) against the names chosen in the drawing, pin by pin: a conflict is a pin whose drawing chose a name and the netlist
 * has another; `onlyOne` lists the names that one source has and the other does not say (no conflict, but not silent either).
 */
function nameDifferences(nlNetlist, diagram, registry) {
  const chosen = chosenNamesOfDiagram(diagram, registry), conflicts = [], onlyOne = [];
  for (const c of nlNetlist.components) {
    if (REFERENCE_NAMES[c.type]) continue;
    for (const [port, net] of Object.entries(c.ports ?? {})) {
      const name = String(net), pin = `${c.id}.${port}`, set = chosen.get(pin);
      if (REFERENCES[name] || !set) continue;
      if (!set.size) onlyOne.push(`${pin}: ${name} (netlist)`);
      else if (!set.has(name)) conflicts.push(`${pin}: ${name} (netlist) / ${[...set].join(',')} (drawing)`);
    }
  }
  return {conflicts, onlyOne};
}

/**
 * The names of a drawing by PARTITION OF STABLE TERMINALS: a net is identified by the pins of the real components that it joins (never by the labels, grounds and ports that a
 * layout creates and renumbers), and carries every name chosen for it (labels, `netNames`, ports). Returns Map(key -> {pins, names}).
 */
function namedPartitions(diagram, registry) {
  const {state} = fromJSON(diagram, registry), byId = new Map(state.components.map((c) => [c.id, c])), out = new Map();
  const helper = (c) => !c || c.type === 'port' || !!REFERENCE_NAMES[c.type] || !!(registry.hasType?.(c.type) && registry.getType(c.type).netLabel);
  for (const n of computeNets(state, registry)) {
    const pins = n.ports.filter((p) => !helper(byId.get(p.componentId))).map((p) => `${p.componentId}.${p.portId}`).sort();
    if (!pins.length) continue;
    const names = new Set([...(n.labels ?? []).map((l) => l.name), ...(n.names ?? [])]);
    for (const p of n.ports) { const c = byId.get(p.componentId); if (c?.type === 'port' && c.params?.name) names.add(String(c.params.name)); }
    out.set(pins.join('|'), {pins, names});
  }
  return out;
}
/**
 * Every name the person chose is kept: the regenerated drawing must have the same partitions of stable terminals (otherwise the profile is refused), each missing name is
 * anchored ONCE, at the first stable pin of its partition, and the result is checked in both directions: every wanted name is on its partition, and no name that was
 * restored shows up on another partition. Returns the diagram to publish and the problems (empty when the names are kept).
 */
function restoreChosenNames(wanted, diagram, registry) {
  if (!wanted || !wanted.size) return {diagram, lost: []};
  const have = namedPartitions(diagram, registry), add = [], lost = [], taken = new Set((diagram.netNames ?? []).map((x) => x.name));
  for (const [key, w] of wanted) {
    const g = have.get(key);
    if (!g) { if ([...w.names].some((x) => !REFERENCES[x])) lost.push(`partition ${key}: not found in the regenerated drawing`); continue; }
    for (const name of w.names) if (!REFERENCES[name] && !g.names.has(name)) add.push({name, pin: g.pins[0]});
  }
  const next = add.length ? {...diagram, netNames: [...(diagram.netNames ?? []), ...add]} : diagram;
  const after = namedPartitions(next, registry);
  for (const [key, w] of wanted) {
    const g = after.get(key);
    if (!g) continue;
    for (const name of w.names) if (!REFERENCES[name] && !g.names.has(name)) lost.push(`${g.pins[0]}: ${name}`);
  }
  for (const {name} of add) for (const [key, g] of after) if (g.names.has(name) && !wanted.get(key)?.names.has(name)) lost.push(`${key}: ${name} (a restored name on a net that did not have it)`);
  void taken;
  return {diagram: next, lost};
}

/**
 * Canonical connectivity of a model, in text names. The wires of a drawing are the source when there is no netlist; when both exist and give different circuits
 * nothing is chosen silently: the result carries `diverge` with the differences.
 */
export function canonicalNetlist(model, registry) {
  let notes = [];
  if (model.diagram && model.netlist) {
    const d = connectivityDifferences(withParams(withReference(toNetlist({netlist: model.netlist}, registry)), registry), withParams(withReference(toNetlist({diagram: model.diagram}, registry)), registry), {references: REFERENCE_DOMAINS});
    const names = nameDifferences(toNetlist({netlist: model.netlist}, registry), model.diagram, registry);
    if (d.partition.length || d.components.length || d.pins.length || d.params.length || d.flags.length || d.references.length || names.conflicts.length) return {netlist: null, source: 'both', diverge: {...d, names: names.conflicts}};
    notes = names.onlyOne;
  }
  const netlist = textNetlist(model);   // the same reading for both sources, so that parameters are compared with the same defaults
  return {netlist, source: model.netlist ? 'netlist' : 'diagram', diverge: null, notes};
}

const stateOf = (diagram, registry) => fromJSON(diagram, registry).state;
function measure(diagram, registry) {
  const state = stateOf(diagram, registry);
  return {...layoutMetrics(state, registry), byClass: layoutMetricsByClass(state, registry), components: state.components.length};
}

/**
 * @param {object} model  FastSim model with `diagram` (the drawing on screen) and/or `netlist`. Never modified.
 * @param {{profiles?:string[], phaseTimes?:boolean}} [opts]  `phaseTimes`: the hierarchy trial reports its internal phases in ms (`hierarchyTrial.phaseMs`), for the benchmark only
 * @returns {{ok:boolean, refused?:object[], source?:string, published?:object, profiles?:object, differences?:object, timings:object}}
 */
export function regenerateLayout(model, opts = {}) {
  const t0 = Date.now(), timings = {};
  const refused = regenerationRefusal(model);
  if (refused.length) return {ok: false, refused, timings};
  const copy = clone(model);
  if (copy.diagram && !copy.diagram.components?.length && copy.netlist) delete copy.diagram;   // the canvas of a textual netlist is empty: the netlist is the source
  const subs = copy.submodels ?? {}, registry = createFastSimRegistry(subs);
  let canon;
  try { canon = canonicalNetlist(copy, registry); } catch (e) { return {ok: false, refused: [{code: 'extraction-failed', detail: String(e.message)}], timings}; }
  if (!canon.netlist) return {ok: false, refused: [{code: 'sources-diverge', differences: canon.diverge}], timings};
  timings.extract = Date.now() - t0;
  const rawComponents = copy.netlist ? toNetlist({netlist: copy.netlist}, registry).components : toNetlist({diagram: copy.diagram}, registry).components;
  const flags = flagMap(rawComponents);
  const source = withFlags(canon.netlist, flags);   // netlist of the text: names as written
  // the copy carries everything but the presentation: no positions, no wires, no junctions
  const canonical = {...copy, netlist: {components: source.components}};
  delete canonical.diagram; delete canonical.layout; delete canonical.wiring; delete canonical.drawings;
  const published = copy.diagram ? {metrics: measure(copy.diagram, registry), diagram: copy.diagram} : null;
  let wantedNames = null;
  if (copy.diagram?.components?.length) {
    try { wantedNames = namedPartitions(copy.diagram, registry); } catch (e) { return {ok: false, refused: [{code: 'names-unreadable', detail: String(e.message)}], timings}; }
  }
  const profiles = {};
  for (const name of opts.profiles ?? ['conventional', 'hierarchical']) {
    const t = Date.now();
    try {
      const built = buildDiagram({model: clone(canonical), subs: clone(subs), hierarchy: name === 'hierarchical', phaseTimes: !!opts.phaseTimes});
      const restored = restoreChosenNames(wantedNames, built.diagram, registry), r = {...built, diagram: restored.diagram};
      timings[name] = Date.now() - t;
      const back = textNetlist({...clone(canonical), netlist: undefined, diagram: r.diagram});
      const differences = connectivityDifferences(withParams(withReference(source), registry), withParams(withReference(withFlags(back, flagMap(r.diagram.components ?? []))), registry), {references: REFERENCE_DOMAINS});
      if (restored.lost.length) { differences.names = [...(differences.names ?? []), ...restored.lost]; differences.equal = false; }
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
  const valid = Object.values(profiles).some((p) => p.ok);   // extraction worked (ok) is not the same as a regeneration that keeps the circuit (valid)
  return {ok: true, valid, nameNotes: canon.notes ?? [], base: canonical, source: canon.source, published, profiles, timings,
    same: !!(conv?.diagram && hier?.diagram) && JSON.stringify(conv.diagram) === JSON.stringify(hier.diagram)};
}

/** The report for the console, one line per fact; `tr(key, params)` translates (layout.dev* texts). */
export function regenerationReport(result, tr) {
  if (!result.ok) return result.refused.map((r) => tr('layout.devRegenRefused', {code: tr(`layout.devRefusal.${r.code}`) || r.code, detail: r.detail ?? (r.differences ? JSON.stringify(r.differences) : '')}));
  const m = (x) => (x ? `${x.metrics.length}/${x.metrics.bends}/${x.metrics.crossings}/${x.metrics.pinsOnWire}` : '-');
  const lines = [tr('layout.devRegenSource', {source: result.source})];
  if (!result.valid) lines.push(tr('layout.devRegenInvalid', {}));
  if (result.nameNotes?.length) lines.push(tr('layout.devRegenNameNotes', {count: result.nameNotes.length, list: result.nameNotes.slice(0, 6).join('; ')}));
  if (result.published) lines.push(tr('layout.devRegenPublished', {metrics: m(result.published)}));
  for (const [name, p] of Object.entries(result.profiles)) {
    if (p.error) { lines.push(tr('layout.devRegenFailed', {profile: name, message: p.error})); continue; }
    lines.push(tr('layout.devRegenProfile', {profile: name, effective: p.verdict.effective, metrics: m(p), ok: p.ok ? 'OK' : 'FAIL', reasons: p.verdict.reasons.join(', ') || '-'}));
  }
  return lines;
}

/** The model of one profile of a result, to be printed and shown (read-only preview): the canonical copy with the regenerated drawing. Never the original. */
export function previewModel(result, name) {
  const p = result?.profiles?.[name];
  if (!p?.diagram) return null;
  const m = clone(result.base);
  delete m.netlist;
  return {...m, diagram: clone(p.diagram)};
}

/**
 * Guard of the asynchronous action of the interface: `begin()` takes the snapshot text (the whole functional state, `read()`) and a sequence number; a result is
 * current only if no later click began and the state read now is still the one of the snapshot (another document, an edited netlist, a global parameter...).
 * The delayed preview checks it too, so that an old result never replaces a newer one.
 */
export function regenerationSession(read) {
  let seq = 0;
  return {
    begin(snapshot = read()) { return {seq: ++seq, snapshot}; },
    isCurrent(token) { return token.seq === seq && read() === token.snapshot; },
  };
}
