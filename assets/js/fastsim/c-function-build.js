// Compiling the C Code Blocks of a model before a run (same idea as simple-c-build.js): a block whose `cStamp` does not match its project and
// ports is compiled with the compiler the caller gives (the page's worker compiler, or compileWithWcc in Node). Same stamp: the module comes
// from a cache, so a change of numbers only (a gain, a period) never compiles again.
import {cFunctionJob, cFunctionSignature, cFunctionDiagnostics} from './c-function.js';
import {programmableBlocks} from './programmable-blocks.js';
import {bytesToBase64} from './simple-c.js';

const cache = new Map();   // stamp -> base64 module
const failures = new Map();   // stamp -> compiler message the page already got for that project (a Worker without a compiler repeats it, as a serial run would)
/**
 * Fills `cWasm` and `cStamp` of each C Code Block that is out of date (in place). `compile({files, entryPoints, noMain})` answers
 * {exitCode, wasm, stderr, stdout}. Returns the number of modules compiled; throws with the block's id and the compiler's diagnostics.
 * `out` (optional) receives {stamp: base64 module} of every block, to hand ready modules to a place that has no compiler (the Workers of a parfor).
 * `failed` (optional) receives {stamp: message} of the blocks that do not compile, instead of throwing: the run that really uses the block throws it later (a validate or
 * an alternative that does not use it is not affected).
 */
export async function buildCFunction(model, compile, out = null, failed = null) {
  let compiled = 0;
  for (const c of programmableBlocks(model, ['c_function', 'sim_dsp'])) {
    if (c.type === 'sim_dsp' && (c.params.prog ?? 'c') !== 'c') continue;   // a DSP with an imported module or no program has nothing to compile
    const p = c.params, stamp = cFunctionSignature(p);
    if (p.cWasm && p.cStamp === stamp) { if (out) out[stamp] = p.cWasm; continue; }
    let wasm = cache.get(stamp);
    if (!wasm) {
      if (failures.has(stamp)) throw new Error(`${c.id}: ${failures.get(stamp)}`);
      let job, message = null;
      try { job = cFunctionJob(p); } catch (e) { message = e.message; }
      if (!message) {
        let r;
        try { r = await compile(job); }
        catch (e) {   // a compiler that failed (too many bytes, a resource that did not load, a timeout) is the block's error, said by the run that uses it; a Stop is not
          if (!failed || e?.disposed || e?.name === 'AbortError' || e?.code === 20) throw e;
          message = String(e?.message ?? e);
        }
        if (!message && (r.exitCode !== 0 || !r.wasm)) message = cFunctionDiagnostics(r.stderr || r.stdout || 'Compilation failed');
        if (!message) { wasm = bytesToBase64(r.wasm); cache.set(stamp, wasm); compiled++; }
      }
      if (message) { if (!failed) throw new Error(`${c.id}: ${message}`); failed[stamp] = message; continue; }
    }
    p.cWasm = wasm; p.cStamp = stamp;
    if (out) out[stamp] = wasm;
  }
  return compiled;
}

/** Puts ready modules ({stamp: base64}) in the cache, so a block with that stamp is not compiled (a Worker without a compiler: the iterations of a parfor). */
export function seedCFunctionCache(modules, errors = null) {
  failures.clear();   // the errors are the ones of this region: a failure that may have been transient is never kept for the next one
  for (const [stamp, message] of Object.entries(errors ?? {})) if (typeof message === 'string' && typeof stamp === 'string') failures.set(stamp, message);
  for (const [stamp, wasm] of Object.entries(modules ?? {})) if (typeof wasm === 'string' && typeof stamp === 'string') cache.set(stamp, wasm);
}
