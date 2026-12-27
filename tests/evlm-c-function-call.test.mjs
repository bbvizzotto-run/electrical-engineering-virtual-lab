// c_function(fn=, file=), the form of a C function called with the inputs, in the FastSim (docs/evlm/PLANO.md, etapa 19): `c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], parameters={K: K})` runs the C
// function of a file of the model (a ```c file=limit.c fence, its #include "x.h" taken from the files of the model) as a Simple C block whose body is
// `y1 = limit(x1, K);`. One output, the value returned; what does not run says why (E116) instead of being dropped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildSimpleC } from '../assets/js/fastsim/simple-c-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { simpleCSignature, simpleCSource } from '../assets/js/fastsim/simple-c.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-cfn-')));
let wccFiles;
const wcc = () => (wccFiles ??= { wasmBytes: readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url)), sysroot: JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8')) });
const MODEL = (line, extra = '') => `evlm 1
model t
  parameters
    K = param(2)
  end
  netlist
    K1 = constant(y=u, value=3)
    ${line}
    PB = probe(u=y, name='y')
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
  \`\`\`c file=limit.h
  #define LIM 5.0f
  \`\`\`
  \`\`\`c file=limit.c
  #include "limit.h"
  float limit(float x, float k) { float v = k * x; return v > LIM ? LIM : v; }
  float twice(float x) { return 2.0f * x; }
  \`\`\`${extra}
end
`;
const compile = (t) => compileEvlm(t, { engine: FASTSIM_ENGINE });
const last = async (t, values = {}) => {
  const r = compile(t);
  assert.deepEqual([...r.problems.validation.filter((i) => i.severity === 'error'), ...r.problems.engine], []);
  await buildSimpleC(r.model, (job) => compileWithWcc(job, wcc()));
  return (await runModel(r.model, values, { loader })).signals.y.at(-1);
};

test('a function of a file of the model, with its header, runs as a Simple C block', async () => {
  const r = compile(MODEL("L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], parameters={K: K}, Ts=1e-5)"));
  const c = r.model.netlist.components.find((x) => x.id === 'L1');
  assert.equal(c.type, 'simple_c'); assert.deepEqual(c.ports, { u1: 'u', y1: 'y' });
  assert.equal(c.params.cSource, 'y1 = limit(x1, K);'); assert.match(c.params.cPrelude, /^#define LIM 5\.0f\nfloat limit/);
  assert.equal(await last(MODEL("L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], parameters={K: K}, Ts=1e-5)")), 5, 'K*3 = 6, limited to 5');
  assert.equal(await last(MODEL("L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], parameters={K: 1}, Ts=1e-5)")), 3);
  assert.equal(await last(MODEL("L1 = c_function(fn=twice, file='limit.c', inputs=[u], outputs=[y], Ts=1e-5)")), 6, 'another function of the same file');
});

test('names of the inputs and of the output stay out of the file: a port called x does not break `float limit(float x, ...)`', async () => {
  const t = MODEL("L1 = c_function(fn=limit, file='limit.c', inputs={x: u}, outputs={v: y}, parameters={K: K}, Ts=1e-5)");
  assert.equal(compile(t).model.netlist.components.find((x) => x.id === 'L1').params.cSource, 'v = limit(x, K);');
  assert.equal(await last(t), 5);
});

test('what does not run yet says why (E116): two outputs, no fn, a header out of the model; a missing file is also the validator\'s E106', () => {
  const engine = (t) => compile(t).problems.engine.map((e) => [e.code, e.kind, e.message]);
  const two = engine(MODEL("L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y, z], Ts=1e-5)"));
  assert.deepEqual(two.map((e) => e.slice(0, 2)), [['E116', 'cfunction']]); assert.match(two[0][2], /use simple_c/);
  assert.match(engine(MODEL("L1 = c_function(file='limit.c', inputs=[u], outputs=[y], Ts=1e-5)"))[0]?.[2] ?? '', /falta fn=/);
  const missing = compile(MODEL("L1 = c_function(fn=limit, file='nada.c', inputs=[u], outputs=[y], Ts=1e-5)"));
  assert.ok(missing.problems.validation.some((i) => i.code === 'E106'));
  assert.deepEqual(missing.problems.engine.map((e) => e.kind), ['cfunction'], 'and the run says why it does not run');
  const header = engine(MODEL("L1 = c_function(fn=limit, file='limit.c', inputs=[u], outputs=[y], Ts=1e-5)").replace(/```c file=limit\.h\n[^`]*```\n/, ''));
  assert.match(header[0]?.[2] ?? '', /#include/, 'a header in no fence');
});

test('the stamp of a block without a C file is the same as before; with one, the file is part of it and goes before the wrapper', () => {
  assert.equal(simpleCSignature('y1 = x1;', 1, 1), JSON.stringify(['y1 = x1;', 1, 1]));
  assert.notEqual(simpleCSignature('y1 = f(x1);', 1, 1, '', '', '', 'float f(float a){return a;}'), simpleCSignature('y1 = f(x1);', 1, 1));
  const src = simpleCSource('y1 = f(x1);', 1, 1, '', '', '', 'float f(float a){return a;}');
  assert.ok(src.startsWith('float f(float a){return a;}\nstatic float in[1]'));
});

test('blackbox: the module of a base64 fence runs as a compiled block, with nothing to compile; parameters reach it', async () => {
  const { simpleCEntryPoints, bytesToBase64 } = await import('../assets/js/fastsim/simple-c.js');
  const built = await compileWithWcc({ files: { 'controller.c': simpleCSource('y1 = G * x1 + 1.0f;', 1, 1, '', '', 'G') }, entryPoints: simpleCEntryPoints, noMain: true }, wcc());
  assert.equal(built.exitCode, 0, built.stderr);
  const b64 = bytesToBase64(built.wasm), lines = b64.match(/.{1,76}/g).map((l) => `  ${l}`).join('\n');
  const t = `evlm 1\nmodel t\n  netlist\n    K1 = constant(y=u, value=3)\n    B1 = blackbox(file='obs.wasm', inputs=[u], outputs=[y], parameters={G: 4}, Ts=1e-5)\n    PB = probe(u=y, name='y')\n  end\n  simulation = transient(tStop=1e-4, dt=1e-6)\n  \`\`\`base64 file=obs.wasm\n${lines}\n  \`\`\`\nend\n`;
  const r = compile(t), c = r.model.netlist.components.find((x) => x.id === 'B1');
  assert.deepEqual(r.problems.validation.filter((i) => i.severity === 'error'), [], 'Ts= is a word of blackbox too');
  assert.equal(c.type, 'simple_c'); assert.equal(c.params.cWasm, b64); assert.equal(c.params.cSource, '');
  let compiled = false;
  assert.equal(await buildSimpleC(r.model, () => { compiled = true; }), 0); assert.equal(compiled, false, 'nothing to compile');
  assert.equal((await runModel(r.model, {}, { loader })).signals.y.at(-1), 13);
  const bad = compile(t.replace(/```base64 file=obs.wasm\n[\s\S]*?```/, '```base64 file=obs.wasm\n  not base64!\n  ```'));
  assert.match(bad.problems.engine[0]?.message ?? '', /não está em base64/);
});

// Review of the PR (27/12/2026): #include as the C preprocessor does it, a path beside the file, a header under #ifdef, and limits said instead of cut.
const HEADERS = (fences) => `evlm 1
model t
  netlist
    K1 = constant(y=u, value=3)
    L1 = c_function(fn=f, file='src/f.c', inputs=[u], outputs=[y], Ts=1e-5)
    PB = probe(u=y, name='y')
  end
  simulation = transient(tStop=1e-4, dt=1e-6)
${fences.map(([name, body]) => `  \`\`\`c file=${name}\n${body.split('\n').map((l) => `  ${l}`).join('\n')}\n  \`\`\``).join('\n')}
end
`;
const why = (t) => compile(t).problems.engine.map((e) => [e.kind, e.message]);

test('a header included twice keeps both places (its include guard decides), a path beside the file is found first, and one under #ifdef is put there', async () => {
  const t = HEADERS([
    ['src/guard.h', '#ifndef GUARD_H\n#define GUARD_H\n#define G 2.0f\n#endif'],
    ['src/a.h', '#include "guard.h"\n#define A G'],
    ['src/b.h', '#include "./guard.h"\n#define B G'],
    ['guard.h', '#define G 100.0f'],
    ['src/extra.h', '#define EXTRA 1.0f'],
    ['src/f.c', '#include "a.h"\n#include "b.h"\n#define USE_EXTRA\n#ifdef USE_EXTRA\n#include "extra.h"\n#endif\nfloat f(float x) { return A * x + B + EXTRA; }'],
  ]);
  const p = compile(t).model.netlist.components.find((x) => x.id === 'L1').params.cPrelude;
  assert.equal(p.match(/#ifndef GUARD_H/g).length, 2, 'included twice, as cpp does; the guard keeps one');
  assert.doesNotMatch(p, /100\.0f/, 'src/guard.h, beside the file, not guard.h');
  assert.match(p, /#ifdef USE_EXTRA\n#define EXTRA 1\.0f\n#endif/);
  assert.equal(await last(t), 2 * 3 + 2 + 1);
});

test('a file that includes itself, and a chain deeper than 16, are said (E116), never cut', () => {
  assert.match(why(HEADERS([['src/a.h', '#include "b.h"'], ['src/b.h', '#include "a.h"'], ['src/f.c', '#include "a.h"\nfloat f(float x) { return x; }']]))[0]?.[1] ?? '', /inclui a si mesmo/);
  const chain = Array.from({ length: 18 }, (_, i) => [`src/h${i}.h`, i < 17 ? `#include "h${i + 1}.h"` : '#define DEEP 1']);
  assert.match(why(HEADERS([...chain, ['src/f.c', '#include "h0.h"\nfloat f(float x) { return x; }']]))[0]?.[1] ?? '', /16 níveis/);
  assert.deepEqual(why(HEADERS([...chain.slice(2), ['src/f.c', '#include "h2.h"\nfloat f(float x) { return x; }']])), [], '16 levels still go');
});
