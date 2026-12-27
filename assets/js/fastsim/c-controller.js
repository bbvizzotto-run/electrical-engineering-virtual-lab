// Runtime of the compiled controller blocks (C Code Block, BlackBox Controller, Simulated DSP): one WebAssembly.Instance per block
// and per run, the ABI v2 of docs/C-CONTROLLER-ABI.md. Needs WebAssembly (the engine's own reference, wasm-host.js); call it from a Worker.
// The Simple C Function (ABI v1, simple-c.js) is a separate, smaller path and is not touched here.
import {wasm} from './wasm-host.js';
import {inspectBlackBoxModule} from './blackbox-wasm.js';
import {limitMemory, DEFAULT_MAX_MEMORY} from './wasm-limits.js';

export const ABI_VERSION = 2;
export const CONTROLLER_MAX_PORTS = 16;
export const CONTROLLER_MAX_WIDTH = 4096;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** An error of a controller; `code` is one of 'module' | 'abi' | 'descriptor' | 'memory' | 'params' | 'trap'. */
export class ControllerError extends Error {
  constructor(code, message, {id} = {}) { super(id ? `${id}: ${message}` : message); this.name = 'ControllerError'; this.code = code; }
}

function readCString(memory, ptr, max = 65536) {
  const bytes = new Uint8Array(memory.buffer);
  if (!Number.isInteger(ptr) || ptr <= 0 || ptr >= bytes.length) return null;
  let end = ptr; while (end < bytes.length && end - ptr < max && bytes[end] !== 0) end++;
  return end < bytes.length && bytes[end] === 0 ? new TextDecoder().decode(bytes.subarray(ptr, end)) : null;
}
function ports(list, what, id) {
  if (!Array.isArray(list) || list.length > CONTROLLER_MAX_PORTS) throw new ControllerError('descriptor', `${what}: at most ${CONTROLLER_MAX_PORTS} ports`, {id});
  const seen = new Set();
  return list.map((p, i) => {
    const name = String(p?.name ?? ''), width = p?.width ?? 1;
    if (!NAME.test(name) || seen.has(name)) throw new ControllerError('descriptor', `${what} ${i + 1}: invalid or duplicate name "${name}"`, {id});
    if (!Number.isInteger(width) || width < 1 || width > CONTROLLER_MAX_WIDTH) throw new ControllerError('descriptor', `${what} "${name}": width must be an integer in 1–${CONTROLLER_MAX_WIDTH}`, {id});
    seen.add(name); return {name, width};
  });
}
/** Parses and checks the JSON descriptor a module publishes (`__eevl_desc`). Returns {inputs, outputs, params, slow, prec}. */
export function parseDescriptor(text, {id} = {}) {
  let d; try { d = JSON.parse(text); } catch { throw new ControllerError('descriptor', 'the descriptor is not valid JSON', {id}); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new ControllerError('descriptor', 'the descriptor must be a JSON object', {id});
  if (d.abi !== ABI_VERSION) throw new ControllerError('abi', `unsupported ABI version ${d?.abi}`, {id});
  const prec = d.prec ?? 8;
  if (prec !== 8 && prec !== 4) throw new ControllerError('descriptor', 'prec must be 8 (double) or 4 (float)', {id});
  const inputs = ports(d.inputs ?? [], 'input', id), outputs = ports(d.outputs ?? [], 'output', id);
  if (d.params !== undefined && !Array.isArray(d.params)) throw new ControllerError('descriptor', 'params must be a list of names', {id});
  if (d.slow !== undefined && typeof d.slow !== 'boolean') throw new ControllerError('descriptor', 'slow must be true or false', {id});
  if (d.params?.length > CONTROLLER_MAX_PORTS) throw new ControllerError('descriptor', `at most ${CONTROLLER_MAX_PORTS} parameters`, {id});
  const params = (d.params ?? []).map((n, i) => {
    const name = String(typeof n === 'string' ? n : n?.name ?? '');
    if (!NAME.test(name) || name === 'Ts') throw new ControllerError('descriptor', `parameter ${i + 1}: invalid name "${name}"`, {id});
    return name;
  });
  if (new Set(params).size !== params.length || params.length > CONTROLLER_MAX_PORTS) throw new ControllerError('descriptor', 'duplicate or too many parameters', {id});
  return {inputs, outputs, params, slow: d.slow === true, prec};
}

/** The module with a memory maximum of at most `maxMemory` bytes (wasm-limits.js); ControllerError('memory') when it cannot be. */
function limited(bytes, maxMemory, id) {
  try { return limitMemory(bytes, {maxBytes: maxMemory}).bytes; }
  catch (e) { if (e instanceof RangeError && e.message === 'memory-min') throw new ControllerError('memory', `the module needs more memory than the limit of ${Math.floor(maxMemory / 1048576)} MiB`, {id}); if (e instanceof RangeError && e.message === 'memory-shape') throw new ControllerError('module', 'the module has no usable memory of its own (it must define exactly one, not shared)', {id}); throw e; }
}
/**
 * Checks `bytes` against ABI v2 and returns the parsed descriptor without running any step (a block's panel uses it to list pins).
 * Throws ControllerError. The module must satisfy the black-box contract (no imports, no start section) and export `__eevl_abi`
 * (returning 2), `__eevl_desc`, `__eevl_inputs`, `__eevl_outputs`, `__eevl_step`.
 */
export function describeController(bytes, {id, maxMemory = DEFAULT_MAX_MEMORY} = {}) {
  bytes = limited(bytes, maxMemory, id);
  const check = inspectBlackBoxModule(bytes);
  if (!check.ok) throw new ControllerError('module', `incompatible module (${check.problems.map((p) => p.code + (p.name ? `: ${p.name}` : '')).join('; ')})`, {id});
  const names = new Set(check.exports.map((e) => e.name));
  for (const n of ['__eevl_abi', '__eevl_desc']) if (!names.has(n)) throw new ControllerError('abi', `missing export ${n} (ABI v1 modules are not controllers of this kind)`, {id});
  const e = new (wasm().Instance)(new (wasm().Module)(bytes), {}).exports;
  for (const n of ['__eevl_abi', '__eevl_desc']) if (typeof e[n] !== 'function') throw new ControllerError('abi', `${n} must be a function`, {id});
  if (!(e.memory instanceof (wasm().Memory))) throw new ControllerError('abi', 'the module must export its memory', {id});
  let abi, ptr; try { abi = e.__eevl_abi(); ptr = e.__eevl_desc(); } catch (err) { throw new ControllerError('abi', `trap while reading the descriptor: ${err?.message ?? err}`, {id}); }
  if (abi !== ABI_VERSION) throw new ControllerError('abi', `unsupported ABI version ${abi}`, {id});
  const text = readCString(e.memory, ptr);
  if (text === null) throw new ControllerError('descriptor', 'invalid descriptor address', {id});
  const d = parseDescriptor(text, {id});
  if (d.slow && !names.has('__eevl_step_slow')) throw new ControllerError('abi', 'the descriptor declares a slow task but __eevl_step_slow is not exported', {id});
  return d;
}

/**
 * One running instance. `values` are the parameters in the order of the descriptor, `Ts` and `TsSlow` the effective periods
 * (written once, before `__eevl_init`). Ports are flat arrays: `ins[i]` / `outs[i]` have the width of port i.
 * `step(ins, outs, {fast = true, slow = false})` runs the slow task first when both fall on the same instant (docs/C-CONTROLLER-ABI.md);
 * the memory is limited to `maxMemory` bytes (default 16 MiB) by declaring a maximum in the module (a growth beyond it fails); a trap of the module is reported as ControllerError('trap') naming `id`. `reset()` starts over from the initial state of the code.
 */
export function createController(bytes, {id, values = [], Ts = 0, TsSlow = 0, maxMemory = DEFAULT_MAX_MEMORY} = {}) {
  bytes = limited(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), maxMemory, id);   // the memory maximum is part of the module that runs
  const desc = describeController(bytes, {id, maxMemory}), module = new (wasm().Module)(bytes);
  if (values.length !== desc.params.length) throw new ControllerError('params', `${desc.params.length} parameters (${desc.params.join(', ')}), ${values.length} values`, {id});
  for (const [i, v] of values.entries()) if (!Number.isFinite(Number(v))) throw new ControllerError('params', `parameter ${desc.params[i]} is not a finite number`, {id});
  const Arr = desc.prec === 8 ? Float64Array : Float32Array, size = desc.prec;
  let e, f, inBase, outBase;
  const addr = (ptr, n, what) => {
    if (!Number.isInteger(ptr) || ptr <= 0 || ptr % size || ptr + n * size > e.memory.buffer.byteLength) throw new ControllerError('memory', `invalid address of ${what}`, {id});
    return ptr / size;
  };
  const trap = (fn) => { try { return fn(); } catch (err) { if (err instanceof ControllerError) throw err; throw new ControllerError('trap', `${err?.name === 'RangeError' ? 'stack or memory limit' : 'trap'}: ${err?.message ?? err}`, {id}); } };
  function start() {
    e = new (wasm().Instance)(module, {}).exports;
    for (const n of ['__eevl_inputs', '__eevl_outputs', '__eevl_step']) if (typeof e[n] !== 'function') throw new ControllerError('abi', `${n} must be a function`, {id});
    const nin = desc.inputs.reduce((a, p) => a + p.width, 0), nout = desc.outputs.reduce((a, p) => a + p.width, 0);
    inBase = addr(e.__eevl_inputs(), nin, 'the inputs'); outBase = addr(e.__eevl_outputs(), nout, 'the outputs');
    const put = (ptr, v, what) => { new Arr(e.memory.buffer)[addr(ptr, 1, what)] = v; };
    if (typeof e.__eevl_period === 'function') put(e.__eevl_period(), Ts, 'Ts');
    if (desc.slow && typeof e.__eevl_period_slow === 'function') put(e.__eevl_period_slow(), TsSlow, 'TsSlow');
    if (desc.params.length && typeof e.__eevl_param !== 'function') throw new ControllerError('abi', 'parameters declared but __eevl_param is not exported', {id});
    desc.params.forEach((n, i) => put(e.__eevl_param(i), Number(values[i]), n));
    if (typeof e.__eevl_init === 'function') trap(() => e.__eevl_init());
  }
  start();
  const task = (name) => { if (typeof e[name] !== 'function') throw new ControllerError('abi', `${name} is not exported`, {id}); trap(() => e[name]()); };
  return {
    descriptor: desc,
    reset: start,
    /** Writes the inputs, runs the due tasks, reads the outputs. `ins`/`outs`: one array (or typed array) per port. */
    step(ins, outs, {fast = true, slow = false} = {}) {
      let m = new Arr(e.memory.buffer), at = inBase;
      for (const [i, p] of desc.inputs.entries()) { const u = ins[i]; for (let k = 0; k < p.width; k++) m[at + k] = u[k]; at += p.width; }
      if (slow) task('__eevl_step_slow');
      if (fast) task('__eevl_step');
      m = new Arr(e.memory.buffer); at = outBase;
      for (const [i, p] of desc.outputs.entries()) { const y = outs[i]; for (let k = 0; k < p.width; k++) y[k] = m[at + k]; at += p.width; }
    },
  };
}

// Small deterministic PRNG (mulberry32), inputs in [-10, 10).
function prng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 20 - 10;
  };
}
/**
 * Runs two modules of the same ports (typically the raw one and the hardened one) for `steps` steps with the same pseudo-random inputs and parameters
 * and compares every output bit by bit (the slow task runs every `slowRatio` steps when the module has one). Needs `WebAssembly`: call it from a Worker.
 * Returns {same, steps, firstDifference: {step, output, index, a, b} | null}.
 */
export function compareControllers(a, b, {steps = 500, seed = 12345, slowRatio = 4} = {}) {
  const A = createController(a, {values: [], Ts: 1e-4, TsSlow: slowRatio * 1e-4, ...paramsFor(a)}), B = createController(b, {values: [], Ts: 1e-4, TsSlow: slowRatio * 1e-4, ...paramsFor(b)});
  const da = A.descriptor, db = B.descriptor;
  if (JSON.stringify([da.inputs, da.outputs, da.params, da.slow, da.prec]) !== JSON.stringify([db.inputs, db.outputs, db.params, db.slow, db.prec])) return {same: false, steps: 0, firstDifference: null, mismatch: 'ports'};
  const rand = prng(seed), mk = (list) => list.map((p) => new Float64Array(p.width));
  const ia = mk(da.inputs), ya = mk(da.outputs), yb = mk(da.outputs);
  for (let step = 0; step < steps; step++) {
    for (const u of ia) for (let k = 0; k < u.length; k++) u[k] = rand();
    const opts = {fast: true, slow: da.slow && step % slowRatio === 0};
    A.step(ia, ya, opts); B.step(ia, yb, opts);
    for (let o = 0; o < ya.length; o++) for (let k = 0; k < ya[o].length; k++) {
      if (!Object.is(ya[o][k], yb[o][k])) return {same: false, steps: step + 1, firstDifference: {step, output: o, index: k, a: ya[o][k], b: yb[o][k]}};
    }
  }
  return {same: true, steps, firstDifference: null};
}
/** Default parameter values for a comparison: 1, 2, 3… (the descriptor says only the names). */
function paramsFor(bytes) { const d = describeController(bytes); return {values: d.params.map((_, i) => i + 1)}; }
