import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {buildCFunction} from '../assets/js/fastsim/c-function-build.js';
import {cFunctionJob, cFunctionSignature, cFunctionPorts, cFunctionPinLabels, cFunctionTasks, stringifyCFiles, parseCFiles} from '../assets/js/fastsim/c-function.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compile = (job) => compileWithWcc(job, {wasmBytes, sysroot});
const dir = await mkdtemp(join(tmpdir(), 'fastsim-cf-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
test.after(() => rm(dir, {recursive: true, force: true}));
const base = {Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: '', outNames: '', parNames: '', args: '', cMain: 'main.c'};
const model = (components, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {}, states: {}, scripts: {init: '', functions: '', post: ''}, simulation: {tStop: 0.0009, dt: 1e-4, decimation: 1, switchingEvents: true, ...extra}, netlist: {components}});
const probe = (id, net) => ({id: 'P' + id, type: 'probe', params: {name: id}, ports: {u: net}});

test('a project with a header, a parameter, init and a named pin runs and matches the arithmetic', async () => {
  const files = {'main.c': '#include "eevl.h"\n#include "gain.h"\nstatic double acc;\nvoid eevl_init(void) { acc = 10.0; }\nvoid eevl_step_fast(void) { acc += apply(K, e) * Ts; y1 = acc + sin(0.0); }\n', 'gain.h': 'static inline double apply(double k, double x) { return k * x; }\n'};
  const p = {...base, inNames: 'e', parNames: 'K', args: '3', cFiles: stringifyCFiles(files)};
  const m = model([{id: 'IN', type: 'constant', params: {value: '2'}, ports: {y: 'u'}}, {id: 'C1', type: 'c_function', params: p, ports: {u1: 'u', y1: 'o'}}, probe('o', 'o')]);
  assert.equal(await buildCFunction(m, compile), 1);
  assert.match(p.cStamp, /^[0-9a-f]+-[0-9a-f]+-[0-9a-f]+$/); assert.ok(p.cWasm);
  assert.equal(await buildCFunction(m, compile), 0, 'current: nothing compiles again');
  const r = await runModel(m, {}, {loader});
  const expect = Array.from({length: 10}, (_, k) => 10 + 3 * 2 * 1e-4 * (k + 1));
  r.signals.o.forEach((v, k) => assert.ok(Math.abs(v - expect[k]) < 1e-12, `${k}: ${v} vs ${expect[k]}`));
});
test('the slow task runs first on the shared instants and the outputs are held', async () => {
  const files = {'main.c': '#include "eevl.h"\nstatic double s, f;\nvoid eevl_step_slow(void) { s += 1.0; }\nvoid eevl_step_fast(void) { f += 1.0; y1 = 100.0 * s + f; }\n'};
  const p = {...base, slowRatio: 4, cFiles: stringifyCFiles(files)};
  const m = model([{id: 'IN', type: 'constant', params: {value: '0'}, ports: {y: 'u'}}, {id: 'C1', type: 'c_function', params: p, ports: {u1: 'u', y1: 'o'}}, probe('o', 'o')]);
  await buildCFunction(m, compile);
  const r = await runModel(m, {}, {loader});
  assert.deepEqual(Array.from(r.signals.o), [101, 102, 103, 104, 205, 206, 207, 208, 309, 310]);
});
test('vector pins keep their width and name', async () => {
  const files = {'main.c': '#include "eevl.h"\nvoid eevl_step_fast(void) { s = v[0] + v[1] + v[2]; d[0] = v[0] * k; d[1] = v[2] * k; }\n'};
  const p = {...base, nin: 2, nout: 2, inNames: 'v[3], k', outNames: 's, d[2]', cFiles: stringifyCFiles(files)};
  assert.deepEqual(cFunctionPinLabels(p), {ins: ['v[3]', 'k'], outs: ['s', 'd[2]']});
  const m = model([{id: 'IN', type: 'constant', params: {value: '[1;2;3]'}, ports: {y: 'v'}}, {id: 'K', type: 'constant', params: {value: '10'}, ports: {y: 'k'}},
    {id: 'C1', type: 'c_function', params: p, ports: {u1: 'v', u2: 'k', y1: 'so', y2: 'do'}}, probe('so', 'so')]);
  await buildCFunction(m, compile);
  const r = await runModel(m, {}, {loader});
  assert.equal(r.signals.so[0], 6);
});
test('errors: missing step, task/ratio mismatch, bad names and the compiler diagnostics carry file and line', async () => {
  const mk = (files, extra = {}) => ({...base, cFiles: stringifyCFiles(files), ...extra});
  assert.throws(() => cFunctionJob(mk({'main.c': 'void x(void){}'})), /eevl_step_fast/);
  assert.throws(() => cFunctionJob(mk({'main.c': 'void eevl_step_fast(void){}\nvoid eevl_step_slow(void){}'})), /ratio must be ≥ 1/);
  assert.throws(() => cFunctionJob(mk({'main.c': 'void eevl_step_fast(void){}'}, {slowRatio: 2})), /not defined/);
  assert.throws(() => cFunctionJob(mk({'main.c': '// void eevl_step_fast(void){}\n'})), /eevl_step_fast/, 'a commented definition does not count');
  assert.throws(() => cFunctionJob(mk({'other.c': 'x'})), /main file main.c does not exist/);
  assert.throws(() => cFunctionPorts({...base, inNames: 'int'}), /invalid name/);
  assert.throws(() => cFunctionPorts({...base, inNames: 'a', outNames: 'a'}), /duplicate/);
  assert.throws(() => cFunctionPorts({...base, parNames: 'eevl_x'}), /invalid parameter/);
  const m = model([{id: 'C1', type: 'c_function', params: mk({'main.c': '#include "eevl.h"\nvoid eevl_step_fast(void) {\n  y1 = undefined_name;\n}\n'}), ports: {u1: 'u', y1: 'o'}}]);
  await assert.rejects(buildCFunction(m, compile), /^Error: C1: main\.c:3/);
});
test('the stamp ignores other .c files and changes with headers, ports and the slow ratio', () => {
  const files = {'main.c': 'a', 'h.h': 'b', 'other.c': 'c'}, p = {...base, cFiles: stringifyCFiles(files)};
  const s = cFunctionSignature(p);
  assert.equal(cFunctionSignature({...p, cFiles: stringifyCFiles({...files, 'other.c': 'changed'})}), s);
  for (const q of [{cFiles: stringifyCFiles({...files, 'h.h': 'x'})}, {inNames: 'q'}, {slowRatio: 3}, {nin: 2}]) assert.notEqual(cFunctionSignature({...p, ...q}), s, JSON.stringify(q));
  assert.deepEqual(cFunctionTasks({'a.c': '/* void eevl_init(void){} */ void eevl_step_fast ( void ) {}'}, 'a.c'), {fast: true, slow: false, init: false});
  assert.deepEqual(parseCFiles('not json'), {});
});
test('editor type: pins follow nin/nout, the files are a multiline field, the text model keeps the project', async () => {
  const {createRegistry, componentPorts} = await import('../assets/js/editor/document.js');
  const {fastsimDomain} = await import('../assets/js/editor/domains/fastsim.js');
  const d = createRegistry([fastsimDomain]).getType('c_function');
  assert.equal(d.params.cFiles.multiline, true);
  const params = {...Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, v.default])), nin: 2, nout: 1};
  assert.deepEqual(componentPorts(createRegistry([fastsimDomain]), {type: 'c_function', params}).map((p) => p.id), ['u1', 'u2', 'y1']);
  const {printModelText, parseModelText} = await import('../assets/js/fastsim/text-model.js');
  const files = {'main.c': '// % "q"\nvoid eevl_step_fast(void){ y1 = x1; }\n', 'a.h': '#define A 1\n'};
  const p = {...base, cFiles: stringifyCFiles(files)}; p.cStamp = cFunctionSignature(p);
  const mod = model([{id: 'C1', type: 'c_function', params: p, ports: {u1: 'u', y1: 'o'}}]);
  const parsed = parseModelText(printModelText(mod)); assert.deepEqual(parsed.errors, []);
  const got = parsed.model.netlist.components[0].params; assert.equal(got.cFiles, p.cFiles); assert.equal(got.cStamp, p.cStamp);
});

test('file names may use sub-folders but never escape them', async () => {
  const {validFileName} = await import('../assets/js/fastsim/c-function.js');
  for (const ok of ['main.c', 'inc/ctrl.h', 'a/b/c.h']) assert.equal(validFileName(ok), true, ok);
  for (const bad of ['../x.h', 'a/../x.h', '/abs.h', 'a\\b.h', 'inc/', 'eevl.h', 'x.txt', 'a//b.h']) assert.equal(validFileName(bad), false, bad);
});

test('the template of a new block compiles with the default ports', async () => {
  const {DEFAULT_SOURCE, DEFAULT_MAIN} = await import('../assets/js/fastsim/c-function.js');
  const r = await compile(cFunctionJob({Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: '', outNames: '', parNames: '', args: '', cMain: DEFAULT_MAIN, cFiles: stringifyCFiles({[DEFAULT_MAIN]: DEFAULT_SOURCE})}));
  assert.equal(r.exitCode, 0, r.stderr);
});

test('pins and parameters named i and p do not collide with the generated glue; only the main .c and the headers define tasks', async () => {
  const src = '#include "eevl.h"\nvoid eevl_step_fast(void){ q = i * p; }\n';
  const r = await compile(cFunctionJob({Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: 'i', outNames: 'q', parNames: 'p', args: '', cMain: 'main.c', cFiles: stringifyCFiles({'main.c': src})}));
  assert.equal(r.exitCode, 0, r.stderr);
  assert.deepEqual(cFunctionTasks({'main.c': 'void eevl_step_fast(void){}', 'other.c': 'void eevl_step_slow(void){}'}, 'main.c'), {fast: true, slow: false, init: false});
});
