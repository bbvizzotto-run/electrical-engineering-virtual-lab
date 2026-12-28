// O fluxo de potência do exemplo IEEE 30 barras no motor do FastSim (solveRegionFlow), por barra do MATPOWER: tensão em pu e ângulo, sem falta e com a GD padrão (cenário `sem_falta`).
// Compara com a saída do OpenDSS (dss_ieee30.json, gerada por ieee30-opendss.py). Uso: node scripts/validacao-ieee30/ieee30-motor.mjs [--saida arquivo.json]
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createEvlmDocument} from '../../assets/js/evlm/edit.js';
import {checkModel} from '../../experiments/fast-sim/model-core.js';
import {resolveComponents} from '../../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../../assets/js/editor/region-component.js';
import {makeLoader} from '../../tests/helpers/harness.mjs';
import {VBUS} from '../lib/ieee30-example.mjs';
const FILE = new URL('../../experiments/fast-sim/examples/ieee30-gd-faltas.evlm', import.meta.url);
/** Resolve o exemplo com a falta desligada e devolve o resultado do fluxo da região. */
export async function fluxoDoExemplo({gd = true} = {}) {
  const r = checkModel(createEvlmDocument(readFileSync(FILE, 'utf8')).view.model); if (!r.ok) throw new Error(r.message);
  const model = structuredClone(r.model), state = model.diagram ?? model.netlist;
  for (const c of state.components) if (/^FLT/.test(c.id)) c.disabled = true;
  const params = Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, gd ? p.value : 0]));
  const loader = makeLoader(mkdtempSync(join(tmpdir(), 'i30-dss-')));
  const out = solveRegionFlow(await resolveComponents(model, params, {loader}), regionsOfState(state).regions[0]);
  if (!out.ok) throw new Error(JSON.stringify(out.diagnostics.filter((d) => d.severity === 'error')));
  return out;
}
/** Número da barra do MATPOWER de cada barra do motor, pelos elementos ligados a ela (LDn, CHn, SHn, GSn, DGn, EQ1 e as pontas das linhas e transformadores). */
export function numeroDaBarra(bus) {
  for (const p of bus.pins) {
    let m;
    if ((m = /^(?:LD|CH|SH|GS|DG|EQ)(\d+)\.a$/.exec(p))) return +m[1];
    if ((m = /^LN(\d+)_(\d+)\.a$/.exec(p))) return +m[1];
    if ((m = /^LN(\d+)_(\d+)\.a2$/.exec(p))) return +m[2];
    if ((m = /^TR(\d+)_(\d+)\.A$/.exec(p))) return +m[1];
    if ((m = /^TR(\d+)_(\d+)\.a$/.exec(p))) return +m[2];
  }
  return null;
}
/** Tensão em pu na tensão nominal da zona (132, 33, 11 kV), como o MATPOWER e o OpenDSS; o `Vnom` do motor já leva a tensão ajustada da fonte. */
export function tensoesPorBarra(out) {
  const por = {};
  for (const b of out.buses.filter((x) => x.live)) { const n = numeroDaBarra(b); if (n === null) throw new Error(`barra sem número: ${b.pins.join(' ')}`); por[n] = {pu: b.V / VBUS(n), angle: b.angle, V: b.V}; }
  return por;
}
async function principal() {
  const out = await fluxoDoExemplo(), motor = tensoesPorBarra(out), dss = JSON.parse(readFileSync(new URL('./dss_ieee30.json', import.meta.url), 'utf8')).com_gd;
  let dv = 0, da = 0, wv = 0, wa = 0;
  for (const [n, m] of Object.entries(motor)) { const o = dss.bus[n]; if (!o) throw new Error(`barra ${n} fora do OpenDSS`); const a = Math.abs(m.pu - o.pu), b = Math.abs(m.angle - o.angle); if (a > dv) { dv = a; wv = n; } if (b > da) { da = b; wa = n; } }
  console.log(`barras ${Object.keys(motor).length}; |ΔV| máx ${dv.toExponential(2)} pu (barra ${wv}); |Δθ| máx ${da.toExponential(2)}° (barra ${wa})`);
  console.log('totais do motor', JSON.stringify(out.totals), 'OpenDSS: perdas', dss.losses_kW.toFixed(1), 'kW, fonte', JSON.stringify(dss.slack));
  const i = process.argv.indexOf('--saida'); if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(motor));
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) principal().catch((e) => { console.error(e); process.exit(1); });

/** Corrente de curto-circuito trifásica franca por barra (A), do motor: `levels[].three`, que leva a tensão pré-falta da barra. A barra 1 é a fonte ideal: sem valor. */
export function curtoPorBarra(out) {
  const por = {};
  for (const l of out.levels) { const b = out.buses.find((x) => x.id === l.bus); const n = b && numeroDaBarra(b); if (n && Number.isFinite(l.three)) por[n] = l.three; }
  return por;
}
