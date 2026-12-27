// Compiling the C Code Blocks of a model before a run (same idea as simple-c-build.js): a block whose `cStamp` does not match its project and
// ports is compiled with the compiler the caller gives (the page's worker compiler, or compileWithWcc in Node). Same stamp: the module comes
// from a cache, so a change of numbers only (a gain, a period) never compiles again.
import {cFunctionJob, cFunctionSignature, cFunctionDiagnostics} from './c-function.js';
import {programmableBlocks} from './programmable-blocks.js';
import {bytesToBase64} from './simple-c.js';

const cache = new Map();   // stamp -> base64 module
/**
 * Fills `cWasm` and `cStamp` of each C Code Block that is out of date (in place). `compile({files, entryPoints, noMain})` answers
 * {exitCode, wasm, stderr, stdout}. Returns the number of modules compiled; throws with the block's id and the compiler's diagnostics.
 */
export async function buildCFunction(model, compile) {
  let compiled = 0;
  for (const c of programmableBlocks(model, ['c_function', 'sim_dsp'])) {
    if (c.type === 'sim_dsp' && (c.params.prog ?? 'c') !== 'c') continue;   // a DSP with an imported module or no program has nothing to compile
    const p = c.params, stamp = cFunctionSignature(p);
    if (p.cWasm && p.cStamp === stamp) continue;
    let wasm = cache.get(stamp);
    if (!wasm) {
      let job; try { job = cFunctionJob(p); } catch (e) { throw new Error(`${c.id}: ${e.message}`); }
      const r = await compile(job);
      if (r.exitCode !== 0 || !r.wasm) throw new Error(`${c.id}: ${cFunctionDiagnostics(r.stderr || r.stdout || 'Compilation failed')}`);
      wasm = bytesToBase64(r.wasm); cache.set(stamp, wasm); compiled++;
    }
    p.cWasm = wasm; p.cStamp = stamp;
  }
  return compiled;
}
