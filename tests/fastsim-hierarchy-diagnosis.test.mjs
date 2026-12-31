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
