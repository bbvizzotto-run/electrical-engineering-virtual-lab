// The ladder of DC-DC converters in the experimental hierarchical profile: selected only when it is a conventional converter drawing, with the guards of the profile intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {fromJSON, computeNets, componentPorts, transformPoint, endpointPosition} from '../assets/js/editor/document.js';
import {findDcDcConverters} from '../assets/js/editor/routing-topology.js';
import {converterRelations, ladderWires} from '../assets/js/editor/routing-converters.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {boxOf, converterScore} from '../assets/js/editor/auto-layout.js';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {parseModelText, printModelText} from '../assets/js/fastsim/text-model.js';
import {FIX, withMeters, LCout, modelOf, renamed} from './helpers/dcdc-fixtures.mjs';

const registry = createFastSimRegistry({});
/** The netlist of a model as its text writes it (net names included). */
const regenerateNetlist = (model) => parseModelText(printModelText(model)).model.netlist.components.filter((c) => !/ground/.test(c.type));
const sizeOf = (c) => { const s = getSpec(c.type, c.params); return {W: s.W, H: s.bodyH ?? s.H}; };
const draw = (components, hierarchy = true) => buildDiagram({model: modelOf(components), hierarchy});
/** The relations of the conventions, measured on the real pins and bodies of the drawing. */
function relations(components, diagram) {
  const conv = findDcDcConverters(components, {references: ['0']})[0];
  const {state} = fromJSON(diagram, registry), byId = new Map(state.components.map((c) => [c.id, c]));
  const pinAt = (id, port) => { const c = byId.get(id); return transformPoint(componentPorts(registry, c).find((p) => p.id === port).offset, c.rotation ?? 0, !!c.mirror, c.position); };
  const inLadder = new Set([...conv.chain.map((e) => e.id), ...Object.values(conv.shunts).flat(2).map((p) => p.id), ...conv.taps.map((t) => t.id)]);
  const others = components.filter((c) => !inLadder.has(c.id)).map((c) => c.id);
  return {conv, state, ...converterRelations(conv, pinAt, (id) => boxOf(byId.get(id), sizeOf(byId.get(id))), others)};
}
/** Nets that carry a label and touch a power terminal of the ladder (the terminals of the series line and of the shunt branches): a ladder is made of continuous connections. */
function labelledPowerNets(conv, state) {
  const power = new Set([...conv.chain.flatMap((e) => [`${e.id}.${e.fromPort}`, `${e.id}.${e.toPort}`]), ...Object.values(conv.shunts).flat(2).flatMap((p) => [`${p.id}.${p.topPort}`, `${p.id}.${p.bottomPort}`])]);
  return computeNets(state, registry).filter((n) => n.labels?.length && n.ports.some((p) => power.has(`${p.componentId}.${p.portId}`)));
}

const VARIANTS = {
  'buck': () => FIX.buck(), 'buck + meters + extra load': () => withMeters(FIX.buck()), 'synchronous buck + meters': () => withMeters(FIX.buckSync()),
  'buck with output LC filter + meters': () => LCout(withMeters(FIX.buck())), 'boost + meters': () => withMeters(FIX.boost()),
  'synchronous boost with LC filter': () => LCout(FIX.boostSync()), 'inverting buck-boost + meters': () => withMeters(FIX.buckBoost()),
};

for (const [name, build] of Object.entries(VARIANTS)) {
  test(`${name}: the ladder is selected, is a conventional drawing and keeps the circuit`, () => {
    const nl = build(), r = draw(nl), trial = r.stats.hierarchyTrial;
    assert.equal(trial.selected, true, JSON.stringify(trial.rejected));
    assert.ok(trial.converter.ladder && r.stats.converterKind, 'the profile selected is the ladder, not a plain band layout');
    assert.equal(trial.converter.baseline < trial.converter.total, true, 'the conventional drawing is not already a ladder');
    const rel = relations(nl, r.diagram);
    assert.deepEqual(rel.failed, [], `relations ${rel.score}/${rel.total}`);
    assert.equal(rel.score, rel.total);
    assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error'), []);
    assert.equal(rel.state.wires.length > 0, true);
    // the series chain and the shunts are made of wires: no label on the nets of the power line
    assert.deepEqual(labelledPowerNets(rel.conv, rel.state).map((n) => n.id), []);
    // connectivity, parameters and names of every net, from the text, both profiles
    const g = regenerateLayout(modelOf(nl));
    assert.ok(g.ok && g.valid, 'the regeneration reads and keeps the circuit');
    for (const p of Object.values(g.profiles)) assert.ok(p.ok);
    for (const p of Object.values(g.profiles)) assert.equal(p.differences.equal, true, JSON.stringify(p.differences));
  });
}

test('declaration order and names do not change the recognition nor the conventions', () => {
  for (const seed of [3, 11]) {
    const nl = renamed(withMeters(FIX.buck()), seed), r = draw(nl), t = r.stats.hierarchyTrial;
    // recognition and the drawing of the ladder do not depend on names or order; whether the profile is selected also depends on the generic baseline of each
    // permutation (the guards are not relaxed): when it is selected, it is the ladder with every relation holding
    assert.equal(t.converter.kind, 'buck');
    assert.deepEqual(t.converter.candidateFailed, []);
    if (t.selected) assert.deepEqual(relations(nl, r.diagram).failed, []);
    else assert.ok(t.rejected.length, 'a refusal has its reasons');
  }
});

test('deterministic: the same input draws the same ladder, with the same metrics', () => {
  const a = draw(withMeters(FIX.buck())), b = draw(withMeters(FIX.buck()));
  assert.equal(JSON.stringify(a.diagram), JSON.stringify(b.diagram));
  assert.deepEqual(a.stats.hierarchyTrial, b.stats.hierarchyTrial);
});

test('the conventional profile and any drawing without the experimental option are untouched', () => {
  const a = draw(withMeters(FIX.buck()), false);
  assert.equal(a.stats.converterKind, undefined);
  assert.equal(a.stats.hierarchyTrial, undefined);
  assert.equal(JSON.stringify(a.diagram), JSON.stringify(draw(withMeters(FIX.buck()), false).diagram));
});

test('not a converter, no ladder: look-alikes keep the layouts they had', () => {
  const wrong = FIX.buck().map((c) => (c.id === 'Dx' ? {...c, ports: {a: 'sw', k: '0'}} : c));
  const r = draw(wrong);
  assert.equal(r.stats.converterKind, undefined);
  assert.equal(r.stats.hierarchyTrial?.converter, undefined);
});

test('the ladder never replaces a positioned or previously drawn circuit', () => {
  const first = draw(FIX.buck(), false);
  const again = buildDiagram({model: modelOf(FIX.buck()), previous: first.diagram, hierarchy: true});
  assert.equal(again.stats.converterKind, undefined);
  const placed = {...modelOf(FIX.buck()), layout: Object.fromEntries(FIX.buck().map((c, i) => [c.id, {x: 100 + 150 * i, y: 100}]))};
  assert.equal(buildDiagram({model: placed, hierarchy: true}).stats.converterKind, undefined);
});

test('buck-live regenerated from its connectivity is a complete buck: chain, freewheel diode, filter, loads, meters, PWM and widgets', () => {
  const view = evlmView(exampleText('buck-live.evlm'), {lang: 'en'});
  const model = view.model, before = JSON.stringify(model);
  const g = regenerateLayout(model);
  assert.equal(JSON.stringify(model), before, 'the stored drawing is not touched');
  const h = g.profiles.hierarchical;
  assert.equal(h.ok, true);
  assert.equal(h.verdict.effective, 'hierarchical');
  assert.equal(h.trial.converter.ladder, true);
  assert.equal(h.trial.converter.candidate, h.trial.converter.total, JSON.stringify(h.trial.converter.candidateFailed));
  // the circuit as the text writes it: the ladder is read from the regenerated drawing's own connectivity
  const {state} = fromJSON(h.diagram, registry), byId = new Map(state.components.map((c) => [c.id, c]));
  const text = regenerateLayout(model).profiles.hierarchical;
  assert.equal(text.differences.equal, true);
  const comps = ['V1', 'Q1', 'D1', 'AM1', 'L1', 'C1', 'R1', 'R2', 'S1', 'VM1', 'PW1', 'KD', 'SX', 'DV', 'DI', 'GV', 'SCV', 'SCI'];
  for (const id of comps) assert.ok(byId.has(id), id);
  const xy = (id, port) => { const c = byId.get(id); return transformPoint(componentPorts(registry, c).find((p) => p.id === port).offset, c.rotation ?? 0, !!c.mirror, c.position); };
  // series line: Q1 -> AM1 -> L1 at one height, flowing to the right; the diode, C1, R1 and R2 hang below it; the PWM and the widgets are under the power section
  const line = xy('Q1', 'd').y;
  assert.ok(xy('Q1', 'd').x < xy('Q1', 's').x && xy('Q1', 's').x < xy('AM1', 'p').x && xy('AM1', 'n').x < xy('L1', 'p').x && xy('L1', 'p').y === line && xy('AM1', 'p').y === line);
  assert.ok(xy('V1', 'p').x < xy('Q1', 'd').x, 'the source is at the left');
  assert.ok(xy('D1', 'k').y < xy('D1', 'a').y && xy('D1', 'k').x === xy('D1', 'a').x && xy('D1', 'k').x > xy('Q1', 's').x && xy('D1', 'k').x < xy('AM1', 'p').x, 'freewheel diode: cathode up, at the switched node');
  for (const id of ['C1', 'R1']) assert.ok(xy(id, 'p').x > xy('L1', 'n').x && xy(id, 'p').y > line && xy(id, 'p').y < xy(id, 'n').y, `${id} on the output`);
  assert.ok(xy('R2', 'p').x > xy('L1', 'n').x && xy('S1', 'n').y > xy('R2', 'n').y, 'the extra load branch: R2 above the switch');
  const powerBottom = Math.max(...['V1', 'Q1', 'D1', 'AM1', 'L1', 'C1', 'R1', 'R2', 'S1', 'VM1'].map((id) => boxOf(byId.get(id), sizeOf(byId.get(id))).y1));
  for (const id of ['PW1', 'KD', 'SX', 'DV', 'DI', 'GV', 'SCV', 'SCI']) assert.ok(boxOf(byId.get(id), sizeOf(byId.get(id))).y0 > powerBottom, `${id} below the power section`);
  const conv = findDcDcConverters(regenerateNetlist(model), {references: ['0']})[0];
  assert.deepEqual(labelledPowerNets(conv, state).map((n) => n.id), [], 'continuous wires on the power nets, no labels');
});

test('wire relations: a ladder whose return is drawn with independent ground symbols, labels or a broken rail is not a ladder', async () => {
  const {converterWireRelations} = await import('../assets/js/editor/routing-converters.js');
  const nl = withMeters(FIX.buck()), r = draw(nl), conv = findDcDcConverters(nl, {references: ['0']})[0];
  const {state} = fromJSON(r.diagram, registry), byId = new Map(state.components.map((c) => [c.id, c])), wires = new Map(state.wires.map((w) => [w.id, w]));
  const pinAt = (id, port) => { const c = byId.get(id); return transformPoint(componentPorts(registry, c).find((p) => p.id === port).offset, c.rotation ?? 0, !!c.mirror, c.position); };
  const pathOf = (id) => { const w = wires.get(id); return [endpointPosition(state, registry, w.from), ...(w.vertices ?? []), endpointPosition(state, registry, w.to)]; };
  const isGround = (id) => /ground/.test(byId.get(id)?.type ?? '');
  const good = converterWireRelations(conv, {pinAt, nets: computeNets(state, registry), pathOf, isGround});
  assert.deepEqual(good.failed, [], 'the drawn ladder satisfies the wire relations');
  // a rail with a gap
  const span = (id) => { const q = pathOf(id); return Math.abs(q.at(-1).x - q[0].x); };
  const broken = (net) => { const longest = [...net.wires].sort((a, b) => span(b) - span(a))[0]; return {...net, wires: net.wires.filter((w) => w !== longest)}; };
  const nets = computeNets(state, registry), ref = nets.find((n) => n.ports.some((p) => isGround(p.componentId)));
  const gap = converterWireRelations(conv, {pinAt, nets: nets.map((n) => (n === ref ? broken(n) : n)), pathOf, isGround});
  assert.ok(gap.failed.includes('return-rail-continuous') || gap.failed.includes('return-single-net'), JSON.stringify(gap.failed));
  // two reference symbols on the return, and a label on a power net
  const two = converterWireRelations(conv, {pinAt, nets: nets.map((n) => (n === ref ? {...n, ports: [...n.ports, {componentId: 'GND1', portId: 'p'}, {componentId: 'GND2', portId: 'p'}]} : n)), pathOf, isGround: (id) => isGround(id) || id === 'GND1' || id === 'GND2'});
  assert.ok(two.failed.includes('single-reference-symbol'));
  const labelled = converterWireRelations(conv, {pinAt, nets: nets.map((n) => (n === ref ? {...n, labels: [{name: 'x'}]} : n)), pathOf, isGround});
  assert.ok(labelled.failed.includes('no-power-labels'));
  // a return rail drawn ABOVE the ladder pins is not a return below
  const high = converterWireRelations(conv, {pinAt: (id, port) => pinAt(id, port), nets, pathOf: (id) => { const q = pathOf(id); return nets.find((n) => n === ref)?.wires.includes(id) ? q.map((p) => ({...p, y: -5000})) : q; }, isGround});
  assert.ok(high.failed.includes('return-rail-continuous'), 'a rail above the ladder: ' + JSON.stringify(high.failed));
});

test('integrated fallback: a ladder rejected by the guards leaves the generic hierarchical drawing to compete, and the reason stays in the report', () => {
  // renamed fixtures where the ladder is refused by the metrics: the generic bands are selected (buckSync, seed 1) or also refused (boost, seed 11), never lost silently
  const t1 = draw(renamed(withMeters(FIX.buckSync()), 1)).stats.hierarchyTrial;
  assert.equal(t1.selected, true);
  assert.equal(t1.converter.ladder, false);
  assert.deepEqual(t1.converter.ladderRejected, ['metrics']);
  const t2 = draw(renamed(withMeters(FIX.boost()), 11)).stats.hierarchyTrial;
  assert.equal(t2.selected, false);
  assert.deepEqual(t2.rejected, ['metrics']);
  assert.deepEqual(t2.genericRejected, ['defects', 'metrics', 'quality']);   // no longer by soundness: the visible name of a power net is not required of a hierarchical candidate
  // one attempt when the ladder wins, exactly two (ladder, then generic once) when it loses, and the diagnosis of the ladder is kept
  assert.equal(t1.attempts, 2); assert.equal(t2.attempts, 2);
  assert.equal(draw(withMeters(FIX.buck())).stats.hierarchyTrial.attempts, 1);
  assert.deepEqual(t1.converter.ladderRejected, ['metrics']);
});

test('names: a ladder keeps every signal name shown and only drops the labels of the power nets it draws with continuous wires', () => {
  for (const kind of ['buck', 'boost', 'buckBoost']) {
    const components = withMeters(FIX[kind]());
    const g = regenerateLayout(modelOf(components), {});
    assert.ok(g.ok && g.valid, kind);
    const h = g.profiles.hierarchical;
    assert.ok(h.ok && h.verdict.effective === 'hierarchical', kind);   // the netlist, the partition and the explicit names are compared per terminal by the regeneration
    assert.equal(h.differences.equal, true, kind);
    assert.deepEqual(h.differences.names, [], kind);
  }
});

test('frame: a return drawn far below the ladder is not discounted for the extra drops (the ideal rail has a design margin)', () => {
  const nl = withMeters(FIX.buck()), r = draw(nl), conv = findDcDcConverters(nl, {references: ['0']})[0];
  const ctx = {registry, netlist: {components: nl}, options: {}};
  const near = converterScore({document: r.diagram}, ctx, conv);
  const gnd = r.diagram.components.filter((c) => /ground/.test(c.type)), railY = Math.max(...gnd.map((g) => g.position.y));
  const far = JSON.parse(JSON.stringify(r.diagram));
  for (const c of far.components) if (c.position.y >= railY - 1) c.position.y += 600;
  for (const w of far.wires) w.vertices = (w.vertices ?? []).map((v) => (v.y >= railY - 1 ? {...v, y: v.y + 600} : v));
  const stretched = converterScore({document: far}, ctx, conv);
  assert.ok(stretched.frame.measured.length > near.frame.measured.length + 500, 'the stretched return really is longer');
  assert.equal(stretched.frame.ideal.length, near.frame.ideal.length, 'the ideal does not grow with the chosen height');
  assert.ok(stretched.frame.length < stretched.frame.measured.length, 'the extra length is charged, not forgiven');
});

test('non-inverting buck-boost (three switches and a diode): recognized by connectivity; the drawing keeps the circuit, and when the ladder is refused the report says why', () => {
  const nl = withMeters(FIX.buckBoostNI()), conv = findDcDcConverters(nl, {references: ['0']});
  assert.equal(conv.length, 1);
  assert.equal(conv[0].kind, 'buck-boost-noninverting');
  assert.equal(conv[0].core.inductor, 'Lx');
  const r = draw(nl), t = r.stats.hierarchyTrial;
  assert.equal(t.converter.kind, 'buck-boost-noninverting');
  assert.ok(t.selected, JSON.stringify(t.rejected));
  // the ladder of this variant no longer stops at the soundness guard (the visible names of the baseline are drawn again); when it is refused it is by the drawing metrics, and the generic bands are selected
  if (!t.converter.ladder) { assert.ok(!t.converter.ladderRejected.includes('soundness'), JSON.stringify(t.converter.ladderRejected)); assert.deepEqual(t.converter.ladderRejected, ['metrics']); }
  const g = regenerateLayout(modelOf(nl));
  assert.ok(g.ok && g.valid);
  for (const p of Object.values(g.profiles)) assert.equal(p.differences.equal, true, JSON.stringify(p.differences));
});

test('non-inverting buck-boost: four switches, two switches + two diodes; a reversed diode and two stages with different inductors are NOT it', () => {
  const find = (nl) => findDcDcConverters(nl, {references: ['0']});
  for (const [name, nl] of [['four switches', FIX.buckBoostNI4()], ['two switches + two diodes', FIX.buckBoostNI2D()], ['with meters', withMeters(FIX.buckBoostNI4())]]) {
    const c = find(nl);
    assert.equal(c.length, 1, name);
    assert.equal(c[0].kind, 'buck-boost-noninverting', name);
    assert.equal(c[0].core.inductor, 'Lx', name);
    assert.equal(c[0].core.groups.length, 2, name);
    // the connectivity, partition and names are kept by the regeneration, whatever the profile selected
    const g = regenerateLayout(modelOf(nl));
    assert.ok(g.ok && g.valid, name);
    for (const p of Object.values(g.profiles)) assert.equal(p.differences.equal, true, name + ' ' + JSON.stringify(p.differences));
    const t = draw(nl).stats.hierarchyTrial;
    assert.equal(t.converter.kind, 'buck-boost-noninverting', name);
    if (!t.selected) assert.ok(t.rejected.length > 0, name + ': a refusal always says why');
  }
  assert.notEqual(find(FIX.buckBoostNIReversed())[0]?.kind, 'buck-boost-noninverting', 'a diode reversed is not a boost half');
  assert.deepEqual(find(FIX.twoStages()), [], 'two stages with different inductors are not merged into one converter');
});

// an auxiliary branch (a snubber capacitor) on the switched node is allowed by the classifier, but it must never credit the cell: only the branch that characterized it counts
const withSnubbers = () => [...FIX.buckBoostNI2D(), {id: 'Cs1', type: 'capacitor', ports: {p: 'sa', n: '0'}, params: {C: 1e-9}}, {id: 'Cs2', type: 'capacitor', ports: {p: 'sb', n: '0'}, params: {C: 1e-9}}];
for (const [label, netlist] of [['plain', FIX.buckBoostNI2D], ['with auxiliary snubbers on both switched nodes', withSnubbers]]) test(`non-inverting buck-boost: each cell of the core needs ITS OWN shunt column between ITS two parts (one cell cannot stand for the other), ${label}`, () => {
  const conv = findDcDcConverters(netlist(), {references: ['0']})[0];
  assert.equal(conv?.kind, 'buck-boost-noninverting', 'the auxiliary branches do not stop the recognition');
  // an ideal ladder by coordinates: chain parts side by side on the rail, shunt columns under their nets
  const colOfNet = new Map(); conv.nets.forEach((n, i) => colOfNet.set(n, i * 300));
  const chainX = (e, port) => (conv.chain.find((x) => x.id === e.id).fromPort === port ? colOfNet.get(e.from) : colOfNet.get(e.to));
  const make = (shiftOf = null) => (id, port) => {
    const e = conv.chain.find((x) => x.id === id);
    if (e) return {x: chainX(e, port), y: 0};
    for (const [net, list] of Object.entries(conv.shunts)) for (const b of list) for (const [j, p] of b.entries()) if (p.id === id) {
      const x = shiftOf === id ? 9000 : colOfNet.get(net);
      return {x, y: port === p.topPort ? 100 + j * 100 : 200 + j * 100};
    }
    return {x: 0, y: 0};
  };
  const box = () => ({y0: 0, y1: 50});
  const ok = converterRelations(conv, make(), box, []);
  assert.ok(!ok.failed.includes('switched-node-between-core'), JSON.stringify(ok.failed));
  // the freewheel cell (Db) moved away: the relation fails although the other cell is fine; then the active cell (Sc) moved away
  for (const part of ['Db', 'Sc']) {
    const bad = converterRelations(conv, make(part), box, []);
    assert.ok(bad.failed.includes('switched-node-between-core'), `${part} displaced: ` + JSON.stringify(bad.failed));
  }
});
