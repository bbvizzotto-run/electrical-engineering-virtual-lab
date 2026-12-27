// Blocks that pass straight through (bypass=true; docs/VISUAL-EDITOR.md, "Passar direto"): kept in the drawing and in the file; in the circuit that runs,
// the output is the input. Only a block of one signal input and one signal output can (docs/evlm/PLANO.md, etapa 10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fromJSON, canBypass, bypassPins } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { buildContextMenu } from '../assets/js/editor/view/context-menu-model.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { validateEvlm } from '../assets/js/evlm/validate.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-bypass-')));
const EVLM = `evlm 1\nmodel t\nnetlist\nK1 = constant(y=u, value=2)\nG1 = gain(u=u, y=g, K=5)   % ganho\nS1 = sum(u1=g, u2=u, y=s, signs='++')\nPB = probe(u=g, name='g')\nPS = probe(u=s, name='s')\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\nend\n`;
const last = async (m, name) => (await runModel(m, {}, { loader })).signals[name].at(-1);

test('the menu offers bypass for blocks that can, and the way back for blocks that do', () => {
  const of = (o) => buildContextMenu({ kind: 'component', components: 1, wires: 0, ...o }).map((x) => x.id).filter((x) => /bypass$/.test(x));
  assert.deepEqual([of({ bypassable: 1 }), of({ bypassed: 1 }), of({ bypassable: 1, bypassed: 1 }), of({})], [['bypass'], ['unbypass'], ['bypass', 'unbypass'], []]);
});

test('only one signal input and one signal output: gain and transfer function yes; sum, resistor and source no', () => {
  const reg = createFastSimRegistry();
  assert.deepEqual(bypassPins(reg.getType('gain')), { input: 'u', output: 'y' });
  assert.equal(canBypass(reg.getType('tf')), true);
  for (const t of ['sum', 'resistor', 'constant', 'vdc']) assert.equal(canBypass(reg.getType(t)), false, t);
});

test('one step of undo, wires and parameters unchanged, and what cannot pass straight through is left as it is', () => {
  const doc = fromJSON(evlmView(EVLM).model.diagram, createFastSimRegistry()), stack = createCommandStack(doc), before = doc.toJSON();
  assert.equal(stack.setBypass(['G1', 'S1', 'K1'], true), true);
  assert.deepEqual(doc.state.components.filter((c) => c.bypass).map((c) => c.id), ['G1']); assert.equal(stack.undoDepth, 1);
  assert.deepEqual(doc.state.wires, before.wires); assert.equal(stack.setBypass(['G1'], true), false, 'already');
  assert.deepEqual(fromJSON(doc.toJSON(), createFastSimRegistry()).state.components, doc.state.components, 'kept in the JSON');
  stack.undo(); assert.deepEqual(doc.toJSON(), before);
  const bad = structuredClone(before); bad.components.find((c) => c.id === 'S1').bypass = true;
  assert.throws(() => fromJSON(bad, createFastSimRegistry()), /bypass/);
});

test('FastSim: the output is the input in the circuit that runs, and the block stays in the netlist that is written', async () => {
  const model = evlmView(EVLM).model, through = structuredClone(model);
  through.diagram.components.find((c) => c.id === 'G1').bypass = true;
  assert.ok(Math.abs(await last(model, 'g') - 10) < 1e-9); assert.ok(Math.abs(await last(model, 's') - 12) < 1e-9);
  assert.ok(Math.abs(await last(through, 'g') - 2) < 1e-9); assert.ok(Math.abs(await last(through, 's') - 4) < 1e-9);
  const written = toNetlist(through).components.find((c) => c.id === 'G1');
  assert.equal(written.type, 'gain'); assert.equal(written.bypass, true); assert.equal(Number(written.params.K), 5);
  const text = evlmView(EVLM.replace('G1 = gain(u=u, y=g, K=5)', 'G1 = gain(u=u, y=g, K=5, bypass=true)')).model;
  assert.equal(text.diagram.components.find((c) => c.id === 'G1').bypass, true); assert.ok(Math.abs(await last(text, 'g') - 2) < 1e-9);
});

test('a transfer function passes straight through too, and bypass and disabled together leave the block out', async () => {
  const tf = 'evlm 1\nmodel t\nnetlist\nK1 = constant(y=u, value=3)\nT1 = tf(u=u, y=y, num=[1], den=[1e-3, 1], bypass=true)\nPB = probe(u=y, name=\'y\')\nend\nsimulation = transient(tStop=1e-4, dt=1e-6)\nend\n';
  assert.ok(Math.abs(await last(evlmView(tf).model, 'y') - 3) < 1e-9, 'no lag: the output is the input from the start');
  const off = toNetlist(evlmView(tf.replace('bypass=true', 'bypass=true, disabled=true')).model, undefined, { live: true }).components;
  assert.equal(off.some((c) => c.id === 'T1'), false);
});

test('.evlm: bypass=true goes to the component\'s own line and comes out of it; E125 on a block of other ports', () => {
  const doc = createEvlmDocument(EVLM), edit = (f) => { const m = structuredClone(doc.view.model); f(m.diagram.components.find((c) => c.id === 'G1')); applyDiagram(doc, m, doc.view.viewRevision); };
  edit((c) => { c.bypass = true; });
  assert.match(doc.text, /G1 = gain\(u=u, y=g, K=5, bypass=true\) {3}% ganho/);
  edit((c) => { delete c.bypass; });
  assert.equal(doc.text, EVLM);
  const m = structuredClone(evlmView(EVLM).model); m.diagram.components.find((c) => c.id === 'G1').bypass = true;
  assert.match(printEvlmModel(m).text, /G1 = gain\(.*bypass=true/);
  const errors = (t) => validateEvlm(t, { engine: FASTSIM_ENGINE }).issues.filter((i) => i.severity === 'error');
  const bad = errors(EVLM.replace("signs='++')", "signs='++', bypass=true)"));
  assert.ok(bad.some((e) => e.code === 'E125' && /S1/.test(e.message)), JSON.stringify(bad));
  assert.deepEqual(errors(EVLM.replace('K=5)', 'K=5, bypass=true)')), []);
  const sub = 'evlm 1\nmodel t\nnetlist\nK1 = constant(y=u, value=2)\nF = f(u=u, y=y, bypass=true)\nPB = probe(u=y, name=\'y\')\nend\nmodel f\nports\nu = input()\ny = output()\nend\nnetlist\nG = gain(u=u, y=y, K=3)\nend\nend\nend\n';
  assert.deepEqual(errors(sub), [], 'a submodel of one input and one output can');
  assert.ok(errors(sub.replace('y = output()', 'y = output()\nz = output()')).some((e) => e.code === 'E125'));
});

test('a submodel of one input and one output passes straight through, with all that is inside it', async () => {
  const sub = 'evlm 1\nmodel t\nnetlist\nK1 = constant(y=u, value=2)\nF = f(u=u, y=y)\nPB = probe(u=y, name=\'y\')\nend\nsimulation = transient(tStop=1e-4, dt=1e-6)\nmodel f\nports\nu = input()\ny = output()\nend\nnetlist\nG = gain(u=u, y=y, K=3)\nend\nend\nend\n';
  assert.ok(Math.abs(await last(evlmView(sub).model, 'y') - 6) < 1e-9);
  assert.ok(Math.abs(await last(evlmView(sub.replace('F = f(u=u, y=y)', 'F = f(u=u, y=y, bypass=true)')).model, 'y') - 2) < 1e-9);
});

// Review of the PR (27/12/2026): vectors and complex signals pass as they are, and a sampled block that passes straight through stops giving its rate (Ts = -1 downstream).
const netModel = (components) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-5, decimation: 1 } });
const C = (id, type, ports, params = {}, extra = {}) => ({ id, type, ports, params, ...extra });
const P = (sig) => C(`P_${sig}`, 'probe', { u: sig }, { name: sig });

test('a vector and a complex signal pass straight through as they are', async () => {
  const vec = await runModel(netModel([C('K', 'constant', { y: 'u' }, { value: '[1 2 3]' }), C('G', 'gain', { u: 'u', y: 'g' }, { K: 5 }, { bypass: true }), P('g')]), {}, { loader });
  assert.deepEqual(vec.signals.g.map((e) => e.at(-1)), [1, 2, 3], 'one series per element, each as it came');
  const cx = await runModel(netModel([C('R', 'constant', { y: 'r' }, { value: 3 }), C('I', 'constant', { y: 'i' }, { value: 4 }), C('Z', 'real2complex', { re: 'r', im: 'i', z: 'z' }),
    C('G', 'gain', { u: 'z', y: 'g' }, { K: 2 }, { bypass: true }), C('A', 'complex2real', { z: 'g', re: 'a', im: 'b' }), P('a'), P('b')]), {}, { loader });
  assert.deepEqual([cx.signals.a.at(-1), cx.signals.b.at(-1)], [3, 4]);
});

test('Ts = -1 downstream: a sampled block that passes straight through gives no rate; the one before it does, and a continuous input is refused with the reason', async () => {
  const sine = C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 500 });
  const sampled = await runModel(netModel([sine, C('A', 'sampler', { u: 'u', y: 'a' }, { Ts: 1e-4 }), C('Z', 'zoh', { u: 'a', y: 'z' }, { Ts: 2e-4 }, { bypass: true }), C('D', 'delay', { u: 'z', y: 'd' }, { Ts: -1 }), P('d')]), {}, { loader });
  assert.deepEqual(sampled.rates.d, { Ts: 1e-4, offset: 0 }, 'the rate of the sampler before it, not the 2e-4 of the bypassed zoh');
  await assert.rejects(runModel(netModel([sine, C('Z', 'zoh', { u: 'u', y: 'z' }, { Ts: 2e-4 }, { bypass: true }), C('D', 'delay', { u: 'z', y: 'd' }, { Ts: -1 }), P('d')]), {}, { loader }), /D: /);
});

test('disabled and passing straight through: disabled wins (the block leaves the circuit); enabled again, it passes straight through again', async () => {
  const m = (disabled) => netModel([C('K', 'constant', { y: 'u' }, { value: 2 }), C('G', 'gain', { u: 'u', y: 'g' }, { K: 5 }, { bypass: true, ...(disabled ? { disabled: true } : {}) }), P('g')]);
  assert.equal(toNetlist(m(true), null, { live: true }).components.some((c) => c.id === 'G'), false);
  assert.equal((await runModel(m(false), {}, { loader })).signals.g.at(-1), 2);
});
