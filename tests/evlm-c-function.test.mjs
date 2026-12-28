// The C Code Block written in .evlm: the main file is the fence of the block (```c C1), the other files are ```c C1 file=x.h;
// the text round-trips through the FastSim model and simulates like the drawing form (docs/C-CONTROLLER-ABI.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { buildCFunction } from '../assets/js/fastsim/c-function-build.js';
import { compileWithWcc } from '../assets/js/c-compiler/compile-core.js';
import { makeLoader } from './helpers/harness.mjs';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
const wasmBytes = readFileSync(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(readFileSync(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url), 'utf8'));
const cc = (job) => compileWithWcc(job, { wasmBytes, sysroot });
const dir = mkdtempSync(join(tmpdir(), 'evlm-cf-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const TEXT = `evlm 1
model cf
  parameters
    Kp = param(3)
  end
  netlist
    REF = constant(y=r, value=2)
    C1 = c_function(inputs={e: r}, outputs={u: o}, parameters={K: Kp}, Ts=1e-4)
    P1 = probe(u=o, name='o')
  end
  simulation = transient(tStop=0.0009, dt=1e-4, decimation=1)

  \`\`\`c C1
  #include "eevl.h"
  #include "gain.h"
  static double acc;
  void eevl_step_fast(void) { acc += apply(K, e) * Ts; u = acc; }
  \`\`\`

  \`\`\`c C1 file=gain.h
  static inline double apply(double k, double x) { return k * x; }
  \`\`\`
end
`;
test('fences give the project of the block; it builds and simulates', async () => {
  const c = compileEvlm(TEXT, { engine: FASTSIM_ENGINE });
  assert.ok(c.canSimulate, JSON.stringify([...c.problems.syntax, ...c.problems.validation, ...c.problems.engine].slice(0, 3)));
  const comp = c.model.netlist.components.find((x) => x.id === 'C1');
  assert.deepEqual(Object.keys(JSON.parse(comp.params.cFiles)), ['gain.h', 'main.c']);
  assert.equal(comp.params.cMain, 'main.c');
  assert.equal(comp.params.inNames, 'e'); assert.equal(comp.params.parNames, 'K');
  assert.equal(await buildCFunction(c.model, cc), 1);
  const r = await runModel(c.model, {}, { loader });
  Array.from(r.signals.o).forEach((v, k) => assert.ok(Math.abs(v - 6e-4 * (k + 1)) < 1e-12, `${k}: ${v}`));
});
test('the text of a model with a C Code Block prints back with its fences and compiles to the same project', () => {
  const c = compileEvlm(TEXT, { engine: FASTSIM_ENGINE });
  const printed = printEvlmModel(c.model).text;
  assert.match(printed, /```c C1\n/); assert.match(printed, /```c C1 file=gain\.h\n/);
  assert.doesNotMatch(printed, /cWasm|cStamp/);
  const again = compileEvlm(printed, { engine: FASTSIM_ENGINE });
  assert.ok(again.canSimulate, JSON.stringify([...again.problems.syntax, ...again.problems.validation, ...again.problems.engine].slice(0, 3)));
  assert.equal(again.model.netlist.components.find((x) => x.id === 'C1').params.cFiles, c.model.netlist.components.find((x) => x.id === 'C1').params.cFiles);
});
