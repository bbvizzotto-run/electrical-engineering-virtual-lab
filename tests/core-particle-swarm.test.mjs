import test from 'node:test';
import assert from 'node:assert/strict';
import { particleSwarm, particleSwarmSteps } from '../assets/js/core/particle-swarm.js';
import { createRandom } from '../assets/js/core/random.js';

// particle-swarm.js: PSO com limites (busca estocástica). As taxas de acerto usam sementes fixas, portanto são determinísticas.
const box = (n, l) => [new Array(n).fill(-l), new Array(n).fill(l)];
const run = (f, n, l, seed, opts) => particleSwarm(f, ...box(n, l), opts, createRandom(seed).uniform);
const sphere = (x) => x.reduce((s, v) => s + (v - 1) ** 2, 0);
const rosenbrock = (x) => 100 * (x[1] - x[0] ** 2) ** 2 + (1 - x[0]) ** 2;
const rastrigin = (x) => x.reduce((s, v) => s + v * v - 10 * Math.cos(2 * Math.PI * v) + 10, 0);
const hits = (f, n, l, tol) => Array.from({ length: 50 }, (_, s) => run(f, n, l, s).fval < tol).filter(Boolean).length;

test('mínimos conhecidos: esfera em todas as sementes, Rosenbrock e Rastrigin (multimodal) na maioria', () => {
  assert.equal(hits(sphere, 3, 10, 1e-3), 50);
  assert.ok(hits(rosenbrock, 2, 5, 1e-2) >= 45);
  assert.ok(hits(rastrigin, 2, 5.12, 1e-2) >= 38);
});

test('a mesma semente repete a busca; o resultado é o melhor ponto avaliado e nenhum sai dos limites', () => {
  const seen = [];
  const f = (x) => { seen.push(x.slice()); return rastrigin(x); };
  const a = run(f, 2, 3, 7), b = run(rastrigin, 2, 3, 7);
  assert.deepEqual(a, b);
  assert.equal(a.funccount, seen.length);
  assert.equal(a.funccount, 20 * (a.iterations + 1));
  assert.equal(a.fval, Math.min(...seen.map(rastrigin)));
  assert.equal(rastrigin(a.x), a.fval);
  assert.ok(seen.flat().every((v) => v >= -3 && v <= 3));
});

test('mínimo na fronteira é alcançado exatamente; lb = ub fixa a variável', () => {
  const r = particleSwarm((x) => x[0] + (x[1] - 2) ** 2, [-1, 2], [4, 2], {}, createRandom(1).uniform);
  assert.deepEqual(r.x, [-1, 2]);
  assert.equal(r.fval, -1);
});

test('NaN é inviável: a busca segue nos demais pontos; sem nenhum viável, exitflag -2', () => {
  const r = run((x) => (x[0] < 0 ? NaN : (x[0] - 2) ** 2), 1, 5, 3);
  assert.ok(Math.abs(r.x[0] - 2) < 1e-2, `${r.x}`);
  assert.equal(r.exitflag, 1);
  const none = run(() => NaN, 1, 5, 3);
  assert.equal(none.exitflag, -2);
  assert.equal(none.fval, Infinity);
});

test('critérios de parada: iterações, ObjectiveLimit, tempo e InitialSwarmMatrix', () => {
  assert.deepEqual([run(sphere, 2, 5, 1, { MaxIterations: 3 })].map((r) => [r.exitflag, r.iterations]), [[0, 3]]);
  const r = run(sphere, 2, 5, 1, { ObjectiveLimit: 0.1 });
  assert.equal(r.exitflag, -3);
  assert.ok(r.fval <= 0.1);
  let clock = 0;
  const t = particleSwarm(sphere, [-5], [5], { MaxTime: 2 }, createRandom(1).uniform, () => (clock += 1000));
  assert.equal(t.exitflag, -5);
  const s = run(sphere, 2, 5, 1, { InitialSwarmMatrix: [[1, 1]], MaxIterations: 0 });
  assert.deepEqual([s.x, s.fval], [[1, 1], 0]);
});

test('rende o enxame inteiro e a cópia entregue pode ser alterada sem mudar a busca', () => {
  const drive = (spoil) => {
    const it = particleSwarmSteps([-5, -5], [5, 5], { SwarmSize: 6, MaxIterations: 10 }, createRandom(2).uniform);
    let r = it.next();
    while (!r.done) {
      assert.equal(r.value.length, 6);
      const f = r.value.map(rastrigin);
      if (spoil) for (const x of r.value) x.fill(99);
      r = it.next(f);
    }
    return r.value;
  };
  assert.deepEqual(drive(true), drive(false));
});

test('entradas inválidas', () => {
  const bad = (lb, ub, o) => assert.throws(() => particleSwarm(sphere, lb, ub, o), RangeError);
  bad([0], [-1]); bad([0], [Infinity]); bad([NaN], [1]); bad([], []); bad([0, 0], [1]);
  bad([0], [1], { SwarmSize: 1 }); bad([0], [1], { SwarmSize: 2.5 }); bad([0], [1], { InertiaRange: [1, 0.1] });
  bad([0], [1], { MinNeighborsFraction: 2 }); bad([0], [1], { MaxTime: 0 }); bad([0], [1], { InitialSwarmMatrix: [[1, 2]] });
  bad([0], [1], { FunctionTolerance: NaN }); bad([0], [1], { MaxStallIterations: 0 });
});

test('recuperação tardia: região viável que só aparece depois de várias iterações inviáveis', () => {
  // viável só a partir da 16ª avaliação do enxame (iteração 15), antes de MaxStallIterations = 20
  let calls = 0;
  const S = 10, r = run((x) => (calls++ < 15 * S ? NaN : (x[0] - 2) ** 2), 1, 5, 3);
  assert.equal(r.exitflag, 1);
  assert.ok(Math.abs(r.x[0] - 2) < 1e-2, `${r.x}`);
  assert.ok(r.iterations > 15 + 20, `o primeiro ponto viável reinicia a estagnação: ${r.iterations}`);
});

test('sem nenhum ponto viável, para depois de MaxStallIterations com -2', () => {
  const r = run(() => Infinity, 2, 5, 3, { MaxStallIterations: 7 });
  assert.deepEqual([r.exitflag, r.iterations, r.fval], [-2, 7, Infinity]);
});

test('custo -Inf encerra com -3; enxame grande demais é recusado antes de alocar', () => {
  const r = run((x) => (x[0] > 0 ? -Infinity : 1), 1, 5, 3);
  assert.deepEqual([r.exitflag, r.fval], [-3, -Infinity]);
  assert.throws(() => run(sphere, 2, 5, 1, { SwarmSize: 1e9 }), RangeError);
});
