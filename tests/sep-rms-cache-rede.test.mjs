// Cache das matrizes da rede RMS (docs/SEP-RMS-PERFORMANCE.md): resultado igual ao de montar e resolver a rede a cada avaliação, com a rede montada uma vez por estado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmscache-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const V0 = 13800 * Math.SQRT2 / Math.sqrt(3);   // tensão de fase de pico (a que o parâmetro V0 da carga usa)
// grade em s; linha até x (gerador e falta) e outra até l (carga)
const base = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE), C('L2', 'line', {...abc('x'), ...abc('l', '2')}, LINE),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF), C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const zipLoad = (p = {}) => [C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: 2e6, Q: 5e5, Imax: 1e5, Vmin: 100, ...p}), C('KCP', 'constant', {y: 'thCP'}, {})];
const MEM = ['EQ', 'L1', 'L2', 'G', 'F', 'CP'];
const run = async (parts, o = {}, members = MEM) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1, step: 0.002, ...o});
};
const ZIP = (zp, ip, zq, iq) => ({loadModel: 'zip', V0, zp, ip, zq, iq});


const cmp = (a, b, tol, what) => {
  assert.deepEqual(a.time, b.time);
  let worst = 0;
  for (const k of Object.keys(a.signals)) for (let i = 0; i < a.time.length; i++) worst = Math.max(worst, Math.abs(a.signals[k][i] - b.signals[k][i]) / (1 + Math.abs(b.signals[k][i])));
  assert.ok(worst < tol, `${what}: pior diferença relativa ${worst}`);
};

test('cache da rede: máquina, falta e carga ZIP dão o mesmo resultado que montar a rede a cada avaliação (Tustin e ode45)', async () => {
  const hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.3}} : c)), parts = [...hard, ...zipLoad(ZIP(0.3, 0.3, 0.5, 0.2))];
  for (const method of ['trapezoidal', 'ode45']) {
    const fast = await run(parts, {tStop: 0.8, method}), slow = await run(parts, {tStop: 0.8, method, networkCache: false});
    assert.ok(fast.ok && slow.ok, JSON.stringify([fast.diagnostics, slow.diagnostics]));
    cmp(fast, slow, 1e-9, method);
  }
});

test('cache da rede: sem ZIP, um estado repetido (falta que entra e sai) reaproveita a matriz', async () => {
  const fast = await run(base.filter((c) => c.id !== 'CP' && c.id !== 'KCP'), {tStop: 0.8}, ['EQ', 'L1', 'L2', 'G', 'F']), slow = await run(base.filter((c) => c.id !== 'CP' && c.id !== 'KCP'), {tStop: 0.8, networkCache: false}, ['EQ', 'L1', 'L2', 'G', 'F']);
  cmp(fast, slow, 1e-9, 'sem carga');
  const st = fast.stats?.network;
  assert.ok(st, JSON.stringify(Object.keys(fast.stats ?? {})));
  assert.ok(st.cacheHits > 20 * st.cacheMisses, `muitos acertos por falha: ${JSON.stringify(st)}`);
  assert.ok(st.topologies <= 6, `poucos estados de rede (normal, falta, depois da falta): ${st.topologies}`);
});

test('Jacobiano reaproveitado no Tustin: mesmo resultado dentro da tolerância do Newton, com muito menos Jacobianos e avaliações de rede', async () => {
  const hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.3}} : c)), parts = [...hard, ...zipLoad(ZIP(0.3, 0.3, 0.5, 0.2))];
  const fresh = await run(parts, {tStop: 1.2, step: 0.001, reuseJacobian: false}), kept = await run(parts, {tStop: 1.2, step: 0.001, reuseJacobian: true});
  assert.ok(fresh.ok && kept.ok, JSON.stringify([fresh.diagnostics, kept.diagnostics]));
  cmp(kept, fresh, 1e-8, 'Jacobiano reaproveitado');
  assert.ok(kept.stats.jacobians * 20 < fresh.stats.jacobians, `Jacobianos: ${kept.stats.jacobians} contra ${fresh.stats.jacobians}`);
  assert.ok(kept.stats.nfevals < 0.6 * fresh.stats.nfevals, `avaliações: ${kept.stats.nfevals} contra ${fresh.stats.nfevals}`);
});

test('Jacobiano reaproveitado: passo grande com falta forte converge como o Newton completo (cai no Newton completo se o chord não fecha)', async () => {
  const hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.05}} : c)), parts = [...hard, ...zipLoad(ZIP(0.3, 0.3, 0.5, 0.2))];
  const full = await run(parts, {tStop: 1, step: 0.02, reuseJacobian: false}), kept = await run(parts, {tStop: 1, step: 0.02, reuseJacobian: true});
  assert.ok(full.ok && kept.ok, JSON.stringify([full.diagnostics, kept.diagnostics]));
  cmp(kept, full, 1e-6, 'passo grande');
});

test('cache da rede: ids com vírgula e barra não colidem na chave (duas escolhas de tensão fixa com a mesma junção de texto)', async () => {
  const {createNetworkSolver} = await import('../assets/js/power-systems/phasor-network.js');
  const buses = ['a', 'a,b', 'b,c', 'c', 'x|y'].map((id) => ({id, shunt: {re: 0.1, im: 0}}));
  const branches = [['a', 'a,b'], ['a,b', 'b,c'], ['b,c', 'c'], ['c', 'x|y'], ['a', 'c']].map(([from, to], i) => ({id: 'r' + i, from, to, z: {re: 0.1 * (i + 1), im: 0.2}}));
  const net = {buses, branches}, cached = createNetworkSolver();
  const cases = [new Map([['a,b', {re: 1, im: 0}], ['c', {re: 0.9, im: 0.1}]]), new Map([['a', {re: 1, im: 0}], ['b,c', {re: 0.9, im: 0.1}]])];
  for (const volts of [...cases, ...cases]) {
    const injections = new Map([['x|y', {re: -0.2, im: 0.05}]]);
    const a = cached.solve(net, {voltages: volts, injections}), b = createNetworkSolver().solve(net, {voltages: volts, injections});
    a.buses.forEach((q, i) => { assert.ok(Math.abs(q.voltage.re - b.buses[i].voltage.re) < 1e-12 && Math.abs(q.voltage.im - b.buses[i].voltage.im) < 1e-12, `barra ${q.id}`); });
  }
  assert.equal(cached.stats().topologies, 2, 'duas escolhas, duas entradas');
});

test('Jacobiano guardado: com orçamento de iterações apertado a segunda tentativa (Newton completo) entra, é contada e dá o resultado do Newton completo; sem reuseJacobian não há segunda tentativa', async () => {
  const hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.05}} : c)), parts = [...hard, ...zipLoad(ZIP(0.3, 0.3, 0.5, 0.2))];
  const opts = {tStop: 1, step: 0.02, maxNewton: 3};
  const kept = await run(parts, {...opts, reuseJacobian: true}), full = await run(parts, {...opts, reuseJacobian: false});
  assert.ok(kept.ok && full.ok, JSON.stringify([kept.diagnostics, full.diagnostics]));
  assert.ok(kept.stats.newtonFallbacks > 0, `a segunda tentativa entrou: ${kept.stats.newtonFallbacks}`);
  assert.equal(full.stats.newtonFallbacks, undefined, 'sem reuseJacobian não há segunda tentativa');
  assert.ok(full.stats.newtonIterations <= full.stats.nsteps * opts.maxNewton, 'o orçamento de maxNewton não é gasto duas vezes');
  cmp(kept, full, 1e-6, 'fallback');
  const tight = await run(parts, {...opts, maxNewton: 2, reuseJacobian: false});
  assert.equal(tight.ok, false, 'sem convergir em maxNewton iterações o passo falha');
});

test('falha de Newton é a mesma com cache e reuso ligados ou desligados: passo grande com maxNewton baixo recusa em todas as combinações', async () => {
  const hard = base.map((c) => (c.id === 'F' ? {...c, params: {...c.params, Rf: 0.05}} : c)), parts = [...hard, ...zipLoad(ZIP(0.3, 0.3, 0.5, 0.2))];
  for (const networkCache of [true, false]) for (const reuseJacobian of [true, false]) {
    const r = await run(parts, {tStop: 1, step: 0.05, maxNewton: 1, networkCache, reuseJacobian});
    assert.equal(r.ok, false, `networkCache=${networkCache} reuseJacobian=${reuseJacobian}`);
  }
});
