// Isola a causa do balanço maior da EMT (≈7 %) sobre a RMS na síncrona de 3ª ordem: roda os dois exemplos irmãos com UMA mudança estrutural por vez
// (sem ajustar parâmetro para bater: cada variante remove ou desloca um efeito que só a EMT representa) e mede o 1º pico de M.d_delta e seu instante.
// Uso: node scripts/emt-vs-rms/causa-balanco.mjs [variante ...]
import {readFileSync, mkdtempSync} from 'node:fs'; import {tmpdir} from 'node:os'; import {join} from 'node:path';
import {createEvlmDocument} from '../../assets/js/evlm/edit.js';
import {runModel, resolveComponents} from '../../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../../assets/js/fastsim/sep-rms.js';
import {rmsRunResult} from '../../assets/js/fastsim/sep-rms-result.js';
import {regionsOfState} from '../../assets/js/editor/region-component.js';
import {makeLoader} from '../../tests/helpers/harness.mjs';
const loader = makeLoader(mkdtempSync(join(tmpdir(), 'cb-')));
const src = (n) => readFileSync(new URL(`../../experiments/fast-sim/examples/${n}.evlm`, import.meta.url), 'utf8');
const load = (txt) => createEvlmDocument(txt).view.model;
const shift = (d) => [[/t_on=0\.2,/, `t_on=${0.2 + d},`], [/t_off=0\.26,/, `t_off=${0.26 + d},`]];
export const VARIANTS = {
  base: [],
  'Rs=0': [[/Rs=0\.01,/, 'Rs=0.00001,']],
  'sem R nas linhas e na rede (sem decaimento CC)': [[/R0=0\.3/g, 'R0=0.0003'], [/R1=0\.1/g, 'R1=0.0001'], [/xr=10,/g, 'xr=1000,']],
  'falta 1/4 de ciclo depois': shift(1 / 240),
  'falta 1/8 de ciclo depois': shift(1 / 480),
  'Rs=0 e sem R na rede': [[/Rs=0\.01,/, 'Rs=0.00001,'], [/R0=0\.3/g, 'R0=0.0003'], [/R1=0\.1/g, 'R1=0.0001'], [/xr=10,/g, 'xr=1000,']],
};
const edit = (txt, edits) => edits.reduce((s, [a, b]) => s.replace(a, b), txt);
const peak = (t, d, t0 = 0.26, t1 = 1.2) => { let k = -1, m = -Infinity; for (let i = 0; i < t.length; i++) if (t[i] >= t0 && t[i] <= t1 && d[i] > m) { m = d[i]; k = i; } return {tp: t[k], deg: m * 180 / Math.PI}; };
const params = {T_abre: -1};
export async function run(edits) {
  const e = await runModel(load(edit(src('maquina-rede-falta-emt'), edits)), params, {loader});
  const rm = load(edit(src('maquina-rede-falta-rms'), edits));
  const rr = solveRegionRms(await resolveComponents(rm, params, {loader}), regionsOfState(rm.diagram).regions[0], {tStop: 2, step: 0.001});
  const r = rmsRunResult([rr], regionsOfState(rm.diagram).regions);
  return {emt: peak(e.t, e.signals['M.d_delta']), rms: peak(r.t, r.signals['M.d_delta'])};
}
if (process.argv[1].endsWith('causa-balanco.mjs')) {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VARIANTS);
  for (const n of names) {
    const {emt, rms} = await run(VARIANTS[n]);
    console.log(`${n.padEnd(48)} EMT ${emt.deg.toFixed(1)}° @${emt.tp.toFixed(3)}s | RMS ${rms.deg.toFixed(1)}° @${rms.tp.toFixed(3)}s | EMT/RMS ${(emt.deg / rms.deg).toFixed(3)}`);
  }
}
