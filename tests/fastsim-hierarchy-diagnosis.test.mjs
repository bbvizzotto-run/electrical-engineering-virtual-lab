// Why an example stays on the conventional profile: the trial of the hierarchical profile says it (`rejected`, `soundnessDetail`), never silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {fromJSON} from '../assets/js/editor/document.js';
import {analyzeWires, isLateRoutingSymbol} from '../assets/js/editor/wire-quality.js';
import {autoLayout} from '../assets/js/editor/auto-layout.js';
import {boxOf, powerPinsOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {FIX, withMeters, modelOf, renamed} from './helpers/dcdc-fixtures.mjs';

const trial = (file) => {
  const {model} = parseExample(file), m = JSON.parse(JSON.stringify(model));
  delete m.layout; delete m.wiring; delete m.drawings;
  return buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy: true}).stats.hierarchyTrial;
};

test('pv-generator-live: the visible name of a power net no longer blocks (policy of the maintainer); the candidate is refused by the metrics and quality guards, which are unchanged', () => {
  const t = trial('pv-generator-live.evlm');
  assert.equal(t.selected, false);
  assert.ok(!t.rejected.includes('soundness'), 'the names of the power nets are not what refuses it: ' + JSON.stringify(t.rejected));
  assert.ok(t.rejected.includes('metrics') && t.rejected.includes('quality'), JSON.stringify(t.rejected));
  assert.equal(t.soundnessDetail, undefined);
  assert.ok(t.candidatePenalty < t.baselinePenalty, 'the candidate has fewer defects, and is still refused by the metrics: the guards are not relaxed');
});

test('widgets-xy: a signal-only model; the candidate would add many signal labels and is refused by the metrics, not by soundness', () => {
  const t = trial('widgets-xy.evlm');
  assert.equal(t.selected, false);
  assert.ok(t.rejected.includes('labels:signal'));
  assert.equal(t.soundnessDetail, undefined);
  assert.ok(t.candidateLabels.signal > t.baselineLabels.signal);
});

test('buck-live keeps being selected (the instrumentation does not change decisions)', () => {
  const t = trial('buck-live.evlm');
  assert.equal(t.selected, true);
  assert.equal(t.soundnessDetail, undefined);
});

test('the cause is kept PER ATTEMPT: the ladder refused by the metrics and the generic refused by defects, metrics and quality each carry their own diagnosis', () => {
  const nl = renamed(withMeters(FIX.boost()), 11);
  const t = buildDiagram({model: modelOf(nl), hierarchy: true}).stats.hierarchyTrial;
  assert.equal(t.selected, false);
  assert.deepEqual(t.rejected, ['metrics']);                        // the ladder
  assert.equal(t.ladderSoundnessDetail ?? null, null, 'the ladder was sound: its refusal is the metrics, and says no soundness detail');
  assert.deepEqual(t.genericRejected, ['defects', 'metrics', 'quality']);   // the generic bands: no longer by the visible name of the power nets
  assert.equal(t.genericSoundnessDetail ?? null, null);
  assert.equal(t.attempts, 2);
});

test('names of signals and generated names stay: the candidate draws again the visible names of the baseline and keeps the identity, so these examples are no longer refused by soundness', () => {
  // before: refused by `soundness` (signal names without a label on a direct wire, generated names n5/n11 without identity). Now the soundness guard passes and what refuses them is the
  // drawing itself (defects, metrics, labels), which no change relaxes.
  for (const f of ['buck-submodel.json', 'synchronous-generators.evlm', 'inverter-motor-live.json']) {
    const t = trial(f);
    assert.equal(t.selected, false, f);
    assert.ok(t.rejected && !t.rejected.includes('soundness'), `${f}: ${JSON.stringify(t.rejected)}`);
    assert.equal(t.soundnessDetail, undefined, f);
    assert.ok(t.rejected.some(r => r === 'quality' || r === 'metrics' || r.startsWith('labels')), `${f}: ${JSON.stringify(t.rejected)}`);
  }
});

test('electrothermal inverters: both hierarchical attempts reach the quality guards without domain-geometry failure; conventional fallback stays intact', () => {
  for (const f of ['inverter-motor.json', 'inverter-motor-live.json']) {
    const g = regenerateLayout(parseExample(f).model);
    assert.ok(g.ok && g.valid, f);
    const {conventional, hierarchical} = g.profiles, t = hierarchical.trial;
    assert.equal(t.selected, false, f);
    for (const [kind, attempt] of [['generic', t], ['interface', t.interfaceTrial]]) {
      assert.ok(attempt, f + ' ' + kind);
      assert.equal(attempt.failure, null, f + ' ' + kind);
      assert.ok(attempt.rejected.includes('metrics'), f + ' ' + kind);
      assert.ok(!attempt.rejected.includes('soundness'), f + ' ' + kind);
    }
    assert.deepEqual(hierarchical.diagram, conventional.diagram, f);
    for (const p of Object.values(g.profiles)) assert.equal(p.differences.equal, true, f);
  }
});

// ---- the exemption of the power names is by TERMINAL, not by the text of the name ----
const buckLive = () => {
  const {model} = parseExample('buck-live.evlm'), m = JSON.parse(JSON.stringify(model));
  delete m.layout; delete m.wiring; delete m.drawings;
  const d = buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy: false});
  return {m, diagram: d.diagram, netlist: {components: m.netlist.components}};
};

test('power pins: only the pins on a power net of the drawn baseline are exempt; the signal pins (commands, readings, probes) are not', () => {
  const {diagram, netlist} = buckLive(), registry = createFastSimRegistry({});
  const pins = powerPinsOf(diagram, registry, netlist);
  assert.ok(pins.size > 0);
  const state = fromJSON(diagram, registry).state;
  const kindOf = (ref) => { const [id, port] = ref.split('.'); const c = state.components.find((x) => x.id === id); return c && registry.getType(c.type) && getSpec(c.type, c.params).ports.find((q) => q.id === port)?.kind; };
  for (const ref of pins) assert.ok(!String(kindOf(ref)).startsWith('signal'), `${ref} is a signal pin and is exempt`);
  for (const sig of ['KD.y', 'SX.y', 'PW1.m']) assert.equal(pins.has(sig), false, `${sig} is exempt`);
  assert.ok([...pins].some((r) => r.startsWith('L1.') || r.startsWith('S1.') || r.startsWith('C1.')) || pins.size > 2, 'the power pins are there');
});

test('power pins: a homonymous alias does not exempt the pins of another class (regression: the test is by terminal, not by the text of the name)', () => {
  const {diagram, netlist} = buckLive(), registry = createFastSimRegistry({});
  const powerNames = new Set(netlist.components.flatMap((c) => Object.entries(c.ports ?? {})).map(([, n]) => String(n)));
  assert.ok(powerNames.size > 0);
  const base = powerPinsOf(diagram, registry, netlist);
  // a converter whose set of net names contains the name that the commands and the PWM carry (a homonym of a signal net, as an alias written in another domain would be)
  const signalNet = String(netlist.components.find((c) => c.id === 'KD').ports.y), powerNet = [...base][0];
  const fake = {nets: [signalNet], reference: [], shunts: {}, chain: []};
  const withHomonym = powerPinsOf(diagram, registry, netlist, fake);
  for (const sig of ['KD.y', 'PW1.m']) assert.equal(withHomonym.has(sig), false, `${sig}: the name of a signal in the converter's set does not exempt a pin of the signal class`);
  assert.deepEqual([...withHomonym].sort(), [...base].sort(), 'nothing is promoted by the alias: ' + powerNet);
});

// ---- meters: what the catalog says about the late placement of meters ----
const FAST_WITH_METERS = ['filtros-medicao.evlm', 'motor-afundamento-emt.evlm', 'nlss-dc-motor-coulomb.evlm', 'nlss-pendulum.evlm', 'pendulum-observer.evlm', 'pv-generator.evlm', 'rl-pi.evlm', 'distribution-feeder.evlm'];
test('meters: the FINAL drawing of every fast catalog example with meters has no wire through a meter, no pin on a wire and no body overlap; selection or refusal of the hierarchy is reported with it', () => {
  const registry = createFastSimRegistry({});
  for (const file of FAST_WITH_METERS) {
    const {model} = parseExample(file), m = JSON.parse(JSON.stringify(model));
    delete m.layout; delete m.wiring; delete m.drawings;
    assert.ok((m.netlist?.components ?? []).some((c) => /(meter|sensor)$/.test(c.type) || c.type === 'probe'), `${file} has meters or probes`);
    for (const hierarchy of [false, true]) {
      const r = buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy}), {state} = fromJSON(r.diagram, registry);
      const bodyOf = (c) => { const s = getSpec(c.type, c.params), b = boxOf(c, {W: s.W, H: s.bodyH ?? s.H}); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
      const q = analyzeWires(state, registry, {bodyOf});   // measured on the drawing that comes out, not on an intermediate statistic
      const meters = new Set(state.components.filter((c) => isLateRoutingSymbol(registry, c) && !registry.getType(c.type).netLabel).map((c) => c.id));
      const where = `${file} (hierarchy ${hierarchy}, ${hierarchy ? (r.stats.hierarchyTrial?.selected ? 'hierarchical selected' : 'conventional kept: ' + (r.stats.hierarchyTrial?.rejected ?? 'not evaluated')) : 'conventional'})`;
      assert.deepEqual(q.throughBody.filter((x) => meters.has(x.component)), [], `${where}: wires through meter bodies`);
      assert.deepEqual(q.pinsOnWire, [], `${where}: pins on wires`);
      assert.deepEqual(q.bodyOverlaps, [], `${where}: body overlaps`);
    }
  }
});

test('per-phase clock of the hierarchy trial: off by default (no phaseMs, same drawing), on when asked (phases of the trial, non-negative)', () => {
  const {model} = parseExample('buck-live.evlm'), build = (phaseTimes) => {
    const m = JSON.parse(JSON.stringify(model)); delete m.layout; delete m.wiring; delete m.drawings;
    return buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy: true, phaseTimes});
  };
  const off = build(false), on = build(true);
  assert.equal(off.stats.hierarchyTrial.phaseMs, undefined, 'no clock unless asked');
  const ph = on.stats.hierarchyTrial.phaseMs;
  assert.deepEqual(Object.keys(ph).sort(), ['lateRepair', 'refine', 'route', 'soundness', 'textRepair']);
  for (const [k, v] of Object.entries(ph)) assert.ok(Number.isFinite(v) && v >= 0, `${k}: ${v}`);
  assert.deepEqual(on.stats.hierarchyTrial.selected, off.stats.hierarchyTrial.selected);
  assert.equal(JSON.stringify(on.diagram), JSON.stringify(off.diagram), 'measuring does not change the drawing');
});

test('anchorNames: a generated name (n1) is kept in the document without a label only when asked; a user name always is', () => {
  const registry = createFastSimRegistry({});
  const netlist = {components: [{id: 'V1', type: 'vdc', params: {V: '5'}, ports: {p: 'vin', n: '0'}}, {id: 'R1', type: 'resistor', params: {R: '1k'}, ports: {p: 'vin', n: 'n1'}}, {id: 'C1', type: 'capacitor', params: {C: '1u'}, ports: {p: 'n1', n: '0'}}]};
  const names = (anchorNames) => autoLayout({registry, netlist, options: {anchorNames, groundTypes: {electrical: 'ground'}}}).document.netNames.map(x => x.name).sort();
  assert.deepEqual(names([]), ['vin'], 'a generated name is not anchored by default');
  assert.deepEqual(names(['n1']), ['n1', 'vin'], 'asked: anchored at its pin, with no label');
});
