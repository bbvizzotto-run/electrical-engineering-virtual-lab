// BlackBox Controller: a compiled module with no source runs like the C Code Block that produced it; the pins come from the module, a block that
// disagrees with its module fails with a clear message, and the module travels in .evlm as a base64 fence (docs/C-CONTROLLER-ABI.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {cFunctionJob, stringifyCFiles} from '../assets/js/fastsim/c-function.js';
import {describeController, compareControllers} from '../assets/js/fastsim/c-controller.js';
import {blackBoxParamsOf, createBlackBoxInstance} from '../assets/js/fastsim/blackbox.js';
import {bytesToBase64} from '../assets/js/fastsim/simple-c.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const dir = await mkdtemp(join(tmpdir(), 'fastsim-bb-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
test.after(() => rm(dir, {recursive: true, force: true}));
const model = (components) => ({format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {}, states: {}, scripts: {init: '', functions: '', post: ''}, simulation: {tStop: 0.0009, dt: 1e-4, decimation: 1, switchingEvents: true}, netlist: {components}});
const probe = (id, net) => ({id: 'P' + id, type: 'probe', params: {name: id}, ports: {u: net}});
const SRC = '#include "eevl.h"\nstatic double x;\nvoid eevl_init(void) { x = 0; }\nvoid eevl_step_fast(void) { x += (adc - x) * (Ts / (tau + Ts)); est = x; }\n';
const cparams = {Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: 'adc', outNames: 'est', parNames: 'tau', args: '1e-3', cMain: 'main.c', cFiles: stringifyCFiles({'main.c': SRC})};
const built = await compileWithWcc(cFunctionJob(cparams), {wasmBytes, sysroot});
assert.equal(built.exitCode, 0, built.stderr);
const bytes = built.wasm, b64 = bytesToBase64(bytes);
const step = (v) => (1 - 1e-4 / (1e-3 + 1e-4)) * v;   // not used directly: the reference is the recurrence below
const reference = (u, k) => { let x = 0; const out = []; for (let i = 0; i < k; i++) { x += (u - x) * (1e-4 / (1e-3 + 1e-4)); out.push(x); } return out; };

test('the descriptor of the module gives the pins of the block', () => {
  const d = describeController(bytes);
  assert.deepEqual(blackBoxParamsOf(d), {nin: 1, nout: 1, inNames: 'adc', outNames: 'est', parNames: 'tau'});
  assert.equal(d.slow, false);
  void step;
});
test('a BlackBox block runs the module like the C Code Block that produced it', async () => {
  const bb = {Ts: 1e-4, slowRatio: 0, ...blackBoxParamsOf(describeController(bytes)), args: '1e-3', cWasm: b64};
  const m = model([{id: 'IN', type: 'constant', params: {value: '2'}, ports: {y: 'a'}}, {id: 'B1', type: 'blackbox', params: bb, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]);
  const r = await runModel(m, {}, {loader});
  const expect = reference(2, 10);
  r.signals.o.forEach((v, k) => assert.ok(Math.abs(v - expect[k]) < 1e-14, `${k}: ${v} vs ${expect[k]}`));
});
test('a block that disagrees with its module fails with a clear message', () => {
  const ok = {Ts: 1e-4, slowRatio: 0, ...blackBoxParamsOf(describeController(bytes)), args: '1e-3', cWasm: b64};
  assert.ok(createBlackBoxInstance(ok, {id: 'B1', values: [1e-3]}));
  assert.throws(() => createBlackBoxInstance({...ok, inNames: 'other'}, {id: 'B1', values: [1e-3]}), /import the module again/);
  assert.throws(() => createBlackBoxInstance({...ok, nin: 2, inNames: 'adc, v'}, {id: 'B1', values: [1e-3]}), /import the module again/);
  assert.throws(() => createBlackBoxInstance({...ok, slowRatio: 3}, {id: 'B1', values: [1e-3]}), /no slow task/);
  assert.throws(() => createBlackBoxInstance({...ok, cWasm: ''}, {id: 'B1'}), /import a \.wasm/);
  assert.throws(() => createBlackBoxInstance({...ok, cWasm: bytesToBase64(new Uint8Array([0, 1, 2, 3]))}, {id: 'B1'}), /./);
});
test('two modules are compared bit by bit with the same inputs', () => {
  const same = compareControllers(bytes, bytes, {steps: 50});
  assert.equal(same.same, true);
  const src2 = SRC.replace('x += (adc - x)', 'x += (adc - x) * 1.0000001');
  return compileWithWcc(cFunctionJob({...cparams, cFiles: stringifyCFiles({'main.c': src2})}), {wasmBytes, sysroot}).then((r2) => {
    const diff = compareControllers(bytes, r2.wasm, {steps: 50});
    assert.equal(diff.same, false);
  });
});
test('in .evlm the module is file=: it simulates from the folder, prints back as file= and never carries the bytes', async () => {
  const {resolveFolderSources} = await import('../assets/js/fastsim/folder-sources.js');
  const TEXT = `evlm 1\nmodel bb\n  netlist\n    REF = constant(y=a, value=2)\n    B1 = blackbox(inputs={adc: a}, outputs={est: o}, parameters={tau: 1e-3}, Ts=1e-4, file='ctl/obs.wasm')\n    P1 = probe(u=o, name='o')\n  end\n  simulation = transient(tStop=0.0009, dt=1e-4, decimation=1)\nend\n`;
  const c = compileEvlm(TEXT, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  const comp = c.model.netlist.components.find((x) => x.id === 'B1');
  assert.equal(comp.params.file, 'ctl/obs.wasm'); assert.equal(comp.params.cWasm, undefined);
  assert.equal(comp.params.nin, 1); assert.equal(comp.params.parNames, 'tau');
  const run = structuredClone(c.model);
  await resolveFolderSources(run, {readPath: async () => null, readBytes: async (p) => (p === 'ctl/obs.wasm' ? bytes : null)});
  const r = await runModel(run, {}, {loader});
  const expect = reference(2, 10);
  r.signals.o.forEach((v, k) => assert.ok(Math.abs(v - expect[k]) < 1e-14, `${k}: ${v}`));
  const printed = printEvlmModel(c.model).text;
  assert.match(printed, /file='ctl\/obs\.wasm'/); assert.doesNotMatch(printed, /cWasm=|```wasm/);
  assert.ok(compileEvlm(printed, {engine: FASTSIM_ENGINE}).canSimulate, printed);
});

test('a module over the size limit is refused before it is decoded, whatever the way it arrived', async () => {
  const {BLACKBOX_MAX_BYTES} = await import('../assets/js/fastsim/blackbox.js');
  const huge = 'A'.repeat(Math.ceil(BLACKBOX_MAX_BYTES * 4 / 3) + 8);
  assert.throws(() => createBlackBoxInstance({...cparams, cWasm: huge}, {id: 'BB'}), /larger than 4 MiB/);
});

test('a descriptor the block cannot show is refused (no ports, reserved names)', async () => {
  const {checkBlackBoxDescriptor} = await import('../assets/js/fastsim/blackbox.js');
  const d = (inputs, outputs, params = []) => ({inputs, outputs, params, slow: false});
  const pin = (name) => ({name, width: 1});
  assert.doesNotThrow(() => checkBlackBoxDescriptor(d([pin('a')], [pin('b')], ['k'])));
  assert.throws(() => checkBlackBoxDescriptor(d([], [pin('b')])), /cannot use/);
  assert.throws(() => checkBlackBoxDescriptor(d([pin('Ts')], [pin('b')])), /cannot use/);
});

test('the 4 MiB limit counts decoded bytes including the final partial base64 group', () => {
  for (const size of [4194303, 4194304, 4194305, 4194306]) {
    const cWasm = Buffer.alloc(size).toString('base64');
    // Zero bytes are not a module. At or below the limit they reach module validation.
    assert.throws(() => createBlackBoxInstance({cWasm}), (error) =>
      error.code === 'module' && /larger than 4 MiB/.test(error.message) === (size > 4194304));
  }
});

test('the module that runs is the file of the folder now: its SHA is reported, and a replaced file (same contract, other gain) is flagged against the one chosen', async () => {
  const {resolveFolderSources, sha256Hex} = await import('../assets/js/fastsim/folder-sources.js');
  const gainSrc = (g) => `#include "eevl.h"\nvoid eevl_step_fast(void) { est = ${g} * adc; }\n`;
  const mk = async (g) => { const r = await compileWithWcc(cFunctionJob({...cparams, parNames: 'tau', cFiles: stringifyCFiles({'main.c': gainSrc(g)})}), {wasmBytes, sysroot}); assert.equal(r.exitCode, 0, r.stderr); return r.wasm; };
  const [two, three] = [await mk(2), await mk(3)];
  const hash2 = await sha256Hex(two), hash3 = await sha256Hex(three);
  assert.notEqual(hash2, hash3);
  assert.deepEqual(blackBoxParamsOf(describeController(two)), blackBoxParamsOf(describeController(three)), 'same contract');
  let current = two;
  const reader = {readPath: async () => null, readBytes: async () => current};
  const m = () => model([{id: 'K', type: 'constant', params: {value: 2}, ports: {y: 'a'}}, {id: 'B1', type: 'blackbox', params: {Ts: 1e-4, slowRatio: 0, ...blackBoxParamsOf(describeController(two)), args: '1e-3', file: 'ctl/obs.wasm', bbHash: hash2}, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]);
  const first = m(); const r1 = await resolveFolderSources(first, reader);
  assert.deepEqual(r1.modules, [{id: 'B1', file: 'ctl/obs.wasm', sha: hash2, chosen: hash2, changed: false}]);
  assert.equal((await runModel(first, {}, {loader})).signals.o.at(-1), 4);
  current = three;   // the file is replaced in the folder: the link follows the path, the change is reported
  const again = m(); const r2 = await resolveFolderSources(again, reader);
  assert.deepEqual(r2.modules, [{id: 'B1', file: 'ctl/obs.wasm', sha: hash3, chosen: hash2, changed: true}]);
  assert.equal(again.netlist.components[1].params.bbHash, hash3, 'the run carries the SHA of the bytes that run');
  assert.equal((await runModel(again, {}, {loader})).signals.o.at(-1), 6);
});
