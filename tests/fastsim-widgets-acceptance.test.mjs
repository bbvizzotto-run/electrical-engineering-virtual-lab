// Acceptance trial of the widgets (ROADMAP: slider -> gain 2 -> display and scope, from 1 to 3 and so 2 to 6 at the recorded instant), without a page:
// a scenario opened by the core of `simulate()`, with and without visualization. The page part: scripts/check-fastsim-acceptance-browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeLoader} from './helpers/harness.mjs';
import {runModel} from '../assets/js/fastsim/runner.js';
import {runEvlm, validateEvlm} from '../assets/js/evlm/run.js';
import {isOff, offId, partsOf, unfold} from '../assets/js/fastsim/scenarios.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsa-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const run = (m, p, extra) => runModel(m, p, {loader, ...extra});
const T0 = 0.0037;
const text = ({sinks = '', source = 'S1 = cmd_slider(y=x, min=0, max=10, step=1, initial=1)', scenarios = `aula = scenario(label='Aula 1', values={K: 2}, commands=[${T0}, 'S1', 3])`} = {}) => `evlm 1
model trial
  parameters
    K = param(5)
  end
  scenarios
    ${scenarios}
    longo = scenario(label='Longo', values={K: 2}, tStop=0.02, disabled=['R9'])
  end
  netlist
    ${source}
    G = gain(u=x, y=y, K=K)
    P = probe(u=y, name='y')
    R9 = constant(y=q, value=1)
    P9 = probe(u=y, name='y9')
${sinks}
  end
  checks
    fim = steady(y, min=5.9, max=6.1, after=0.005, scenario='aula')
  end
  simulation = transient(tStop=0.01, dt=1e-4, decimation=1)
end
`;
const SINKS = "    D1 = display(u=y)\n    E1 = scope(u=y)";
const sim = async (t, values = {}) => { const r = await runEvlm(t, {values, lang: 'en', run}); assert.ok(r.canSimulate, JSON.stringify(r.problems)); return r; };

test('from 1 to 3 the output goes from 2 to 6 at the recorded instant', async () => {
  const r = await sim(text({sinks: SINKS}), {scenario: 'aula'}), y = r.signals.y, k = r.t.findIndex((t) => t >= T0);
  assert.equal(r.t[k], 37 * 1e-4); assert.equal(y[k - 1], 2); assert.equal(y[k], 6); assert.equal(y.at(-1), 6);
  assert.deepEqual(r.signals.D1, y); assert.deepEqual(r.signals.E1, y);
  assert.equal(r.passed, true, 'the checks of the scenario count');
});

test('the signals are the same with and without visualization, and in a second run', async () => {
  const a = await sim(text({sinks: SINKS}), {scenario: 'aula'}), b = await sim(text(), {scenario: 'aula'}), c = await sim(text({sinks: SINKS}), {scenario: 'aula'});
  assert.deepEqual(b.t, a.t); assert.deepEqual(b.signals.y, a.signals.y); assert.deepEqual(c.signals, a.signals);
});

test('without commands the slider is a constant with its initial value', async () => {
  const a = await sim(text()), b = await sim(text({source: 'S1 = constant(y=x, value=1)'}));
  assert.deepEqual(a.signals.y, b.signals.y); assert.equal(a.signals.y.at(-1), 5, 'no scenario asked for: the values of the text');
});

test('press and release in consecutive steps give a pulse of one step, not of zero', async () => {
  const r = await sim(text({source: 'S1 = cmd_button(y=x)', scenarios: "aula = scenario(label='A', values={K: 2}, commands=[0.0037, 'S1', 1; 0.0037, 'S1', 0])"}), {scenario: 'aula'});
  assert.deepEqual(Array.from(r.signals.y).flatMap((v, i) => (v ? [i] : [])), [37]);
});

test('a scenario: by name or label, other values over its own, its stop time, and an error when it does not exist', async () => {
  assert.equal((await sim(text(), {scenario: 'Aula 1'})).signals.y.at(-1), 6);
  assert.equal((await sim(text(), {scenario: 'aula', K: 10})).signals.y.at(-1), 30);
  const long = await sim(text(), {scenario: 'longo'}); assert.ok(Math.abs(long.t.at(-1) - 0.02) < 1e-9); assert.equal(long.signals.y.at(-1), 2);
  const v = validateEvlm(text(), {values: {scenario: 'outro'}, lang: 'pt-BR'}); assert.equal(v.ok, false); assert.equal(v.canSimulate, false); assert.match(v.problems.at(-1).message, /cenário 'outro' \(tem: aula, longo\)/);
  const own = text().replace('K = param(5)', "K = param(5)\n    scenario = param(1)"); assert.equal((await sim(own, {scenario: 4})).parameters.scenario, 4, 'a parameter with that name comes first');
});

test('the circuit that is checked and run is the one the scenario leaves, with components, groups and arrays', async () => {
  const two = `evlm 1
model topo
  scenarios
    a = scenario(label='A', values={}, disabled=['S2'])
    b = scenario(label='B', values={}, disabled=['GR'])
    none = scenario(label='None', values={}, disabled=['GR', 'S2'])
    both = scenario(label='Both', values={})
  end
  netlist
    S1 = cmd_slider(y=x, min=0, max=10, step=1, initial=3, group='GR')
    S2 = constant(y=x, value=7)
    P = probe(u=x, name='x')
  end
  simulation = transient(tStop=0.001, dt=1e-4, decimation=1)
end
`;
  const check = (t, scenario) => validateEvlm(t, {values: scenario ? {scenario} : {}, lang: 'en'}), codes = (r) => r.problems.filter((p) => p.severity === 'error').map((p) => p.kind);
  assert.equal(check(two).canSimulate, false, 'two sources in one net'); const clash = codes(check(two)); assert.equal(clash.length > 0, true);
  assert.equal((await sim(two, {scenario: 'a'})).signals.x.at(-1), 3); assert.equal((await sim(two, {scenario: 'b'})).signals.x.at(-1), 7, 'a group');
  assert.deepEqual(codes(check(two, 'both')), clash); assert.equal((await runEvlm(two, {values: {scenario: 'both'}, run})).canSimulate, false);
  const none = check(two, 'none'); assert.equal(none.canSimulate, false, 'no source left'); assert.ok(none.problems.some((p) => p.severity === 'error' && p.line > 0)); assert.equal((await runEvlm(two, {values: {scenario: 'none'}, run})).canSimulate, false);
  // out in the text, and in by a scenario that does not name it
  const off = two.replace('value=7)', 'value=7, disabled=true)'); assert.equal((await sim(off)).signals.x.at(-1), 3); assert.equal((await sim(off, {scenario: 'b'})).signals.x.at(-1), 7);
  // one of an array, by its name in the text or in the editor, and all of it
  const many = (names) => two.replace("disabled=['S2'])", `disabled=[${names}])`).replace("    S2 = constant(y=x, value=7)\n", "    for k = 1:2\n      C(k) = constant(y=x, value=k)\n    end\n");
  for (const n of ["'S1', 'C(2)'", "'S1', 'C_2'"]) assert.equal((await sim(many(n), {scenario: 'a'})).signals.x.at(-1), 1, n);
  assert.equal((await sim(many("'C'"), {scenario: 'a'})).signals.x.at(-1), 3);
});

test('a name of `disabled` is the same component in the Canvas and in simulate, also when the editor id of an instance collides with a component', async () => {
  const text = (names, n = 2) => `evlm 1
model clash
  parameters
    N = param(${n}, min=1, max=9, structural=true)
  end
  scenarios
    a = scenario(label='A', values={}, disabled=[${names}])
    more = scenario(label='More', values={N: 3}, disabled=['C_3', 'C_2'])
  end
  netlist
    for k = 1:N
      C(k) = constant(y=x(k), value=k)
    end
    C_2 = constant(y=z, value=9)
    D1 = display(u=x(2))
    D2 = display(u=z)
  end
  simulation = transient(tStop=0.001, dt=1e-4, decimation=1)
end
`;
  const off = (t, scenario) => { const c = validateEvlm(t, {values: {scenario}, lang: 'en'}).compiled; return [...(c.model.diagram?.components ?? c.model.netlist.components)].filter((x) => x.disabled).map((x) => c.ids[c.ir.root]?.[x.id] ?? x.id); };
  const canvas = (t, name) => {   // what the page does with the open model
    const c = validateEvlm(t).compiled, names = c.ids[c.ir.root], p = partsOf(c.model.diagram ?? c.model.netlist, () => true, names), v = unfold(c.model.scenarios, p).find((s) => s.name === name).values;
    return Object.keys(v).filter((k) => isOff(k) && v[k]).map((k) => names[offId(k)] ?? offId(k));
  };
  for (const [names, want] of [["'C_2'", ['C_2']], ["'C_2_'", ['C(2)']], ["'C(2)'", ['C(2)']], ["'C'", ['C(1)', 'C(2)']]]) {
    assert.deepEqual(off(text(names), 'a'), want, names); assert.deepEqual(canvas(text(names), 'a'), want, `Canvas ${names}`);
  }
  for (const [n, warns] of [['C_2_', false], ['C_1', false], ['Q_1', true]]) assert.equal(validateEvlm(text(`'${n}'`), {values: {scenario: 'a'}}).problems.some((q) => q.kind === 'scenarioOff' && q.message.includes(n)), warns, `warning about ${n}`);
  // the reader of the component taken out has no source: refused at the check; the other one still would run alone
  const kinds = (names) => validateEvlm(text(names), {values: {scenario: 'a'}, lang: 'en'}).problems.filter((p) => p.severity === 'error').map((p) => p.message).join();
  assert.match(kinds("'C_2'"), /\bz\b/); assert.doesNotMatch(kinds("'C_2'"), /x\(2\)/); assert.match(kinds("'C_2_'"), /x\(2\)/); assert.doesNotMatch(kinds("'C_2_'"), /\bz\b/);
  const alone = (names, gone) => text(names).replace(gone, ''); assert.equal((await sim(alone("'C_2'", '    D2 = display(u=z)\n'), {scenario: 'a'})).signals.D1.at(-1), 2); assert.equal((await sim(alone("'C_2_'", '    D1 = display(u=x(2))\n'), {scenario: 'a'})).signals.D2.at(-1), 9);
  // the instances are the ones the values of the scenario give
  assert.deepEqual(off(text("'C'"), 'more'), ['C(3)', 'C_2']);
});
