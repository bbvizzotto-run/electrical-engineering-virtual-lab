// Exemplos irmãos "Motor de indução em afundamento de tensão" (EMT e RMS): registro, textos nas três línguas, arquivos iguais ao gerador, mesmo circuito nos dois modos e o escorregamento
// que os dois registram com o mesmo nome (M.speed). A comparação com os outros casos está em docs/SEP-VALIDACAO-RMS-EMT.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {runModel, resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {makeLoader} from './helpers/harness.mjs';

const ids = ['motor-afundamento-emt', 'motor-afundamento-rms'];
const load = (id) => createEvlmDocument(readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8'));
const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8')), loader = makeLoader(mkdtempSync(join(tmpdir(), 'motorex-')));

test('registrados no menu, com nome nas três línguas e página de entrada', () => {
  for (const id of ids) {
    assert.ok(EXAMPLES.some((e) => e.id === id && e.format === 'text'), id);
    for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.' + id], `${id} ${l}`);
    assert.match(readFileSync(new URL(`../experiments/fast-sim/examples/${id}/index.html`, import.meta.url), 'utf8'), new RegExp('example=' + id));
  }
});

test('os arquivos são os que o gerador produz e abrem sem problemas; os três cenários existem nos dois', () => {
  const r = spawnSync(process.execPath, [new URL('../scripts/build-motor-examples.mjs', import.meta.url).pathname, '--check'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const id of ids) {
    const {view} = load(id);
    assert.deepEqual([...view.problems.syntax, ...view.problems.validation, ...view.problems.engine], [], id);
    assert.deepEqual(Object.keys(view.model.scenarios ?? {}).length || view.model.scenarios?.length, 3, id);
  }
});

test('o mesmo circuito nos dois modos: a região muda de modo e o motor, a rede, a linha e a falta têm os mesmos parâmetros', async () => {
  const regions = ids.map((id) => regionsOfState(load(id).view.model.diagram).regions[0]);
  assert.deepEqual(regions.map((r) => r.mode), ['emt', 'rms']);
  assert.equal(regions[1].analysis, 'rms-dynamics');
  const [a, b] = await Promise.all(ids.map(async (id) => resolveComponents(load(id).view.model, {}, {loader})));
  for (const n of ['EQ1', 'L1', 'F1']) assert.deepEqual(a.find((c) => c.id === n).params, b.find((c) => c.id === n).params, n);
  const [pa, pb] = [a, b].map((x) => { const {flowPm, ...rest} = x.find((c) => c.id === 'M').params; return [rest, flowPm]; });
  assert.deepEqual(pa[0], pb[0]); assert.equal(pb[1], 5000);
});

test('partem do mesmo escorregamento (−1,6 %) e o afundamento curto dá o mínimo que a validação registra (−3,04 % na RMS, −3,10 % na EMT)', async () => {
  const P = {R_falta: 0.2, T_fim: 0.3}, e = load(ids[0]).view.model, r = load(ids[1]).view.model;
  const emt = await runModel(e, P, {loader}), rms = solveRegionRms(await resolveComponents(r, P, {loader}), regionsOfState(r.diagram).regions[0], {});
  assert.ok(rms.ok, JSON.stringify(rms.diagnostics));
  assert.ok(emt.stats?.steadyStart?.applied, 'a EMT parte do regime');
  const s = Array.from(emt.signals['M.speed']), q = Array.from(rms.signals['M.speed']);
  assert.ok(Math.abs(s[0] - q[0]) < 1e-3 && Math.abs(q[0] + 0.016) < 1e-3, `partida ${s[0]} × ${q[0]}`);
  const mn = (a) => Math.min(...a);
  assert.ok(Math.abs(mn(q) + 0.0304) < 5e-4 && Math.abs(mn(s) + 0.0310) < 5e-4, `mínimo ${mn(q)} × ${mn(s)}`);
  assert.ok(Math.abs(mn(s) / mn(q) - 1) < 0.08, 'os dois dentro de 8 %');
});
