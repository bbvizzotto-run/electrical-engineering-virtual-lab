// Exemplos irmãos do elo HVDC ponto a ponto (docs/SEP-HVDC-ELO.md): o mesmo elo em EMT (estações vsc_station da biblioteca eevl.hvdc, definidas no próprio arquivo) e no fluxo de
// potência CA/CC da Região SEP (estações converter_station). Referências independentes: o balanço de energia do elo e a lei de Ohm da linha CC, refeitos fora dos solucionadores com as
// grandezas que cada exemplo entrega; e a comparação direta das duas análises, com as diferenças que o texto do exemplo declara (a EMT é um modelo médio com ondulação e transitório).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {checkModel} from '../experiments/fast-sim/model-core.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {runModel, resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-hvdc-elo-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = (id) => readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8');
const open = (id) => { const r = checkModel(createEvlmDocument(text(id)).view.model); assert.equal(r.ok, true, `${id}: ${r.message}`); return structuredClone(r.model); };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);
const RLOOP = 2 * 0.02 * 10, VLL = 400, PREF2 = -10e3;   // resistência de laço da linha (len·2R) e valores do exemplo

test('os dois exemplos estão no menu', () => {
  for (const id of ['hvdc-elo-emt', 'hvdc-elo-fluxo']) assert.ok(EXAMPLES.some((e) => e.id === id && e.format === 'text'), id);
});

/** EMT: médias do último sexto (0,1 s = 6 ciclos de 60 Hz) nos terminais CA e na tensão CC de cada estação. P e Q entrando na estação; Q pelas tensões de linha (√3). */
async function emt() {
  const S = (await runModel(open('hvdc-elo-emt'), {}, {loader})).signals, N = S['S1/VDCM'].length, from = Math.round(N * 5 / 6);
  const avg = (f) => { let s = 0; for (let k = from; k < N; k++) s += f(k); return s / (N - from); };
  const st = (n) => {
    const v = ['VA', 'VB', 'VC'].map((x) => S[`S${n}/${x}`]), i = ['AA', 'AB', 'AC'].map((x) => S[`S${n}/${x}`]);
    return {
      P: avg((k) => v[0][k] * i[0][k] + v[1][k] * i[1][k] + v[2][k] * i[2][k]),
      Q: avg((k) => ((v[1][k] - v[2][k]) * i[0][k] + (v[2][k] - v[0][k]) * i[1][k] + (v[0][k] - v[1][k]) * i[2][k]) / Math.sqrt(3)),
      Vdc: avg((k) => S[`S${n}/VDCM`][k]),
    };
  };
  return {S1: st(1), S2: st(2)};
}
async function flow() {
  const model = open('hvdc-elo-fluxo'), region = regionsOfState(model.diagram ?? model.netlist).regions[0];
  const out = solveRegionFlow(await resolveComponents(model, {}, {loader}), region);
  assert.equal(out.ok, true, JSON.stringify(out.diagnostics));
  return {out, S1: out.elements.find((e) => e.id === 'S1').station, S2: out.elements.find((e) => e.id === 'S2').station};
}

test('fluxo CA/CC do exemplo: referências seguidas, lei de Ohm da linha CC e balanço de potência refeitos à parte', async () => {
  const {out, S1, S2} = await flow();
  near(S1.Vdc, 800, 1e-6, 'S1 mantém a tensão CC'); near(S2.Pac, PREF2, 1e-6, 'S2 segue Pref');
  const I = (S1.Vdc - S2.Vdc) / RLOOP;
  near(S1.Pdc, -S1.Vdc * I, 1e-6, 'P_cc de S1 (sai da estação para a linha)'); near(S2.Pdc, S2.Vdc * I, 1e-6, 'P_cc de S2');
  near(S1.Pdc + S2.Pdc, -RLOOP * I * I, 1e-6, 'perdas na linha CC');
  const loss = (s) => 0.15 * (Math.hypot(s.Pac, s.Qac) / (Math.sqrt(3) * VLL)) ** 2;   // lc = 0,15 Ω, tensão de linha ≈ 400 V
  for (const s of [S1, S2]) near(s.Pac + s.Pdc, loss(s), 0.5, 'balanço da estação');
  assert.ok(I > 0 && S1.Pac > 0, 'a potência sai da rede 1 para a rede 2');
  assert.deepEqual(out.diagnostics.filter((d) => d.severity === 'error'), []);
});

test('EMT × fluxo no mesmo elo: potências CA e tensões CC das duas estações batem (modelo médio, sem perdas no conversor)', async () => {
  const [e, f] = [await emt(), await flow()];
  near(e.S2.P, PREF2, 15, 'EMT: P de S2 segue Pref');
  near(e.S1.P, f.S1.Pac, 0.01 * Math.abs(f.S1.Pac), 'P CA de S1');
  near(e.S2.P, f.S2.Pac, 0.01 * Math.abs(f.S2.Pac), 'P CA de S2');
  near(e.S1.Q, 0, 5, 'EMT: Q de S1'); near(e.S2.Q, 0, 5, 'EMT: Q de S2');
  near(e.S1.Vdc, f.S1.Vdc, 0.5, 'tensão CC de S1'); near(e.S2.Vdc, f.S2.Vdc, 1, 'tensão CC de S2');
  // as perdas do elo (rede 1 → rede 2) são as mesmas nas duas análises; o resíduo da EMT é de discretização (primeira ordem no passo; ver tests/sep-hvdc-vsc-station.test.mjs, 2e-3·|P|)
  near(e.S1.P + e.S2.P, f.S1.Pac + f.S2.Pac, 2e-3 * Math.abs(PREF2), 'perdas totais do elo');
});
