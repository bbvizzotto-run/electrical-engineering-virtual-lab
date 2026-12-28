// Code and modules kept in the project folder: includes are followed beside the including file and at the root, the run copy of the model gets the
// project, a missing file or folder stops the run with a clear message, and the printed .evlm names the file instead of carrying the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {buildCFunction} from '../assets/js/fastsim/c-function-build.js';
import {joinPath, includesOf, collectCProject, resolveFolderSources, readFolderWasm} from '../assets/js/fastsim/folder-sources.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compile = (job) => compileWithWcc(job, {wasmBytes, sysroot});
const dir = await mkdtemp(join(tmpdir(), 'fastsim-fs-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
test.after(() => rm(dir, {recursive: true, force: true}));
const folder = (files) => ({readPath: async (p) => (typeof files[p] === 'string' ? files[p] : null), readBytes: async (p) => files[p] instanceof Uint8Array ? files[p] : null});

test('paths and includes', () => {
  assert.equal(joinPath('a/b', '../c.h'), 'a/c.h'); assert.equal(joinPath('', 'x/./y.h'), 'x/y.h'); assert.equal(joinPath('a', '../../x.h'), null);
  assert.deepEqual(includesOf('#if 0\n#include "no3.h"\n#if X\n#endif\n#include "no4.h"\n#endif\n#include "yes.h"'), ['yes.h']);
  assert.equal(joinPath('', '/x.c'), null); assert.equal(joinPath('', 'a\\b.c'), null); assert.equal(joinPath('', 'C:x.c'), null);
  assert.deepEqual(includesOf('#include "a.h"\n// #include "no.h"\n/* #include "no2.h" */\n  #  include "b/c.h"\n#include <math.h>'), ['a.h', 'b/c.h']);
});
test('a project: the main file, the headers beside it and the headers at the root', async () => {
  const files = {'controladores/principal.c': '#include "eevl.h"\n#include "controle.h"\n#include "filtros.h"\n', 'controladores/controle.h': '#define KP 2.0\n#include "base.h"', 'controladores/base.h': '', 'filtros.h': '#define F 1\n', 'outro.c': 'int x;'};
  const r = await collectCProject('controladores/principal.c', folder(files));
  assert.equal(r.cMain, 'controladores/principal.c');
  assert.deepEqual(Object.keys(r.cFiles).sort(), ['controladores/base.h', 'controladores/controle.h', 'controladores/principal.c', 'filtros.h']);
  await assert.rejects(collectCProject('nada.c', folder(files)), /not in the project folder/);
  await assert.rejects(collectCProject('x.txt', folder(files)), /must be a \.c file/);
  // an include the folder lacks (or that leaves it) is the compiler's to report, only if the build takes it
  assert.deepEqual(Object.keys((await collectCProject('a.c', folder({'a.c': '#include "../fora.h"\n#include "falta.h"'}))).cFiles), ['a.c']);
  await assert.rejects(collectCProject('/etc/a.c', folder({})), /inside the folder/);
  await assert.rejects(collectCProject('a\\b.c', folder({'a\\b.c': ''})), /inside the folder/);
  await assert.rejects(collectCProject('a b.c', folder({'a b.c': ''})), /name of a C file/);
});
const SRC = '#include "eevl.h"\n#include "controle.h"\n#include "raiz.h"\nvoid eevl_step_fast(void) { y1 = KP * x1 + OFFSET; }\n';
const model = (params, type = 'c_function') => ({format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {}, states: {}, scripts: {init: '', functions: '', post: ''}, simulation: {tStop: 0.001, dt: 1e-5, decimation: 1},
  netlist: {components: [{id: 'K', type: 'constant', params: {value: 3}, ports: {y: 'a'}}, {id: 'C1', type, params: {Ts: 1e-4, nin: 1, nout: 1, slowRatio: 0, ...params}, ports: {u1: 'a', y1: 'b'}}, {id: 'P', type: 'probe', params: {name: 'b'}, ports: {u: 'b'}}]}});
const comp = (m) => m.netlist.components[1];
test('a C Code Block with file= compiles and runs from the folder; the document keeps only the path', async () => {
  const m = model({file: 'controladores/principal.c'});
  assert.equal(comp(m).params.cFiles, undefined);
  const copy = structuredClone(m);
  await resolveFolderSources(copy, folder({'controladores/principal.c': SRC, 'controladores/controle.h': '#define KP 2.0\n', 'raiz.h': '#define OFFSET 1.0\n'}));
  await buildCFunction(copy, compile);
  const r = await runModel(copy, {}, {loader}); assert.ok(Math.abs(r.signals.b.at(-1) - 7) < 1e-9, String(r.signals.b.at(-1)));
  assert.equal(comp(m).params.cFiles, undefined, 'the original is untouched');
});
test('a block that names a file without a folder, or a missing file, stops with a clear message', async () => {
  await assert.rejects(resolveFolderSources(model({file: 'a.c'}), null), /open the folder/);
  await assert.rejects(resolveFolderSources(model({file: 'a.c'}), folder({})), /C1: "a\.c" is not in the project folder/);
  await resolveFolderSources(model({file: ''}), null);   // embedded blocks are not concerned
});
test('a BlackBox (and a DSP with prog=blackbox) takes its .wasm from the folder', async () => {
  const bytes = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0]);
  const m = model({file: 'ctl/obs.wasm'}, 'blackbox');
  await resolveFolderSources(m, folder({'ctl/obs.wasm': bytes}));
  assert.equal(Buffer.from(comp(m).params.cWasm, 'base64').length, 8);
  await assert.rejects(readFolderWasm('x.c', folder({})), /\.wasm file/);
  await assert.rejects(readFolderWasm('big.wasm', {readBytes: async () => ({error: 'fileTooLarge'})}), /larger than 4 MiB/);
  const d = model({file: 'ctl/obs.wasm', prog: 'blackbox'}, 'sim_dsp'); await resolveFolderSources(d, folder({'ctl/obs.wasm': bytes})); assert.ok(comp(d).params.cWasm);
  const none = model({file: 'ctl/obs.wasm', prog: 'none'}, 'sim_dsp'); await resolveFolderSources(none, null); assert.equal(comp(none).params.cWasm, undefined);
});
test('.evlm: file= names the file, prints back as file= and carries no code', async () => {
  const TEXT = `evlm 1
model fp
  netlist
    K = constant(y=a, value=3)
    C1 = c_function(inputs={x: a}, outputs={y: b}, Ts=1e-4, file='controladores/principal.c')
    P1 = probe(u=b, name='b')
  end
  simulation = transient(tStop=0.001, dt=1e-5, decimation=1)
end
`;
  const c = compileEvlm(TEXT, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  assert.equal(c.model.netlist.components.find((x) => x.id === 'C1').params.file, 'controladores/principal.c');
  const printed = printEvlmModel(c.model).text;
  assert.match(printed, /file='controladores\/principal\.c'/); assert.doesNotMatch(printed, /```/);
  assert.ok(compileEvlm(printed, {engine: FASTSIM_ENGINE}).canSimulate, printed);
});

test('runEvlm resolves file= blocks too (Scripts, AI Connection): from the folder reader or from the files handed in', async () => {
  const {runEvlm} = await import('../assets/js/evlm/run.js');
  const project = {'ctl/main.c': '#include "eevl.h"\n#include "gain.h"\nvoid eevl_step_fast(void) { y1 = G * x1; }\n', 'ctl/gain.h': '#define G 4.0\n'};
  const printed = printEvlmModel(model({file: 'ctl/main.c'})).text;
  assert.match(printed, /file='ctl\/main\.c'/);
  const run = (m, params) => runModel(m, params, {loader});
  const ok = await runEvlm(printed, {run, compileC: compile, files: project});
  assert.equal(ok.ok, true, JSON.stringify(ok.problems)); assert.ok(Math.abs(ok.signals.b.at(-1) - 12) < 1e-9);
  const viaFolder = await runEvlm(printed, {run, compileC: compile, folder: folder(project)});
  assert.ok(Math.abs(viaFolder.signals.b.at(-1) - 12) < 1e-9);
  const none = await runEvlm(printed, {run, compileC: compile});
  assert.equal(none.ok, false); assert.match(JSON.stringify(none.problems), /open the folder/);
  const missing = await runEvlm(printed, {run, compileC: compile, files: {}});
  assert.equal(missing.ok, false); assert.match(JSON.stringify(missing.problems), /not in the project folder/);
});
test('a #if 0 include the folder lacks does not stop the project; a needed one is reported by the compiler', async () => {
  const ok = await collectCProject('a.c', folder({'a.c': '#if 0\n#include "optional.h"\n#endif\nint x;'}));
  assert.deepEqual(Object.keys(ok.cFiles), ['a.c']);
  const m = model({file: 'a.c'});
  await resolveFolderSources(m, folder({'a.c': '#include "eevl.h"\n#include "falta.h"\nvoid eevl_step_fast(void) { y1 = x1; }\n'}));
  await assert.rejects(buildCFunction(m, compile), /falta\.h/);
});
