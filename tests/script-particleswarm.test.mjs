// particleswarm no EEVL Scripts (runtime/fn-handles.js, core/particle-swarm.js): interface, opções, os dois modos e a função objetivo
// que simula um .evlm, inclusive quando a simulação de uma partícula falha. O pedido de simulação é atendido como a página o atende.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { makeParforHost } from './helpers/parfor-host.mjs';
import { localizeError, localizeWarning } from '../assets/js/script/messages/index.js';

const host = makeParforHost();
test.after(() => host.dispose());
const MODEL = (min) => `evlm 1
model rc
  parameters
    R = param(500, unit='ohm', min=${min})
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=1e-6)
    VM = voltmeter(p=vo, n=gnd, v=vm)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
// dy/dt = a·y: com a grande a resposta diverge até estourar o double
const UNSTABLE = `evlm 1
model instavel
  parameters
    a = param(1)
  end
  netlist
    G1 = gain(u=y, y=d, K=a)
    I1 = integrator(u=d, y=y, ki=1, x0=1)
    P = probe(u=y, name='y')
  end
  simulation = transient(tStop=1, dt=1e-3)
end
`;
const files = { files: { 'rc.evlm': MODEL(1), 'instavel.evlm': UNSTABLE }, folder: 'proj' };
const run = (src, mode, extra = {}) => runScript(src, { mode, files, evlm: host.evlm, ...extra });
const nums = (v) => (typeof v === 'number' ? [v] : Array.from(v.re));

async function both(src, names, extra) {
  const d = await run(src, 'debug', extra), f = await run(src, 'fast', extra);
  assert.equal(d.error, null, d.error?.message);
  assert.equal(f.error, null, f.error?.message);
  for (const n of names) assert.deepEqual(f.env[n], d.env[n], n);
  assert.equal(f.text, d.text);
  return d;
}

test('x em linha, custo, exitflag e output, iguais no Run e no Fast Run; rng repete a busca', async () => {
  const r = await both('rng(3); [x, J, flag, out] = particleswarm(@(x) (x(1)-1)^2 + (x(2)+2)^2, 2, -5, [5 5]);\nrng(3); y = particleswarm(@custo, 2, [-5 -5], [5 5]);\nn = out.iterations; m = out.message;\nz = size(x);\nfunction J = custo(x)\n  J = (x(1)-1)^2 + (x(2)+2)^2;\nend', ['x', 'J', 'flag', 'y', 'n', 'm']);
  assert.deepEqual(nums(r.env.z), [1, 2]);
  assert.ok(Math.abs(nums(r.env.x)[0] - 1) < 1e-2 && Math.abs(nums(r.env.x)[1] + 2) < 1e-2);
  assert.equal(r.env.flag, 1);
  assert.deepEqual(r.env.y, r.env.x);
  assert.match(r.env.m, /FunctionTolerance/);
});

test('uma variável: f recebe um escalar; capturas e função recebida como parâmetro', async () => {
  const r = await both('alvo = 3; f = @(x) (x - alvo)^2;\nx = busca(f);\nfunction x = busca(g)\n  x = particleswarm(g, 1, 0, 10);\nend', ['x']);
  assert.ok(Math.abs(r.env.x - 3) < 1e-2);
});

test('opções sem diferenciar maiúsculas e InitialSwarmMatrix; UseParallel sem executor avalia em série, com aviso', async () => {
  const r = await both("[x, J, flag, out] = particleswarm(@(x) sum(x.^2), 2, -5, 5, 'swarmsize', 6, 'MaxIterations', 0, 'InitialSwarmMatrix', [4 4; 0 0]);\nn = out.funccount;\ny = particleswarm(@(x) x^2, 1, -1, 1, 'UseParallel', true, 'MaxIterations', 2);", ['x', 'J', 'flag', 'n', 'y']);
  assert.deepEqual([nums(r.env.x), r.env.J, r.env.flag, r.env.n], [[0, 0], 0, 0, 6]);
  assert.match(r.text, /em série/);
});

const FIT = "\nfunction J = custo(R)\n  r = simulate('rc.evlm', 'R', R);\n  J = (r.signals.VM(end) - 6.3212)^2;\nend";
test('a função objetivo simula o .evlm, nos dois modos', async () => {
  const r = await both("rng(1); [R, J] = particleswarm(@custo, 1, 200, 5000, 'MaxIterations', 25);" + FIT, ['R', 'J']);
  assert.ok(Math.abs(r.env.R - 1000) < 5, `${r.env.R}`);
});

test('simulação que falha: custo infinito, a busca continua e avisa quantas falharam', async () => {
  // R < 1 viola min=1 do modelo: evlmInvalid naquela partícula
  const r = await both("rng(1); [R, J, flag, out] = particleswarm(@custo, 1, -2000, 3000, 'MaxIterations', 25);\nn = out.failedcount;" + FIT, ['R', 'J', 'flag', 'n']);
  assert.ok(Math.abs(r.env.R - 1000) < 20, `${r.env.R}`);
  assert.ok(r.env.n > 0);
  assert.match(r.text, new RegExp(`${r.env.n} de \\d+ simulações falharam.*Primeira falha: O modelo .rc.evlm.`));
});

test('se todo o enxame inicial falha, ou o erro é do script, o erro aparece com a linha', async () => {
  for (const mode of ['debug', 'fast']) {
    const all = await run('R = particleswarm(@custo, 1, -20, -10);' + FIT, mode);
    assert.equal(all.error?.code, 'evlmInvalid');
    assert.equal(all.error.line, 3);
    const typo = await run('x = particleswarm(@f, 1, 0, 1);\nfunction J = f(x)\n  v = [1 2];\n  J = v(5);\nend', mode);
    assert.equal(typo.error?.line, 4);
    const missing = await run("x = particleswarm(@f, 1, 0, 1);\nfunction J = f(x)\n  r = simulate('nada.evlm', 'R', x);\n  J = r.t(end);\nend", mode);
    assert.equal(missing.error?.code, 'fileNotFound');
  }
});

test('planta que diverge: o ponto fica inviável e a busca acha a região estável', async () => {
  const r = await both("rng(2); [a, J] = particleswarm(@custo, 1, -5000, 5000, 'MaxIterations', 40);\nfunction J = custo(a)\n  r = simulate('instavel.evlm', 'a', a);\n  J = sum(r.signals.y.^2);\nend", ['a', 'J']);
  assert.ok(r.env.a < 0, `${r.env.a}`);
  assert.ok(Number.isFinite(r.env.J));
});

test('erros de argumentos e opções, traduzidos', async () => {
  const cases = ['particleswarm(3, 1, 0, 1)', 'particleswarm(@(x) x, 0, 0, 1)', 'particleswarm(@(x) x, 2, [0 0 0], 1)', 'particleswarm(@(x) x, 1, 0, Inf)',
    'particleswarm(@(x) x, 1, 1, 0)', "particleswarm(@(x) x, 1, 0, 1, 'SwarmSize', 1)", "particleswarm(@(x) x, 1, 0, 1, 'SwarmSize', 1e9)", 'particleswarm(@(x) x, 1e8, 0, 1)', "particleswarm(@(x) x, 1, 0, 1, 'Nada', 1)",
    "particleswarm(@(x) x, 1, 0, 1, 'InertiaRange', [2 1])", "particleswarm(@(x) x, 1, 0, 1, 'InitialSwarmMatrix', [1 2])",
    "particleswarm(@(x) x, 1, 0, 1, 'MaxTime', 0)", "particleswarm(@(x) x, 1, 0, 1, 'MaxIterations', -1)", "particleswarm(@(x) x, 1, 0, 1, 'MaxStallIterations', 0)",
    "particleswarm(@(x) x, 1, 0, 1, 'FunctionTolerance', -1)", "particleswarm(@(x) x, 1, 0, 1, 'MinNeighborsFraction', 2)"];
  for (const c of cases) {
    const texts = [];
    for (const lang of ['pt-BR', 'en', 'es']) {
      const r = await run(`x = ${c};`, 'debug', { lang });
      assert.equal(r.error?.code, 'badArgument', c);
      texts.push(r.error.message);
    }
    assert.notEqual(texts[1], texts[0], c);
    assert.doesNotMatch(texts[1], /deve|devem/, c);
    assert.notEqual(texts[2], texts[0], c);
  }
  assert.match(localizeWarning('EEVL:particleswarm:infeasible', { failed: 2, total: 9 }, 'x', 'en'), /2 of 9/);
  assert.match(localizeError('asyncInSyncCall', {}, 'en'), /particleswarm/);
});

test('custo que não é um escalar real para o script com erro; NaN e lógico são aceitos', async () => {
  for (const mode of ['debug', 'fast']) {
    for (const f of ['[x x]', '[]', 'x + 2i', "'ab'"]) {
      const r = await run(`x = particleswarm(@(x) ${f}, 1, -1, 1);`, mode);
      assert.ok(r.error, `${mode}: ${f}`);
    }
    const r = await run("rng(1); [x, J] = particleswarm(@f, 1, -1, 1);\n[y, K] = particleswarm(@(x) x > 0, 1, -1, 1);\nfunction J = f(x)\n  J = x^2;\n  if x < 0, J = NaN; end\nend", mode);
    assert.equal(r.error, null, r.error?.message);
    assert.ok(r.env.x >= 0 && r.env.J < 1e-3 && r.env.K === 0);
  }
});
