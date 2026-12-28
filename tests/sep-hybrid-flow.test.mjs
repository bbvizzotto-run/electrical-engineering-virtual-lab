// HVDC, entrega 3 (plano 12.1): fluxo híbrido CA/CC. As verificações não usam o próprio solucionador: a tensão CC de um elo é a raiz da equação de segundo grau do ramo; numa rede
// multiterminal, as leis de Kirchhoff são refeitas com as tensões devolvidas; o balanço de cada estação é refeito com as perdas a + b·I + c·I² na tensão CA que o fluxo CA deu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {solveHybridFlow, dcIslands} from '../assets/js/power-systems/hybrid-flow.js';

const loss = {a: 1e5, b: 20, c: 0.5}, tech = {technology: 'mmc', Smax: 600e6, loss}, Sbase = 100e6, Vb = 230e3;
const near = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);
/** Uma rede CA com uma fonte (slack) e uma barra de estação por terminal, ligadas por uma reatância. */
const acOf = (n) => ({
  buses: Array.from({length: n}, (_, i) => [{id: `G${i + 1}`, type: 'slack', voltage: {re: 1, im: 0}}, {id: `B${i + 1}`, type: 'pq', p: 0, q: 0}]).flat(),
  branches: Array.from({length: n}, (_, i) => ({id: `L${i + 1}`, from: `G${i + 1}`, to: `B${i + 1}`, z: {re: 0.001, im: 0.05}})),
});
const bases = (n) => Object.fromEntries(Array.from({length: n}, (_, i) => [`B${i + 1}`, Vb]));
const station = (id, k, o) => ({id, acBus: `B${k}`, dcBus: `D${k}`, ...tech, ...o});
/** Perdas e balanço de uma estação refeitos à parte, com a tensão CA da barra no resultado do fluxo CA. */
function checkStation(r, s) {
  const bus = r.ac.buses.find((b) => b.id === s.acBus), vac = Math.hypot(bus.voltage.re, bus.voltage.im) * Vb;
  near(s.Vac, vac, 1e-6, `${s.id}: V_ca é a do fluxo CA`);
  const I = Math.hypot(s.Pac, s.Qac) / (Math.sqrt(3) * vac), P = loss.a + loss.b * I + loss.c * I * I;
  near(s.Ploss, P, 1e-6 * P, `${s.id}: perdas`);
  near(s.Pac + s.Pdc, s.Ploss, 1e-6 * Math.max(1, Math.abs(s.Pac)), `${s.id}: P_ca + P_cc = P_perdas`);
  const load = r.ac.loads.find((l) => l.id === `station:${s.id}`);
  near(load.power.re * Sbase, s.Pac, 1e-3, `${s.id}: a carga no fluxo CA é P_ca`);
  near(load.power.im * Sbase, s.Qac, 1e-3, `${s.id}: e Q_ca`);
}
/** Kirchhoff na rede CC, refeito com as tensões devolvidas: a injeção de cada barra é a soma das estações nela (− P_cc). */
function checkKcl(r, branches) {
  const V = new Map(r.dc.buses.map((b) => [b.id, b.V]));
  for (const b of r.dc.buses) {
    if (!(b.V > 0)) continue;
    const out = branches.reduce((s, x) => s + (x.from === b.id ? (b.V - V.get(x.to)) / x.R : x.to === b.id ? (b.V - V.get(x.from)) / x.R : 0), 0);
    const inj = r.stations.filter((s) => s.dcBus === b.id).reduce((s, x) => s - x.Pdc, 0);
    near(b.V * out, inj, 1e-3 * Math.max(1, Math.abs(inj)) + 1, `KCL em ${b.id}`);
  }
}

test('elo ponto a ponto: S1 em potência (400 MW, 50 Mvar), S2 na tensão CC; a tensão de S1 é a raiz da equação do ramo, e cada balanço fecha', () => {
  const branches = [{id: 'C1', from: 'D1', to: 'D2', R: 5}];
  const r = solveHybridFlow({ac: acOf(2), Sbase, acBases: bases(2), dc: {buses: [{id: 'D1'}, {id: 'D2'}], branches},
    stations: [station('S1', 1, {control: 'p', Pref: 400e6, Qref: 50e6}), station('S2', 2, {control: 'vdc', Vdcref: 640e3})]});
  assert.equal(r.converged, true, r.reason);
  assert.deepEqual(r.diagnostics, []);
  const [s1, s2] = r.stations;
  near(s1.Pac, 400e6, 1e-3, 'P_ca de S1'); near(s1.Qac, 50e6, 1e-3, 'Q_ca de S1');
  // V1·(V1 − V2)/R = P1, com P1 = −P_cc de S1:  V1 = (V2 + √(V2² + 4·R·P1))/2
  const P1 = -s1.Pdc, V1 = (640e3 + Math.sqrt(640e3 ** 2 + 4 * 5 * P1)) / 2;
  near(s1.Vdc, V1, 1e-6, 'V_cc de S1'); near(s2.Vdc, 640e3, 0, 'S2 fixa a tensão');
  near(r.dc.branches[0].I, (V1 - 640e3) / 5, 1e-9, 'corrente');
  for (const s of r.stations) checkStation(r, s);
  checkKcl(r, branches);
  near(r.balance.dc, 0, 1e-3, 'o que as estações injetam = perdas no ramo CC');
  assert.ok(s2.Pac < 0 && s2.Pac > -400e6, 'S2 entrega à rede 2 menos que S1 tirou da rede 1');
  near(s1.Pac + s2.Pac, r.balance.stationLoss + r.balance.dcLoss, 1e-2, 'P_ca1 + P_ca2 = perdas das estações + do ramo');
  assert.ok(r.history.at(-1) <= 1e-9 && r.iterations <= 10);
});

test('o mesmo elo no sentido contrário e com S2 em tensão mais baixa', () => {
  const branches = [{id: 'C1', from: 'D1', to: 'D2', R: 5}];
  const r = solveHybridFlow({ac: acOf(2), Sbase, acBases: bases(2), dc: {buses: [{id: 'D1'}, {id: 'D2'}], branches},
    stations: [station('S1', 1, {control: 'p', Pref: -300e6, Qref: -20e6}), station('S2', 2, {control: 'vdc', Vdcref: 500e3, Qref: 30e6})]});
  assert.equal(r.converged, true, r.reason);
  const [s1, s2] = r.stations;
  assert.ok(s1.Pdc > 0 && s2.Pac > 0, 'a potência vai da rede 2 para a rede 1');
  const P1 = -s1.Pdc, V1 = (500e3 + Math.sqrt(500e3 ** 2 + 4 * 5 * P1)) / 2;
  near(s1.Vdc, V1, 1e-6, 'V_cc de S1'); assert.ok(s1.Vdc < 500e3);
  for (const s of r.stations) checkStation(r, s);
  checkKcl(r, branches);
});

test('rede multiterminal em malha: uma estação na tensão CC e duas em potência; Kirchhoff e os balanços refeitos à parte', () => {
  const branches = [{id: 'C12', from: 'D1', to: 'D2', R: 4}, {id: 'C23', from: 'D2', to: 'D3', R: 6}, {id: 'C13', from: 'D1', to: 'D3', R: 8}];
  const r = solveHybridFlow({ac: acOf(3), Sbase, acBases: bases(3), dc: {buses: [{id: 'D1'}, {id: 'D2'}, {id: 'D3'}], branches},
    stations: [station('S1', 1, {control: 'vdc', Vdcref: 640e3}), station('S2', 2, {control: 'p', Pref: 300e6, Qref: 40e6}), station('S3', 3, {control: 'p', Pref: -200e6})]});
  assert.equal(r.converged, true, r.reason);
  for (const s of r.stations) checkStation(r, s);
  checkKcl(r, branches);
  near(r.balance.dc, 0, 1e-3);
  near(r.dc.branches.reduce((s, x) => s + x.loss, 0), r.balance.dcLoss, 1e-6);
  const malha = r.dc.branches.find((x) => x.id === 'C12').I * 4 + r.dc.branches.find((x) => x.id === 'C23').I * 6 - r.dc.branches.find((x) => x.id === 'C13').I * 8;
  near(malha, 0, 1e-6, 'tensões na malha somam zero');
});

test('sem estação na tensão CC: duas em droop repartem o desequilíbrio pela lei P_inj = P_inj0 + k·(Vref − V)', () => {
  const branches = [{id: 'C12', from: 'D1', to: 'D2', R: 4}, {id: 'C23', from: 'D2', to: 'D3', R: 6}];
  const droop = (k) => ({control: 'droop', Pref: 0, Vdcref: 640e3, k});
  const r = solveHybridFlow({ac: acOf(3), Sbase, acBases: bases(3), dc: {buses: [{id: 'D1'}, {id: 'D2'}, {id: 'D3'}], branches},
    stations: [station('S1', 1, droop(2000)), station('S2', 2, {control: 'p', Pref: 250e6}), station('S3', 3, droop(1000))]});
  assert.equal(r.converged, true, r.reason);
  for (const s of r.stations) checkStation(r, s);
  checkKcl(r, branches);
  // com Pref = 0, P_inj0 de cada droop é −P_perdas(0) (a estação em vazio só consome perdas); a injeção é − P_cc
  const s1 = r.stations[0], s3 = r.stations[2], inj0 = -loss.a;
  near(-s1.Pdc, inj0 + 2000 * (640e3 - s1.Vdc), 1, 'droop de S1');
  near(-s3.Pdc, inj0 + 1000 * (640e3 - s3.Vdc), 1, 'droop de S3');
  assert.ok(s1.Vdc > 640e3 && s3.Vdc > 640e3, 'a potência injetada por S2 eleva a tensão e as droop a absorvem');
});

test('a tensão CA da barra entra nas perdas: com uma reatância maior, |V_ca| cai, a corrente sobe e as perdas também', () => {
  const run = (x) => {
    const ac = acOf(2); ac.branches[0].z = {re: 0.001, im: x};
    return solveHybridFlow({ac, Sbase, acBases: bases(2), dc: {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]},
      stations: [station('S1', 1, {control: 'p', Pref: 400e6, Qref: 150e6}), station('S2', 2, {control: 'vdc', Vdcref: 640e3})]});
  };
  const weak = run(0.08), strong = run(0.02);   // 0,15 pu com 4 + j1,5 pu na barra já não tem solução de regime (o fluxo CA não converge)
  assert.equal(weak.converged && strong.converged, true);
  assert.ok(weak.stations[0].Vac < strong.stations[0].Vac, 'barra mais fraca');
  assert.ok(weak.stations[0].Ploss > strong.stations[0].Ploss, 'mais perdas');
  for (const r of [weak, strong]) for (const s of r.stations) checkStation(r, s);
  const none = run(0.15);
  assert.equal(none.converged, false, 'sem solução de regime');
  assert.match(none.reason, /^ac-flow/, 'o motivo diz que foi o fluxo CA');
});

test('referência das ilhas CC: sem referência, com duas na tensão CC, ilha sem estação (desenergizada) e o limite de potência aparente', () => {
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]}, run = (stations, d = dc) => solveHybridFlow({ac: acOf(2), Sbase, acBases: bases(2), dc: d, stations});
  const none = run([station('S1', 1, {control: 'p', Pref: 1e8}), station('S2', 2, {control: 'p', Pref: -1e8})]);
  assert.equal(none.converged, false);
  assert.deepEqual(none.diagnostics.map((d) => d.code), ['dc-island-no-reference']);
  const two = run([station('S1', 1, {control: 'vdc', Vdcref: 640e3}), station('S2', 2, {control: 'vdc', Vdcref: 630e3})]);
  assert.deepEqual(two.diagnostics.map((d) => [d.code, d.stations]), [['dc-island-several-vdc', ['S1', 'S2']]]);
  assert.deepEqual(dcIslands(dc, [station('S1', 1, {control: 'p', Pref: 1}), station('S2', 2, {control: 'droop', Pref: 0, Vdcref: 1, k: 1})]).islands.map((i) => i.reference), ['droop']);
  // D3 sem estação nem ramo: ilha desenergizada, diagnosticada, e o resto resolve
  const extra = run([station('S1', 1, {control: 'p', Pref: 1e8}), station('S2', 2, {control: 'vdc', Vdcref: 640e3})], {buses: [...dc.buses, {id: 'D3'}], branches: dc.branches});
  assert.equal(extra.converged, true, extra.reason);
  assert.deepEqual(extra.diagnostics.map((d) => [d.code, d.buses]), [['dc-island-no-station', ['D3']]]);
  assert.equal(extra.dc.buses.find((b) => b.id === 'D3').V, 0);
  const big = run([station('S1', 1, {control: 'p', Pref: 580e6, Qref: 200e6}), station('S2', 2, {control: 'vdc', Vdcref: 640e3})]);
  assert.equal(big.converged, true);
  assert.deepEqual(big.diagnostics.filter((d) => d.code === 'station-limit').map((d) => d.station), ['S1'], '|S| > Smax é informado, não imposto');
});

test('entradas inválidas são recusadas com o motivo', () => {
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]};
  const ok = [station('S1', 1, {control: 'p', Pref: 1e8}), station('S2', 2, {control: 'vdc', Vdcref: 640e3})];
  const run = (o) => solveHybridFlow({ac: acOf(2), Sbase, acBases: bases(2), dc, stations: ok, ...o});
  assert.throws(() => run({Sbase: 0}), /Sbase/);
  assert.throws(() => run({dc: {...dc, branches: [{id: 'C1', from: 'D1', to: 'D2', R: 0}]}}), /laço/);
  assert.throws(() => run({dc: {...dc, branches: [{id: 'C1', from: 'D1', to: 'D9', R: 5}]}}), /barras inválidas/);
  assert.throws(() => run({stations: [{...ok[0], acBus: 'X'}, ok[1]]}), /barra CA inexistente/);
  assert.throws(() => run({stations: [{...ok[0], control: 'q'}, ok[1]]}), /controle inválido/);
  assert.throws(() => run({stations: [ok[0], {...ok[1], Vdcref: -1}]}), /Vdcref/);
  assert.throws(() => run({stations: [ok[0], {...ok[1], control: 'droop', Pref: 0, k: 0}]}), /droop/);
  assert.throws(() => run({acBases: {B1: Vb}}), /tensão-base/);
  assert.throws(() => run({stations: [{...ok[0], technology: 'lcc'}, ok[1]]}), /station-technology-unsupported/);
});

test('referências CA fora de 1 pu: a partida usa a tensão conhecida da barra, e um balanço que só fecha na tensão real é achado (caso da revisão da #948)', () => {
  // A em 1 pu e B em 1,2 pu, barras slack independentes de 230 kV; A em potência (−100 MW, sem perdas), B na tensão CC com perdas c = 500 Ω
  const ac = {buses: [{id: 'A', type: 'slack', voltage: {re: 1, im: 0}}, {id: 'B', type: 'slack', voltage: {re: 1.2, im: 0}}], branches: []};
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]};
  const r = solveHybridFlow({ac, Sbase: 100e6, acBases: {A: 230e3, B: 230e3}, dc, stations: [
    {id: 'U', acBus: 'A', dcBus: 'D1', control: 'p', Pref: -100e6, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c: 0}},
    {id: 'V', acBus: 'B', dcBus: 'D2', control: 'vdc', Vdcref: 640e3, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c: 500}}]});
  assert.equal(r.converged, true, r.reason);
  const [u, v] = r.stations;
  near(v.Vac, 276e3, 1e-6, 'B na tensão fixa da sua barra');
  // a raiz de alta tensão do ramo: V1·(V1 − V2)/R = P1, com P1 = 100 MW (A retira da rede CC)
  near(u.Vdc, (640e3 + Math.sqrt(640e3 ** 2 - 4 * 5 * 100e6)) / 2, 1e-6, 'V_cc de A');
  near(v.Pdc, -100122369.248, 1e-2, 'P_cc de B');
  near(v.Pac, 148131997.706, 1e-2, 'P_ca de B');
  near(v.Ploss, 48009628.458, 1e-2, 'perdas de B');
  assert.equal(v.limit, false);
});

test('um ponto realmente inviável volta como diagnóstico da estação, sem exceção; dados errados da estação continuam erro de entrada', () => {
  // B em 1 pu com perdas c = 5000 Ω: a 230 kV as perdas mínimas já passam do que a rede CC entrega
  const ac = {buses: [{id: 'A', type: 'slack', voltage: {re: 1, im: 0}}, {id: 'B', type: 'slack', voltage: {re: 1, im: 0}}], branches: []};
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]};
  const st = (c) => [{id: 'U', acBus: 'A', dcBus: 'D1', control: 'p', Pref: -100e6, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c: 0}},
    {id: 'V', acBus: 'B', dcBus: 'D2', control: 'vdc', Vdcref: 640e3, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c}}];
  const r = solveHybridFlow({ac, Sbase: 100e6, acBases: {A: 230e3, B: 230e3}, dc, stations: st(5000)});
  assert.equal(r.converged, false);
  assert.equal(r.reason, 'station-balance');
  const d = r.diagnostics.find((x) => x.code === 'station-balance-unsolvable');
  assert.deepEqual([d.station, Math.round(d.Vac)], ['V', 230000]);
  assert.ok(d.Pdc < 0, 'com a potência CC que a estação teria de entregar');
  assert.throws(() => solveHybridFlow({ac, Sbase: 100e6, acBases: {A: 230e3, B: 230e3}, dc, stations: st(-1)}), /station-loss-invalid/, 'perdas negativas: dado errado');
});

test('duas ilhas CC energizadas com tensões bem diferentes: cada uma com a sua escala e partida; e dcMaxIter conferido na entrada', () => {
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}, {id: 'D3'}, {id: 'D4'}], branches: [{id: 'C12', from: 'D1', to: 'D2', R: 5}, {id: 'C34', from: 'D3', to: 'D4', R: 0.05}]};
  const lowLoss = {a: 1e3, b: 1, c: 1e-3};
  const stations = [station('S1', 1, {control: 'vdc', Vdcref: 640e3}), station('S2', 2, {control: 'p', Pref: 300e6}),
    station('S3', 3, {control: 'vdc', Vdcref: 1.5e3, technology: 'vsc-2l', Smax: 2e6, loss: lowLoss}), station('S4', 4, {control: 'p', Pref: 1e6, technology: 'vsc-2l', Smax: 2e6, loss: lowLoss})];
  const r = solveHybridFlow({ac: acOf(4), Sbase, acBases: bases(4), dc, stations});
  assert.equal(r.converged, true, r.reason);
  checkKcl(r, dc.branches);
  for (const [id, Vref, P] of [['D2', 640e3, -r.stations[1].Pdc], ['D4', 1.5e3, -r.stations[3].Pdc]])
    near(r.dc.buses.find((b) => b.id === id).V, (Vref + Math.sqrt(Vref ** 2 + 4 * (id === 'D2' ? 5 : 0.05) * P)) / 2, 1e-9 * Vref, `raiz do ramo em ${id}`);
  assert.ok(r.dc.islands.every((i) => i.residual <= 1e-9), 'resíduo em pu de cada ilha');
  for (const bad of [0, 1.5, -1]) assert.throws(() => solveHybridFlow({ac: acOf(4), Sbase, acBases: bases(4), dc, stations}, {dcMaxIter: bad}), /Opções/);
});

test('estação numa barra PQ sem initial, atrás de uma fonte de 1,05 pu: a partida vem de um fluxo CA preliminar, e o ponto válido é achado (caso da revisão de cfcaba82)', () => {
  const ac = (initial) => ({buses: [{id: 'A', type: 'slack', voltage: {re: 1, im: 0}}, {id: 'G', type: 'slack', voltage: {re: 1.05, im: 0}}, {id: 'B', type: 'pq', p: 0, q: 0, ...(initial ? {initial} : {})}],
    branches: [{id: 'Z', from: 'G', to: 'B', z: {re: 0.001, im: 0.001}}]});
  const dc = {buses: [{id: 'D1'}, {id: 'D2'}], branches: [{id: 'C1', from: 'D1', to: 'D2', R: 5}]};
  const stations = [{id: 'U', acBus: 'A', dcBus: 'D1', control: 'p', Pref: -100e6, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c: 0}},
    {id: 'V', acBus: 'B', dcBus: 'D2', control: 'vdc', Vdcref: 640e3, technology: 'mmc', Smax: 600e6, loss: {a: 0, b: 0, c: 400}}];
  const run = (initial) => solveHybridFlow({ac: ac(initial), Sbase: 100e6, acBases: {A: 230e3, B: 230e3}, dc, stations});
  const plain = run(null), hinted = run({re: 1.05, im: 0});
  for (const r of [plain, hinted]) {
    assert.equal(r.converged, true, `${r.reason} ${JSON.stringify(r.diagnostics)}`);
    const v = r.stations[1];
    near(v.Vac, 241158.206, 1e-2, 'V_ca de V'); near(v.Pac, 155705297.967, 1e-1, 'P_ca de V'); near(v.Ploss, 55582928.718, 1e-1, 'perdas de V');
    near(v.Pac + v.Pdc, v.Ploss, 1e-3, 'balanço');
  }
});
