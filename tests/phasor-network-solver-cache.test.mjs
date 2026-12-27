// Resolvedor de rede com cache (assets/js/power-systems/phasor-network.js, docs/SEP-RMS-PERFORMANCE.md): igual ao solvePhasorNetwork em todos os caminhos do cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetworkSolver, solvePhasorNetwork} from '../assets/js/power-systems/phasor-network.js';

const z = (re, im) => ({re, im});
const mkNet = () => ({
  buses: ['a', 'b', 'c', 'd', 'e'].map((id) => ({id, shunt: z(0.02, -0.01)})),
  branches: [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e'], ['b', 'd']].map(([from, to], i) => ({id: 'r' + i, from, to, z: z(0.05 + 0.01 * i, 0.2), yShunt: z(0, 0.01)})),
});
const volts = (id = 'a') => new Map([[id, z(1, 0)]]);
const inj = () => new Map([['d', z(-0.3, 0.1)], ['e', z(-0.2, 0.05)]]);
const same = (a, b, tol = 1e-12) => {
  const near = (u, v, w) => assert.ok(Math.abs(u.re - v.re) < tol && Math.abs(u.im - v.im) < tol, `${w}: ${JSON.stringify(u)} contra ${JSON.stringify(v)}`);
  a.buses.forEach((q, i) => { near(q.voltage, b.buses[i].voltage, 'V ' + q.id); near(q.netInjection, b.buses[i].netInjection, 'I ' + q.id); });
  a.branches.forEach((q, i) => { near(q.loss, b.branches[i].loss, 'perda ' + q.id); near(q.fromCurrent, b.branches[i].fromCurrent, 'corrente ' + q.id); });
  assert.ok(Math.abs(a.residual - b.residual) < 1e-9, `resíduo ${a.residual} contra ${b.residual}`);
};
const both = (solver, net, v, extra = null) => {
  const withExtra = extra ? {buses: net.buses.map((b) => (extra.has(b.id) ? {...b, shunt: {re: b.shunt.re + extra.get(b.id).re, im: b.shunt.im + extra.get(b.id).im}} : b)), branches: net.branches} : net;
  same(solver.solve(net, {voltages: v, injections: inj(), ...(extra ? {extra} : {})}), solvePhasorNetwork(withExtra, {voltages: v, injections: inj()}));
};

test('caminho rápido: alternar A→B→A, alterar shunt, tap e estado do ramo no lugar, clear e refatoração por extra dão o mesmo que o solver sem cache, com contadores coerentes', () => {
  const solver = createNetworkSolver(), net = mkNet();
  both(solver, net, volts());                       // falha: monta A
  both(solver, net, volts());                       // acerto pelo caminho rápido
  both(solver, net, volts('e'));                    // outra escolha de barra fixa: falha
  both(solver, net, volts());                       // volta a A: acerto pela chave (não pelo último)
  net.buses[2].shunt = z(0.05, -0.02); both(solver, net, volts());    // shunt alterado no lugar: falha
  net.branches[1].tap = z(1.05, 0); both(solver, net, volts());       // tap alterado no lugar: falha
  net.branches[4].enabled = false; both(solver, net, volts());        // ramo aberto no lugar: falha
  net.branches[4].enabled = true; both(solver, net, volts());         // volta a fechar
  let st = solver.stats();
  assert.equal(st.cacheMisses, 5, JSON.stringify(st));
  assert.equal(st.cacheHits, 3, JSON.stringify(st));
  solver.clear(); assert.equal(solver.stats().topologies, 0);
  both(solver, net, volts()); assert.equal(solver.stats().cacheMisses, 6, 'depois do clear monta de novo');
  // correção diagonal (ZIP): pequena converge pela iteração de corda; grande força a refatoração em torno do valor atual
  const small = new Map([['c', z(0.01, -0.005)]]), big = new Map([['c', z(40, -20)], ['d', z(30, 10)]]);
  both(solver, net, volts(), small);
  both(solver, net, volts(), big);
  assert.ok(solver.stats().refactors >= 1, JSON.stringify(solver.stats()));
  both(solver, net, volts(), big);
  both(solver, net, volts(), small);
});

test('validações: cacheLimit inteiro positivo e `enabled` não booleano é rejeitado também depois de um acerto de cache', () => {
  for (const bad of [0, -1, 1.5, NaN, Infinity, '8']) assert.throws(() => createNetworkSolver({cacheLimit: bad}), RangeError, String(bad));
  const solver = createNetworkSolver(), net = mkNet();
  solver.solve(net, {voltages: volts(), injections: inj()});
  net.branches[0].enabled = 1;   // 1 não é `true`: o solver original rejeita
  assert.throws(() => solvePhasorNetwork(net, {voltages: volts(), injections: inj()}), TypeError);
  assert.throws(() => solver.solve(net, {voltages: volts(), injections: inj()}), TypeError);
  net.branches[0].enabled = true;
  same(solver.solve(net, {voltages: volts(), injections: inj()}), solvePhasorNetwork(net, {voltages: volts(), injections: inj()}));
});
