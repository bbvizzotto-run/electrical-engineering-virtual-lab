// The expensive D flip-flop automatic layout regression runs independently; its latency ceiling is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { spice, spiceReport, counts, REQUIRED } from './helpers/editor-wire-quality-metrics.mjs';

test('logic-d-flipflop WITHOUT its stored layout (the algorithm alone, adaptive spacing): the required criteria hold', () => {
  const text = EXAMPLES.find((e) => e.id === 'logic-d-flipflop').text.split('\n').filter((l) => !/^\* @(pos|ground|label|junction|wire) /.test(l)).join('\n');
  const t0 = Date.now(), a = spiceReport(spice('logic-d-flipflop', text)), ms = Date.now() - t0;
  console.log(`  [wire quality] D flip-flop laid out from scratch in ${ms} ms:`, JSON.stringify(counts(a)));
  for (const k of REQUIRED) assert.equal(a[k].length, 0, `from scratch: required criterion ${k} = ${a[k].length}`);
  assert.equal(a.bodyOverlaps.length, 0);
  assert.ok(ms < 45000, `latency ${ms} ms`);
});
