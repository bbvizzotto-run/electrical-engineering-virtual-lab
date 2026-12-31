// Why an example stays on the conventional profile: the trial of the hierarchical profile says it (`rejected`, `soundnessDetail`), never silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {fromJSON} from '../assets/js/editor/document.js';
import {analyzeWires, isLateRoutingSymbol} from '../assets/js/editor/wire-quality.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {FIX, withMeters, modelOf, renamed} from './helpers/dcdc-fixtures.mjs';

const trial = (file) => {
  const {model} = parseExample(file), m = JSON.parse(JSON.stringify(model));
  delete m.layout; delete m.wiring; delete m.drawings;
  return buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy: true}).stats.hierarchyTrial;
};

test('pv-generator-live: refused by the guard of visible names; the power net drawn on a continuous wire is named in the report', () => {
  const t = trial('pv-generator-live.evlm');
  assert.equal(t.selected, false);
  assert.deepEqual(t.rejected, ['soundness']);
  assert.equal(t.soundnessDetail.partition, true, 'the connectivity is the same: it is not a connectivity problem');
  assert.deepEqual(t.soundnessDetail.names, ['names']);
  assert.equal(t.soundnessDetail.lostCount, 0, 'no name identity is lost');
  assert.ok(t.soundnessDetail.unshown.length > 0 && t.soundnessDetail.unshown.every((s) => typeof s === 'string'));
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

test('the cause is kept PER ATTEMPT: the ladder refused by the metrics and the generic refused by soundness each carry their own diagnosis', () => {
  const nl = renamed(withMeters(FIX.boost()), 11);
  const t = buildDiagram({model: modelOf(nl), hierarchy: true}).stats.hierarchyTrial;
  assert.equal(t.selected, false);
  assert.deepEqual(t.rejected, ['metrics']);                        // the ladder
  assert.equal(t.ladderSoundnessDetail ?? null, null, 'the ladder was sound: its refusal is the metrics, and says no soundness detail');
  assert.deepEqual(t.genericRejected, ['soundness']);               // the generic bands
  assert.equal(t.genericSoundnessDetail.stage, 'raw');
  assert.equal(t.genericSoundnessDetail.ladder, false);
  assert.ok(t.genericSoundnessDetail.names.length > 0 || !t.genericSoundnessDetail.partition || t.genericSoundnessDetail.lostCount > 0);
  assert.equal(t.attempts, 2);
});

test('the diagnosis separates the names the policy legitimately does not require (power nets of a ladder) from the ones it requires: `relievedNames` vs `unshown`', () => {
  // a refused detail of a non-ladder candidate relieves nothing
  const t = trial('pv-generator-live.evlm');
  assert.equal(t.soundnessDetail.relievedNames, 0);
  assert.equal(t.soundnessDetail.ladder, false);
  assert.ok(t.soundnessDetail.unshown.length > 0);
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
