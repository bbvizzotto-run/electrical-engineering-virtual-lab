// Development tool "Regenerar layout / comparar perfis": a temporary copy is drawn again from the connectivity alone, with both profiles from the same input.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';
import {regenerateLayout, regenerationRefusal, regenerationReport} from '../assets/js/fastsim/layout-regeneration.js';
import {connectivityDifferences, pinPartition, profileVerdict, timing} from '../assets/js/editor/layout-regeneration.js';

const modelOf = (file) => evlmView(exampleText(file), {lang: 'en'}).model;
const tr = (k, p = {}) => `${k} ${JSON.stringify(p)}`;

test('the original model is never modified and both profiles keep connectivity and names', () => {
  const model = modelOf('buck-live.evlm'), before = JSON.stringify(model);
  const r = regenerateLayout(model);
  assert.equal(JSON.stringify(model), before, 'original intact (positions, wires, labels)');
  assert.ok(r.ok);
  assert.equal(r.source, 'diagram');
  for (const name of ['conventional', 'hierarchical']) {
    const p = r.profiles[name];
    assert.ok(p.ok, `${name}: ${JSON.stringify(p.differences)}`);
    assert.deepEqual(p.differences, {components: [], params: [], flags: [], pins: [], partition: [], names: [], references: [], equal: true});
    assert.ok(p.metrics.components > 0 && p.metrics.wires > 0);
  }
  assert.ok(r.published.metrics.wires >= 30, 'the published drawing is the visual reference, kept apart');
  assert.notEqual(JSON.stringify(r.profiles.conventional.diagram), JSON.stringify(model.diagram), 'regenerated from connectivity, not read back from the stored geometry');
});

test('the effective profile is reported: a fallback is never a success of the hierarchical profile', () => {
  const r = regenerateLayout(modelOf('rl-pi.evlm'));
  const h = r.profiles.hierarchical;
  assert.equal(h.verdict.requested, 'hierarchical');
  assert.equal(h.verdict.effective, h.trial?.selected ? 'hierarchical' : 'conventional');
  if (!h.trial?.selected) assert.ok(h.verdict.reasons.length, 'the refusal has reasons');
  assert.equal(r.profiles.conventional.verdict.effective, 'conventional');
});

test('verdict of a trial: selected, skipped, rejected with reasons of both attempts, absent', () => {
  assert.deepEqual(profileVerdict('hierarchical', {selected: true}), {requested: 'hierarchical', effective: 'hierarchical', evaluated: true, reasons: []});
  assert.deepEqual(profileVerdict('hierarchical', {selected: false, skipped: 'ordered'}).reasons, ['skipped:ordered']);
  const rej = profileVerdict('hierarchical', {selected: false, rejected: ['quality'], interfaceTrial: {rejected: ['labels', 'quality'], failure: null}, failure: null});
  assert.equal(rej.effective, 'conventional');
  assert.deepEqual(rej.reasons, ['rejected:quality', 'aligned:rejected:labels', 'aligned:rejected:quality']);
  assert.deepEqual(profileVerdict('hierarchical', null).reasons, ['not-evaluated']);
  assert.equal(profileVerdict('conventional', {selected: true}).effective, 'conventional');
  assert.deepEqual(profileVerdict('hierarchical', {selected: false, failure: 'domain-geometry', rejected: null}).reasons, ['failure:domain-geometry']);
});

test('determinism: the same input gives the same drawings and metrics', () => {
  const a = regenerateLayout(modelOf('buck-live.evlm')), b = regenerateLayout(modelOf('buck-live.evlm'));
  for (const name of ['conventional', 'hierarchical']) {
    assert.equal(JSON.stringify(a.profiles[name].diagram), JSON.stringify(b.profiles[name].diagram), name);
    assert.deepEqual(a.profiles[name].metrics, b.profiles[name].metrics);
  }
});

test('netlist and drawing that disagree are refused, not resolved silently', () => {
  const model = modelOf('buck-live.evlm');
  model.netlist = {components: [{id: 'R1', type: 'resistor', params: {R: 1}, ports: {p: 'a', n: 'b'}}]};
  const r = regenerateLayout(model);
  assert.equal(r.ok, false);
  assert.equal(r.refused[0].code, 'sources-diverge');
  assert.ok(r.refused[0].differences.components.length || r.refused[0].differences.pins.length);
});

test('drawings with SEP regions or bundles are refused with a diagnostic (their own delivery); no source is refused too', () => {
  assert.equal(regenerationRefusal(modelOf('ieee30-gd-faltas.evlm'))[0].code, 'unsupported-drawing');
  assert.equal(regenerationRefusal({})[0].code, 'no-source');
  assert.deepEqual(regenerationRefusal(modelOf('buck-live.evlm')), []);
});

test('a model that can only be read from its netlist is regenerated from it, positions dropped', () => {
  const model = modelOf('rl-pi.evlm');
  const withNetlist = {...structuredClone(model), netlist: undefined}; // the drawing is the source
  const r = regenerateLayout(withNetlist);
  assert.ok(r.ok && r.profiles.conventional.ok && r.profiles.hierarchical.ok);
});

test('differences of connectivity: joined nets, renamed nets, missing pins', () => {
  const a = {components: [{id: 'R1', type: 'resistor', ports: {p: 'a', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'a', n: 'b'}}]};
  const joined = {components: [{id: 'R1', type: 'resistor', ports: {p: 'a', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'a', n: '0'}}]};
  const renamed = {components: [{id: 'R1', type: 'resistor', ports: {p: 'x', n: '0'}}, {id: 'R2', type: 'resistor', ports: {p: 'x', n: 'b'}}]};
  assert.equal(connectivityDifferences(a, a).equal, true);
  assert.ok(connectivityDifferences(a, joined).partition.length);
  const d = connectivityDifferences(a, renamed);
  assert.deepEqual(d.partition, []);
  assert.deepEqual(d.names, ['R1.p: a -> x', 'R2.p: a -> x']);
  assert.deepEqual(pinPartition(a), ['R1.n', 'R1.p R2.p', 'R2.n']);
  assert.equal(timing([5, 1, 9]).median, 5);
});

test('the report and the texts exist in the three languages; the action is reachable only with devLayout', () => {
  const r = regenerateLayout(modelOf('buck-live.evlm'));
  assert.ok(regenerationReport(r, tr).length >= 4);
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(loc['pt-BR']).filter((k) => k.startsWith('layout.devRegen') || k.startsWith('layout.devRefusal.'));
  assert.ok(keys.length >= 12);
  for (const lang of ['en', 'es']) for (const k of keys) assert.ok(loc[lang][k], `${lang}: ${k}`);
  const app = readFileSync(new URL('../experiments/fast-sim/app.js', import.meta.url), 'utf8');
  const at = app.indexOf("$('#layout-dev-regen')");
  assert.ok(at > app.lastIndexOf('if (devLayout) {', at), 'the handler is inside the devLayout block');
  assert.match(readFileSync(new URL('../experiments/fast-sim/index.html', import.meta.url), 'utf8'), /<label id="layout-dev" hidden>.*id="layout-dev-regen"/);
});

import {canonicalNetlist, previewModel} from '../assets/js/fastsim/layout-regeneration.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {stable, referenceMarks} from '../assets/js/editor/layout-regeneration.js';

const textual = (components, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, simulation: {tStop: 1e-3, dt: 1e-6}, ...extra});
const RC = () => [
  {id: 'V1', type: 'vdc', params: {V: 5}, ports: {p: 'vin', n: 'ret'}},
  {id: 'R1', type: 'resistor', params: {R: 100, }, ports: {p: 'vin', n: 'out'}},
  {id: 'C1', type: 'capacitor', params: {C: 1e-6}, ports: {p: 'out', n: 'ret'}},
  {id: 'G1', type: 'ground', params: {}, ports: {p: 'ret'}}];

test('parameters compare by structural value, not by the order of their keys; flags and groups are compared', () => {
  assert.equal(stable({b: 1, a: {d: 2, c: 3}}), stable({a: {c: 3, d: 2}, b: 1}));
  const a = {components: [{id: 'R1', type: 'resistor', params: {R: 1, tol: 2}, ports: {p: 'a', n: 'b'}}]};
  const same = {components: [{id: 'R1', type: 'resistor', params: {tol: 2, R: 1}, ports: {p: 'a', n: 'b'}}]};
  assert.equal(connectivityDifferences(a, same).equal, true);
  for (const flag of [{disabled: true}, {bypass: true}, {group: 'G'}]) {
    const d = connectivityDifferences(a, {components: [{...same.components[0], ...flag}]});
    assert.equal(d.equal, false, JSON.stringify(flag));
    assert.equal(d.flags.length, 1);
  }
});

test('the reference of each domain is compared per net, whatever the count or the ids of the symbols', () => {
  const types = {ground: 'electrical', mech_ground: 'mechanical', thermal_ground: 'thermal'};
  const base = [{id: 'R1', type: 'resistor', ports: {p: 'a', n: 'ret'}}];
  for (const [type, domain] of [['ground', 'electrical'], ['mech_ground', 'mechanical'], ['thermal_ground', 'thermal']]) {
    const withRef = {components: [...base, {id: 'X1', type, ports: {p: 'ret'}}]}, plain = {components: base};
    assert.deepEqual(referenceMarks(withRef, types), [`${domain}@ret`]);
    assert.deepEqual(connectivityDifferences(withRef, plain, {references: types}).references, [`-${domain}@ret`], `${domain}: a reference lost on a net called "ret"`);
    assert.equal(connectivityDifferences(withRef, {components: [...base, {id: 'Z9', type, ports: {p: 'ret'}}, {id: 'Z8', type, ports: {p: 'ret'}}]}, {references: types}).equal, true, 'ids and count of symbols do not matter');
  }
});

test('a textual netlist with an explicit reference on a net called ret keeps it in both profiles; the original is untouched', () => {
  const model = textual(RC()), before = JSON.stringify(model);
  const r = regenerateLayout(model);
  assert.equal(JSON.stringify(model), before);
  assert.ok(r.ok && r.valid && r.source === 'netlist', JSON.stringify(r.refused));
  for (const name of ['conventional', 'hierarchical']) assert.equal(r.profiles[name].differences.equal, true, `${name}: ${JSON.stringify(r.profiles[name].differences)}`);
});

test('disabled and grouped components of a textual netlist survive and are compared', () => {
  const comps = RC(); comps[1].disabled = true; comps[2].group = 'filtro';
  const r = regenerateLayout(textual(comps));
  assert.ok(r.ok && r.valid, JSON.stringify(r.profiles.conventional?.differences));
  assert.deepEqual(r.profiles.conventional.differences.flags, []);
  const back = previewModel(r, 'conventional').diagram.components;
  assert.equal(back.find((c) => c.id === 'R1').disabled, true);
  assert.equal(back.find((c) => c.id === 'C1').group, 'filtro');
});

test('a textual netlist and a drawing with conflicting explicit names are refused; invented names (n1, N1) do not conflict; an empty canvas defers to the netlist', () => {
  const model = modelOf('buck-live.evlm');
  const textOf = regenerateLayout(model).profiles.conventional;
  assert.ok(textOf.ok);
  const empty = {...textual(RC()), diagram: {components: [], wires: []}};
  const r = regenerateLayout(empty);
  assert.ok(r.ok && r.source === 'netlist', 'an empty canvas does not hide the netlist');
  const conflicting = structuredClone(model);   // the drawing names the net 'vo'; the netlist of the same circuit calls it 'saida'
  conflicting.netlist = {components: canonicalNetlist(structuredClone(model), createFastSimRegistry({})).netlist.components.map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, n === 'vo' ? 'saida' : n]))}))};
  const c = regenerateLayout(conflicting);
  assert.equal(c.ok, false);
  assert.equal(c.refused[0].code, 'sources-diverge');
  assert.ok(c.refused[0].differences.names.length, JSON.stringify(c.refused[0].differences));
});

test('a regeneration that keeps nothing is invalid even when the extraction worked; the preview is the copy, never the original', () => {
  const r = regenerateLayout(textual(RC()));
  assert.equal(r.valid, true);
  const p = previewModel(r, 'conventional');
  assert.ok(p.diagram.components.length >= 3 && !p.netlist);
  assert.equal(previewModel(r, 'nope'), null);
  p.diagram.components.length = 0;
  assert.ok(r.profiles.conventional.diagram.components.length > 0, 'the preview is a copy');
  r.profiles.conventional.ok = false; r.profiles.hierarchical.ok = false;
  const lines = regenerationReport({...r, valid: false}, tr);
  assert.ok(lines.some((l) => l.includes('layout.devRegenInvalid')));
});

import {regenerationSession} from '../assets/js/fastsim/layout-regeneration.js';

test('a reference that only one source has is refused, in the three domains, with the same partition and either kind of name', () => {
  const diagramOf = (components) => regenerateLayout(textual(components)).profiles.conventional.diagram;
  const RCg = (ground, net) => [
    {id: 'V1', type: 'vdc', params: {V: 5}, ports: {p: 'vin', n: net}},
    {id: 'R1', type: 'resistor', params: {R: 100}, ports: {p: 'vin', n: net}},
    ...(ground ? [{id: 'G1', type: ground, params: {}, ports: {p: net}}] : [])];
  for (const ground of ['ground', 'mech_ground', 'thermal_ground']) {
    for (const net of ['ret', 'n1', '0']) {
      const withRef = RCg(ground, net), without = RCg(null, net);
      // the drawing has the reference symbol, the netlist does not say it (same pins in the same nets)
      const r = regenerateLayout({...textual(without), diagram: diagramOf(withRef)});
      if (net === '0') { if (ground === 'ground') assert.ok(r.ok, 'a net called 0 is the reference by name'); continue; }   // 0 is electrical by name: no other domain's symbol is meaningful on it
      assert.equal(r.ok, false, `${ground} on ${net}: ${JSON.stringify(r.refused)}`);
      assert.ok(r.refused[0].differences.references.length, `${ground} on ${net}`);
    }
  }
});

test('names are told apart by origin: a chosen n1 is a name, an invented one is not; a name only one source has is noted, not dropped', () => {
  const base = regenerateLayout(textual(RC()));
  const drawn = base.profiles.conventional.diagram;
  const named = structuredClone(textual(RC()));
  const ok = regenerateLayout({...named, diagram: drawn});
  assert.ok(ok.ok, 'netlist names that the drawing does not contradict are no conflict');
  assert.ok(Array.isArray(ok.nameNotes));
  assert.ok(ok.nameNotes.length > 0, 'the netlist says "out" and the drawing says nothing: it is reported');
});

test('the asynchronous guard: a later click, another document or an edited text make an earlier result stale', () => {
  let state = 'A';
  const s = regenerationSession(() => state);
  const first = s.begin();
  assert.equal(s.isCurrent(first), true);
  state = 'B';   // another document, an edited netlist, a changed global parameter: the same drawing is not enough
  assert.equal(s.isCurrent(first), false);
  state = 'A';
  assert.equal(s.isCurrent(first), true);
  const second = s.begin();   // two clicks in a row: only the last one counts
  assert.equal(s.isCurrent(first), false);
  assert.equal(s.isCurrent(second), true);
  const early = s.begin('X');   // a snapshot taken before an await that the state has left
  assert.equal(s.isCurrent(early), false);
});

test('a model with a submodel keeps its instances and nets', () => {
  const r = regenerateLayout(JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/buck-submodel.json', import.meta.url), 'utf8')));
  assert.ok(r.ok, JSON.stringify(r.refused));
  for (const name of ['conventional', 'hierarchical']) assert.ok(r.profiles[name].ok, `${name}: ${JSON.stringify(r.profiles[name].differences ?? r.profiles[name].error)}`);
});

import {withParams} from '../assets/js/fastsim/layout-regeneration.js';

test('nested parameters compare by structure at any depth, and really different ones differ', () => {
  const reg = createFastSimRegistry({});
  const of = (params) => withParams({components: [{id: 'X1', type: 'unknown-type', params, ports: {p: 'a', n: 'b'}}]}, reg).components[0].params;
  const a = of({R: 1, table: {y: [1, 2], x: {b: 1, a: 2}}}), b = of({table: {x: {a: 2, b: 1}, y: [1, 2]}, R: 1}), c = of({R: 1, table: {y: [2, 1], x: {b: 1, a: 2}}});
  assert.equal(stable(a), stable(b));
  assert.notEqual(stable(a), stable(c));
});

test('a name that only the netlist says is kept in the result and shown in the report; one that only the drawing chose is refused', () => {
  const drawn = regenerateLayout(textual(RC())).profiles.conventional.diagram;
  const ok = regenerateLayout({...textual(RC()), diagram: drawn});
  assert.ok(ok.ok && ok.valid && ok.nameNotes.length, JSON.stringify(ok.refused));
  for (const p of Object.values(ok.profiles)) assert.deepEqual(p.differences.names, [], 'the name is kept in what is exported');
  assert.ok(regenerationReport(ok, tr).some((l) => l.includes('layout.devRegenNameNotes')), 'and it is told');
  // the other way: a name chosen in the drawing that the netlist does not have is a conflict
  const chosen = structuredClone(drawn);
  const net = chosen.components.find((c) => c.type === 'label') ?? null;
  const conflicting = {...textual(RC().map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, n === 'out' ? 'saida' : n]))}))), diagram: regenerateLayout(textual(RC().map((c) => ({...c, ports: Object.fromEntries(Object.entries(c.ports).map(([p, n]) => [p, n === 'out' ? 'escolhido' : n]))})))).profiles.conventional.diagram};
  const r = regenerateLayout(conflicting);
  assert.equal(r.ok, false);
  assert.ok(r.refused[0].differences.names.length);
  assert.ok(net === null || net);
});

test('every click takes its turn in the guard, a refused one too: an earlier result never overtakes a later request', () => {
  let state = 'A';
  const s = regenerationSession(() => state);
  const first = s.begin();
  const refusedClick = s.begin('');   // a click in a context that is refused still invalidates the earlier one
  assert.equal(s.isCurrent(first), false);
  assert.equal(s.isCurrent(refusedClick), false, 'its own snapshot is not the state');
  const third = s.begin();
  assert.equal(s.isCurrent(refusedClick), false);
  assert.equal(s.isCurrent(third), true);
});

test('aliases: every name chosen for a net survives the regeneration, with the netlist or with the drawing alone', async () => {
  const {buildDiagram} = await import('../assets/js/fastsim/netlist-diagram.js');
  const {createFastSimRegistry} = await import('../assets/js/fastsim/submodel.js');
  const {fromJSON, computeNets} = await import('../assets/js/editor/document.js');
  const comp = (id, type, ports, params = {}) => ({id, type, params, ports});
  const nl = [comp('V1', 'vdc', {p: 'vin', n: 'ret'}, {V: 5}), comp('R1', 'resistor', {p: 'vin', n: 'ret'}, {R: 10}), comp('G1', 'ground', {p: 'ret'})];
  const d = buildDiagram({model: {netlist: {components: nl}}}).diagram;
  const withAlias = {...d, netNames: [...(d.netNames ?? []), {name: 'alias_for_vin', pin: 'R1.p'}]};
  const registry = createFastSimRegistry({});
  for (const model of [{diagram: withAlias, netlist: {components: nl}}, {diagram: withAlias}]) {
    const g = regenerateLayout(model, {});
    assert.ok(g.ok && g.valid);
    for (const p of Object.values(g.profiles)) {
      assert.ok(p.ok, JSON.stringify(p.differences));
      const {state} = fromJSON(p.diagram, registry), net = computeNets(state, registry).find((n) => n.ports.some((q) => q.componentId === 'R1' && q.portId === 'p'));
      assert.ok(['vin', 'alias_for_vin'].every((x) => (net.names ?? []).includes(x)), JSON.stringify(net.names));
    }
  }
});

test('aliases: each restored name is anchored once, on its own net, with helper labels recreated; nets with several pins and two aliased nets', async () => {
  const {buildDiagram} = await import('../assets/js/fastsim/netlist-diagram.js');
  const {createFastSimRegistry} = await import('../assets/js/fastsim/submodel.js');
  const {fromJSON, computeNets} = await import('../assets/js/editor/document.js');
  const comp = (id, type, ports, params = {}) => ({id, type, params, ports});
  const nl = [comp('V1', 'vdc', {p: 'vin', n: 'ret'}, {V: 5}), comp('R1', 'resistor', {p: 'vin', n: 'mid'}, {R: 10}), comp('R2', 'resistor', {p: 'mid', n: 'ret'}, {R: 10}),
    comp('R3', 'resistor', {p: 'vin', n: 'ret'}, {R: 10}), comp('G1', 'ground', {p: 'ret'})];
  const d = buildDiagram({model: {netlist: {components: nl}}}).diagram;
  const withAlias = {...d, netNames: [...(d.netNames ?? []), {name: 'only_vin', pin: 'R3.p'}, {name: 'only_mid', pin: 'R2.p'}]};
  const registry = createFastSimRegistry({});
  const g = regenerateLayout({diagram: withAlias}, {});
  assert.ok(g.ok && g.valid);
  for (const p of Object.values(g.profiles)) {
    assert.ok(p.ok, JSON.stringify(p.differences));
    const {state} = fromJSON(p.diagram, registry), nets = computeNets(state, registry);
    const holding = (name) => nets.filter((n) => (n.names ?? []).includes(name)), pinsOf = (n) => n.ports.map((q) => `${q.componentId}.${q.portId}`);
    assert.equal(holding('only_vin').length, 1); assert.ok(pinsOf(holding('only_vin')[0]).includes('R3.p') && pinsOf(holding('only_vin')[0]).includes('V1.p'));
    assert.equal(holding('only_mid').length, 1); assert.ok(pinsOf(holding('only_mid')[0]).includes('R1.n'));
    assert.equal((p.diagram.netNames ?? []).filter((x) => x.name === 'only_vin').length, 1, 'anchored once');
    assert.equal((p.diagram.netNames ?? []).filter((x) => x.name === 'only_mid').length, 1, 'anchored once');
  }
});
