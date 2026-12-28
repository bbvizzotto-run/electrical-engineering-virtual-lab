import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Worker} from 'node:worker_threads';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {limitMemory, PAGE} from '../assets/js/fastsim/wasm-limits.js';
import {superviseWorker} from '../assets/js/workers/heartbeat.js';
import {createController, describeController} from '../assets/js/fastsim/c-controller.js';
import {programmableBlocks} from '../assets/js/fastsim/programmable-blocks.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compile = async (c) => { const r = await compileWithWcc({files: {'a.c': c}, entryPoints: ['__eevl_inputs', '__eevl_step'], noMain: true}, {wasmBytes, sysroot}); assert.equal(r.exitCode, 0, r.stderr); return r.wasm; };
// a minimal module with one memory section: flag 0 (min only) or 1 (min, max); exports it as "memory"
const mod = (limits) => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 5, 1 + limits.length, 1, ...limits, 7, 10, 1, 6, 109, 101, 109, 111, 114, 121, 2, 0]);
const grows = (bytes, pages) => { const m = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports.memory; try { m.grow(pages); return true; } catch (e) { assert.ok(e instanceof RangeError); return false; } };

test('a module without maximum (as the WCC emits) gets the ceiling as maximum and cannot grow past it', async () => {
  const wasm = await compile('static double a[4]; double *__eevl_inputs(void){return a;} void __eevl_step(void){}');
  assert.equal(grows(wasm, 1000), true);   // the unmodified module grows freely
  const r = limitMemory(wasm, {maxBytes: 4 * PAGE});
  assert.deepEqual([r.changed, r.minPages, r.maxPages], [true, 1, 4]);
  const m = new WebAssembly.Instance(new WebAssembly.Module(r.bytes), {}).exports.memory; m.grow(3);
  assert.throws(() => m.grow(1), RangeError);   // 1 + 3 = 4 pages is the ceiling; one more fails
  assert.equal(WebAssembly.validate(r.bytes), true);
  assert.deepEqual(limitMemory(r.bytes, {maxBytes: 4 * PAGE}).bytes, r.bytes);   // idempotent
});
test('a declared maximum is kept when it is below the ceiling and lowered when above; a minimum above it is refused', () => {
  assert.equal(limitMemory(mod([1, 1, 3]), {maxBytes: 10 * PAGE}).changed, false);
  assert.equal(limitMemory(mod([1, 1, 3]), {maxBytes: 10 * PAGE}).maxPages, 3);
  const r = limitMemory(mod([1, 1, 0x80, 0x02]), {maxBytes: 10 * PAGE});   // max 256 pages
  assert.deepEqual([r.changed, r.maxPages], [true, 10]);
  assert.throws(() => limitMemory(mod([0, 20]), {maxBytes: 10 * PAGE}), /memory-min/);
});
test('modules without memory, shared memory and garbage are refused', () => {
  assert.throws(() => limitMemory(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]), {}), /memory-shape/);
  assert.throws(() => limitMemory(mod([3, 1, 2]), {}), /memory-shape/);   // shared
  assert.throws(() => limitMemory(new Uint8Array([1, 2, 3]), {}), /memory-shape/);
});
test('createController applies the ceiling to the module that runs', async () => {
  const glue = 'static double in[1], out[1]; static const char d[] = "{\\"abi\\":2,\\"inputs\\":[{\\"name\\":\\"u\\"}],\\"outputs\\":[{\\"name\\":\\"y\\"}]}"; int __eevl_abi(void){return 2;} const char *__eevl_desc(void){return d;} double *__eevl_inputs(void){return in;} double *__eevl_outputs(void){return out;} void __eevl_step(void){out[0]=in[0];}';
  const r = await compileWithWcc({files: {'a.c': glue}, entryPoints: ['__eevl_abi', '__eevl_desc', '__eevl_inputs', '__eevl_outputs', '__eevl_step'], noMain: true}, {wasmBytes, sysroot});
  assert.equal(r.exitCode, 0, r.stderr);
  assert.equal(describeController(r.wasm, {maxMemory: 2 * PAGE}).inputs[0].name, 'u');
  const c = createController(r.wasm, {maxMemory: 2 * PAGE}), y = [new Float64Array(1)]; c.step([Float64Array.of(7)], y); assert.equal(y[0][0], 7);
  assert.throws(() => createController(mod([0, 5]), {maxMemory: 2 * PAGE, id: 'B1'}), (e) => e.code === 'memory' && e.message.startsWith('B1:'));
});

test('heartbeat: a message renews the deadline, silence terminates the worker once, pause suspends it', () => {
  let clock = 0, due = null, id = 0; const timers = new Map();
  const setTimer = (fn, ms) => { timers.set(++id, {fn, at: clock + ms}); return id; }, clearTimer = (i) => timers.delete(i);
  const advance = (ms) => { clock += ms; for (const [i, t] of [...timers]) if (t.at <= clock) { timers.delete(i); t.fn(); } };
  const handlers = [], worker = {addEventListener: (_, f) => handlers.push(f), removeEventListener: (_, f) => handlers.splice(handlers.indexOf(f), 1), terminate() { this.ended = (this.ended ?? 0) + 1; }};
  const stalls = []; const w = superviseWorker(worker, {stallMs: 1000, onStall: (s) => stalls.push(s), setTimer, clearTimer, now: () => clock});
  advance(900); handlers[0](); advance(900); assert.equal(stalls.length, 0);   // renewed at 900
  w.requestPause(); assert.equal(w.confirmPause(), true); advance(60000); assert.equal(stalls.length, 0);   // paused and confirmed by the Worker: no deadline
  w.resume(); advance(999); assert.equal(stalls.length, 0); advance(2);
  assert.equal(stalls.length, 1); assert.equal(worker.ended, 1); assert.equal(stalls[0].beats, 1); assert.equal(handlers.length, 0);
  advance(10000); assert.equal(stalls.length, 1);
});
test('heartbeat: Pause without the Worker confirming does not stop the watch (endless loop, then Pause, then Stop)', () => {
  let clock = 0, id = 0; const timers = new Map();
  const setTimer = (fn, ms) => { timers.set(++id, {fn, at: clock + ms}); return id; }, clearTimer = (i) => timers.delete(i);
  const advance = (ms) => { clock += ms; for (const [i, t] of [...timers]) if (t.at <= clock) { timers.delete(i); t.fn(); } };
  const mk = () => { const handlers = []; return {handlers, addEventListener: (_, f) => handlers.push(f), removeEventListener: (_, f) => handlers.splice(handlers.indexOf(f), 1), terminate() { this.ended = (this.ended ?? 0) + 1; }}; };
  const a = mk(), stallsA = [], wa = superviseWorker(a, {stallMs: 1000, onStall: (s) => stallsA.push(s), setTimer, clearTimer, now: () => clock});
  wa.requestPause(); advance(1001);                                  // the loop never answers: no confirmation, the deadline stands
  assert.equal(stallsA.length, 1); assert.equal(a.ended, 1);
  assert.equal(wa.confirmPause(), false);                            // a late confirmation after the stall changes nothing
  const b = mk(), stallsB = [], wb = superviseWorker(b, {stallMs: 1000, onStall: (s) => stallsB.push(s), setTimer, clearTimer, now: () => clock});
  assert.equal(wb.confirmPause(), false);                            // a confirmation nobody asked for is ignored
  wb.requestPause(); wb.stop(); advance(60000);                      // Stop right after Pause: nothing fires, nothing is left attached
  assert.equal(stallsB.length, 0); assert.equal(b.handlers.length, 0); assert.equal(b.ended, undefined);
});
test('heartbeat ends a real Worker stuck in an endless loop, and leaves a chatty one alone', async () => {
  const adapt = (w) => ({addEventListener: (_, f) => { f.__h = (d) => f({data: d}); w.on('message', f.__h); }, removeEventListener: (_, f) => w.off('message', f.__h), terminate: () => w.terminate(), postMessage: (m) => w.postMessage(m)});
  const stuck = new Worker('const {parentPort}=require("node:worker_threads"); parentPort.postMessage("start"); for(;;){}', {eval: true});
  const t0 = Date.now(), stalled = await new Promise((resolve) => { superviseWorker(adapt(stuck), {stallMs: 300, onStall: resolve}); });
  assert.ok(stalled.beats === 1 && Date.now() - t0 < 3000);
  const chatty = new Worker('const {parentPort}=require("node:worker_threads"); let n=0; const i=setInterval(()=>parentPort.postMessage(n++),50); setTimeout(()=>{clearInterval(i);process.exit(0)},900)', {eval: true});
  let bad = false; const s = superviseWorker(adapt(chatty), {stallMs: 300, onStall: () => { bad = true; }});
  await new Promise((r) => chatty.on('exit', r)); s.stop(); assert.equal(bad, false);
});
test('programmableBlocks finds the blocks of the given types, also inside submodels, and skips disabled ones', () => {
  const model = {diagram: {components: [{id: 'C1', type: 'c_function', params: {}}, {id: 'C2', type: 'sim_dsp', params: {}, disabled: true}, {id: 'S1', type: 'sub.ctl', params: {}}, {id: 'R', type: 'resistor', params: {}}]},
    submodels: {ctl: {diagram: {components: [{id: 'B1', type: 'blackbox', params: {}}]}}}};
  assert.deepEqual([...programmableBlocks(model, ['c_function', 'blackbox', 'sim_dsp'])].map((c) => c.id).sort(), ['B1', 'C1']);
});
