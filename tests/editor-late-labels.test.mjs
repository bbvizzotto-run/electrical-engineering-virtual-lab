// Late placement of labels: the text zones of the components and the generated labels that sit on them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {textZones, labelsOnText} from '../assets/js/editor/late-labels.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from './helpers/fastsim-examples.mjs';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';

const body = {R1: {x: 520, y: 120, w: 40, h: 60}, NL1: {x: 570, y: 160, w: 20, h: 70}, NL2: {x: 700, y: 160, w: 20, h: 70}};
const state = {components: [{id: 'R1'}, {id: 'NL1'}, {id: 'NL2'}], wires: []};
const bodyOf = (c) => body[c.id];
const textItems = (c) => (c.id === 'R1' ? ['R1', 'Rload'] : []);

test('a vertical body has its text zones on both sides, a horizontal one above and below; labels write nothing', () => {
  const z = textZones(state, null, {bodyOf, textItems});
  assert.equal(z.length, 1);
  assert.deepEqual(z[0].zones.map((q) => q.side), ['right', 'left']);
  const flat = textZones({components: [{id: 'R1'}]}, null, {bodyOf: () => ({x: 0, y: 0, w: 60, h: 20}), textItems});
  assert.deepEqual(flat[0].zones.map((q) => q.side), ['bottom', 'top']);
});

test('only generated labels that overlap the zone of another component are reported', () => {
  const zones = textZones(state, null, {bodyOf, textItems});
  const hits = labelsOnText(state, zones, new Set(['NL1', 'NL2']), bodyOf);
  assert.deepEqual(hits, [{label: 'NL1', text: 'R1'}]);
  assert.deepEqual(labelsOnText(state, zones, new Set(['NL2']), bodyOf), [], 'a label that is not a helper of this call is left alone');
});

const buck = () => regenerateLayout(evlmView(exampleText('buck-live.evlm'), {lang: 'en'}).model, {profiles: ['hierarchical']}).profiles.hierarchical;

test('buck-live: the extra-load label no longer sits on the text of the load resistor, and the circuit is kept', () => {
  const h = buck();
  assert.ok(h.ok && h.verdict.effective === 'hierarchical');
  assert.equal(h.trial.lateText.after, 0, JSON.stringify(h.trial.lateText));
  assert.ok(h.trial.lateText.before >= h.trial.lateText.after);
  assert.equal(h.metrics.crossings, 0);
  assert.equal(h.metrics.pinsOnWire, 0);
});

test('conventional drawings are not touched by the late label pass', () => {
  const r = regenerateLayout(evlmView(exampleText('buck-live.evlm'), {lang: 'en'}).model, {profiles: ['conventional']});
  assert.equal(r.profiles.conventional.trial, null);
});

test('the late pass is deterministic', () => {
  assert.equal(JSON.stringify(buck().diagram), JSON.stringify(buck().diagram));
});

test('buck-live: the signal pin of the last column of the ladder faces the free side, so its label is to the right of the switch', () => {
  const comps = buck().diagram.components, s1 = comps.find((c) => c.id === 'S1'), extra = comps.find((c) => c.type === 'label' && c.params?.name === 'extra' && Math.abs(c.position.y - s1.position.y) < 80);
  assert.ok(s1 && extra, 'switch and its label found');
  assert.ok(extra.position.x > s1.position.x, `label at ${extra.position.x}, switch at ${s1.position.x}`);
});

// ---- the pass itself: one budget, an immutable baseline, pairs by id ----
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {fromJSON, computeNets} from '../assets/js/editor/document.js';
import {repairLabelsOnText, defectIds, defectsWithin, boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {analyzeWires} from '../assets/js/editor/wire-quality.js';

const registry = createFastSimRegistry({});
const sizeOf = (c) => { const s = getSpec(c.type, c.params); return {W: s.W, H: s.bodyH ?? s.H}; };
const bodyOfC = (c) => { const b = boxOf(c, sizeOf(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
const partitionOf = (s) => computeNets(s, registry).map((n) => n.ports.map((p) => p.componentId + '.' + p.portId).sort().join('|')).sort().join(';');
// a drawing with MANY conflicts: every component writes a long text, so several generated labels sit on text
const drawn = () => {
  const {state} = fromJSON(buck().diagram, registry);
  const helpers = new Set(state.components.filter((c) => c.type === 'label').map((c) => c.id));
  const textItems = (c) => (c.type === 'label' || /ground/.test(c.type) ? [] : ['L1', 'a long value text 1234567890']);
  return {state, helpers, textItems};
};
const pairs = (s, {helpers, textItems}) => new Set(labelsOnText(s, textZones(s, registry, {bodyOf: bodyOfC, textItems, grid: 10}), helpers, bodyOfC).map((h) => `${h.label}>${h.text}`));

test('many targets: one budget for the whole pass, the result never has a pair that was not there, and the circuit is kept', () => {
  const ctx = drawn(), before = pairs(ctx.state, ctx), original = partitionOf(ctx.state);
  assert.ok(before.size >= 5, 'the fixture really has several conflicts');
  let last = null;
  for (const budget of [40, 3, 0]) {
    const o = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf, budget});
    assert.ok(o.tried <= budget, `tried ${o.tried} within ${budget}`);
    assert.equal(partitionOf(o.state), original, 'same pin partition');
    const after = pairs(o.state, ctx);
    assert.ok([...after].every((p) => before.has(p)), 'no new label/text pair');
    if (budget === 0) { assert.equal(o.moved, 0, 'no budget, no change'); assert.equal(o.skipped, true, 'and no analysis at all'); assert.equal(o.state, ctx.state); }
    else { assert.equal(after.size, o.after); assert.ok(o.after <= o.before); }
    if (last && !o.skipped) assert.ok(o.after >= last.after, 'a smaller budget never does better than a larger one');
    last = o;
  }
});

test('the pass never worsens the drawing: defects stay and bends/length stay within the bound of the entry drawing, however many labels move', () => {
  const ctx = drawn();
  const o = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf});
  const analyze = (s) => analyzeWires(s, registry, {bodyOf: bodyOfC}), a = analyze(ctx.state), b = analyze(o.state);
  for (const k of ['pinsOnWire', 'bodyOverlaps', 'throughBody', 'overlaps', 'crossings', 'uTurns']) assert.ok(b[k].length <= a[k].length, k);
  assert.ok(b.bends <= a.bends + 2, `bends ${a.bends} -> ${b.bends}`);
  assert.ok(b.length <= a.length + 80, `length ${a.length} -> ${b.length}`);
  assert.equal(partitionOf(o.state), partitionOf(ctx.state));
});

test('deterministic: the same drawing gives the same repaired drawing', () => {
  const ctx = drawn();
  const run = () => JSON.stringify(repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf}).state.components.map((c) => [c.id, c.position, c.rotation, c.mirror]));
  assert.equal(run(), run());
});

test('a drawing without generated labels (or with no conflict) is returned as it came', () => {
  const ctx = drawn();
  const none = repairLabelsOnText(ctx.state, registry, {...ctx, helpers: new Set(), bodyOf: bodyOfC, grid: 10, partition: partitionOf});
  assert.equal(none.moved, 0);
  assert.equal(none.state, ctx.state);
  const clean = repairLabelsOnText(ctx.state, registry, {...ctx, textItems: () => [], bodyOf: bodyOfC, grid: 10, partition: partitionOf});
  assert.equal(clean.before, 0);
  assert.equal(clean.state, ctx.state);
});

test('a manual or previous drawing is never moved by the late label pass', async () => {
  const {buildDiagram} = await import('../assets/js/fastsim/netlist-diagram.js');
  const {parseModelText, printModelText} = await import('../assets/js/fastsim/text-model.js');
  const model = parseModelText(printModelText(evlmView(exampleText('buck-live.evlm'), {lang: 'en'}).model)).model;
  const first = buildDiagram({model, hierarchy: true});   // a drawing the user already has (here: one that went through the late pass)
  const again = buildDiagram({model, previous: first.diagram, hierarchy: true});
  const pos = (d) => JSON.stringify(d.components.map((c) => [c.id, c.position, c.rotation, c.mirror]).sort());
  assert.equal(pos(again.diagram), pos(first.diagram));
  assert.equal(again.stats.hierarchyTrial?.lateText ?? null, null);
});

test('the repair really repairs: a deterministic fixture with a valid variant moves labels off the text, and the result is checked defect by defect', () => {
  const ctx = drawn(), before = pairs(ctx.state, ctx);
  const o = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf});
  assert.ok(o.moved > 0 && o.after < o.before, `before ${o.before} after ${o.after} moved ${o.moved}`);
  const moved = ctx.state.components.filter((c) => {
    const n = o.state.components.find((x) => x.id === c.id);
    return JSON.stringify([c.position, c.rotation]) !== JSON.stringify([n.position, n.rotation]);
  });
  assert.ok(moved.length > 0 && moved.every((c) => ctx.helpers.has(c.id)), 'only generated labels changed place');
  assert.ok([...defectIds(o.state, registry, bodyOfC)].every((d) => defectIds(ctx.state, registry, bodyOfC).has(d)), 'no defect that was not there before (by identity)');
  assert.equal(partitionOf(o.state), partitionOf(ctx.state));
  assert.ok([...pairs(o.state, ctx)].every((p) => before.has(p)));
});

test('one budget for the whole call: the second candidate gets what the first left, and an empty budget does no work at all', () => {
  const ctx = drawn(), shared = {left: 10, tried: 0, refused: 0};
  const a = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf, budget: shared});
  const b = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf, budget: shared});
  assert.equal(a.tried + b.tried, shared.tried);
  assert.ok(shared.tried <= 10 && shared.left === 10 - shared.tried);
  assert.equal(shared.left, 0, 'the budget is spent across both');
  assert.equal(b.tried, 10 - a.tried);
  const none = repairLabelsOnText(ctx.state, registry, {...ctx, bodyOf: bodyOfC, grid: 10, partition: partitionOf, budget: {left: 0}});
  assert.equal(none.tried, 0); assert.equal(none.moved, 0); assert.equal(none.state, ctx.state);
});

test('defects by identity AND multiplicity: a new defect, a swapped defect and a multiplied one are all outside the entry drawing', () => {
  const {state} = fromJSON(buck().diagram, registry);
  const put = (id, onto) => { const s = JSON.parse(JSON.stringify(state)); const c = s.components.find((x) => x.id === id), t = s.components.find((x) => x.id === onto); c.position = {...t.position}; return s; };
  const base = defectIds(state, registry, bodyOfC);
  // a real component dropped on another one makes a body overlap
  const a = defectIds(put('L1', 'C1'), registry, bodyOfC), b = defectIds(put('D1', 'C1'), registry, bodyOfC);
  const total = (m) => [...m.values()].reduce((n, v) => n + v, 0);
  assert.ok(total(a) > total(base) && total(b) > total(base), 'the fixture really creates defects');
  assert.equal(defectsWithin(base, base), true);
  assert.equal(defectsWithin(a, base), false, 'a new defect');
  assert.equal(defectsWithin(b, a) && defectsWithin(a, b), false, 'two different defects of the same count are not interchangeable');
  const doubled = new Map([...a].map(([k, n]) => [k, n * 2]));
  assert.equal(defectsWithin(doubled, a), false, 'the same defect twice is a new defect');
  assert.equal(defectsWithin(a, doubled), true);
});
