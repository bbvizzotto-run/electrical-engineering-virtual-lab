// BlackBox Controller (`blackbox`): a compiled module (.wasm, ABI v2, docs/C-CONTROLLER-ABI.md) with no source, imported into the block.
// The block keeps the module in `cWasm` (base64) and the pins, names and parameter names the module declares in the ordinary parameters of the
// controller blocks (nin, nout, inNames, outNames, parNames, written at import), so the drawing needs no WebAssembly. Pure functions only.
import {createController, ControllerError} from './c-controller.js';
import {cFunctionPorts} from './c-function.js';

export const BLACKBOX_MAX_BYTES = 4 * 1024 * 1024;

/** The block parameters that mirror a module's descriptor: {nin, nout, inNames, outNames, parNames, slowRatio?}. */
export function blackBoxParamsOf(descriptor) {
  const side = (list) => list.map((p) => (p.width > 1 ? `${p.name}[${p.width}]` : p.name)).join(', ');
  return {nin: descriptor.inputs.length, nout: descriptor.outputs.length, inNames: side(descriptor.inputs), outNames: side(descriptor.outputs), parNames: descriptor.params.join(', ')};
}
/** The pins a module declares must be ones the block can show and the C glue can name (1–16 ports, valid and distinct names, none reserved such as Ts): throws a ControllerError otherwise. */
export function checkBlackBoxDescriptor(descriptor, id = 'BlackBox') {
  try { return cFunctionPorts(blackBoxParamsOf(descriptor)); } catch (e) { throw new ControllerError('descriptor', `the module declares pins the block cannot use: ${String(e?.message ?? e).replace(/^C Code Block: /, '')}`, {id}); }
}
const same = (a, b) => a.length === b.length && a.every((p, i) => p.name === b[i].name && p.width === b[i].width);

/** One running instance. Throws ControllerError when the module's pins are not the ones the block shows (import it again). */
export function createBlackBoxInstance(params, {id = 'BlackBox', values = [], Ts = Number(params.Ts)} = {}) {
  if (!params.cWasm) throw new ControllerError('module', 'import a .wasm module into the block before simulation', {id});
  // Base64 fills the last group with padding. Count only the bytes it represents.
  const data = params.cWasm;
  if (typeof data !== 'string') throw new ControllerError('module', 'invalid module data', {id});
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  if (Math.floor(data.length * 3 / 4) - padding > BLACKBOX_MAX_BYTES) throw new ControllerError('module', `the module is larger than ${BLACKBOX_MAX_BYTES / 1048576} MiB`, {id});
  let bytes; try { bytes = Uint8Array.from(atob(params.cWasm), (c) => c.charCodeAt(0)); } catch { throw new ControllerError('module', 'invalid module data', {id}); }
  const slow = Number(params.slowRatio ?? 0) || 0;
  const controller = createController(bytes, {id, values, Ts, TsSlow: slow * Ts});
  const d = controller.descriptor; checkBlackBoxDescriptor(d, id);
  const ports = cFunctionPorts(params);
  if (!same(ports.ins, d.inputs) || !same(ports.outs, d.outputs) || ports.params.join() !== d.params.join()) throw new ControllerError('descriptor', 'the pins of the block are not the ones of the module: import the module again', {id});
  if ((slow > 0) !== d.slow) throw new ControllerError('descriptor', d.slow ? 'the module has a slow task: set the slow-task ratio to 1 or more' : 'the module has no slow task: set the slow-task ratio to 0', {id});
  return {controller, slow};
}
