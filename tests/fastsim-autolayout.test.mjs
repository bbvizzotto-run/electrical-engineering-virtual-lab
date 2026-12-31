// Shared auto-layout (assets/js/editor/auto-layout.js) through the FastSim adapter: connectivity, incremental edits, wires round trip, metrics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { textZones } from '../assets/js/editor/late-labels.js';
import { fromJSON, computeNets, componentPorts, transformPoint } from '../assets/js/editor/document.js';
import { widgetOrderKeys, boxOf, layoutMetrics, layoutMetricsByClass, portClass, bodyOverlaps, compareLayoutQuality, hierarchyGroup, hierarchyPenalty, hierarchyStatChecks, hierarchyAnchorShift, hierarchySignature, hierarchyNameChecks, HIERARCHY_SIGNAL_LABELS, HIERARCHY_INTERFACE_LABELS } from '../assets/js/editor/auto-layout.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { createFastSimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { parseExample } from './helpers/fastsim-examples.mjs';
import { parseModelText, printModelText, mergeTextIntoModel, sameTopology } from '../assets/js/fastsim/text-model.js';

const ex = (n) => JSON.parse(readFileSync(new URL(`../experiments/fast-sim/examples/${n}.json`, import.meta.url), 'utf8'));
const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
const log = (...a) => console.log('  [metrics]', ...a);
/** Names that the drawing carries for its nets: the label components and the names kept apart from the drawing (`netNames`). */
const namesOfDiagram = (diagram, subs = {}) => { const reg = createFastSimRegistry(subs), nets = computeNets(fromJSON(diagram, reg).state, reg); return { labels: new Set(nets.flatMap((n) => n.labels.map((l) => l.name))), kept: new Set(nets.flatMap((n) => n.names)), all: new Set(nets.flatMap((n) => [...n.labels.map((l) => l.name), ...n.names])) }; };

/** Rebuilds a diagram from the netlist alone (positions dropped) and checks it against the netlist with the editor's own connectivity. */
function rebuild(model, router = 'grid') {
  const text = printModelText(model);
  const parsed = parseModelText(text);
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  delete parsed.model.layout;
  const subs = parsed.model.submodels;
  const r = buildDiagram({ model: parsed.model, subs, router });
  const reg = createFastSimRegistry(subs);
  const { state } = fromJSON(r.diagram, reg);
  assert.ok(sameTopology(toNetlist({ diagram: r.diagram }, reg), parsed.model.netlist), 'diagram netlist == text netlist');
  assert.deepEqual(bodyOverlaps(state, reg, sizeOf, 0), [], 'no overlapping component bodies');
  return { r, state, reg, metrics: layoutMetrics(state, reg), parsed };
}

test('examples rebuilt from their netlists keep the connectivity (both routers)', () => {
  for (const name of ['inverter-motor', 'buck-submodel']) {
    for (const router of ['grid', 'pair']) {
      const t = Date.now();
      const { r, metrics } = rebuild(ex(name), router);
      log(name, router, JSON.stringify({ ms: Date.now() - t, comps: r.diagram.components.length, labels: r.stats.labelsAdded, ...metrics }), r.warnings.length ? `warnings=${r.warnings.length}` : '');
    }
  }
  const t = parseExample('rl-pi.evlm'); delete t.model.layout;
  const { metrics } = (() => { const r = buildDiagram({ model: t.model }); const reg = createFastSimRegistry({}); return { metrics: layoutMetrics(fromJSON(r.diagram, reg).state, reg) }; })();
  log('rl-pi (text only)', JSON.stringify(metrics));
});

/** Seeded random small netlists: electrical meshes with a reference net and a signal chain with fan-out and feedback. */
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function randomNetlist(seed) {
  const rnd = lcg(seed), pick = (a) => a[Math.floor(rnd() * a.length)];
  const comps = [], nets = ['0', 'a', 'b', 'c', 'd'].slice(0, 3 + Math.floor(rnd() * 3));
  const nE = 2 + Math.floor(rnd() * 5);
  for (let i = 0; i < nE; i++) {
    const type = pick(['resistor', 'inductor', 'capacitor', 'resistor']);
    const p = pick(nets); let n = pick(nets); if (n === p) n = nets[(nets.indexOf(p) + 1) % nets.length];
    comps.push({ id: `E${i + 1}`, type, params: {}, ports: { p, n } });
  }
  comps.push({ id: 'V1', type: 'vdc', params: {}, ports: { p: nets[1], n: '0' } });
  const nS = 2 + Math.floor(rnd() * 5), outs = [];
  for (let i = 0; i < nS; i++) {
    const type = pick(['gain', 'integrator', 'saturation', 'gain']);
    const u = outs.length && rnd() < 0.8 ? pick(outs) : `s_in${i}`;
    const y = `s${i + 1}`; outs.push(y);
    comps.push({ id: `B${i + 1}`, type, params: {}, ports: { u, y } });
  }
  if (rnd() < 0.5) comps.push({ id: 'PRB1', type: 'probe', params: { name: 'x' }, ports: { u: pick(outs) } });
  return { components: comps };
}
test('random small netlists (seeded): the diagram reproduces the connectivity, no overlaps', () => {
  const sum = { grid: { crossings: 0, length: 0, bends: 0, labels: 0 }, pair: { crossings: 0, length: 0, bends: 0, labels: 0 } };
  for (const router of ['grid', 'pair']) for (let seed = 1; seed <= 25; seed++) {
    const netlist = randomNetlist(seed);
    const r = buildDiagram({ model: { netlist }, router });
    const reg = createFastSimRegistry({});
    const { state } = fromJSON(r.diagram, reg);
    assert.ok(sameTopology(toNetlist({ diagram: r.diagram }, reg), toNetlist({ netlist }, reg)), `seed ${seed} ${router}`);
    assert.deepEqual(bodyOverlaps(state, reg, sizeOf, 0), [], `seed ${seed} ${router}`);
    const m = layoutMetrics(state, reg);
    for (const k of ['crossings', 'length', 'bends']) sum[router][k] += m[k];
    sum[router].labels += r.stats.labelsAdded;
  }
  log('25 random netlists', JSON.stringify(sum));
});

test('incremental edit in the text keeps unchanged components and nets', () => {
  const m = ex('buck-submodel');
  const text = printModelText(m);
  const edited = text.replace('  end\n  post', "    PRB9 = probe(u=vo, name='extra')\n    G9 = gain(u=vo, y=extra9, K=2)\n  end\n  post");
  assert.notEqual(edited, text);
  const r = mergeTextIntoModel(m, parseModelText(edited));
  assert.equal(r.mode, 'relaid'); assert.equal(r.layout.placed, 2);
  const before = new Map(m.diagram.components.map((c) => [c.id, c])), after = new Map(r.model.diagram.components.map((c) => [c.id, c]));
  for (const [id, c] of before) { if (c.type.includes('label')) continue; const a = after.get(id); if (!a) continue; assert.deepEqual([a.position, a.rotation, a.mirror], [c.position, c.rotation, c.mirror], id); }
  assert.ok(after.has('PRB9') && after.has('G9'));
  // wires of untouched nets are the same objects (ids and geometry)
  const wires = new Map(r.model.diagram.wires.map((w) => [w.id, JSON.stringify(w)]));
  const kept = m.diagram.wires.filter((w) => wires.get(w.id) === JSON.stringify(w)).length;
  log('incremental: wires kept', kept, 'of', m.diagram.wires.length, 'after', r.model.diagram.wires.length, JSON.stringify(r.layout));
  assert.ok(kept >= m.diagram.wires.length - 6, 'only the nets of the changed pins are re-routed');
  // removing a component again
  const r2 = mergeTextIntoModel(r.model, parseModelText(text));
  assert.ok(!r2.model.diagram.components.some((c) => c.id === 'PRB9'));
  assert.ok(sameTopology(toNetlist(r2.model, createFastSimRegistry(r2.model.submodels)), toNetlist(m, createFastSimRegistry(m.submodels))));
  // a text-only model gets a diagram
  const g = mergeTextIntoModel(null, parseExample('rl-pi.evlm'));
  assert.equal(g.mode, 'generated'); assert.ok(g.model.diagram.wires.length > 0);
  assert.equal(g.model.diagram.components.find((c) => c.id === 'Vs').position.x, 100, 'layout of the text is kept');
});

test('wires section: default printing has none; printing with wires round-trips the drawing exactly', () => {
  for (const name of ['buck-submodel', 'inverter-motor']) {
    const m = ex(name);
    assert.ok(!/^\s*wires\s*$/m.test(printModelText(m)));
    const text = printModelText(m, { wires: true });
    assert.ok(/^\s*wires\s*$/m.test(text));
    const p = parseModelText(text);
    assert.ok(p.ok, JSON.stringify(p.errors));
    const r = mergeTextIntoModel(null, p);
    assert.equal(r.mode, 'generated');
    const key = (x) => JSON.stringify(x), byId = (a) => new Map(a.map((x) => [x.id, key(x)]));
    assert.deepEqual([...byId(r.model.diagram.wires)].sort(), [...byId(m.diagram.wires)].sort());
    assert.deepEqual([...byId(r.model.diagram.junctions)].sort(), [...byId(m.diagram.junctions)].sort());
    const pos = (d) => d.components.map((c) => `${c.id}@${c.position.x},${c.position.y},${c.rotation},${c.mirror},${key(c.params)}`).sort();
    // compare with the document as opened (fromJSON completes the parameters of the saved components)
    assert.deepEqual(pos(r.model.diagram), pos(fromJSON(m.diagram, createFastSimRegistry(m.submodels ?? {})).toJSON()));
    assert.equal(r.layout.netsRouted, 0, 'nothing re-routed');
    assert.equal(printModelText(r.model, { wires: true }), printModelText(parseModelText(printModelText(r.model, { wires: true })).model && r.model, { wires: true }));
  }
  // syntax error in the wires section is reported with line and column
  const bad = parseModelText('model m\n  wires\n    W1 from a to\n  end\nend\n');
  assert.ok(!bad.ok && bad.errors[0].line === 3);
});

test('net-label stubs may turn the label (90/270) so the wire leaves its pin straight, without a U detour', () => {
  const p = parseModelText(printModelText(ex('inverter-motor'))); delete p.model.layout;
  const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', priority: false });   // isolates the label rule from the class priorities
  const labels = new Set(r.diagram.components.filter((c) => /label|goto|from/.test(c.type)).map((c) => c.id));
  const stubs = r.diagram.wires.filter((w) => labels.has(w.from.componentId) || labels.has(w.to.componentId));
  const bent = stubs.filter((w) => (w.vertices ?? []).length).length;
  assert.ok(r.diagram.components.some((c) => labels.has(c.id) && (c.rotation === 90 || c.rotation === 270)), 'some label is turned');
  assert.ok(bent <= 18, `label wires with bends: ${bent} (was 21 with the old rotation penalty)`);
});

test('auto-layout orients real components (rotation / mirror) only when it does not worsen the layout; orient:false disables it', () => {
  let better = 0;
  for (const name of ['inverter-motor', 'buck-submodel']) {
    const p = parseModelText(printModelText(ex(name))); delete p.model.layout;
    const reg = createFastSimRegistry(p.model.submodels);
    const run = (orient) => {
      const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', orient });
      return { r, m: layoutMetrics(fromJSON(r.diagram, reg).state, reg) };
    };
    const a = run(true), b = run(false);
    const cmp = compareLayoutQuality(a.r.stats.quality, b.r.stats.quality);
    assert.ok(cmp <= 0, `${name}: ${a.r.stats.quality} vs ${b.r.stats.quality}`);
    if (cmp < 0) better++;
    const real = (r) => r.diagram.components.filter((c) => !/label|goto|from|ground/.test(c.type));
    assert.ok(real(b.r).every((c) => !c.mirror), `${name}: orient:false keeps mirror=false`);
    assert.deepEqual(bodyOverlaps(fromJSON(a.r.diagram, reg).state, reg, sizeOf, 0), []);
  }
  assert.ok(better >= 1, 'at least one example improves');
});

test('domain policy: mechanical shafts stay straight and power labels decrease relative to the legacy single-class router', () => {
  const p = parseModelText(printModelText(ex('inverter-motor'))); delete p.model.layout;
  const reg = createFastSimRegistry(p.model.submodels);
  const run = (priority) => { const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', priority }); return layoutMetricsByClass(fromJSON(r.diagram, reg).state, reg); };
  const a = run(true), b = run(false);
  assert.equal(a.classes.mechanical.bends, 0);
  assert.equal(a.labels.mechanical ?? 0, 0);
  assert.ok((a.labels.power ?? 0) < (b.labels.power ?? 0), JSON.stringify({new:a.labels, legacy:b.labels}));
  for (const [pair,count] of Object.entries(a.crossings)) if (pair.includes('mechanical') || pair === 'power-thermal') assert.equal(count,0,pair);
  log('domain comparison', JSON.stringify({new:a,legacy:b}));
  assert.equal(portClass({ kind: 'electrical', domain: 'electrical' }), 'power');
  assert.equal(portClass({ kind: 'electrical', domain: 'thermal' }), 'thermal');
  assert.equal(portClass({ kind: 'signal-in', domain: 'signal' }), 'signal');
});

test('buck-live uses a shared local label cluster, keeps topology and meets the bend ceiling', () => {
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring;
  const subs=model.submodels??{},reg=createFastSimRegistry(subs);
  const r=buildDiagram({model,subs});
  assert.ok(r.stats.hybridNets>=1,'at least one net uses a local wired cluster');
  assert.ok(r.stats.labelsAdded<=12);
  assert.ok(r.stats.bends<=14);
  assert.equal(r.stats.crossings,0);
  assert.equal(r.stats.pinsOnWire,0);
  // The adapter canonicalizes structural defaults on widget models. Compare both
  // reconstructed netlists, so the check isolates the routing policy from normalization.
  const legacy=buildDiagram({model,subs,priority:false});
  assert.ok(sameTopology(toNetlist({diagram:r.diagram},reg),toNetlist({diagram:legacy.diagram},reg)));
});

test('a body that touches the line of a shaft does not block it: the shaft is placed clear and drawn straight', () => {
  const { model } = parseExample('motor-afundamento-emt.evlm');
  delete model.layout; delete model.wiring;
  const r = buildDiagram({ model });
  assert.deepEqual(r.warnings, []);
  assert.equal(r.stats.shaftsOpen, 0);
  assert.equal(r.stats.defects.reduce((a, b) => a + b, 0), 0, JSON.stringify(r.stats.defects));
});

test('placed components: a net named by the user keeps its name in the drawing', () => {
  const { model } = parseExample('maquina-rede-falta-rms.evlm');
  delete model.wiring;
  const r = buildDiagram({ model });
  assert.equal(r.stats.placed, 0);
  assert.equal(r.stats.namesLost, 0);
  const names = namesOfDiagram(r.diagram).all;
  for (const name of ['b1', 'b2']) assert.ok(names.has(name), name);
});

/** Shafts of a diagram: crossings by class, corners of the mechanical wires and the errors. */
const shaftFacts = (r, subs = {}) => {
  const m = layoutMetricsByClass(fromJSON(r.diagram, createFastSimRegistry(subs)).state, createFastSimRegistry(subs));
  return { crossed: Object.entries(m.crossings).filter(([pair]) => pair.includes('mechanical')), bends: m.classes.mechanical?.bends ?? 0, errors: r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code) };
};
test('a shaft without a gearbox that cannot be straight (three pins, or positions out of line) is an error, never a bent shaft that is accepted', () => {
  const c = (id, type, ports, params = {}) => ({ id, type, params, ports });
  const shaft = (...more) => buildDiagram({ model: { netlist: { components: [c('J1', 'inertia', { p: 's' }), c('J2', 'inertia', { p: 's' }), c('TQ', 'constant', { y: 'u' }), ...more] } } });
  assert.deepEqual(shaftFacts(shaft(c('SH', 'shaft_torque', { p: 's', u: 'u' }))).errors, ['shaft-impossible']);
  // the same three parts in line, through the second pin of the torque
  const through = buildDiagram({ model: { netlist: { components: [c('J1', 'inertia', { p: 's' }), c('J2', 'inertia', { p: 's2' }), c('TQ', 'constant', { y: 'u' }), c('SH', 'shaft_torque', { p: 's', p2: 's2', u: 'u' })] } } });
  assert.deepEqual(shaftFacts(through), { crossed: [], bends: 0, errors: [] });
  // the RMS examples: drawn again without their wires, and with the inertia out of the line of the shaft there is no valid drawing
  for (const name of ['motor-afundamento-rms.evlm', 'maquina-rede-falta-rms.evlm']) {
    const { model } = parseExample(name);
    delete model.wiring;
    assert.deepEqual(shaftFacts(buildDiagram({ model })), { crossed: [], bends: 0, errors: [] }, name);
    model.layout.JG.y -= 70;
    assert.deepEqual(shaftFacts(buildDiagram({ model })).errors, ['shaft-impossible'], name);
    delete model.layout;
    assert.deepEqual(shaftFacts(buildDiagram({ model })), { crossed: [], bends: 0, errors: [] }, `${name}, placed automatically`);
  }
});
test('gearboxes: three shafts and a closed ring are drawn, with corners only in their own shafts and nothing across a shaft', () => {
  const c = (id, type, ports, params = {}) => ({ id, type, params, ports });
  const gears = {
    split: [c('G', 'gearbox', { p: 'a', n: 'b', q: 'c' }, { angle: 'split' }), c('J1', 'inertia', { p: 'a' }), c('J2', 'inertia', { p: 'b' }), c('J3', 'inertia', { p: 'c' })],
    planetary: [c('G', 'gearbox', { p: 'a', n: 'b', q: 'c' }, { angle: 'planetary' }), c('J1', 'inertia', { p: 'a' }), c('J2', 'inertia', { p: 'b' }), c('J3', 'inertia', { p: 'c' })],
    ring: [c('G1', 'gearbox', { p: 'a', n: 'd' }, { angle: '90' }), c('G2', 'gearbox', { p: 'a', n: 'b' }, { angle: '90' }), c('G3', 'gearbox', { p: 'c', n: 'd' }, { angle: '90' }), c('G4', 'gearbox', { p: 'c', n: 'b' }, { angle: '90' })],
    shared: [c('G', 'gearbox', { p: 'a', n: 'b' }), c('J1', 'inertia', { p: 'a' }), c('J2', 'inertia', { p: 'a' }), c('J3', 'inertia', { p: 'b' })],
  };
  for (const [name, components] of Object.entries(gears)) {
    const f = shaftFacts(buildDiagram({ model: { netlist: { components } } }));
    assert.deepEqual([f.crossed, f.errors], [[], []], name);
    if (name === 'split' || name === 'planetary') assert.equal(f.bends, 0, name);
  }
  // given positions out of line: the gearbox turns the shaft
  const netlist = { components: [c('G', 'gearbox', { p: 'a', n: 'b' }), c('J1', 'inertia', { p: 'b' })] }, layout = { G: { x: 0, y: 0 }, J1: { x: 200, y: 100 } };
  const f = shaftFacts(buildDiagram({ model: { netlist, layout } }));
  assert.ok(f.bends > 0); assert.deepEqual(f.errors, []);
});

test('a net named by the user keeps its name without a label: the name is kept apart from the drawing, and the connections are the same', () => {
  const part = (id, type, ports) => ({ id, type, params: {}, ports });
  for (const extra of [[], [part('R2', 'resistor', { p: 'BUS_USER', n: '0' })]]) {
    const netlist = { components: [part('V1', 'vdc', { p: 'BUS_USER', n: '0' }), part('R1', 'resistor', { p: 'BUS_USER', n: '0' }), ...extra, part('GND1', 'ground', { p: '0' })] };
    const layout = { V1: { x: 0, y: 0, rotation: 90 }, R1: { x: 100, y: 0, rotation: 90 }, ...(extra.length ? { R2: { x: 200, y: 0, rotation: 90 } } : {}) };
    const r = buildDiagram({ model: { netlist, layout } }), reg = createFastSimRegistry({}), back = toNetlist({ diagram: r.diagram }, reg);
    assert.ok(sameTopology(back, toNetlist({ netlist }, reg)));
    const names = namesOfDiagram(r.diagram);
    assert.ok(names.kept.has('BUS_USER'), 'the name is in the document');
    if (!extra.length) assert.equal(r.diagram.components.filter((c) => c.type === 'label').length, 0, 'a net of two pins keeps its name without a label');
    assert.equal(r.diagnostics.find((d) => d.code === 'net-names-lost'), undefined);
    if (!extra.length) assert.equal(r.stats.namesLost, 0);   // a named net of three pins may still prefer a label to a branch (what the choice of the drawing weighs)
    // the text written from the drawing gives the name back
    const text = printModelText({ name: 't', diagram: r.diagram, submodels: {} });
    assert.ok(text.includes('BUS_USER'), text);
  }
});

test('long names are kept whole and the text written from the drawing gives back the same nets (two names with the same beginning stay apart)', () => {
  const part = (id, type, ports, params = {}) => ({ id, type, params, ports });
  const A = 'bus_test_name_long_123456789', B = 'bus_test_name_long_1234abcdef';
  const netlist = { components: [part('V1', 'vdc', { p: A, n: '0' }, { V: '10' }), part('R1', 'resistor', { p: A, n: B }, { R: '1' }), part('R2', 'resistor', { p: B, n: '0' }, { R: '1' }), part('GND1', 'ground', { p: '0' })] };
  const layout = { V1: { x: 0, y: 0, rotation: 90 }, R1: { x: 100, y: 0 }, R2: { x: 200, y: 0, rotation: 90 }, GND1: { x: 100, y: 100 } };
  const r = buildDiagram({ model: { netlist, layout } });
  assert.equal(r.diagnostics.find((d) => d.code === 'net-names-lost'), undefined);
  assert.deepEqual([...namesOfDiagram(r.diagram).all].sort(), [A, B].sort());
  const text = printModelText({ name: 't', diagram: r.diagram, submodels: {} });
  assert.ok(text.includes(A) && text.includes(B), text);
  const back = parseModelText(text);
  assert.ok(back.ok, JSON.stringify(back.errors));
});

test('names of any length are kept whole (64, 65 and 200 characters), also on nets of two pins, and two names with the same beginning stay apart', () => {
  const part = (id, type, ports, params = {}) => ({ id, type, params, ports });
  for (const length of [64, 65, 200]) {
    const A = 'a'.repeat(length - 1) + 'x', B = 'a'.repeat(length - 1) + 'y';
    const netlist = { components: [part('V1', 'vdc', { p: A, n: '0' }, { V: '10' }), part('R1', 'resistor', { p: A, n: B }, { R: '1' }), part('R2', 'resistor', { p: B, n: '0' }, { R: '1' }), part('GND1', 'ground', { p: '0' })] };
    const layout = { V1: { x: 0, y: 0, rotation: 90 }, R1: { x: 100, y: 0 }, R2: { x: 200, y: 0, rotation: 90 }, GND1: { x: 100, y: 100 } };
    const r = buildDiagram({ model: { netlist, layout } });
    assert.equal(r.diagnostics.find((d) => d.code === 'net-names-lost'), undefined, String(length));
    assert.equal(r.stats.namesLost, 0);
    assert.deepEqual([...namesOfDiagram(r.diagram).all].sort(), [A, B], String(length));
    const text = printModelText({ name: 't', diagram: r.diagram, submodels: {} });
    assert.ok(text.includes(`p=${A}`) || text.includes(A), String(length));
    assert.ok(text.includes(B), String(length));
    const back = parseModelText(text);
    assert.ok(back.ok, JSON.stringify(back.errors));
  }
});

test('buck-live keeps the net names vin and vo without a label for them: no extra labels, crossings or bends against the drawing without names', () => {
  const { model } = parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring;
  const r = buildDiagram({ model, subs: model.submodels ?? {} });
  assert.equal(r.diagnostics.find((d) => d.code === 'net-names-lost'), undefined);
  const names = namesOfDiagram(r.diagram);
  for (const name of ['vin', 'vo']) assert.ok(names.all.has(name), name);
  assert.ok(r.stats.labelsAdded <= 12);
  assert.equal(r.stats.crossings, 0);
  // the names do not cost the drawing anything: the labels, wires and bends are the ones of the same drawing read without the names
  const text = printModelText(model);
  const anon = parseModelText(text.replace(/\bvin\b/g, 'n91').replace(/\bvo\b/g, 'n92')).model;
  delete anon.layout; delete anon.wiring;
  const plain = buildDiagram({ model: anon, subs: anon.submodels ?? {} });
  assert.deepEqual([r.stats.crossings, r.stats.bends, r.stats.labelsAdded], [plain.stats.crossings, plain.stats.bends, plain.stats.labelsAdded]);
});

test('the same netlist always gives the same drawing, byte by byte, within the search budget', () => {
  for (const name of ['buck-live.evlm', 'pv-boost-mrac.evlm', 'dab-battery.json']) {
    const run = () => { const { model } = parseExample(name); delete model.layout; delete model.wiring; return buildDiagram({ model, subs: model.submodels ?? {} }); };
    const a = run(), b = run();
    assert.equal(JSON.stringify(a), JSON.stringify(b), name);
    assert.ok(a.stats.expansions > 0 && a.stats.expansions < 2e6, `${name}: ${a.stats.expansions}`);
  }
});

test('every layout notice has a text in the three languages', () => {
  const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const [code, names] of [['shaft-impossible', ['count', 'details', 'components']], ['domain-impossible', ['count', 'details', 'components']], ['irregular-drawing', ['count', 'details', 'components']], ['net-names-lost', ['count', 'names']]]) {
    const text = locales[lang][`layout.${code}`];
    assert.ok(text, `${lang} ${code}`);
    for (const name of names) assert.ok(text.includes(`{${name}}`), `${lang} ${code} {${name}}`);
  }
});


// First experimental hierarchy profile: no placement/region is reinterpreted,
// and the baseline remains the default until the visual validation is complete.
test('hierarchy: physical port semantics, widget roles and interfaces', () => {
  const e = {kind:'electrical',domain:'electrical'}, m = {kind:'electrical',domain:'mechanical'},
    t = {kind:'electrical',domain:'thermal'}, signal = {kind:'signal-in',domain:'real'};
  assert.equal(hierarchyGroup([e,m,signal]), 'interface');
  assert.equal(hierarchyGroup([e,t,signal]), 'power');
  assert.equal(hierarchyGroup([t,signal]), 'thermal');
  assert.equal(hierarchyGroup([m,signal]), 'mechanical');
  assert.equal(hierarchyGroup([signal]), 'control');
  assert.equal(hierarchyGroup([signal],'widget-result'), 'widget-result');
  assert.equal(hierarchyGroup([signal],'widget-control'), 'widget-control');
  assert.equal(hierarchyGroup([{kind:'any'}]), null);
  const groups = new Map([['W','widget-control'],['R','widget-result'],['P','power'],['M','mechanical'],['T','thermal'],['C','control']]);
  const placements = [...groups.keys()].map((id,i)=>({id,position:{x:[0,100,0,100,0,0][i],y:[300,300,0,0,100,200][i]},rotation:0,mirror:false}));
  const size = () => ({W:20,H:20});
  assert.equal(hierarchyPenalty(placements,groups,size),0);
  // Widgets above the plant/control, or on the wrong side, are no longer preferred.
  for (const [id, axis, value] of [['W','y',-100],['R','y',150],['W','x',200],['M','y',400]]) {
    const moved=structuredClone(placements);
    moved.find(p=>p.id===id).position[axis]=value;
    assert.ok(hierarchyPenalty(moved,groups,size)>0,id);
  }
  // Mechanical must also precede widgets in models with no control or electrical domain.
  const mechAndWidget=placements.filter(p=>['M','R'].includes(p.id));
  assert.equal(hierarchyPenalty(mechAndWidget,groups,size),0);
  mechAndWidget.find(p=>p.id==='R').position.y=-100;
  assert.equal(hierarchyPenalty(mechAndWidget,groups,size),1);
});
test('hierarchy: buck-live trial improves order without worsening baseline, deterministic and same pin partition', () => {
  const {model} = parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const subs=model.submodels??{}, reg=createFastSimRegistry(subs);
  const before=buildDiagram({model,subs}), after=buildDiagram({model,subs,hierarchy:true});
  const trial=after.stats.hierarchyTrial;
  assert.ok(trial?.selected,JSON.stringify(trial));
  assert.equal(trial.interfaceTrial,undefined,'the accepted original candidate never incurs another search');
  assert.equal(trial.candidatePenalty,0);
  assert.ok(trial.candidatePenalty<trial.baselinePenalty);
  const pos=id=>after.diagram.components.find(c=>c.id===id).position;
  const controls=['KD','SX'], results=['DV','DI','GV','SCV','SCI'];
  const lowerRow=[...controls,...results];
  assert.ok(Math.max(...['V1','Q1','D1','L1','C1','R1','R2'].map(id=>pos(id).y))<pos('PW1').y);
  assert.ok(lowerRow.every(id=>pos(id).y>pos('PW1').y));
  assert.ok(Math.max(...controls.map(id=>pos(id).x))<Math.min(...results.map(id=>pos(id).x)));
  assert.deepEqual(after.diagram,buildDiagram({model,subs,hierarchy:true}).diagram);
  for(const k of ['crossings','bends','uTurns','namesLost']) assert.ok(after.stats[k]<=before.stats[k],k);
  assert.ok(after.stats.defects.every((n,i)=>n<=before.stats.defects[i]));
  assert.deepEqual(after.stats.domainViolations,[]);
  // Independent semantic comparison: include every actual terminal from the
  // original netlist, even those omitted by a diagram writer as unconnected.
  const original=toNetlist({netlist:model.netlist},reg);
  const isRef = n => ['0','gnd','GND'].includes(String(n));
  const grounds = new Set(['ground','mech_ground','thermal_ground']);
  const pins = original.components.filter(c=>!grounds.has(c.type)).flatMap(c=>Object.keys(c.ports??{}).map(p=>[c.id,p]));
  function signature(nl) {
    const byId=new Map(nl.components.map(c=>[c.id,c])), groups=new Map();
    const refs=new Set(nl.components.filter(c=>grounds.has(c.type)).flatMap(c=>Object.values(c.ports??{})));
    for(const [id,p] of pins) {
      const ref=id+'.'+p, n=byId.get(id)?.ports?.[p];
      const key=n===undefined?'open:'+ref:(isRef(n)||refs.has(n))?'ref':'net:'+n;
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(ref);
    }
    return [...groups].map(([k,v])=>(k==='ref'?'ref:':'')+v.sort().join(' ')).sort();
  }
  const actual=toNetlist({diagram:after.diagram},reg);
  assert.deepEqual(signature(actual),signature(original));
  assert.ok(sameTopology(actual,toNetlist({diagram:before.diagram},reg)));
  assert.deepEqual(after.diagnostics,before.diagnostics);
  assert.deepEqual(bodyOverlaps(fromJSON(after.diagram,reg).state,reg,sizeOf,0),[]);
});
test('hierarchy: explicit placements and incremental diagrams never run the profile', () => {
  const {model}=parseExample('buck-live.evlm');
  const subs=model.submodels??{};
  const withLayout=buildDiagram({model,subs,hierarchy:true});
  assert.equal(withLayout.stats.hierarchyTrial,undefined);
  assert.deepEqual(withLayout.diagram,buildDiagram({model,subs}).diagram);
  delete model.layout; delete model.wiring; delete model.drawings;
  const previous=buildDiagram({model,subs}).diagram;
  const cameBack=buildDiagram({model,subs,previous,hierarchy:true});
  assert.equal(cameBack.stats.hierarchyTrial,undefined);
  assert.deepEqual(cameBack.diagram,buildDiagram({model,subs,previous}).diagram);
});

test('hierarchy: a less legible trial leaves the conventional drawing unchanged', () => {
  const {model}=parseExample('widgets-xy.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const subs=model.submodels??{};
  const baseline=buildDiagram({model,subs}), candidate=buildDiagram({model,subs,hierarchy:true});
  assert.ok(candidate.stats.hierarchyTrial);
  assert.equal(candidate.stats.hierarchyTrial.selected,false);
  assert.equal(candidate.stats.hierarchyTrial.interfaceTrial,undefined,'signal-only models never run the physical-interface trial');
  assert.ok(candidate.stats.hierarchyTrial.rejected.length>0);   // the measure that stopped it is named
  assert.deepEqual(candidate.diagram,baseline.diagram);
});

test('hierarchy: already ordered drawings skip the candidate, with no extra routing', () => {
  for (const file of ['dab-battery.json','rectifier-12-pulse-scr.json']) {
    const {model}=parseExample(file);
    delete model.layout; delete model.wiring; delete model.drawings;
    const subs=model.submodels??{};
    const baseline=buildDiagram({model,subs}), candidate=buildDiagram({model,subs,hierarchy:true});
    assert.deepEqual(candidate.stats.hierarchyTrial,{selected:false,baselinePenalty:0,candidatePenalty:null,skipped:'ordered'},file);
    assert.deepEqual(candidate.diagram,baseline.diagram,file);
    assert.equal(candidate.stats.expansions,baseline.stats.expansions,file+': no candidate routing');
  }
});

test('hierarchy: no names are lost, before or after the profile (buck-live vin, vo)', () => {
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const subs=model.submodels??{};
  const lostOf = r => r.diagnostics.filter(d=>d.code==='net-names-lost').flatMap(d=>d.params.names.split(', ')).sort();
  const before=buildDiagram({model,subs}), after=buildDiagram({model,subs,hierarchy:true});
  assert.ok(after.stats.hierarchyTrial.selected);
  assert.deepEqual(lostOf(before),[]);
  assert.deepEqual(lostOf(after),[]);
  for (const r of [before,after]) {
    const names=namesOfDiagram(r.diagram).all;
    for (const n of ['vin','vo']) assert.ok(names.has(n),n);
  }
  assert.deepEqual(after.stats.hierarchyTrial.rejected,[]);
});

test('hierarchy: a declared SEP region without layout or wiring is never rearranged', () => {
  const {model}=parseExample('ieee30-gd-faltas.evlm');
  delete model.layout; delete model.wiring;
  assert.ok((model.drawings??[]).some(c=>c.type==='sep_region'));
  const subs=model.submodels??{};
  const baseline=buildDiagram({model,subs}), candidate=buildDiagram({model,subs,hierarchy:true});
  assert.equal(candidate.stats.hierarchyTrial,undefined);
  assert.deepEqual(candidate.diagram,baseline.diagram);
});

test('hierarchy: label policy by class (only interface and signal labels may grow, within the stated allowances)', () => {
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const subs=model.submodels??{};
  const before=buildDiagram({model,subs}), after=buildDiagram({model,subs,hierarchy:true});
  assert.ok(after.stats.hierarchyTrial.selected);
  const by=(r,k)=>r.stats.labelsAddedByClass?.[k]??0;
  for (const k of ['power','thermal','mechanical']) assert.ok(by(after,k)<=by(before,k),k);
  assert.ok(by(after,'interface')-by(before,'interface')<=HIERARCHY_INTERFACE_LABELS);
  assert.ok(by(after,'signal')-by(before,'signal')<=HIERARCHY_SIGNAL_LABELS);
  for (const k of ['overlaps','touches','strayDots']) assert.ok(after.stats.ambiguousBy[k]<=before.stats.ambiguousBy[k],k);
});

test('hierarchy: every measure rejects a worse candidate on its own, never hidden in a sum', () => {
  const stats = () => ({defects:[0,0,0,0,0,0,0], crossings:1, bends:5, uTurns:0, namesLost:0, lateBodyHits:0,
    ambiguousBy:{overlaps:0,touches:0,strayDots:0}, quality:[0,0,0,0,0,100],
    labelsAddedByClass:{power:1,thermal:1,interface:2,signal:1,mechanical:0}});
  const fails = f => Object.entries(hierarchyStatChecks(stats(), f)).filter(([,ok]) => !ok).map(([k]) => k);
  const better = () => ({...stats(), quality:[0,0,0,0,0,10], bends:3});   // much better overall
  assert.deepEqual(fails(better()), []);
  // one worse measure is rejected even though the aggregate (quality) is far better
  const worse = edit => { const f = better(); edit(f); return fails(f); };
  assert.deepEqual(worse(f => f.defects[1] = 1), ['defects']);
  assert.deepEqual(worse(f => f.crossings = 2), ['metrics']);
  assert.deepEqual(worse(f => f.uTurns = 1), ['metrics']);
  assert.deepEqual(worse(f => f.namesLost = 1), ['metrics']);
  assert.deepEqual(worse(f => f.ambiguousBy.touches = 1), ['ambiguous']);
  assert.deepEqual(worse(f => f.lateBodyHits = 1), ['lateBodyHits']);
  assert.deepEqual(worse(f => f.quality = [0,0,1,0,0,0]), ['quality']);
  for (const k of ['power','thermal']) assert.deepEqual(worse(f => f.labelsAddedByClass[k]++), ['labels:'+k]);
  assert.deepEqual(worse(f => f.labelsAddedByClass.interface += HIERARCHY_INTERFACE_LABELS), []);
  assert.deepEqual(worse(f => f.labelsAddedByClass.interface += HIERARCHY_INTERFACE_LABELS + 1), ['labels:interface']);
  assert.deepEqual(worse(f => f.labelsAddedByClass.mechanical = 1), ['labels:mechanical']);
  // signal labels: up to the allowance, not beyond
  assert.deepEqual(worse(f => f.labelsAddedByClass.signal += HIERARCHY_SIGNAL_LABELS), []);
  assert.deepEqual(worse(f => f.labelsAddedByClass.signal += HIERARCHY_SIGNAL_LABELS + 1), ['labels:signal']);
});

test('hierarchy: widgets stay upright (0 degrees, no mirror), probes and electrical parts may still turn', () => {
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const subs=model.submodels??{};
  const after=buildDiagram({model,subs,hierarchy:true});
  assert.ok(after.stats.hierarchyTrial.selected,JSON.stringify(after.stats.hierarchyTrial));
  for (const id of ['KD','DI','GV','SCV','SCI']) {
    const c=after.diagram.components.find(x=>x.id===id);
    assert.ok(c,id); assert.equal(c.rotation,0,id); assert.equal(!!c.mirror,false,id);
  }
});

test('hierarchy: result instruments are distributed in a near-square grid, not one tall column', () => {
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const after=buildDiagram({model,subs:model.submodels??{},hierarchy:true});
  assert.ok(after.stats.hierarchyTrial.selected);
  // the grid is measured by the SIGNAL PIN of each instrument (they are lined up by it), not by the corner of the symbol
  const registry=createFastSimRegistry({}), {state}=fromJSON(after.diagram,registry);
  const pins=['DV','DI','GV','SCV','SCI'].map(id=>{const c=state.components.find(x=>x.id===id), port=componentPorts(registry,c).find(p=>String(p.kind).startsWith('signal'));return transformPoint(port.offset,c.rotation??0,!!c.mirror,c.position);});
  const cols=new Set(pins.map(p=>p.x)).size, rows=new Set(pins.map(p=>p.y)).size;
  assert.equal(cols,Math.ceil(Math.sqrt(pins.length)));
  assert.equal(rows,Math.ceil(pins.length/cols));
});

test('hierarchy: commands in a column on the left, results on the right, under the control band, never turned or mirrored, with room for a label next to each pin',()=>{
  const {model}=parseExample('buck-live.evlm');
  delete model.layout; delete model.wiring; delete model.drawings;
  const after=buildDiagram({model,subs:model.submodels??{},hierarchy:true});
  const registry=createFastSimRegistry({}), {state}=fromJSON(after.diagram,registry), byId=id=>state.components.find(c=>c.id===id);
  const pinOf=id=>{const c=byId(id), port=componentPorts(registry,c).find(p=>String(p.kind).startsWith('signal'));return transformPoint(port.offset,c.rotation??0,!!c.mirror,c.position);};
  const commands=['KD','SX'], results=['DV','DI','GV','SCV','SCI'];
  for (const id of [...commands,...results]) { assert.equal(byId(id).rotation,0,id); assert.equal(!!byId(id).mirror,false,id); }
  assert.equal(new Set(commands.map(id=>pinOf(id).x)).size,1,'the pins of the commands share a column');
  assert.ok(Math.min(...results.map(id=>pinOf(id).x))>Math.max(...commands.map(id=>pinOf(id).x))+120,'results are to the right of the commands, with room for a label between');
  const control=['PW1','P1','P2'].map(id=>byId(id)).filter(Boolean);
  assert.ok(Math.min(...[...commands,...results].map(id=>byId(id).position.y))>Math.max(...control.map(c=>c.position.y)),'widgets are below the control band');
  // the instruments of a row have their pins at one height
  const rowsOf=new Map(); for (const id of results) { const y=pinOf(id).y; rowsOf.set(y,(rowsOf.get(y)??0)+1); }
  assert.ok([...rowsOf.values()].some(n=>n>=2),'results share rows by their pins');
});

test('hierarchy interface anchors: deterministic median, grid and bounded shifts', () => {
  assert.equal(hierarchyAnchorShift([],10),0);
  assert.equal(hierarchyAnchorShift([240,-100,35],10),40);
  assert.equal(hierarchyAnchorShift([35,240,-100],10),40);
  assert.equal(hierarchyAnchorShift([1000],10),240);
  assert.equal(hierarchyAnchorShift([-1000],10),-240);
  assert.equal(hierarchyAnchorShift([-70,-80],10,0,240),0,'stay within the left/top margin');
});

const interfacePart = (id,type,ports,params={}) => ({id,type,ports,params});
// DC machine, inertia and speed meter in a shaft chain, with a commanded load and readout.
const interfaceMotor = () => { const c=interfacePart; return {netlist:{components:[
    c('M','dc_machine',{a:'n1',b:'gnd',shaft:'n2'}),
    c('D','display',{u:'n5'}),
    c('S','speed_meter',{p:'n3',p2:'n4',w:'n5'}),
    c('J','inertia',{p:'n2',p2:'n3'}),
    c('C','constant',{y:'n6'}),
    c('T','shaft_torque',{p:'n4',u:'n6'}),
    c('V','vdc',{p:'n1',n:'gnd'}),
  ]}}; };
test('hierarchy: connected mechanical and power bands align when the original hierarchy fails', () => {
  const model=interfaceMotor();
  const base=buildDiagram({model}), aligned=buildDiagram({model,hierarchy:true});
  const trial=aligned.stats.hierarchyTrial;
  assert.ok(trial?.interfaceTrial?.selected,JSON.stringify(trial));
  assert.equal(trial.originalTrial.selected,false);
  assert.ok(trial.candidatePenalty<trial.baselinePenalty);
  assert.equal(trial.candidatePenalty,0);
  assert.ok(aligned.stats.length<base.stats.length);
  assert.ok(Object.values(hierarchyStatChecks(base.stats,aligned.stats)).every(Boolean));
  assert.deepEqual(aligned.stats.domainViolations,[]);
  assert.equal(aligned.stats.shaftsOpen,0);
  assert.equal(aligned.stats.labelsAddedByClass.mechanical??0,0);
  const reg=createFastSimRegistry({});
  assert.ok(sameTopology(toNetlist({diagram:aligned.diagram},reg),toNetlist({netlist:model.netlist},reg)));
  assert.deepEqual(aligned.diagnostics,base.diagnostics);
  assert.deepEqual(aligned.diagram,buildDiagram({model,hierarchy:true}).diagram);
});

const interfaceThermal = () => { const c=interfacePart; return {netlist:{components:[
    c('V','vdc',{p:'n1',n:'gnd'}),
    c('R','resistor',{p:'n2',n:'gnd'}),
    c('G','constant',{y:'n3'}),
    c('Q','mosfet',{d:'n1',s:'n2',g:'n3',j:'n4'},{thermal:'pin'}),
    c('D','display',{u:'n5'}),
    c('H','heatsink',{p:'n4'}),
    c('S','temp_sensor',{p:'n4',T:'n5'}),
  ]}}; };
test('hierarchy: thermal interface fallback cannot add thermal labels or worsen the conventional drawing', () => {
  const model=interfaceThermal();
  const base=buildDiagram({model}), result=buildDiagram({model,hierarchy:true});
  const trial=result.stats.hierarchyTrial;
  assert.ok(trial?.interfaceTrial,JSON.stringify(trial));
  assert.equal(trial.interfaceTrial.selected,false);
  assert.ok(trial.interfaceTrial.rejected.includes('labels:thermal'));
  assert.deepEqual(result.diagram,base.diagram);
  assert.deepEqual(result.diagnostics,base.diagnostics);
});

test('hierarchy: named motor nets stay attached to the same pins, even with no visible labels', () => {
  const model=interfaceMotor(), names={n1:'armature',n2:'shaft_a',n3:'shaft_b',n4:'shaft_c',n5:'speed',n6:'torque'};
  for (const c of model.netlist.components) for (const [p,n] of Object.entries(c.ports)) c.ports[p]=names[n]??n;
  const reg=createFastSimRegistry({}), groups=new Map(model.netlist.components.map(c=>[c.id,true]));
  const args={registry:reg,netlist:model.netlist,options:{groundTypes:{electrical:'ground',mechanical:'mech_ground',thermal:'thermal_ground'}}};
  const base=buildDiagram({model}), result=buildDiagram({model,hierarchy:true});
  assert.ok(result.stats.hierarchyTrial?.interfaceTrial?.selected,JSON.stringify(result.stats.hierarchyTrial));
  const signature=r=>hierarchySignature({document:r.diagram},args,groups);
  const b=signature(base), a=signature(result);
  assert.equal(a.partition,b.partition);
  assert.ok(Object.values(hierarchyNameChecks(b,a)).every(Boolean));
  for (const r of [base,result]) {
    assert.equal(r.stats.namesLost,0);
    const nets=computeNets(fromJSON(r.diagram,reg).state,reg), actual=new Map();
    for (const n of nets) for (const p of n.ports) actual.set(p.componentId+'.'+p.portId,new Set([...n.names,...n.labels.map(l=>l.name)]));
    for (const c of model.netlist.components) for (const [p,name] of Object.entries(c.ports)) if(name!=='gnd') assert.ok(actual.get(c.id+'.'+p)?.has(name),c.id+'.'+p+': '+name);
    assert.ok(r.diagram.netNames.some(n=>n.name==='armature'),'wire-only name retained');
    assert.ok(r.diagram.netNames.some(n=>n.name==='shaft_a'),'mechanical name retained without a label');
    assert.equal(r.stats.labelsAddedByClass.mechanical??0,0);
  }
  // Mutations with identical wire geometry and identical overall set of names must fail by pin.
  const swapped=structuredClone(result), arm=swapped.diagram.netNames.find(n=>n.name==='armature'), shaft=swapped.diagram.netNames.find(n=>n.name==='shaft_a');
  [arm.name,shaft.name]=[shaft.name,arm.name];
  const ss=signature(swapped);
  assert.equal(ss.partition,a.partition);
  assert.equal(hierarchyNameChecks(a,ss).logicalNames,false);
  assert.equal(hierarchyNameChecks(a,ss).primaryNames,false);
  assert.equal(hierarchyNameChecks(a,ss).misplacedNames,false);
  const missing=structuredClone(result);
  missing.diagram.netNames=missing.diagram.netNames.filter(n=>n.name!=='armature');
  assert.equal(hierarchyNameChecks(a,signature(missing)).logicalNames,false);
  // A different anchor on the same net is equivalent: identity belongs to the partition, not the chosen anchor.
  const moved=structuredClone(result), anchor=moved.diagram.netNames.find(n=>n.name==='armature');
  anchor.pin=anchor.pin==='M.a'?'V.p':'M.a';
  assert.ok(Object.values(hierarchyNameChecks(a,signature(moved))).every(Boolean));
});

test('hierarchy: thermal and mechanical bands coexist without changing the accepted baseline on rejection', () => {
  const motor=interfaceMotor(), thermal=interfaceThermal();
  for (const c of thermal.netlist.components) {
    c.id='TH_'+c.id;
    for (const [p,n] of Object.entries(c.ports)) if(n!=='gnd') c.ports[p]='n1'+n.slice(1);
  }
  const c=interfacePart, model={netlist:{components:[...motor.netlist.components,...thermal.netlist.components,
    c('RT','thermal_resistor',{p:'n14',n:'n16'}),c('HT','heatsink',{p:'n16'})]}};
  const base=buildDiagram({model}), result=buildDiagram({model,hierarchy:true});
  const trial=result.stats.hierarchyTrial;
  assert.ok(trial?.interfaceTrial,JSON.stringify(trial));
  assert.equal(trial.interfaceTrial.selected,false);
  assert.deepEqual(result.diagram,base.diagram);
  assert.deepEqual(result.stats.domainViolations,[]);
  assert.deepEqual(bodyOverlaps(fromJSON(result.diagram,createFastSimRegistry({})).state,createFastSimRegistry({}),sizeOf,0),[]);
});

// ---- the late placement of widgets on a crowded panel: sizes, several columns, long names, several inputs ----
// Commands drive nets that results read (so the signals are really connected); the XY has its FIRST port unconnected (a net with one pin) and the second connected.
const widgetPanel = (nc, nr) => {
  const {model} = parseExample('buck-live.evlm');
  const m = JSON.parse(JSON.stringify(model));
  delete m.layout; delete m.wiring; delete m.drawings;
  const comps = m.netlist.components, T = ['display', 'gauge', 'bar', 'scope', 'led'], C = ['cmd_slider', 'cmd_numeric', 'cmd_knob', 'cmd_selector'];
  for (let i = 0; i < nr; i++) comps.push({id: `XR${i}_a_rather_long_result_name`, type: T[i % T.length], params: {caption: 'extra result ' + i}, ports: {u: ['il', 'vout'][i % 2]}});
  for (let i = 0; i < nc; i++) comps.push({id: `XC${i}_a_rather_long_command_name`, type: C[i % 4], params: {caption: 'extra command ' + i, min: 0, max: 1, step: 0.1, initial: 0.5, options: ['a', 'b']}, ports: {y: 'command_network_with_a_long_name_' + i}});
  // a two-input XY: its FIRST port (x) is on a net with no other pin, the second (y) reads the first extra command
  if (nr) comps.push({id: 'XYW_long_name', type: 'xyscope', params: {caption: 'xy'}, ports: {x: 'a_rather_long_network_name_of_the_first_xy_input', y: nc ? 'command_network_with_a_long_name_0' : 'vout'}});
  return m;
};
const widgetState = (m) => {
  const t0 = performance.now(), d = buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy: true}), ms = performance.now() - t0;
  const registry = createFastSimRegistry({}), {state} = fromJSON(d.diagram, registry);
  return {d, state, registry, ms};
};
const isWidgetType = (t) => /^(cmd_|display|gauge|bar|scope|led|xyscope)/.test(t);
const realBox = (c) => { const s = getSpec(c.type, c.params), b = boxOf(c, {W: s.W, H: s.bodyH ?? s.H}); return {x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1}; };
const signalPins = (registry, c) => componentPorts(registry, c).filter((q) => String(q.kind).startsWith('signal')).map((q) => ({id: q.id, ...transformPoint(q.offset, c.rotation ?? 0, !!c.mirror, c.position)}));

test('hierarchy widgets, crowded panel (8 commands of several sizes, one of them connected to the XY, 10 results with long names and a two-input XY): columns, rows by pin, upright, below the bodies of the control band, commands left of results, no body on another', () => {
  const {d, state, registry} = widgetState(widgetPanel(6, 4));
  assert.equal(d.stats.hierarchyTrial.selected, true, JSON.stringify(d.stats.hierarchyTrial.rejected));
  const ws = state.components.filter((c) => isWidgetType(c.type)), cmds = ws.filter((c) => c.type.startsWith('cmd_')), res = ws.filter((c) => !c.type.startsWith('cmd_'));
  assert.equal(cmds.length, 8); assert.equal(res.length, 10); assert.ok(res.some((c) => c.type === 'xyscope'), 'a two-input XY is in the panel');
  for (const c of ws) { assert.equal(c.rotation ?? 0, 0, c.id); assert.equal(!!c.mirror, false, c.id); }
  // the real bodies (boxOf with the real size): nothing above the bottom of the control band, no body on another
  const others = state.components.filter((c) => !isWidgetType(c.type) && !/label|ground/.test(c.type) && ['PW1', 'P1', 'P2'].includes(c.id));
  const bottom = Math.max(...others.map((c) => realBox(c).y1));
  for (const c of ws) assert.ok(realBox(c).y0 >= bottom, `${c.id} is below the control band`);
  const boxes = ws.map((c) => [c.id, realBox(c)]);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const [ia, a] = boxes[i], [ib, b] = boxes[j];
    assert.ok(!(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1), `${ia} / ${ib} overlap`);
  }
  // commands to the left of the results (bodies), at most two columns of command pins, results in tidy rows by pin
  assert.ok(Math.max(...cmds.map((c) => realBox(c).x1)) <= Math.min(...res.map((c) => realBox(c).x0)) + 1e-9, 'commands are left of the results');
  const firstPin = (c) => signalPins(registry, c)[0];
  assert.ok(new Set(cmds.map((c) => firstPin(c).x)).size <= 2, 'two columns of commands at most');
  const rows = new Map(); for (const c of res) { const y = componentSignalAnchorY(registry, c, state); rows.set(y, (rows.get(y) ?? 0) + 1); }
  assert.ok(rows.size <= 4 && [...rows.values()].some((n) => n >= 2), 'results share rows by their anchor pins: ' + JSON.stringify([...rows]));
});
/** The y of the pin that a widget is lined up by: its first signal port whose net has another pin. */
function componentSignalAnchorY(registry, c, state) {
  const nets = computeNets(state, registry), pins = signalPins(registry, c);
  const connected = pins.find((p) => nets.some((n) => n.ports.some((q) => q.componentId === c.id && q.portId === p.id) && n.ports.length > 1));
  return (connected ?? pins[0]).y;
}

test('hierarchy widgets, several inputs: the anchor is the first CONNECTED port, not the first port', () => {
  const {state, registry} = widgetState(widgetPanel(6, 4));
  const xy = state.components.find((c) => c.type === 'xyscope'), pins = signalPins(registry, xy);
  assert.equal(pins.length, 2);
  const px = pins.find((p) => p.id === 'x'), py = pins.find((p) => p.id === 'y');
  const mates = state.components.filter((c) => c.id !== xy.id && !c.type.startsWith('cmd_') && isWidgetType(c.type));
  const mateYs = new Set(mates.map((c) => componentSignalAnchorY(registry, c, state)));
  assert.ok(mateYs.has(py.y), 'the connected port (y) lines up with its row');
});

test('hierarchy widgets: deterministic; the conventional drawing does not depend on the widgets code path', () => {
  // (the whole layout follows the order of the netlist, the conventional profile included, so the order of the input is not a property to assert)
  const a = widgetState(widgetPanel(4, 3)), b = widgetState(widgetPanel(4, 3));
  const pos = (s) => JSON.stringify(s.state.components.map((x) => [x.id, x.position, x.rotation ?? 0, !!x.mirror]).sort());
  assert.equal(pos(a), pos(b));
  const m = widgetPanel(4, 3);
  assert.deepEqual(buildDiagram({model: m, subs: {}}).diagram, buildDiagram({model: m, subs: {}, hierarchy: false}).diagram);
});

test('hierarchy widgets: time stays bounded as the panel grows (linear arrangement; a coarse bound, the per-phase benchmark is in the PR)', () => {
  const small = widgetState(widgetPanel(2, 2)), big = widgetState(widgetPanel(6, 4));
  assert.ok(big.ms < 15000, `crowded panel in ${Math.round(big.ms)} ms (small: ${Math.round(small.ms)} ms)`);
});

test('hierarchy widgets, long NET names: the label texts of the XY input net are clear of every widget body, of each other and of the text of the other components', () => {
  const {d, state, registry} = widgetState(widgetPanel(6, 4));
  assert.equal(d.stats.hierarchyTrial.selected, true, JSON.stringify(d.stats.hierarchyTrial.rejected));
  const nets = computeNets(state, registry), xy = state.components.find((c) => c.type === 'xyscope');
  const netOf = (port) => nets.find((n) => n.ports.some((p) => p.componentId === xy.id && p.portId === port));
  const labelsOn = (net) => (net ? state.components.filter((c) => c.type === 'label' && net.ports.some((p) => p.componentId === c.id)) : []);
  // the XY's y input reads the first extra command: its net is named, and EVERY label of it carries that exact name
  const yLabels = labelsOn(netOf('y'));
  assert.ok(netOf('y').ports.some((p) => p.componentId.startsWith('XC0_')), 'the y input is on the net of the first extra command');
  assert.ok(yLabels.length >= 1 && yLabels.every((l) => l.params?.name === 'command_network_with_a_long_name_0'), 'y labels: ' + yLabels.map((l) => l.params?.name));
  // the x input is a net with ONE pin: it has no wire and nothing to name, so no label may carry its name (documented: it cannot be tested for text collision)
  assert.ok(!labelsOn(netOf('x')).length && !state.components.some((c) => c.type === 'label' && /^a_rather_long_network_name/.test(c.params?.name ?? '')), 'the one-pin x net has no label');
  // the flag of a net label writes its name INSIDE its body, cut to 9 characters (labelSymbol in fastsim-view.js), however long the net name is: its text is its body
  const labels = state.components.filter((c) => c.type === 'label');
  const textOf = (c) => realBox(c);
  const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const widgets = state.components.filter((c) => isWidgetType(c.type)), wboxes = widgets.map((c) => [c.id, realBox(c)]);
  const bad = [];
  for (const l of labels) for (const [id, wb] of wboxes) { if (hit(textOf(l), wb)) bad.push(`label ${l.id}>${id}`); }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (hit(textOf(labels[i]), textOf(labels[j]))) bad.push(`labels ${labels[i].id}/${labels[j].id}`);
  // and the text zones of the other components (name; the value is not known here)
  const zones = textZones(state, registry, {bodyOf: (c) => { const b = realBox(c); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }, textItems: (c) => (c.type === 'label' || isWidgetType(c.type) || /ground/.test(c.type) ? [] : [c.id])});
  const asBox = (q) => ({x0: q.x, y0: q.y, x1: q.x + q.w, y1: q.y + q.h});
  for (const l of labels) for (const z of zones) if (z.zones.some((q) => hit(textOf(l), asBox(q.box)))) bad.push(`text ${l.id} on the text of ${z.id}`);
  assert.deepEqual(bad, [], 'estimated collisions');
  // the check is able to fail: a label moved on top of a widget is reported by the same measure
  const [id0, wb0] = wboxes[0], moved = {...yLabels[0], position: {x: (wb0.x0 + wb0.x1) / 2, y: (wb0.y0 + wb0.y1) / 2}};
  assert.ok(hit(textOf(moved), wb0), `a label on ${id0} is detected`);
});

test('hierarchy widgets: the commands are ordered by the part they DRIVE (band, then reading position), not by their order in the file', () => {
  // buck-live declares the duty knob KD (it drives the PWM, in the control band) BEFORE the switch command SX (it drives the gate of the power switch, in the power band)
  const {model} = parseExample('buck-live.evlm');
  const m = JSON.parse(JSON.stringify(model));
  delete m.layout; delete m.wiring; delete m.drawings;
  const decl = m.netlist.components.map((c) => c.id);
  assert.ok(decl.indexOf('KD') < decl.indexOf('SX'), 'the fixture declares the duty knob first');
  const {d, state} = widgetState(m);
  assert.equal(d.stats.hierarchyTrial.selected, true);
  const y = (id) => state.components.find((c) => c.id === id).position.y;
  assert.ok(y('SX') < y('KD'), `the command of the power switch (${y('SX')}) is above the duty knob (${y('KD')})`);
  // the drivers are found by connectivity: the net of each command has a signal INPUT of a non-widget part
  const nets = computeNets(state, createFastSimRegistry({}));
  const registry = createFastSimRegistry({}), kindOf = (cid, pid) => componentPorts(registry, state.components.find((c) => c.id === cid)).find((q) => q.id === pid)?.kind;
  for (const [id, part] of [['SX', 'S1'], ['KD', 'PW1']]) {
    const net = nets.find((n) => n.ports.some((p) => p.componentId === id) && n.ports.some((p) => p.componentId === part));
    assert.ok(net, `${id} and ${part} share a net`);
    // the DIRECTION: the command pin is an output and the pin of the part on its net an input
    assert.equal(kindOf(id, net.ports.find((p) => p.componentId === id).portId), 'signal-out', `${id} is a source`);
    assert.equal(kindOf(part, net.ports.find((p) => p.componentId === part).portId), 'signal-in', `${part} is driven`);
  }
});

// ---- the keys of the order, on their own (the label cap may make a whole candidate be refused, the keys do not depend on it) ----
const pin = (id, kind) => ({comp: {id}, port: {id: 'x', kind}});
const netOf = (...pins) => ({pins});
const keysOf = (nets, where, bands) => widgetOrderKeys(new Map(nets.map((n, i) => [i, n])), (id) => bands[id], (id) => where[id]);

test('widget order keys: a command is keyed by what it DRIVES, a result by what it READS, with the direction of the pins (no source or destination from mere incidence)', () => {
  const bands = {C1: 'widget-control', R1: 'widget-result', R2: 'widget-result', A: 'power', B: 'control', M: 'mechanical', D: 'control', E: 'power'};
  const where = {A: {x: 10, y: 50}, B: {x: 30, y: 20}, M: {x: 5, y: 5}, D: {x: 7, y: 9}, E: {x: 1, y: 1}};
  const k = keysOf([
    netOf(pin('C1', 'signal-out'), pin('B', 'signal-in'), pin('A', 'signal-in')),      // the command drives B (control) and A (power): the EARLIER band, power, is the key
    netOf(pin('R1', 'signal-in'), pin('M', 'signal-out'), pin('D', 'signal-out')),     // a result reads M (mechanical) and D (control): mechanical comes first
    netOf(pin('R2', 'signal-in'), pin('E', 'signal-in')),                              // a result next to an INPUT only: nobody drives it, no key
  ], where, bands);
  assert.deepEqual(k.get('C1'), [0, 50, 10], 'driven part in the power band');
  assert.deepEqual(k.get('R1'), [3, 5, 5], 'read part in the mechanical band');
  assert.equal(k.has('R2'), false, 'a result with no driver on its net has no key');
});

test('widget order keys: a multi-port widget takes its smallest valid key; generic pins, other widgets and one-pin nets give none', () => {
  const bands = {XY: 'widget-result', W2: 'widget-result', A: 'power', B: 'control', L: 'signal', G: 'power'};
  const where = {A: {x: 0, y: 100}, B: {x: 0, y: 10}, L: {x: 0, y: 0}, G: {x: 0, y: 0}};
  const k = keysOf([
    netOf(pin('XY', 'signal-in'), pin('B', 'signal-out')),                              // first port reads the control band
    netOf(pin('XY', 'signal-in'), pin('A', 'signal-out')),                              // second port reads the power band: the smaller key wins
    netOf(pin('W2', 'signal-in'), pin('G', 'any'), pin('L', 'signal-in')),             // a label-like generic pin and a plain input: no driver
    netOf(pin('W2', 'signal-in')),                                                       // one-pin net
    netOf(pin('W2', 'signal-in'), pin('XY', 'signal-in')),                              // only widgets
  ], where, bands);
  assert.deepEqual(k.get('XY'), [0, 100, 0]);
  assert.equal(k.has('W2'), false);
});

test('widget order keys: results declared in the opposite order of their sources are ordered by the band of the source; keys do not depend on the order of the nets', () => {
  const bands = {RA: 'widget-result', RB: 'widget-result', SC: 'control', SP: 'power'};
  const where = {SC: {x: 0, y: 0}, SP: {x: 0, y: 0}};
  const nets = [netOf(pin('RA', 'signal-in'), pin('SC', 'signal-out')), netOf(pin('RB', 'signal-in'), pin('SP', 'signal-out'))];   // RA (declared first) reads the control band
  const forward = keysOf(nets, where, bands), backward = keysOf([...nets].reverse(), where, bands);
  const order = (k) => ['RA', 'RB'].sort((a, b) => (k.get(a)[0] - k.get(b)[0]) || (a < b ? -1 : 1));
  assert.deepEqual(order(forward), ['RB', 'RA'], 'the result of the power source comes first');
  assert.deepEqual([...forward.entries()].sort(), [...backward.entries()].sort(), 'same keys in either order of the nets');
});

test('widget order keys: the cost is linear in the pins of a net with many widgets and many parts (one pass per net)', () => {
  const build = (n) => {
    const bands = {}, where = {}, pins = [];
    for (let i = 0; i < n; i++) { bands[`W${i}`] = 'widget-result'; pins.push(pin(`W${i}`, 'signal-in')); bands[`P${i}`] = 'power'; where[`P${i}`] = {x: i, y: n - i}; pins.push(pin(`P${i}`, 'signal-out')); }
    return {bands, where, nets: [netOf(...pins)]};
  };
  const time = (n) => { const {bands, where, nets} = build(n), t0 = performance.now(); const k = keysOf(nets, where, bands); return {ms: performance.now() - t0, size: k.size}; };
  time(500);   // warm up
  const small = time(2000), big = time(20000);
  assert.equal(big.size, 20000);
  // quadratic would cost 100x for 10x the pins; the margin absorbs the noise of a shared machine
  assert.ok(big.ms < Math.max(small.ms, 1) * 40, `2000 pins ${small.ms.toFixed(1)} ms, 20000 pins ${big.ms.toFixed(1)} ms`);
});
