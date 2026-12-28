// HVDC, fatia 5 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): disjuntor CC. A corrente CC não tem zero natural: a chave abre e o para-raios em paralelo, com tensão Vc acima da do sistema,
// leva a corrente a zero. Valores esperados da solução analítica do circuito R-L com a tensão do para-raios, calculada aqui, independente do motor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {breakerDcBank} from '../assets/js/fastsim/model.js';
import {regionFlowNetwork} from '../assets/js/fastsim/sep-flow-network.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {expandGroupPins} from '../assets/js/editor/port-profile.js';
import {parseBundleDomain} from '../assets/js/editor/conductors.js';
import {SEP_COMPAT, compatibility} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-dc-breaker-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const comp = (type, params = {}) => ({id: 'X', type, params: text(params), position: {x: 0, y: 0}, rotation: 0, mirror: false});
const DT = 1e-5;
const run = async (parts, tStop = 0.2) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: DT, decimation: 1}}, {}, {loader})).signals;
const amm = (id, a, b) => [C(`A${id}`, 'ammeter', {p: a, n: b, i: `i${id}`}, {output: true}), C(`P${id}`, 'probe', {u: `i${id}`}, {name: `i${id}`})];
const volt = (id, a) => [C(`V${id}`, 'voltmeter', {p: a, v: `v${id}`}, {output: true}), C(`Q${id}`, 'probe', {u: `v${id}`}, {name: `v${id}`})];
const at = (S, key, t) => S[key][Math.round(t / DT)];
// bipolo ±V, cada polo com R e L em série até o disjuntor; do outro lado, curto à terra (a falta que o disjuntor interrompe)
const V = 1000, R = 10, L = 0.1, Vc = 1500, Rc = 0.01, Il = 1e-3, tOpen = 0.1;
const circuit = (extra = {}, more = []) => [
  C('VP', 'vdc', {p: 'p0', n: '0'}, {V: String(V)}), C('VN', 'vdc', {p: '0', n: 'n0'}, {V: String(V)}),
  C('RP', 'resistor', {p: 'p0', n: 'p1'}, {R: String(R)}), C('RN', 'resistor', {p: 'n1', n: 'n0'}, {R: String(R)}),
  C('LP', 'inductor', {p: 'p1', n: 'p2'}, {L: String(L)}), C('LN', 'inductor', {p: 'n2', n: 'n1'}, {L: String(L)}),
  ...amm('p', 'p2', 'p3'), C('DJ', 'breaker_dc', {p: 'p3', n: 'n2', p2: '0', n2: '0', ...(extra.ports ?? {})}, text({conductors: 'PN', t_open: tOpen, Vc, Rc, Ileak: Il, ...(extra.params ?? {})})),
  ...volt('p', 'p3'), ...more];

test('o componente: um polo por condutor, portas P e Q (b.d#) no perfil unifilar, item exclusivo da região EMT', () => {
  assert.deepEqual(componentPorts(reg, comp('breaker_dc', {conductors: 'PMN'})).map((p) => p.id), ['p', 'm', 'n', 'p2', 'm2', 'n2']);
  assert.deepEqual(componentPorts(reg, comp('breaker_dc', {conductors: 'PR', control: 'signal'})).map((p) => p.id), ['p', 'r', 'p2', 'r2', 'cmd']);
  const uni = componentPorts(reg, comp('breaker_dc', {conductors: 'PN', view: 'uni'}));
  assert.deepEqual(uni.map((p) => p.id), ['P', 'Q']);
  assert.equal(parseBundleDomain(uni[0].domain).system, 'dc');
  assert.deepEqual(expandGroupPins('breaker_dc', {conductors: 'PN', view: 'uni'}, {P: 'x', Q: 'y'}).ports, {p: 'x.P', n: 'x.N', p2: 'y.P', n2: 'y.N'});
  assert.ok(SEP_COMPAT.some((i) => i.id === 'dc_breaker' && i.scope === 'region' && i.ref === 'breaker_dc'));
  assert.deepEqual(compatibility('breaker_dc', {id: 'S', mode: 'emt', analysis: 'transient', representation: 'abc'}), {ok: true});
  assert.deepEqual(compatibility('breaker_dc', {id: 'S', mode: 'steady', analysis: 'power-flow', representation: 'positive'}), {ok: false, reason: 'analysis-incompatible'});
  const d = regionFlowNetwork([{id: 'DJ', type: 'breaker_dc', params: {conductors: 'PN'}, ports: {p: 'a', n: 'b', p2: 'c', n2: 'd'}}], {id: 'S', mode: 'steady', analysis: 'power-flow', representation: 'positive', fNom: 60, members: ['DJ']}).diagnostics;
  assert.ok(d.some((x) => x.code === 'flow-unsupported' && x.component === 'DJ'), JSON.stringify(d));
});

test('a interrupção: antes, V/R; ao abrir, o para-raios segura cerca de Vc e a corrente cai como R-L contra (V − Vc), até zero; depois, só o vazamento', async () => {
  const S = await run(circuit());
  const I0 = V / R;   // regime antes de abrir (τ = L/R = 10 ms, 10 τ antes de t_open)
  assert.ok(Math.abs(at(S, 'ip', tOpen - 2 * DT) - I0) <= 1e-3 * I0, `antes: ${at(S, 'ip', tOpen - 2 * DT)}`);
  // com o grampo conduzindo: a corrente i divide-se entre o grampo (Vc + Rc·ic) e o vazamento (v·Il/Vc); com Rc·Il/Vc ≪ 1, v ≈ Vc + Rc·i e L di/dt = V − R·i − Vc − Rc·i:
  // exponencial para i∞ = (V − Vc)/(R + Rc) < 0, com zero em tZero
  const Rt = R + Rc, iInf = (V - Vc) / Rt, tau = L / Rt, tZero = tau * Math.log((I0 - iInf) / -iInf);
  for (const f of [0.25, 0.5, 0.75]) {
    const t = f * tZero, want = iInf + (I0 - iInf) * Math.exp(-t / tau);
    assert.ok(Math.abs(at(S, 'ip', tOpen + t) - want) <= 2e-3 * I0, `${f}: ${at(S, 'ip', tOpen + t)} vs ${want}`);
  }
  // durante a interrupção, a tensão no polo (do lado da linha; o outro lado é a terra) fica em Vc + Rc·i
  const vMid = at(S, 'vp', tOpen + 0.5 * tZero), iMid = at(S, 'ip', tOpen + 0.5 * tZero);
  assert.ok(Math.abs(vMid - (Vc + Rc * iMid)) <= 1e-3 * Vc, `v: ${vMid}`);
  assert.ok(vMid > V, 'acima da tensão do sistema');
  // a corrente chega a zero perto de tZero e fica só no vazamento (|v| = V < Vc: Il·V/Vc)
  const after = S.ip.slice(Math.round((tOpen + tZero + 1e-3) / DT));
  assert.ok(after.every((i) => Math.abs(i) <= 2 * Il), `max depois: ${Math.max(...after.map(Math.abs))}`);
  assert.ok(Math.abs(at(S, 'ip', 0.199) - Il * V / Vc) <= 0.05 * Il, `vazamento: ${at(S, 'ip', 0.199)}`);
});

test('comando por sinal: fechado enquanto cmd > 0,5; o mesmo resultado que o comando por tempo', async () => {
  const S = await run(circuit({params: {control: 'signal'}, ports: {cmd: 'k'}}, [C('K', 'step', {y: 'k'}, {t0: String(tOpen), before: '1', after: '0'})]));
  const T = await run(circuit());
  for (const t of [tOpen - 2 * DT, tOpen + 0.003, tOpen + 0.006, 0.15]) assert.ok(Math.abs(at(S, 'ip', t) - at(T, 'ip', t)) <= 1e-9 * V / R, `${t}`);
});

test('erros: conjunto, controle ou parâmetro inválido, polo desligado, comando desligado', () => {
  const ports = {p: 'a', n: 'b', p2: 'c', n2: 'd'}, mk = (params, pp = ports) => () => breakerDcBank({id: 'DJ', type: 'breaker_dc', params: text({conductors: 'PN', ...params}), ports: pp});
  assert.throws(mk({conductors: 'ABC'}), /conductors inválido/);
  assert.throws(mk({control: 'vector'}), /control inválido/);
  for (const k of ['Ron', 'Vc', 'Rc', 'Ileak']) assert.throws(mk({[k]: 0}), new RegExp(`${k} deve ser > 0`));
  assert.throws(mk({}, {p: 'a', n: 'b', p2: 'c'}), /DJ\.n2: porta não conectada/);
  assert.throws(mk({control: 'signal'}), /DJ\.cmd: porta não conectada/);
  // a expansão: um degrau e, por polo, uma chave e um para-raios
  const pole = ['switch', 'resistor', 'diode', 'vdc', 'resistor', 'diode', 'vdc', 'resistor'];
  assert.deepEqual(mk({})().map((x) => x.type), ['step', ...pole, ...pole]);
});

test('vazamento na escala HVDC: o polo aberto passa Ileak·v/Vc contando a chave e os diodos bloqueados, nos dois sentidos, em PN, PR e PMN', async () => {
  // polo aberto (t_open = 0) com 100 kV de um lado e a terra do outro; a corrente é só a do polo aberto (tolerância 1e-5: a condutância de 10 µA/150 kV fica no arredondamento do solver)
  for (const Ileak of [1e-3, 1e-5]) for (const sign of [1, -1]) for (const set of ['PN', 'PR', 'PMN']) {
    const Vh = 1e5 * sign, Vcl = 1.5e5, pins = {p: 'a', p2: '0', ...(set === 'PN' ? {n: 'b', n2: '0'} : set === 'PR' ? {r: 'b', r2: '0'} : {m: 'b', m2: '0', n: 'c', n2: '0'})};
    const parts = [C('VA', 'vdc', {p: 'a0', n: '0'}, {V: String(Vh)}), ...amm('a', 'a0', 'a'), C('RB', 'resistor', {p: 'b', n: '0'}, {R: '1'}),
      ...(set === 'PMN' ? [C('RC2', 'resistor', {p: 'c', n: '0'}, {R: '1'})] : []),
      C('DJ', 'breaker_dc', pins, text({conductors: set, t_open: 0, Vc: Vcl, Rc: 1, Ileak}))];
    const S = await run(parts, 1e-3);
    const want = Ileak * Vh / Vcl, got = S.ia[S.ia.length - 1];
    assert.ok(Math.abs(got - want) <= 1e-5 * Math.abs(want), `${set} Ileak=${Ileak} V=${Vh}: ${got} vs ${want}`);
  }
});
