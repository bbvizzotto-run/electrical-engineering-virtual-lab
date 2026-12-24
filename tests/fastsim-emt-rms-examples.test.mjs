// Exemplos irmãos "Máquina síncrona, rede forte e falta" (EMT e RMS): registro, textos nas três línguas, arquivos iguais ao gerador e partida no mesmo ponto de operação.
// A comparação das curvas está em scripts/emt-vs-rms/ e docs/SEP-EMT-VS-RMS.md.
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

const ids = ['maquina-rede-falta-emt', 'maquina-rede-falta-rms'];
const load = (id) => createEvlmDocument(readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8'));
const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8')), loader = makeLoader(mkdtempSync(join(tmpdir(), 'emtrms-')));

test('registrados no menu, com nome nas três línguas e página de entrada', () => {
  for (const id of ids) {
    assert.ok(EXAMPLES.some((e) => e.id === id && e.format === 'text'), id);
    for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.' + id], `${id} ${l}`);
    assert.match(readFileSync(new URL(`../experiments/fast-sim/examples/${id}/index.html`, import.meta.url), 'utf8'), new RegExp('example=' + id));
  }
});

test('os arquivos são os que o gerador produz e abrem sem problemas', () => {
  const r = spawnSync(process.execPath, [new URL('../scripts/build-emt-rms-examples.mjs', import.meta.url).pathname, '--check'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const id of ids) { const {view} = load(id); assert.deepEqual([...view.problems.syntax, ...view.problems.validation, ...view.problems.engine], [], id); }
});

test('o mesmo circuito nos dois modos: a região muda de modo, a descrição aponta para o irmão, a máquina é típica (Xq = Xd)', async () => {
  const regions = ids.map((id) => regionsOfState(load(id).view.model.diagram).regions[0]);
  assert.deepEqual(regions.map((r) => r.mode), ['emt', 'rms']);
  assert.equal(regions[1].analysis, 'rms-dynamics'); assert.equal(regions[1].rms.syncModel, 'transient');
  for (const id of ids) {
    const parts = await resolveComponents(load(id).view.model, {T_abre: -1}, {loader}), comp = (n) => parts.find((c) => c.id === n);
    assert.equal(+comp('M').params.Ld, +comp('M').params.Lq);
    assert.equal(+comp('F1').params.t_on, 0.2); assert.equal(+comp('F1').params.t_off, 0.26);
    const text = readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8');
    assert.equal(text.split('SEP-EMT-VS-RMS').length - 1, 3, 'a descrição de cada língua cita o documento');   // en, pt_BR e es
    assert.match(text, id.endsWith('emt') ? /RMS phasor/ : /three-phase EMT/);   // e aponta para o irmão
  }
});

test('partem do mesmo ponto: 13,8 kV e 3 MW no terminal, velocidade síncrona', async () => {
  const em = load(ids[0]).view.model, rm = load(ids[1]).view.model;
  const e = await runModel(em, {T_abre: -1}, {loader}), w = e.signals['M.w'], k = e.t.findIndex((t) => t >= 0.15);
  assert.ok(Math.abs(w[k] - 2 * Math.PI * 60 / 2) < 0.01, 'velocidade ' + w[k]);   // 188,5 rad/s mecânicos
  const parts = await resolveComponents(rm, {T_abre: -1}, {loader}), region = regionsOfState(rm.diagram).regions[0];
  const r = solveRegionRms(parts, region, {tStop: 0.5, step: 0.001});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.ok(Math.abs(r.signals['M.Vt'][0] - 13800) < 1 && Math.abs(r.signals['M.Pe'][0] - 3e6) < 5e3, `${r.signals['M.Vt'][0]} V, ${r.signals['M.Pe'][0]} W`);
  const Te = e.signals['M.Te'][k], P = Math.abs(Te) * w[k];   // potência no eixo na EMT, antes da falta
  assert.ok(Math.abs(P - 3e6) < 0.05e6, `EMT ${P} W`);
});
