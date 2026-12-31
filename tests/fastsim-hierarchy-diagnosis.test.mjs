// Why an example stays on the conventional profile: the trial of the hierarchical profile says it (`rejected`, `soundnessDetail`), never silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {buildDiagram} from '../assets/js/fastsim/netlist-diagram.js';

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

// ---- meters: what the catalog says about the late placement of meters ----
const FAST_WITH_METERS = ['filtros-medicao.evlm', 'motor-afundamento-emt.evlm', 'nlss-dc-motor-coulomb.evlm', 'nlss-pendulum.evlm', 'pendulum-observer.evlm', 'pv-generator.evlm', 'rl-pi.evlm', 'distribution-feeder.evlm'];
test('meters: in both profiles every catalog example with meters or probes (fast ones) has no wire through a meter, no pin on a wire and no body overlap', () => {
  for (const file of FAST_WITH_METERS) {
    const {model} = parseExample(file), m = JSON.parse(JSON.stringify(model));
    delete m.layout; delete m.wiring; delete m.drawings;
    assert.ok((m.netlist?.components ?? []).some((c) => /(meter|sensor)$/.test(c.type) || c.type === 'probe'), `${file} has meters or probes`);
    for (const hierarchy of [false, true]) {
      const s = buildDiagram({model: m, subs: m.submodels ?? {}, hierarchy}).stats;
      assert.equal(s.lateBodyHits, 0, `${file} (hierarchy ${hierarchy}): wires through meter bodies`);
      assert.deepEqual(s.quality.slice(0, 5), [0, 0, 0, 0, 0], `${file} (hierarchy ${hierarchy}): defects [shafts open, pins on wire, body overlaps, ambiguous, warnings]`);
    }
  }
});
