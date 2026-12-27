import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conductionLoss, igbtConductionLoss } from '../assets/js/fastsim/devices.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { compileScript, loadModule, createScriptContext, runMain, copyVar } from '../assets/js/script/exec/function-module.js';
import { makeMatrix } from '../assets/js/script/runtime/value.js';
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

test('runMain: o resultado é o do fim da execução, mesmo que a matriz de origem mude antes da leitura', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-snapshot-'));
  try {
    const c = compileScript('y = x;', { knownVariables: ['x'], name: 'post' }), module = await loadModule(c.code, { loader: makeLoader(dir) });
    for (const n of [1023, 1024, 1025]) for (const complex of [false, true]) for (const [rows, cols] of [[n, 1], [1, n]]) for (const readBefore of [false, true]) {
      const raw = makeMatrix(rows, cols, new Float64Array(n).fill(2), complex ? new Float64Array(n).fill(3) : null), ctx = createScriptContext();
      const { vars } = await runMain(module, ctx, { inputs: { x: raw } }), to = {}, label = `${rows}x${cols} complexo=${complex} lida antes=${readBefore}`;
      copyVar(vars, to, 'y');
      if (readBefore) { void vars.x; void to.y; }
      raw.re[0] = 111; if (complex) raw.im[0] = 222;                             // pela entrada
      const env = ctx.env.y; env.re[1] = 333; if (complex) env.im[1] = 444;      // pelo contexto
      for (const v of [vars.x, vars.y, to.y]) {
        assert.deepEqual((complex ? v.re : v).flat().slice(0, 3), [2, 2, 2], label);
        if (complex) assert.deepEqual(v.im.flat().slice(0, 3), [3, 3, 3], label);
      }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
