import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conductionLoss, igbtConductionLoss } from '../assets/js/fastsim/devices.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { compileScript, loadModule, createScriptContext, runMain, copyVar } from '../assets/js/script/exec/function-module.js';
import { makeLoader } from './helpers/harness.mjs';

// Caminhos do laço do FastSim reescritos para não criar objetos: mesmos valores.
test('conductionLoss: soma de igbtConductionLoss', () => {
  for (const p of [{}, { Vce0: 0.8, rce: 0.02, Vf: 0.7, rf: 0.01 }, { rce: 0.02, Vf: 0.7, rf: 0.01, mos: true }]) for (const i of [-1e3, -3.7, -1e-9, -0, 0, 1e-9, 2.3, 1e3]) for (const gate of [false, true]) {
    const l = igbtConductionLoss(i, p, gate);
    assert.equal(conductionLoss(i, p, gate) + 0, l.igbt + l.diode + 0);
  }
});

test('carrier.breaks: vértices no passo, salto do dente de serra dos dois lados, e nenhum resultado compartilhado alterado', () => {
  const init = (duty, phase = 0) => BLOCKS.carrier.init({ f: 1000, duty, phase }, { id: 'c' });
  const us = (v) => v.map((x) => Math.round(x * 1e9) / 1e3), at = (duty, t, dt) => us(BLOCKS.carrier.breaks(init(duty), t, dt));
  assert.deepEqual(at(0.5, 0.45e-3, 0.1e-3), [50]);
  assert.deepEqual(at(0.5, 0.1e-3, 0.1e-3), []);
  assert.deepEqual(at(0.25, 0, 1.5e-3), [250, 1000, 1250]);
  assert.deepEqual(at(1, 0.95e-3, 0.1e-3), [50, 50]);
  assert.deepEqual(at(1, 0.9e-3, 0.1e-3), [100]);   // salto no fim do passo
  assert.deepEqual(at(1, 0.2e-3, 0.1e-3), []);      // depois dos anteriores: a lista vazia não guardou nada
});

test('runMain: matrizes grandes são convertidas só na leitura e se comportam como propriedades comuns', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-lazy-'));
  try {
    const n = 2000, x = Float64Array.from({ length: n }, (_, i) => i), c = compileScript('x(3) = -1; y = 2*x; z = 5; s = [1 2];', { knownVariables: ['x'], name: 'post' });
    assert.ok(c.ok);
    const { vars } = await runMain(await loadModule(c.code, { loader: makeLoader(dir) }), createScriptContext(), { inputs: { x } });
    assert.deepEqual(Object.keys(vars).sort(), ['s', 'x', 'y', 'z']);
    assert.equal(typeof Object.getOwnPropertyDescriptor(vars, 'y').get, 'function');
    assert.deepEqual([vars.z, vars.s], [5, [[1, 2]]]);
    const to = {}; copyVar(vars, to, 'y'); copyVar(vars, to, 'z');
    assert.equal(to.y, vars.y, 'uma só conversão'); assert.equal(to.z, 5);
    assert.deepEqual([vars.y.length, vars.y[2], vars.y[1999]], [n, [-2], [3998]]);
    assert.deepEqual(vars.x[2], [-1]);
    assert.deepEqual({ ...vars }.y, vars.y);
    assert.deepEqual(structuredClone(vars).y, vars.y);
    to.y = 3; assert.equal(to.y, 3); assert.equal(vars.y.length, n);
    delete to.y; assert.equal('y' in to, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
