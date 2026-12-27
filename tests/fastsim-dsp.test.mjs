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

import {C} from './helpers/harness.mjs';
const mean = (a, i0) => { let s = 0; for (let i = i0; i < a.length; i++) s += a[i]; return s / (a.length - i0); };
/** A buck driven by the PWM of a Simulated DSP: ADC (12 bits over 0..1) -> duty -> 10 kHz sawtooth PWM, dt = 25 µs (the edges at 40 µs fall off the grid). */
const dspBuck = (dt, switchingEvents, extra = {}) => model([
  C('Vin', 'vdc', {p: 'n1', n: '0'}, {V: 100}), constant('REF', 0.4, 'm'),
  {id: 'DSP1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-4, nin: 1, nout: 1, npwm: 1, adcBits: 12, adcMin: 0, adcMax: 1, pwmFreq: 10000, pwmCounts: 1000, pwmType: 'saw', pwmReload: 'valley', ...extra}, ports: {u1: 'm', g1: 'g', gn1: 'gn'}},
  C('S', 'switch', {p: 'n1', n: 'sw', g: 'g'}, {Ron: 0.01, Roff: 1e7}), C('Dd', 'diode', {a: '0', k: 'sw'}, {Ron: 0.01, Roff: 1e7, Vf: 0}),
  C('L', 'inductor', {p: 'sw', n: 'o'}, {L: 1e-3}), C('Cc', 'capacitor', {p: 'o', n: '0'}, {C: 100e-6}), C('R', 'resistor', {p: 'o', n: '0'}, {R: 5}),
  C('VM', 'voltmeter', {p: 'o', n: '0', v: 'vo'}), C('P', 'probe', {u: 'vo'}, {name: 'vo'}), C('G0', 'ground', {p: '0'})],
{tStop: 0.06, dt, switchingEvents});
test('the PWM of the DSP drives a buck with exact edges: D = 0.4 gives D·Vin even when the edges fall off the grid', async () => {
  const D = 0.4, ideal = D * 100 * 5 / (5 + D * 0.01 + (1 - D) * 0.01);
  const on = await runModel(dspBuck(25e-6, true), {}, {loader}), off = await runModel(dspBuck(25e-6, false), {}, {loader});
  const vOn = mean(on.signals.vo, on.t.length >> 1), vOff = mean(off.signals.vo, off.t.length >> 1);
  assert.ok(Math.abs(vOn - ideal) / ideal < 6e-3, `with events: ${vOn} vs ${ideal}`);   // edge instants are quantized to dt/64 (about 0.4 µs here)
  assert.ok(Math.abs(vOff - ideal) > 5 * Math.abs(vOn - ideal), `without events ${vOff} should be much further (with events ${vOn})`);
  assert.ok(on.stats.events > 100);
});
test('the gate pins follow the compare register: duty from the ADC code, complement and dead time', async () => {
  const gates = (extra) => model([constant('REF', 0.25, 'm'), {id: 'DSP1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, npwm: 1, adcBits: 10, adcMin: 0, adcMax: 1, pwmFreq: 1000, pwmCounts: 100, ...extra}, ports: {u1: 'm', g1: 'g', gn1: 'gn'}},
    probe('g', 'g'), probe('gn', 'gn')], {tStop: 0.01, dt: 1e-5});
  const r = await runModel(gates({}), {}, {loader});
  const frac = (a, i0, i1) => { let s = 0; for (let i = i0; i < i1; i++) s += a[i]; return s / (i1 - i0); };
  assert.ok(Math.abs(frac(r.signals.g, 200, 1000) - 0.25) < 0.01, 'duty 25 % (code 256 of 1023 over 100 counts: 25 counts)');
  for (let i = 200; i < 1000; i++) assert.equal(r.signals.g[i] + r.signals.gn[i], 1, 'complementary without dead time');
  const d = await runModel(gates({pwmDead: 5e-5}), {}, {loader});
  let both = 0; for (let i = 200; i < 1000; i++) if (d.signals.g[i] + d.signals.gn[i] === 0) both++;
  assert.ok(both >= 8 * 2 * 5 * 0.8, `dead time leaves both low for about 50 µs per edge (${both} samples)`);
  const low = await runModel(gates({pwmActive: 'low'}), {}, {loader});
  assert.ok(Math.abs(frac(low.signals.g, 200, 1000) - 0.75) < 0.01, 'active low inverts g');
});
test('PWM errors: Ts not a whole number of carrier periods, npwm above nout', async () => {
  const run = (extra) => runModel(model([constant('REF', 0.25, 'm'), {id: 'DSP1', type: 'sim_dsp', params: {...base, prog: 'none', nin: 1, nout: 1, npwm: 1, adcMax: 1, pwmFreq: 1000, pwmCounts: 100, Ts: 1e-3, ...extra}, ports: {u1: 'm', g1: 'g', gn1: 'gn'}}, probe('g', 'g')], {tStop: 0.003, dt: 1e-5}), {}, {loader});
  await assert.rejects(run({Ts: 1.5e-3}), /whole number of PWM periods/);
  await assert.rejects(run({npwm: 2}), /npwm/);
  await assert.rejects(run({pwmType: 'bad'}), /pwmType/);
});

test('in .evlm the PWM channels are lists of gate nets (pwm, pwmn); it prints back and compiles to the same pins', async () => {
  const TEXT = `evlm 1
model dp
  netlist
    REF = constant(y=a, value=0.25)
    D1 = sim_dsp(inputs={d: a}, outputs={}, pwm={ph: ga}, pwmn={ph: gan}, prog=none, Ts=1e-3, adcBits=10, adcMax=1, pwmFreq=1000, pwmCounts=100, pwmType=triangle)
    P1 = probe(u=ga, name='g')
  end
  simulation = transient(tStop=0.005, dt=1e-5, decimation=1)
end
`;
  const c = compileEvlm(TEXT, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  const comp = c.model.netlist.components.find((x) => x.id === 'D1');
  assert.equal(comp.params.npwm, 1); assert.equal(comp.params.nout, 1); assert.equal(comp.ports.g1, 'ga'); assert.equal(comp.ports.gn1, 'gan');
  const r = await runModel(c.model, {}, {loader});
  assert.ok(r.signals.g.some((v) => v === 1));
  const printed = printEvlmModel(c.model).text;
  const again = compileEvlm(printed, {engine: FASTSIM_ENGINE});
  assert.ok(again.canSimulate, JSON.stringify([...again.problems.syntax, ...again.problems.validation, ...again.problems.engine].slice(0, 3)) + '\n' + printed);
  assert.equal(again.model.netlist.components.find((x) => x.id === 'D1').ports.gn1, 'gan');
});

test('the ADC trigger can sit at the carrier valley, its peak or an offset', async () => {
  const run = async (extra) => {
    const m = model([{id: 'RP', type: 'ramp', params: {slope: 1000, t0: 0}, ports: {y: 'r'}},
      {id: 'D1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, adcBits: 12, adcMin: 0, adcMax: 10, dacBits: 12, dacMin: 0, dacMax: 10, pwmFreq: 1000, pwmType: 'triangle', ...extra}, ports: {u1: 'r', y1: 'q'}},
      {id: 'Z', type: 'zoh', params: {Ts: 1e-5}, ports: {u: 'q', y: 'o'}}, probe('o', 'o')], {tStop: 0.003, dt: 1e-5});
    const o = (await runModel(m, {}, {loader})).signals.o; let first = -1;
    for (let i = 1; i < o.length; i++) if (o[i] !== o[0] && first < 0) first = i;
    return first;
  };
  // the ramp makes every conversion different: the first change of the held DAC value happens at the trigger instant of the second interrupt
  assert.ok(Math.abs(await run({adcTrigger: 'valley'}) - 100) <= 1);
  assert.ok(Math.abs(await run({adcTrigger: 'peak'}) - 50) <= 1);
  assert.ok(Math.abs(await run({adcTrigger: 'offset', trigOffset: 2e-4}) - 20) <= 1);
});

test('ADC trigger vs reload at the same instant: the reload happens first, so a write at a valley reaches the next carrier; a trigger half a period earlier reaches the coming one', async () => {
  const duties = async (extra) => {
    const m = model([{id: 'RP', type: 'ramp', params: {slope: 200, t0: 0}, ports: {y: 'r'}},
      {id: 'D1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, npwm: 1, adcBits: 12, adcMin: 0, adcMax: 1, pwmFreq: 1000, pwmCounts: 1000, pwmType: 'saw', pwmReload: 'valley', ...extra}, ports: {u1: 'r', g1: 'g', gn1: 'gn'}}, probe('g', 'g')], {tStop: 0.0051, dt: 1e-5});
    const g = (await runModel(m, {}, {loader})).signals.g;
    return [0, 1, 2, 3, 4].map((k) => { let s = 0; for (let i = k * 100; i < (k + 1) * 100; i++) s += g[i]; return Math.round(s) / 100; });
  };
  const at = await duties({});                                   // trigger at the valley, no delay
  assert.deepEqual(at.slice(0, 4), [0, 0, 0.2, 0.4]);            // period k carries the conversion of the valley k-1
  const early = await duties({adcTrigger: 'offset', trigOffset: 5e-4});
  assert.deepEqual(early.slice(0, 4), [0, 0.1, 0.3, 0.5]);       // the conversion at k + 0.5 ms is loaded at the next valley
});
test('the ADC trigger instant must lie inside the interrupt period', async () => {
  const run = (extra) => runModel(model([constant('REF', 0.25, 'm'), {id: 'D1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, adcMax: 1, ...extra}, ports: {u1: 'm', y1: 'q'}}, probe('q', 'q')], {tStop: 0.003, dt: 1e-5}), {}, {loader});
  await assert.rejects(run({adcTrigger: 'offset', trigOffset: 1e-3}), /\[0, Ts\)/);
  await assert.rejects(run({adcTrigger: 'offset', trigOffset: -1e-4}), /\[0, Ts\)/);
  await assert.rejects(run({adcTrigger: 'bad'}), /adcTrigger/);
});

test('prog=none: the ADC fraction reaches the compare once, as counts or as a fraction (pwmPhys), at 25, 50 and 75 %', async () => {
  for (const phys of [0, 1]) for (const f of [0.25, 0.5, 0.75]) {
    const m = model([constant('REF', f, 'm'), {id: 'DSP1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, npwm: 1, adcBits: 12, adcMin: 0, adcMax: 1, pwmFreq: 1000, pwmCounts: 1000, pwmPhys: phys}, ports: {u1: 'm', g1: 'g', gn1: 'gn'}}, probe('g', 'g')], {tStop: 0.006, dt: 1e-5});
    const g = (await runModel(m, {}, {loader})).signals.g; let s = 0; for (let i = 300; i < 500; i++) s += g[i];
    assert.ok(Math.abs(s / 200 - f) < 0.01, `pwmPhys=${phys}, ${f}: duty ${s / 200}`);
  }
});

test('prog=none with a physical ADC and a DAC in codes (and the other way round) passes the voltage through', async () => {
  for (const [adcPhys, dacPhys] of [[1, 0], [0, 1], [1, 1], [0, 0]]) {
    const m = model([constant('REF', 1.65, 'm'), {id: 'D1', type: 'sim_dsp', params: {...base, prog: 'none', Ts: 1e-3, nin: 1, nout: 1, adcBits: 12, adcMin: 0, adcMax: 3.3, adcPhys, dacBits: 12, dacMin: 0, dacMax: 3.3, dacPhys}, ports: {u1: 'm', y1: 'q'}}, probe('q', 'q')], {tStop: 0.004, dt: 1e-5});
    const q = (await runModel(m, {}, {loader})).signals.q;
    assert.ok(Math.abs(q[q.length - 1] - 1.65) < 0.002, `adcPhys=${adcPhys} dacPhys=${dacPhys}: ${q[q.length - 1]}`);
  }
});
