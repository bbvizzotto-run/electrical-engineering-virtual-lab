// Exemplo do menu "Inversor com PLL e controle de P e Q" (experiments/fast-sim/examples/inverter-pll-pq.evlm): compila, roda na RMS e o controle de blocos segue as referências antes e depois do afundamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-exinv-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = readFileSync(new URL('../experiments/fast-sim/examples/inverter-pll-pq.evlm', import.meta.url), 'utf8');

test('o exemplo compila sem erro, parte do equilíbrio do fluxo e o controle por blocos segue P e Q antes, durante e depois do afundamento', async () => {
  const c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.deepEqual([...c.problems.syntax, ...c.problems.validation.filter((i) => i.severity === 'error'), ...c.problems.engine], []);
  const comps = await resolveComponents(c.model, {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 1180, h: 360}, members: ['EQ', 'L1', 'L2', 'G', 'INV', 'FM', 'F'], Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 3, step: 0.002}}).region;
  const r = solveRegionRms(comps, region, {});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const s = r.signals, t = r.time, at = (n, tt) => s[n][t.findIndex((v) => v >= tt)], Sb = 10e6;
  // a PLL travou na partida: a tensão do exemplo é a do fluxo (ângulo do parâmetro th0 = ângulo da barra)
  const flow = solveRegionFlow(comps, {...region, analysis: 'power-flow'});
  assert.ok(Math.abs(flow.buses.find((b) => b.id === 'L1.a2').angle * Math.PI / 180 - s['FM.vang'][0]) < 1e-9, 'th0 do exemplo = ângulo da barra do fluxo');
  assert.ok(Math.abs(at('INV.P', 0) - 1.5e6) < 10 && Math.abs(at('INV.Q', 0) - 3e5) < 10);
  assert.ok(Math.abs(at('INV.Q', 0.9) - 6e5) < 0.01 * 6e5, `Q segue o degrau de referência: ${at('INV.Q', 0.9)}`);
  assert.ok(Math.min(...s['FM.vmag']) < 0.7, `afundamento de tensão (mín ${Math.min(...s['FM.vmag'])})`);
  assert.ok(Math.abs(at('INV.P', 1.05) - 1.5e6) < 0.05 * 1.5e6, `P no afundamento (falta de 1,00 s a 1,10 s): ${at('INV.P', 1.05)}`);
  assert.ok(Math.abs(at('INV.P', 2) - 1.5e6) < 0.03 * 1.5e6 && Math.abs(at('INV.Q', 2) - 6e5) < 0.03 * 6e5, 'P e Q voltam às referências depois do afundamento');
  assert.ok(s['INV.ipt'].every((v) => Math.abs(v) <= 1.2 + 1e-9), 'o limite de corrente vale');
  void Sb;
});

test('limite do módulo da corrente: com Ip e Iq saturando juntos, |I| = raiz(Ip² + Iq²) nunca passa de Ilim (a proporção P/Q é mantida) e P e Q voltam depois do afundamento', async () => {
  // Ilim e Q depois do degrau escolhidos para que o afundamento exija mais corrente que o limite nos dois eixos
  const hard = text.replace('Qref1 = param(0.06', 'Qref1 = param(0.15').replace('Ilim = param(1.2', 'Ilim = param(0.25');
  const c = compileEvlm(hard, {engine: FASTSIM_ENGINE});
  const comps = await resolveComponents(c.model, {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 1180, h: 360}, members: ['EQ', 'L1', 'L2', 'G', 'INV', 'FM', 'F'], Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 3, step: 0.002}}).region;
  const r = solveRegionRms(comps, region, {});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const s = r.signals, t = r.time, at = (n, tt) => s[n][t.findIndex((v) => v >= tt)];
  const mag = s['INV.ipt'].map((v, i) => Math.hypot(v, s['INV.iqt'][i]));
  assert.ok(Math.max(...mag) <= 0.25 + 1e-9, `|I| máximo ${Math.max(...mag)}`);
  const k = mag.findIndex((v) => v >= 0.25 - 1e-6);
  assert.ok(k > 0 && Math.abs(s['INV.ipt'][k]) > 0.05 && Math.abs(s['INV.iqt'][k]) > 0.05, 'o limite foi atingido com os dois eixos em uso (a limitação por eixo deixaria passar |I| até 0,35)');
  assert.ok(at('INV.P', 1.05) < 0.9 * 1.5e6, 'durante o afundamento o limite reduz P');
  assert.ok(Math.abs(at('INV.P', 2) - 1.5e6) < 0.03 * 1.5e6 && Math.abs(at('INV.Q', 2) - 1.5e6) < 0.03 * 1.5e6, 'P e Q voltam às referências depois do afundamento');
});

test('Pref e Qref0 definem a partida: com outra referência inicial (e th0 do fluxo) o exemplo parte em equilíbrio, com P e Q iguais às referências', async () => {
  const withRefs = (pref, qref0, th0) => text.replace('Pref = param(0.15', `Pref = param(${pref}`).replace('Qref0 = param(0.03', `Qref0 = param(${qref0}`).replace('0.058292852531678846', String(th0));
  const members = ['EQ', 'L1', 'L2', 'G', 'INV', 'FM', 'F'], region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 1180, h: 360}, members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 0.9, step: 0.002}}).region;
  const open = async (t) => resolveComponents(compileEvlm(t, {engine: FASTSIM_ENGINE}).model, {}, {loader});
  // o ângulo da barra no fluxo da nova partida (P0/Q0 vêm de Pref e Qref0)
  const flow = solveRegionFlow(await open(withRefs(0.2, 0.05, 0.0583)), {...region, analysis: 'power-flow'});
  const th0 = flow.buses.find((b) => b.id === 'L1.a2').angle * Math.PI / 180;
  const r = solveRegionRms(await open(withRefs(0.2, 0.05, th0)), region, {});
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  const s = r.signals, n = r.time.length;
  assert.ok(Math.abs(s['INV.P'][0] - 2e6) < 10 && Math.abs(s['INV.Q'][0] - 5e5) < 10, `parte em P = Pref e Q = Qref0: ${s['INV.P'][0]}, ${s['INV.Q'][0]}`);
  const flat = (k) => Math.max(...s[k].slice(0, r.time.findIndex((x) => x >= 0.39))) - Math.min(...s[k].slice(0, r.time.findIndex((x) => x >= 0.39)));
  assert.ok(flat('INV.P') < 50 && flat('INV.Q') < 50 && n > 10, 'equilíbrio até o degrau de Q* (0,4 s)');
});
