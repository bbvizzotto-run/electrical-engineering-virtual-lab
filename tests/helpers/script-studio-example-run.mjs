// Shared example fixture: every file owns a fresh runtime and parfor host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, exampleSource } from '../../experiments/scripts/examples.js';
import * as runtime from '../../assets/js/script/runtime/runtime.js';
import { runScript } from './run-script.mjs';
import { makeParforHost } from './parfor-host.mjs';

// Figuras esperadas quando o exemplo roda inteiro.
const FIGURES = { 'scientific-plot': [1, 2], exportgraphics: [1], 'fast-run': [1], filter: [1, 2], 'plane-fit': [1, 2, 3, 4], 'classic-control': [1, 2, 3, 4], 'state-space': [3], 'system-identification': [1, 2, 3], 'parameter-sweep': [1], 'semiconductor-selection': [1], 'experimental-comparison': [1, 2], 'pso-pi-tuning': [1] };
// Marcas de tamanho do fast-run: a fonte real usa N = 3000000 (Run leva segundos); o teste reduz N e dt (mantém a onda quadrada).
const shrink = (src) => src.replace(/^N = [^;]+;/m, 'N = 30000;').replace(/^dt = [^;]+;/m, 'dt = 1e-6;');

export function makeExampleRunner() {
  const host = makeParforHost();
  test.after(() => host.dispose());
  async function exec(src, mode) {
    runtime.resetFigures();
    const r = await runScript(src, { mode, parfor: host.parfor, evlm: host.evlm });
    const figs = runtime.snapshotFigures().map((f) => f.id);
    return { ...r, figs };
  }
  return exec;
}
export const prepared = (id, lang) => (id === 'fast-run' ? shrink(exampleSource(id, lang)) : exampleSource(id, lang));

export function registerExampleRun(ex, lang, exec) {
  test(`${ex.id} (${lang}): roda sem erro em Run e Fast Run e cria as figuras esperadas`, async () => {
    const src = prepared(ex.id, lang);
    for (const mode of ['debug', 'fast']) {
      const r = await exec(src, mode);
      assert.equal(r.error, null, `${mode}: ${JSON.stringify(r.error)}`);
      assert.deepEqual(r.figs, FIGURES[ex.id], `${mode}: figuras`);
    }
  });
}

export function registerPsoExample(lang) {
  const ex = EXAMPLES.find(e => e.id === 'pso-pi-tuning');
  assert.ok(ex, 'PSO example must be present');
  registerExampleRun(ex, lang, makeExampleRunner());
}
