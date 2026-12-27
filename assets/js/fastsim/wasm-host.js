// The `WebAssembly` the simulation engine uses. The EEVL Scripts runtime turns the global off before any user code runs (runtime-worker.js, neutralize), and the
// Worker of a `parfor` iteration is that runtime; the engine (compiled C blocks and BlackBox modules, c-controller.js) keeps its own reference, taken before the
// global is turned off, exactly as core/wasm-kernels.js does for the numeric kernels. The script code never sees it: the global stays off for it, and this module is
// reachable only from the engine's own imports.
let held = null;
/** Keeps `wa` (default: the global) when it is a usable WebAssembly. Call once, before the global is neutralized. */
export function holdWebAssembly(wa = globalThis.WebAssembly) {
  if (!held && wa && typeof wa.Module === 'function' && typeof wa.Instance === 'function') held = wa;
}
/** The WebAssembly of the engine: the one held at start, or the global where nothing turned it off (the simulation Worker, the page, Node). */
export const wasm = () => held ?? globalThis.WebAssembly;
