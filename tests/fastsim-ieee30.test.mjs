// Exemplo "IEEE 30 barras com geração distribuída e faltas" (experiments/fast-sim/examples/ieee30-gd-faltas.evlm, docs/SEP-IEEE30.md): texto válido e igual ao do gerador, desenho consistente,
// fluxo de potência contra um Newton–Raphson independente (e contra a solução publicada no arquivo de dados), impedâncias de curto-circuito por barra contra uma matriz Zbus independente,
// efeito da geração distribuída e despacho do artigo Chekembou et al. (ETASR 16(2), 2026, doi 10.48084/etasr.17081, CC BY 4.0).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {fromJSON} from '../assets/js/editor/document.js';
import {analyzeWires} from '../assets/js/editor/wire-quality.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {createFastSimRegistry, getSubSpec} from '../assets/js/fastsim/submodel.js';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {BUS, GEN} from '../scripts/lib/ieee30-data.mjs';
import {DISPATCH, VBUS, elements, exampleText} from '../scripts/lib/ieee30-example.mjs';
import {parseExample} from './helpers/fastsim-examples.mjs';
import {makeIeee30Fixture, wrap, pinsOfBuses, newton, qlim, vset, maxDiff} from './helpers/ieee30-verification.mjs';

const {loader, solve, dispose} = makeIeee30Fixture();
test.after(dispose);
const FILE = new URL('../experiments/fast-sim/examples/ieee30-gd-faltas.evlm', import.meta.url), text = readFileSync(FILE, 'utf8');

// ---- o texto --------------------------------------------------------------------------------------------------------------------------------------
test('o exemplo está no menu, com título nos três idiomas, e o texto é válido e igual ao do gerador', () => {
  assert.ok(EXAMPLES.some((e) => e.id === 'ieee30-gd-faltas' && e.format === 'text'));
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.ieee30-gd-faltas'], l);
  const {view} = createEvlmDocument(text);
  assert.deepEqual(view.problems, {syntax: [], validation: [], engine: []});
  const gen = createEvlmDocument(exampleText()).view.model, printed = printEvlmModel(gen);
  assert.equal(typeof printed === 'string' ? printed : printed.text, text, 'rode node scripts/build-ieee30-example.mjs');
  assert.match(text, /10\.48084\/etasr\.17081/); assert.match(text, /CC BY 4\.0/);
});

test('o desenho guardado é consistente com a netlist (nada é posto nem roteado de novo) e sem corpos sobrepostos nem pino sobre fio', () => {
  const parsed = parseExample('ieee30-gd-faltas.evlm');
  assert.ok(parsed.ok && parsed.warnings.length === 0, JSON.stringify([parsed.errors, parsed.warnings]));
  const merged = mergeTextIntoModel(null, parsed);
  assert.deepEqual([merged.mode, merged.layout.placed, merged.layout.netsRouted, merged.layout.labelsAdded, merged.warnings], ['generated', 0, 0, 0, []]);
  const r = createFastSimRegistry(), sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return {W: s.W, H: s.H}; };
  const state = fromJSON({...merged.model.diagram, components: merged.model.diagram.components.filter((c) => c.type !== 'sep_region')}, r).state;
  const a = analyzeWires(state, r, {bodyOf: (k) => { const b = boxOf(k, sizeOf(k)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }});
  assert.deepEqual([a.bodyOverlaps].map((l) => l.length), [0], "nenhum corpo sobre outro");
  assert.ok(a.pinsOnWire.length <= 80 && a.overlaps.length <= 30, `pinos sobre fio ${a.pinsOnWire.length}, fios sobrepostos ${a.overlaps.length}`);
});

test('fluxo de potência do caso IEEE (sem GD): mesma solução de um Newton–Raphson independente, com tap, ramos π e limite de reativo da barra 2', async () => {
  const s = await solve({rs: 1e-5}), ref = newton({pg: Object.fromEntries(GEN.slice(1).map((g) => [g[0], g[1] / 100])), vset, qlim});
  assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  assert.deepEqual(s.r.diagnostics.map((d) => [d.code, d.component]), [['flow-machine-q-limit', 'GS2']], 'só a barra 2 chega ao limite, como no arquivo de dados');
  const {dv, da} = maxDiff(s, ref); assert.ok(dv < 1e-5, `tensão ${dv}`); assert.ok(da < 2e-3, `ângulo ${da}`);
  assert.ok(ref.pq.has(2) && !ref.pq.has(5), 'o independente também limita só a barra 2');
  // o balanço da região
  const {source, load, loss, machine} = s.r.totals; assert.ok(Math.abs(source.P + -machine.P - load.P - loss.P) < 1e-4 * load.P);
  for (const b of [10, 24]) assert.ok(s.els.some((e) => e.id === `SH${b}`), `capacitor da barra ${b}`);
});

test('contra a solução publicada no arquivo de dados (formato comum IEEE): diferenças pequenas, de dados arredondados e do limite da barra 2', async () => {
  const s = await solve({rs: 1e-5});
  let dv = 0, da = 0; for (const row of BUS) { dv = Math.max(dv, Math.abs(s.at(row[0]).V / VBUS(row[0]) - row[6])); da = Math.max(da, Math.abs(s.at(row[0]).angle - row[7])); }
  console.log(`  [ieee30] contra a solução publicada: |ΔV| máx ${dv.toExponential(2)} pu, |Δθ| máx ${da.toFixed(3)}°; geração da referência ${(-s.el('EQ1').terminals[0].P / 1e6).toFixed(2)} MW (publicado ${GEN[0][1]})`);
  assert.ok(dv < 1.5e-3 && da < 0.5, `${dv} ${da}`);
});

test('o tap fora do nominal numa malha não quebra a base de tensão (o tap é ajuste, não relação nominal)', async () => {
  const flat = elements({rs: 1e-5}).map((e) => (e.role === 'trafo' ? {...e, params: {...e.params, tap: 1}} : e)), {view} = createEvlmDocument(wrap(flat)), m = view.model;
  const reg = regionsOfState(m.diagram).regions[0], one = solveRegionFlow(await resolveComponents(m, {}, {loader}), reg);
  assert.ok(one.ok, JSON.stringify(one.diagnostics));
  const s = await solve({rs: 1e-5}); assert.ok(s.r.ok);   // com os quatro taps, em malha
  assert.ok(Math.abs(s.at(30).V / VBUS(30) - one.buses.find((b) => b.pins.includes(pinsOfBuses(flat).get(30))).V / VBUS(30)) > 1e-3, 'os taps mudam a solução');
});

test('uma relação nominal errada na malha não é silenciada: aparece na solução (laço 6–9–10), igual a um tap com o mesmo valor; o tap só deixou de mudar a base de tensão', async () => {
  // sep-flow-network.js leva a base pela relação nominal (sem o tap); num laço de relações diferentes a diferença fica na solução, não some
  const good = await solve({rs: 1e-5}), mk = (f) => elements({rs: 1e-5}).map((e) => (e.id === 'TR6_9' ? {...e, params: {...e.params, ...f(e.params)}} : e));
  const run = async (els) => { const {view} = createEvlmDocument(wrap(els)); return solveRegionFlow(await resolveComponents(view.model, {}, {loader}), regionsOfState(view.model.diagram).regions[0]); };
  const nominal = await run(mk((q) => ({n2: +q.n2 * 1.1}))), tap = await run(mk((q) => ({tap: +(q.tap ?? 1) * 1.1})));
  assert.ok(nominal.ok && tap.ok, JSON.stringify([nominal.diagnostics, tap.diagnostics]));
  const pin = pinsOfBuses(good.els), V = (r, b) => r.buses.find((x) => x.pins.includes(pin.get(b))).V / VBUS(b);
  const dNom = Math.abs(V(nominal, 10) - good.at(10).V / VBUS(10)), dTap = Math.abs(V(tap, 10) - good.at(10).V / VBUS(10));
  console.log(`  [ieee30] barra 10: relação nominal +10 % muda ${dNom.toFixed(4)} pu, tap +10 % muda ${dTap.toFixed(4)} pu`);
  assert.ok(dNom > 1e-2, `a relação nominal errada tem de aparecer na tensão: ${dNom}`);
  assert.ok(Math.abs(dNom - dTap) < 1e-6, 'fisicamente, tap e relação nominal com o mesmo valor dão a mesma solução; só a base de tensão difere');
});

// ---- despacho e GD do exemplo ------------------------------------------------------------------------------------------------------------------
test('despacho do artigo (Tabela I): a referência entrega 2,115 pu, perto do que o solucionador dá com o mesmo despacho', async () => {
  const s = await solve({dispatch: DISPATCH, rs: 1e-5}); assert.ok(s.r.ok, JSON.stringify(s.r.diagnostics));
  const P1 = -s.el('EQ1').terminals[0].P / 1e8, ref = newton({pg: {2: 0.4, 5: 0.1, 8: 0.1, 11: 0.12, 13: 0.12}, vset, qlim});
  console.log(`  [ieee30] despacho do artigo: P da referência ${P1.toFixed(4)} pu (artigo 2,115); contra o Newton independente |ΔV| máx ${maxDiff(s, ref).dv.toExponential(2)}`);
  assert.ok(Math.abs(P1 - 2.115) / 2.115 < 0.01, `P referência ${P1}`);
  assert.ok(maxDiff(s, ref).dv < 1e-5);
  // tensões e ângulos da Tabela I (PSAT, taps não informados no artigo): só a ordem de grandeza
  const T1 = {12: [1.0375, -0.21557], 26: [0.98098, -0.24744], 30: [0.96884, -0.27123]};
  for (const [b, [v, a]] of Object.entries(T1)) { assert.ok(Math.abs(s.at(+b).V / VBUS(+b) - v) < 0.03, `V${b}`); assert.ok(Math.abs(s.at(+b).angle * Math.PI / 180 - a) < 0.02, `θ${b}`); }
});

test('a GD sobe a tensão e tira geração da referência; o equivalente de Thévenin não muda, porque a GD mantém a corrente (conversor)', async () => {
  const base = {dispatch: DISPATCH, rs: 1e-5}, pu = 1e6, sem = await solve({...base}, {analysis: 'short-circuit'}), com = await solve({...base, dg: {12: 10 * pu, 18: 6 * pu}}, {analysis: 'short-circuit'});
  assert.ok(sem.r.ok && com.r.ok);
  assert.ok(com.at(12).V > sem.at(12).V && com.at(18).V > sem.at(18).V);
  const ref = (x) => -x.el('EQ1').terminals[0].P / 1e6; assert.ok(Math.abs((ref(sem) - ref(com)) - 16) < 1.5, `${ref(sem)} ${ref(com)}`);   // 16 MW a menos, mais ou menos as perdas
  for (const b of [12, 18, 30]) { const z = (x) => x.r.levels.find((l) => l.bus === pinsOfBuses(x.els).get(b)).Z1; assert.ok(Math.abs(z(sem).re - z(com).re) < 2e-2 * Math.abs(z(sem).re) + 1e-9 && Math.abs(z(sem).im - z(com).im) < 2e-2 * Math.abs(z(sem).im), `Z1 barra ${b} (muda só pela tensão das cargas, abaixo de 2%)`); }
});
