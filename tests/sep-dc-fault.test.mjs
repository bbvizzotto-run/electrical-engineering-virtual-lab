// HVDC, fatia 4 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): falta CC polo–terra, polo–polo, polo–retorno e dos dois polos à terra, sobre os conjuntos PN, PR e PMN.
// Os valores esperados saem de divisores resistivos calculados aqui, independentes do motor. A falta não se extingue sozinha: a corrente CC não tem zero natural.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {faultDcBank, optionalPorts} from '../assets/js/fastsim/model.js';
import {regionFlowNetwork} from '../assets/js/fastsim/sep-flow-network.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {expandGroupPins, groupsOf} from '../assets/js/editor/port-profile.js';
import {parseBundleDomain} from '../assets/js/editor/conductors.js';
import {SEP_COMPAT, classifyType, compatibility} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-dc-fault-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${msg}: ${a} vs ${b}`);
const text = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const comp = (type, params = {}) => ({id: 'X', type, params: text(params), position: {x: 0, y: 0}, rotation: 0, mirror: false});
const run = async (parts, tStop = 0.2) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: 1e-4, decimation: 1}}, {}, {loader})).signals;
const meter = (id, a) => [C(`V${id}`, 'voltmeter', {p: a, v: `v${id}`}, {output: true}), C(`P${id}`, 'probe', {u: `v${id}`}, {name: `v${id}`})];   // contra a terra
const at = (S, key, t) => S[key][Math.round(t / 1e-4)];
// bipolo ±V com resistência interna Rs em cada polo e carga Rl entre cada polo e a terra; a falta entra em 0,1 s
const V = 1000, Rs = 1, Rl = 50;
const bipole = (fault, set = 'PN', pins = {p: 'p1', n: 'n1', g: '0'}) => [
  C('VP', 'vdc', {p: 'p0', n: '0'}, {V: String(V)}), C('VN', 'vdc', {p: '0', n: 'n0'}, {V: String(V)}),
  C('RSP', 'resistor', {p: 'p0', n: 'p1'}, {R: String(Rs)}), C('RSN', 'resistor', {p: 'n1', n: 'n0'}, {R: String(Rs)}),
  C('RLP', 'resistor', {p: 'p1', n: '0'}, {R: String(Rl)}), C('RLN', 'resistor', {p: '0', n: 'n1'}, {R: String(Rl)}),
  C('F', 'fault_dc', pins, text({conductors: set, t_on: 0.1, ...fault})), ...meter('p', 'p1'), ...meter('n', 'n1')];
const par = (...r) => 1 / r.reduce((s, x) => s + 1 / x, 0);

test('o componente: pinos de cada conjunto, porta F (b.d#) e G no perfil unifilar, item exclusivo da região EMT', () => {
  assert.deepEqual(componentPorts(reg, comp('fault_dc', {conductors: 'PMN'})).map((p) => p.id), ['p', 'm', 'n', 'g']);
  assert.deepEqual(componentPorts(reg, comp('fault_dc', {conductors: 'PR'})).map((p) => p.id), ['p', 'r', 'g']);
  const uni = componentPorts(reg, comp('fault_dc', {conductors: 'PMN', view: 'uni'}));
  assert.deepEqual(uni.map((p) => p.id), ['F', 'G']);
  assert.deepEqual(parseBundleDomain(uni[0].domain), {...parseBundleDomain(uni[0].domain), set: 'PMN', system: 'dc'});
  assert.deepEqual(groupsOf('fault_dc', {conductors: 'PN', view: 'uni'}).map((s) => [s.group, s.set, s.pins.join()]), [['F', 'PN', 'p,n']]);
  assert.deepEqual(expandGroupPins('fault_dc', {conductors: 'PN', view: 'uni'}, {F: 'dc', G: '0'}).ports, {p: 'dc.P', n: 'dc.N', g: '0'});
  assert.equal(classifyType('fault_dc'), 'catalog');
  assert.ok(SEP_COMPAT.some((i) => i.id === 'dc_fault' && i.scope === 'region' && i.ref === 'fault_dc'));
  assert.deepEqual(compatibility('fault_dc', {id: 'S', mode: 'emt', analysis: 'transient', representation: 'abc'}), {ok: true});
  assert.deepEqual(compatibility('fault_dc', {id: 'S', mode: 'steady', analysis: 'power-flow', representation: 'positive'}), {ok: false, reason: 'analysis-incompatible'});
  assert.deepEqual(compatibility('fault_dc', null), {ok: false, reason: 'needs-region'});
});

test('polo–terra (pg): antes da falta, divisor Rs–Rl; depois, o polo positivo cai a Rl‖Rf contra Rs, e o negativo não muda', async () => {
  const Rf = 0.5, S = await run(bipole({faultType: 'pg', Rf, Rg: 0}));
  near(at(S, 'vp', 0.05), V * Rl / (Rl + Rs), 1e-9, 'antes');
  const Rp = par(Rl, Rf);
  near(at(S, 'vp', 0.15), V * Rp / (Rp + Rs), 1e-6, 'depois');
  near(at(S, 'vn', 0.15), -V * Rl / (Rl + Rs), 1e-6, 'o outro polo');
  near(at(S, 'vp', 0.199), at(S, 'vp', 0.15), 1e-9, 'a falta fica (sem zero natural)');
});

test('polo–terra com Rg: o caminho é Rf + Rg; e com o polo negativo (ng)', async () => {
  const Rf = 0.5, Rg = 1.5, S = await run(bipole({faultType: 'pg', Rf, Rg}));
  const Rp = par(Rl, Rf + Rg);
  near(at(S, 'vp', 0.15), V * Rp / (Rp + Rs), 1e-6, 'pg com Rg');
  const T = await run(bipole({faultType: 'ng', Rf, Rg: 0}));
  near(at(T, 'vn', 0.15), -V * par(Rl, Rf) / (par(Rl, Rf) + Rs), 1e-6, 'ng');
  near(at(T, 'vp', 0.15), V * Rl / (Rl + Rs), 1e-6, 'o polo positivo não muda');
});

test('polo–polo (pn): 2·Rf entre os polos, sem terra; pelos dois polos à terra (png), cada um vai a Rf até o nó comum e Rg até a terra', async () => {
  const Rf = 0.5, S = await run(bipole({faultType: 'pn', Rf}));
  // solução nodal independente com nós p1 e n1: (p1 − V)/Rs + p1/Rl + (p1 − n1)/(2Rf) = 0 e (n1 + V)/Rs + n1/Rl + (n1 − p1)/(2Rf) = 0; por simetria n1 = −p1
  const p1 = (V / Rs) / (1 / Rs + 1 / Rl + 2 / (2 * Rf));
  near(at(S, 'vp', 0.15), p1, 1e-6, 'pn, polo +'); near(at(S, 'vn', 0.15), -p1, 1e-6, 'pn, polo −');
  const Rg = 2, T = await run(bipole({faultType: 'png', Rf, Rg}));
  // simétrico: o nó de falta fica em 0 e Rg não leva corrente; cada polo vai a Rl‖Rf
  near(at(T, 'vp', 0.15), V * par(Rl, Rf) / (par(Rl, Rf) + Rs), 1e-6, 'png, polo +');
  near(at(T, 'vn', 0.15), -V * par(Rl, Rf) / (par(Rl, Rf) + Rs), 1e-6, 'png, polo −');
});

test('PR: polo–retorno (pr); PMN: polo–retorno metálico (pm)', async () => {
  const Rf = 0.5, mono = (f) => [C('VP', 'vdc', {p: 'p0', n: 'r0'}, {V: String(V)}), C('RG', 'resistor', {p: 'r0', n: '0'}, {R: '1e6'}),
    C('RSP', 'resistor', {p: 'p0', n: 'p1'}, {R: String(Rs)}), C('RL', 'resistor', {p: 'p1', n: 'r0'}, {R: String(Rl)}),
    C('F', 'fault_dc', {p: 'p1', r: 'r0', g: '0'}, text({conductors: 'PR', t_on: 0.1, ...f})), ...meter('p', 'p1'), ...meter('r', 'r0')];
  const S = await run(mono({faultType: 'pr', Rf}));
  near(at(S, 'vp', 0.15) - at(S, 'vr', 0.15), V * par(Rl, 2 * Rf) / (par(Rl, 2 * Rf) + Rs), 1e-6, 'pr: 2·Rf entre polo e retorno');
  // PMN: o retorno metálico m em 0 por uma resistência de aterramento; a falta pm põe 2·Rf entre p e m
  const S2 = await run([...bipole({faultType: 'pm', Rf}, 'PMN', {p: 'p1', m: 'm1', n: 'n1', g: '0'}), C('RM', 'resistor', {p: 'm1', n: '0'}, {R: '1e-3'})]);
  near(at(S2, 'vp', 0.15), V * par(Rl, 2 * Rf + 1e-3) / (par(Rl, 2 * Rf + 1e-3) + Rs), 1e-5, 'pm');
});

test('erros: conjunto ou tipo inválido, condutor que o conjunto não tem, Rf ≤ 0, terra desligada', () => {
  const ports = {p: 'a', n: 'b', g: '0'}, mk = (params, pp = ports) => () => faultDcBank({id: 'F', type: 'fault_dc', params: text({conductors: 'PN', faultType: 'pg', ...params}), ports: pp});
  assert.throws(mk({conductors: 'ABC'}), /conductors inválido/);
  assert.throws(mk({faultType: 'ag'}), /faultType inválido/);
  assert.throws(mk({faultType: 'pm'}), /não tem/);
  assert.throws(mk({faultType: 'pr'}), /não tem/);
  assert.throws(mk({Rf: 0}), /Rf deve ser > 0/);
  assert.throws(mk({}, {p: 'a', n: 'b'}), /F\.g: porta não conectada/);
  // polo–polo não precisa da terra
  assert.ok(mk({faultType: 'pn'}, {p: 'a', n: 'b'})().length > 0);
  // a expansão: um degrau em t_on e uma chave por condutor em falta; Rg = 0 põe o nó de falta na terra
  const parts = mk({faultType: 'png', Rg: 0})();
  assert.deepEqual(parts.map((x) => [x.type, x.ports.n ?? null]), [['step', null], ['switch', '0'], ['switch', '0']]);
});

test('pinos que a falta não usa podem ficar sem ligação, pelo caminho real da simulação; os que ela usa são obrigatórios', async () => {
  assert.deepEqual([...optionalPorts('fault_dc', {conductors: 'PN', faultType: 'pn'})].sort(), ['g']);
  assert.deepEqual([...optionalPorts('fault_dc', {conductors: 'PN', faultType: 'pg'})].sort(), ['n']);
  assert.deepEqual([...optionalPorts('fault_dc', {conductors: 'PMN', faultType: 'pm'})].sort(), ['g', 'n']);
  assert.deepEqual([...optionalPorts('fault_dc', {conductors: 'PMN', faultType: 'png'})].sort(), ['m']);
  const Rf = 0.5, p1 = (V / Rs) / (1 / Rs + 1 / Rl + 2 / (2 * Rf));
  // PN / pn sem g
  const A = await run(bipole({faultType: 'pn', Rf}, 'PN', {p: 'p1', n: 'n1'}));
  near(at(A, 'vp', 0.15), p1, 1e-6, 'pn sem g');
  // PN / pg sem n
  const B = await run(bipole({faultType: 'pg', Rf, Rg: 0}, 'PN', {p: 'p1', g: '0'}));
  near(at(B, 'vp', 0.15), V * par(Rl, Rf) / (par(Rl, Rf) + Rs), 1e-6, 'pg sem n');
  // PMN / pm sem n e sem g (o retorno metálico m aterrado por 1 mΩ)
  const Cc = await run([...bipole({faultType: 'pm', Rf}, 'PMN', {p: 'p1', m: 'm1'}), C('RM', 'resistor', {p: 'm1', n: '0'}, {R: '1e-3'})]);
  near(at(Cc, 'vp', 0.15), V * par(Rl, 2 * Rf + 1e-3) / (par(Rl, 2 * Rf + 1e-3) + Rs), 1e-5, 'pm sem n e g');
  // obrigatórios: o condutor em falta, e g nos tipos com terra
  await assert.rejects(() => run(bipole({faultType: 'pg', Rf}, 'PN', {n: 'n1', g: '0'})), /F\.p/);
  await assert.rejects(() => run(bipole({faultType: 'pg', Rf}, 'PN', {p: 'p1', n: 'n1'})), /F\.g/);
  await assert.rejects(() => run(bipole({faultType: 'pn', Rf}, 'PN', {p: 'p1', g: '0'})), /F\.n/);
});

test('numa região fasorial, a falta CC é recusada mesmo numa ilha CC que não toca barra CA (a guarda vale para todo membro, antes de olhar a rede CA)', () => {
  const comps = [{id: 'FD', type: 'fault_dc', params: {conductors: 'PN', faultType: 'pn'}, ports: {p: 'x1', n: 'x2'}}];
  for (const [mode, analysis, representation] of [['steady', 'power-flow', 'positive'], ['steady', 'short-circuit', 'abc']]) {
    const d = regionFlowNetwork(comps, {id: 'SEP1', mode, analysis, representation, fNom: 60, members: ['FD']}).diagnostics;
    assert.ok(d.some((x) => x.code === 'flow-unsupported' && x.component === 'FD' && x.type === 'fault_dc'), JSON.stringify(d));
  }
});
