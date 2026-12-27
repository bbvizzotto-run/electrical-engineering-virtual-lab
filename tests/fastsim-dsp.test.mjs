// The Simulated DSP block: ADC and DAC quantization around a program (C, BlackBox or none), integer codes or volts, and the computational delay
// (docs/C-CONTROLLER-ABI.md, assets/js/fastsim/dsp-peripherals.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {buildCFunction} from '../assets/js/fastsim/c-function-build.js';
import {stringifyCFiles} from '../assets/js/fastsim/c-function.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compile = (job) => compileWithWcc(job, {wasmBytes, sysroot});
const dir = await mkdtemp(join(tmpdir(), 'fastsim-dsp-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
test.after(() => rm(dir, {recursive: true, force: true}));
const model = (components, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {}, states: {}, scripts: {init: '', functions: '', post: ''}, simulation: {tStop: 0.0009, dt: 1e-4, decimation: 1, switchingEvents: true, ...extra}, netlist: {components}});
const probe = (id, net) => ({id: 'P' + id, type: 'probe', params: {name: id}, ports: {u: net}});
const base = {Ts: 1e-4, prog: 'none', tConv: 0, tComp: 0, slowRatio: 0, nin: 1, nout: 1, inNames: '', outNames: '', parNames: '', args: '', adcBits: 8, adcMin: 0, adcMax: 255, adcRule: 'round', adcPhys: 0, dacBits: 8, dacMin: 0, dacMax: 255, dacRule: 'round', dacPhys: 0, cMain: 'main.c'};
const constant = (id, v, net) => ({id, type: 'constant', params: {value: String(v)}, ports: {y: net}});

test('with no program the ADC code goes to the DAC: both converters quantize', async () => {
  const m = model([constant('IN', 100.4, 'a'), {id: 'D1', type: 'sim_dsp', params: base, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]);
  const r = await runModel(m, {}, {loader});
  assert.deepEqual(Array.from(r.signals.o), Array(10).fill(100));
});
test('a coarser ADC loses what a finer one keeps (4 bits over 0..15 versus 0..255)', async () => {
  const run = async (adcBits, adcMax, dacMax) => (await runModel(model([constant('IN', 100.4, 'a'), {id: 'D1', type: 'sim_dsp', params: {...base, adcBits, adcMax, dacBits: adcBits, dacMax}, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]), {}, {loader})).signals.o[0];
  assert.equal(await run(8, 255, 255), 100); assert.equal(await run(4, 15, 15), 15);   // 100.4 saturates a 0..15 range
});
test('a C program sees integer codes, or volts on the channels marked physical', async () => {
  const files = {'main.c': '#include "eevl.h"\nvoid eevl_step_fast(void) { y1 = x1 * 2.0; }\n'};
  const p = {...base, prog: 'c', adcBits: 12, adcMax: 3.3, dacBits: 12, dacMax: 6.6, cFiles: stringifyCFiles(files)};
  const lsb = 3.3 / 4095;
  const mk = (extra) => model([constant('IN', 1.0, 'a'), {id: 'D1', type: 'sim_dsp', params: {...p, ...extra}, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]);
  const codes = mk({}); await buildCFunction(codes, compile);
  const code = Math.round(1.0 / lsb);   // 1241
  const r1 = await runModel(codes, {}, {loader});
  assert.ok(Math.abs(r1.signals.o[0] - Math.round(2 * code) * (6.6 / 4095)) < 1e-12, String(r1.signals.o[0]));   // code in, code out: the DAC range is twice as large
  const phys = mk({adcPhys: 1, dacPhys: 1}); await buildCFunction(phys, compile);
  const r2 = await runModel(phys, {}, {loader});
  const v = code * lsb;   // what the ADC reconstructs
  assert.ok(Math.abs(r2.signals.o[0] - 2 * v) <= 6.6 / 4095 / 2 + 1e-12, `${r2.signals.o[0]} vs ${2 * v}`);
});
test('computational delay: the outputs change only tConv + tComp after the trigger and the loop has no algebraic dependence', async () => {
  // ramp-like input: a counter stepped by the program makes each trigger visible; Ts = 4 steps, delay = 2 steps
  const files = {'main.c': '#include "eevl.h"\nstatic double c;\nvoid eevl_step_fast(void) { c += 1.0; y1 = c; }\n'};
  const p = {...base, prog: 'c', Ts: 4e-4, tComp: 2e-4, cFiles: stringifyCFiles(files)};
  const m = model([constant('IN', 0, 'a'), {id: 'D1', type: 'sim_dsp', params: p, ports: {u1: 'a', y1: 'q'}}, {id: 'Z', type: 'zoh', params: {Ts: 1e-4}, ports: {u: 'q', y: 'o'}}, probe('o', 'o')], {tStop: 0.0011});   // the zoh reads the output at every step
  await buildCFunction(m, compile);
  const r = await runModel(m, {}, {loader});
  // triggers at steps 0, 4, 8 -> counter 1, 2, 3 released at steps 2, 6, 10; before that the DAC holds its initial code
  assert.deepEqual(Array.from(r.signals.o), [0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
  const loop = model([{id: 'D1', type: 'sim_dsp', params: {...base, tComp: 1e-4, Ts: 3e-4, dacMax: 255, adcMax: 255}, ports: {u1: 'o', y1: 'o'}}, probe('o', 'o')]);
  const rl = await runModel(loop, {}, {loader}); assert.ok(rl.signals.o.length > 0);
  const noDelay = model([{id: 'D1', type: 'sim_dsp', params: {...base, Ts: 3e-4}, ports: {u1: 'o', y1: 'o'}}, probe('o', 'o')]);
  await assert.rejects(runModel(noDelay, {}, {loader}), /loop|laço|algebr/i);
});
test('errors: delay not a whole number of steps or not shorter than Ts, channels with the wrong count of values', async () => {
  const run = (extra) => runModel(model([constant('IN', 1, 'a'), {id: 'D1', type: 'sim_dsp', params: {...base, ...extra}, ports: {u1: 'a', y1: 'o'}}, probe('o', 'o')]), {}, {loader});
  await assert.rejects(run({tComp: 1.5e-5}), /whole number of steps/);
  await assert.rejects(run({tComp: 1e-4}), /shorter than the period/);
  await assert.rejects(run({adcBits: 0}), /bits/);
  await assert.rejects(run({adcMin: 5, adcMax: 5}), /greater/);
});

import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
test('in .evlm the DSP is one line and its C program a fence; it builds, runs and prints back', async () => {
  const TEXT = `evlm 1
model dd
  netlist
    REF = constant(y=a, value=10.2)
    D1 = sim_dsp(inputs={v: a}, outputs={q: o}, prog=c, Ts=1e-4, adcBits=8, adcMax=255, dacBits=8, dacMax=255)
    P1 = probe(u=o, name='o')
  end
  simulation = transient(tStop=0.0009, dt=1e-4, decimation=1)

  \`\`\`c D1
  #include "eevl.h"
  void eevl_step_fast(void) { q = v + 5.0; }
  \`\`\`
end
`;
  const c = compileEvlm(TEXT, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  assert.equal(await buildCFunction(c.model, compile), 1);
  const r = await runModel(c.model, {}, {loader});
  assert.equal(r.signals.o[0], 15);   // code 10 (10.2 rounded) + 5
  const printed = printEvlmModel(c.model).text;
  assert.match(printed, /```c D1\n/); assert.doesNotMatch(printed, /cWasm|cStamp/);
  const again = compileEvlm(printed, {engine: FASTSIM_ENGINE});
  assert.ok(again.canSimulate, JSON.stringify([...again.problems.syntax, ...again.problems.validation, ...again.problems.engine].slice(0, 3)));
});

test('prog=none with a physical ADC and a DAC in codes (and the other way round) passes the voltage through', async () => {
  for (const [adcPhys, dacPhys] of [[1, 0], [0, 1], [1, 1], [0, 0]]) {
    const m = model([constant('REF', 1.65, 'm'), {id: 'D1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, adcBits: 12, adcMin: 0, adcMax: 3.3, adcPhys, dacBits: 12, dacMin: 0, dacMax: 3.3, dacPhys}, ports: {u1: 'm', y1: 'q'}}, probe('q', 'q')], {tStop: 0.004, dt: 1e-5});
    const q = (await runModel(m, {}, {loader})).signals.q;
    assert.ok(Math.abs(q[q.length - 1] - 1.65) < 0.002, `adcPhys=${adcPhys} dacPhys=${dacPhys}: ${q[q.length - 1]}`);
  }
});
