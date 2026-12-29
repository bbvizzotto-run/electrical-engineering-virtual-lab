// Recorded commands of a scenario (W3b): text of the .evlm, rules of the scenarios, and the replay by instant, without a Canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeLoader} from './helpers/harness.mjs';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createCommandQueue, createTimedReplay} from '../assets/js/editor/widgets/command-queue.js';
import {scenarioCommands} from '../assets/js/editor/domains/fastsim-widgets.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {activeScenario, addScenario, followNames, removeScenario, setCommands, twin, updateScenario} from '../assets/js/fastsim/scenarios.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsr-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const TEXT = `evlm 1
model rec
  scenarios
    aula = scenario(label='Aula', values={}, commands=[0.002, 'S1', 3; 0.004, 'B1', 1; 0.0041, 'B1', 0])
  end
  netlist
    S1 = cmd_slider(y=x, min=0, max=10, step=1, initial=1)
    B1 = cmd_button(y=b)
    G = gain(u=x, y=y, K=2)
    DY = display(u=y)
    DB = display(u=b)
  end
  simulation = transient(tStop=0.01, dt=1e-4, decimation=1)
end
`;
const ROWS = [[0.002, 'S1', 3], [0.004, 'B1', 1], [0.0041, 'B1', 0]];
const open = (text = TEXT) => { const d = createEvlmDocument(text); assert.deepEqual(validateEvlm(text).issues.filter((i) => i.severity === 'error'), []); return d; };
const parts = (m) => [...(m.diagram?.components ?? []), ...(m.netlist?.components ?? [])];
const run = (m, commands) => runModel(m, {}, {loader, keepResult: true, ...(commands ? {commands: createTimedReplay(commands)} : {})});

test('the text: read, printed back the same, and kept when the page changes the scenarios', () => {
  const doc = open(), m = doc.view.model;
  assert.deepEqual(m.scenarios[0].commands, ROWS);
  assert.deepEqual(createEvlmDocument(printEvlmModel(m).text).view.model.scenarios, m.scenarios);
  const changed = structuredClone(m); changed.scenarios = setCommands(m.scenarios, 'aula', [[0.1 + 0.2, 'S1', -2.5]]);
  applyDiagram(doc, changed, doc.view.viewRevision);
  assert.deepEqual(createEvlmDocument(doc.text).view.model.scenarios[0].commands, [[0.1 + 0.2, 'S1', -2.5]], 'full precision');
});

test('the text: errors where the list is not instants, names and values in order', () => {
  const codes = (list) => validateEvlm(TEXT.replace(/commands=\[.*?\]/, `commands=${list}`)).issues.filter((i) => i.severity === 'error').map((i) => i.code);
  for (const bad of ["[0.1, 'S1']", "[-1, 'S1', 2]", '[0.1, 3, 2]', "[0.2, 'S1', 2; 0.1, 'S1', 3]", "'S1'", "[0.1, 'S1', 'x']"]) assert.deepEqual(codes(bad), ['E123'], bad);
  assert.deepEqual(codes("[0, 'S1', -2]"), []);
});

test('a model without recorded commands, as written before, opens and prints without them', () => {
  const m = open(TEXT.replace(/, commands=\[.*?\]/, '')).view.model;
  assert.equal('commands' in m.scenarios[0], false);
  assert.doesNotMatch(printEvlmModel(m).text, /commands/);
});

test('the replay: each command at its instant, twice the same; without it the initial values hold', async () => {
  const m = open().view.model, {commands, missing} = scenarioCommands(m.scenarios[0].commands, parts(m));
  assert.deepEqual(missing, []); assert.deepEqual(commands.map((c) => c.kind), ['level', 'event', 'event']);
  const a = await run(m, commands), b = await run(m, commands), plain = await run(m);
  assert.deepEqual(a.inputLog.map((e) => [e.step, e.id, e.value]), [[20, 'S1', 3], [40, 'B1', 1], [41, 'B1', 0]]);
  assert.equal(a.signals.DY[19], 2); assert.equal(a.signals.DY[20], 6);
  assert.deepEqual(a.signals, b.signals); assert.deepEqual(a.t, plain.t);
  assert.ok(plain.signals.DY.every((v) => v === 2)); assert.ok(plain.signals.DB.every((v) => v === 0));
});

test('a recorded log replayed by instant is the live run, also with steps cut by a clock', async () => {
  const m = structuredClone(open(TEXT.replace('    DY =', '    Z = zoh(u=y, y=z, Ts=1.5e-4)\n    DZ = display(u=z)\n    DY =')).view.model); m.simulation = {...m.simulation, switchingEvents: true};
  const live = createCommandQueue(); let n = 0;
  const source = {take: (s, t) => { if (n++ === 7) { live.level('S1', 4); live.edge('B1', 1); live.edge('B1', 0); } return live.take(s, t); }, pending: () => (n < 9 ? 1 : live.pending())};
  const a = await runModel(m, {}, {loader, keepResult: true, commands: source}); assert.equal(a.inputLog.length, 3);
  const b = await run(m, scenarioCommands(a.inputLog.map((e) => [e.t, e.id, e.value]), parts(m)).commands);
  assert.ok(a.stats.clockCuts > 0); assert.deepEqual(b.signals, a.signals); assert.deepEqual(b.inputLog.map((e) => e.step), a.inputLog.map((e) => e.step));
});

test('with a longer step no edge is lost: one per step, in order, and the last level wins', async () => {
  const m = structuredClone(open().view.model); m.simulation = {...m.simulation, dt: 1e-3};
  const r = await run(m, scenarioCommands([[0.0021, 'S1', 5], [0.0022, 'S1', 6], [0.0041, 'B1', 1], [0.0042, 'B1', 0]], parts(m)).commands);
  assert.deepEqual(r.inputLog.map((e) => [e.step, e.id, e.value]), [[3, 'S1', 6], [5, 'B1', 1], [6, 'B1', 0]]);
});

test('commands after the end are counted, and those of a widget that is gone or disabled are named', async () => {
  const m = open().view.model, r = await run(m, [{t: 0.5, id: 'S1', kind: 'level', value: 2}]);
  assert.equal(r.inputDiscarded, 1);
  assert.deepEqual(scenarioCommands(ROWS, [{id: 'S1', type: 'cmd_slider', disabled: true}, {id: 'B1', type: 'gain'}]), {commands: [], missing: ['S1', 'B1']});
});

test('the rules: commands are not values, stay when the scenario is updated, tell twins apart and follow a new name', () => {
  const base = {K: 1}, one = addScenario([], {label: 'A', current: base, base}).scenarios, two = setCommands(addScenario(one, {label: 'B', current: base, base}).scenarios, 'b', ROWS);
  assert.equal(activeScenario(two, base).name, 'a'); assert.equal(activeScenario(two, base, 'b').name, 'b');
  assert.equal(twin(two, two[1]), null);
  assert.deepEqual(updateScenario(two, 'b', {current: {K: 2}, base}).find((s) => s.name === 'b').commands, ROWS);
  assert.equal('commands' in setCommands(two, 'b', [])[1], false); assert.equal(removeScenario(two, 'b').length, 1);
  const at = (id) => ({components: [{id, type: 'cmd_slider', position: {x: 0, y: 0}}]});
  assert.deepEqual(followNames(two, at('S1'), at('S9'))[1].commands.map((c) => c[1]), ['S9', 'B1', 'B1']);
  assert.equal(followNames(two, at('S1'), {components: []}), null);
});

test('the queue gives the applied commands once, and keeps none: a continuous run does not grow', () => {
  const q = createCommandQueue(); let seen = 0;
  for (let i = 0; i < 5000; i++) { q.level('S1', i); q.take(i, i); if (i % 100 === 99) seen += q.drainLog().length; }
  assert.equal(seen, 5000); assert.deepEqual(q.drainLog(), []); assert.deepEqual(q.log(), []);
  const r = createTimedReplay([{t: 0, id: 'S1', kind: 'level', value: 1}]); r.take(0, 0); assert.equal(r.drainLog().length, 1);
});
