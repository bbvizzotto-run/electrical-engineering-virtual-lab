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
