import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {EEVL_HEADER} from '../assets/js/c-compiler/eevl-header.js';
import {createController, describeController, parseDescriptor, ControllerError} from '../assets/js/fastsim/c-controller.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const EXPORTS = ['__eevl_abi', '__eevl_desc', '__eevl_inputs', '__eevl_outputs', '__eevl_step', '__eevl_step_slow', '__eevl_init', '__eevl_period', '__eevl_period_slow', '__eevl_param'];
const build = async (c, files = {}) => {
  const r = await compileWithWcc({files: {'controller.c': c, 'eevl.h': EEVL_HEADER, ...files}, entryPoints: EXPORTS.filter((n) => c.includes(`${n}(void)`) || c.includes(`${n}(int`)), noMain: true}, {wasmBytes, sysroot});
  assert.equal(r.exitCode, 0, r.stderr); return r.wasm;
};
// What the block's glue will generate: ports and parameters as static real, the exports of the ABI, the JSON descriptor.
const glue = ({desc, nin, nout, params = [], real = 'double', body, extra = ''}) => `#include "eevl.h"
static ${real} in[${nin}], out[${nout}], Ts, TsSlow${params.map((p) => `, ${p}`).join('')};
static const char desc[] = ${JSON.stringify(JSON.stringify(desc))};
int __eevl_abi(void){return 2;} const char *__eevl_desc(void){return desc;}
${real} *__eevl_inputs(void){return in;} ${real} *__eevl_outputs(void){return out;}
${real} *__eevl_period(void){return &Ts;} ${real} *__eevl_period_slow(void){return &TsSlow;}
${real} *__eevl_param(int i){${params.length ? `${real} *p[]={${params.map((p) => '&' + p).join(',')}}; return i>=0&&i<${params.length}?p[i]:0;` : 'return 0;'}}
${extra}
${body}
`;
const arr = (...v) => Float64Array.from(v);
const PI = glue({desc: {abi: 2, inputs: [{name: 'r'}, {name: 'y'}], outputs: [{name: 'u'}], params: ['Kp', 'Ki']}, nin: 2, nout: 1, params: ['Kp', 'Ki'], extra: 'static double integ;',
  body: 'void __eevl_step(void){double e = in[0]-in[1]; integ += Ki*Ts*e; out[0] = Kp*e + integ;}'});

test('a PI of the ABI v2 runs in double with parameters and Ts written once', async () => {
  const c = createController(await build(PI), {id: 'C1', values: [2, 100], Ts: 1e-3});
  assert.deepEqual(c.descriptor.params, ['Kp', 'Ki']);
  const u = [new Float64Array(1)]; let integ = 0;
  for (let k = 0; k < 50; k++) {
    const r = 1 + k * 0.01, y = 0.3; c.step([arr(r), arr(y)], u);
    integ += 100 * 1e-3 * (r - y); assert.equal(u[0][0], 2 * (r - y) + integ);   // bit for bit: same IEEE double arithmetic
  }
});
test('reset starts again from the initial state and gives the same outputs', async () => {
  const c = createController(await build(PI), {values: [1, 10], Ts: 1e-2}), run = () => { const o = []; for (let k = 0; k < 20; k++) { const u = [new Float64Array(1)]; c.step([arr(1), arr(0)], u); o.push(u[0][0]); } return o; };
  const a = run(); c.reset(); assert.deepEqual(run(), a);
});
test('vector ports are flat arrays of their width', async () => {
  const src = glue({desc: {abi: 2, inputs: [{name: 'v', width: 3}, {name: 'g'}], outputs: [{name: 's'}, {name: 'w', width: 2}]}, nin: 4, nout: 3,
    body: 'void __eevl_step(void){out[0]=in[0]+in[1]+in[2]; out[1]=in[3]*in[0]; out[2]=in[3]*in[2];}'});
  const c = createController(await build(src)), s = new Float64Array(1), w = new Float64Array(2);
  c.step([arr(1, 2, 3), arr(10)], [s, w]); assert.equal(s[0], 6); assert.deepEqual([...w], [10, 30]);
});
test('slow task runs before the fast one when both are due, and alone when only it is', async () => {
  const src = glue({desc: {abi: 2, inputs: [{name: 'u'}], outputs: [{name: 'y'}], slow: true}, nin: 1, nout: 1, extra: 'static double n;',
    body: 'void __eevl_step_slow(void){n = n*10 + 1;} void __eevl_step(void){out[0] = n*10 + 2; n = n*10 + 2;}'});
  const c = createController(await build(src), {Ts: 1e-4, TsSlow: 1e-3}), y = [new Float64Array(1)];
  c.step([arr(0)], y, {fast: true, slow: true}); assert.equal(y[0][0], 12);    // slow wrote 1, fast read it (1*10+2)
  c.step([arr(0)], y, {fast: false, slow: true}); assert.equal(y[0][0], 12);   // output held: only slow ran, n = 12*10+1
  c.step([arr(0)], y, {fast: true, slow: false}); assert.equal(y[0][0], 1212);
});
test('__eevl_init runs once per instance after the parameters; period is written before it', async () => {
  const src = glue({desc: {abi: 2, inputs: [{name: 'u'}], outputs: [{name: 'y'}], params: ['K']}, nin: 1, nout: 1, params: ['K'], extra: 'static double k0;',
    body: 'void __eevl_init(void){k0 = K*Ts;} void __eevl_step(void){out[0] = k0 + in[0];}'});
  const c = createController(await build(src), {values: [3], Ts: 0.5}), y = [new Float64Array(1)];
  c.step([arr(1)], y); assert.equal(y[0][0], 2.5);
});
test('float precision modules are read with 4-byte numbers', async () => {
  const src = glue({desc: {abi: 2, prec: 4, inputs: [{name: 'u'}], outputs: [{name: 'y'}]}, nin: 1, nout: 1, real: 'float', body: 'void __eevl_step(void){out[0] = in[0]/3.0f;}'});
  const c = createController(await build(src)), y = [new Float64Array(1)];
  c.step([arr(1)], y); assert.equal(y[0][0], Math.fround(Math.fround(1) / 3));
});
test('eevl.h float forms give the float rounding of the double functions', async () => {
  const src = glue({desc: {abi: 2, inputs: [{name: 'x'}], outputs: [{name: 'a'}, {name: 'b'}, {name: 'c'}, {name: 'd'}]}, nin: 1, nout: 4,
    body: 'void __eevl_step(void){out[0]=sinf(in[0]); out[1]=sqrtf(in[0]); out[2]=atan2f(in[0],2.0); out[3]=floorf(in[0]);}'});
  const c = createController(await build(src)), o = Array.from({length: 4}, () => new Float64Array(1));
  for (const x of [0.1, 0.5, 1.7, 3.3, 12.25]) {
    c.step([arr(x)], o);
    assert.ok(o[0][0] === Math.fround(Math.sin(x)) && o[1][0] === Math.fround(Math.sqrt(x)) && o[2][0] === Math.fround(Math.atan2(x, 2)) && o[3][0] === Math.floor(x), String(x));
  }
});
test('eevl.h math (sysroot plus the EEVL sin, cos, tan, asin, acos, pow) agrees with the JavaScript Math (max relative error 1e-13 on a grid)', async () => {
  const fns = [['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['atan', Math.atan], ['exp', Math.exp], ['log', Math.log], ['sqrt', Math.sqrt], ['asin', (x) => Math.asin(x / 10)], ['sinh', Math.sinh], ['cosh', Math.cosh], ['tanh', Math.tanh], ['log10', Math.log10]];
  const src = glue({desc: {abi: 2, inputs: [{name: 'x'}], outputs: fns.map(([n]) => ({name: 'o' + n})).concat([{name: 'oatan2'}, {name: 'opow'}, {name: 'ofmod'}])}, nin: 1, nout: fns.length + 3,
    body: `void __eevl_step(void){${fns.map(([n], i) => `out[${i}]=${n}(${n === 'asin' ? 'in[0]/10.0' : 'in[0]'});`).join('')} out[${fns.length}]=atan2(in[0],0.7); out[${fns.length + 1}]=pow(in[0],1.7); out[${fns.length + 2}]=fmod(in[0],0.9);}`});
  const c = createController(await build(src)), o = Array.from({length: fns.length + 3}, () => new Float64Array(1));
  const refs = [...fns.map(([, f]) => f), (x) => Math.atan2(x, 0.7), (x) => Math.pow(x, 1.7), (x) => x % 0.9];
  let worst = 0; const errs = [];
  for (let x = 0.01; x < 9; x += 0.137) {
    c.step([arr(x)], o);
    refs.forEach((f, i) => { const r = f(x), e = Math.abs(o[i][0] - r) / Math.max(Math.abs(r), 1e-300); if (e > (errs[i] ?? 0)) errs[i] = e; if (e > worst) worst = e; });
  }
  for (const x of [-7.3, -1.1, 123.456, 54321.9, 99999.7]) {   // the reduction of the trigonometric functions: negative and large arguments
    c.step([arr(x)], o);
    for (const [i, f] of [[0, Math.sin], [1, Math.cos], [2, Math.tan]]) { const r = f(x), e = Math.abs(o[i][0] - r) / Math.abs(r); if (e > worst) worst = e; }
  }
  assert.ok(worst < 1e-13, `worst relative error ${worst}: ${errs.map((e, i) => (i < fns.length ? fns[i][0] : ['atan2', 'pow', 'fmod'][i - fns.length]) + '=' + e.toExponential(2)).join(' ')}`);
});
test('a trap becomes a ControllerError that names the block', async () => {
  const src = glue({desc: {abi: 2, inputs: [{name: 'u'}], outputs: [{name: 'y'}]}, nin: 1, nout: 1,
    body: 'void __eevl_step(void){int a = (int)in[0]; out[0] = 100 / a;}'});
  const c = createController(await build(src), {id: 'DSP1'}), y = [new Float64Array(1)];
  c.step([arr(5)], y); assert.equal(y[0][0], 20);
  assert.throws(() => c.step([arr(0)], y), (e) => e instanceof ControllerError && e.code === 'trap' && e.message.startsWith('DSP1:'));
});
test('modules that break the contract are rejected with a reason', async () => {
  const v1 = await compileWithWcc({files: {'controller.c': 'static float in[1], out[1]; float *__eevl_inputs(void){return in;} float *__eevl_outputs(void){return out;} void __eevl_step(void){out[0]=in[0];}'}, entryPoints: ['__eevl_inputs', '__eevl_outputs', '__eevl_step'], noMain: true}, {wasmBytes, sysroot});
  assert.throws(() => describeController(v1.wasm), (e) => e.code === 'abi' && /ABI v1/.test(e.message));
  assert.throws(() => describeController(new Uint8Array([1, 2, 3])), (e) => e.code === 'module');
  const noPar = glue({desc: {abi: 2, inputs: [{name: 'u'}], outputs: [{name: 'y'}], params: ['K']}, nin: 1, nout: 1, body: 'void __eevl_step(void){}'});
  const mod = await build(noPar);
  assert.throws(() => createController(mod, {values: []}), (e) => e.code === 'params');
});
test('descriptor validation', () => {
  const ok = {abi: 2, inputs: [{name: 'a'}], outputs: [{name: 'b', width: 2}]};
  assert.equal(parseDescriptor(JSON.stringify(ok)).outputs[0].width, 2);
  for (const bad of [{...ok, abi: 1}, {...ok, prec: 3}, {...ok, inputs: [{name: '1x'}]}, {...ok, inputs: [{name: 'a'}, {name: 'a'}]}, {...ok, outputs: [{name: 'b', width: 0}]}, {...ok, params: ['Ts']}, {...ok, params: ['k', 'k']}])
    assert.throws(() => parseDescriptor(JSON.stringify(bad)), ControllerError, JSON.stringify(bad));
  assert.throws(() => parseDescriptor('{'), (e) => e.code === 'descriptor');
});

test('a malformed descriptor is a ControllerError, never a TypeError', () => {
  const bad = (d) => assert.throws(() => parseDescriptor(JSON.stringify(d)), (e) => e instanceof ControllerError && e.code !== undefined);
  bad({abi: 2, inputs: [], outputs: [], params: {}});
  bad({abi: 2, inputs: [], outputs: [], params: 'k'});
  bad({abi: 2, inputs: [], outputs: [], slow: 'yes'});
  bad({abi: 2, inputs: {}, outputs: []});
  bad({abi: 2, inputs: [], outputs: [], params: Array.from({length: 17}, (_, i) => 'p' + i)});
  assert.throws(() => parseDescriptor('null'), ControllerError);
  assert.throws(() => parseDescriptor('[]'), ControllerError);
  assert.throws(() => parseDescriptor('7'), ControllerError);
  assert.deepEqual(parseDescriptor(JSON.stringify({abi: 2, inputs: [{name: 'a'}], outputs: [{name: 'b'}], slow: false})).params, []);
});
