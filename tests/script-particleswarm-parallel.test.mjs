// particleswarm com 'UseParallel' (translate/parallel-objective.js): o enxame é avaliado como uma região do parfor, com blocos que passam
// por structuredClone e terminam em ordem inversa (helpers/parfor-host.mjs). Referência: a avaliação em série, bit a bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { makeParforHost } from './helpers/parfor-host.mjs';
import { translate } from '../assets/js/script/translate/translate.js';
import { localizeWarning } from '../assets/js/script/messages/index.js';

const host = makeParforHost();
test.after(() => host.dispose());
const RC = `evlm 1
model rc
  parameters
    R = param(500, unit='ohm', min=1)
    C = param(1e-6, unit='F', min=1e-9)
  end
  netlist
    G = ground(p=gnd)
    V1 = vdc(p=a, n=gnd, V=10)
    R1 = resistor(p=a, n=vo, R=R)
    C1 = capacitor(p=vo, n=gnd, C=C)
    VM = voltmeter(p=vo, n=gnd, v=vm)
  end
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
const files = { files: { 'rc.evlm': RC }, folder: 'proj' };
const run = (src, mode, extra = {}) => runScript(src, { mode, files, evlm: host.evlm, parfor: host.parfor, ...extra });
const serial = (src) => src.replace(/, 'UseParallel', true(, 'Workers', \d+)?/g, '');

/** Em paralelo, nos dois modos, igual à série; devolve o texto do console e quantas regiões rodaram. */
async function same(src, names) {
  const ref = await run(serial(src), 'debug');
  assert.equal(ref.error, null, ref.error?.message);
  const texts = [], counts = [];
  for (const mode of ['debug', 'fast']) {
    const before = host.requests.length;
    const r = await run(src, mode);
    assert.equal(r.error, null, `${mode}: ${r.error?.message}`);
    for (const n of names) assert.deepEqual(r.env[n], ref.env[n], `${mode}: ${n}`);
    texts.push(r.text); counts.push(host.requests.length - before);
  }
  assert.equal(counts[0], counts[1]);
  return { ref, text: texts[0], regions: counts[0] };
}
const OPT = "'MaxIterations', 12, 'UseParallel', true";

test('função local, anônima com capturas e variável: igual à série, com 1, 2 e 4 Workers', async () => {
  for (const w of [1, 2, 4]) {
    const r = await same(`rng(4); [x, J, flag, out] = particleswarm(@custo, 2, -5, 5, ${OPT}, 'Workers', ${w});\nn = out.funccount; z = rand;
a = [1 2]; b = 3; f = @(p) sum((p - a).^2) + b;\n[y, K] = particleswarm(f, 2, -5, 5, ${OPT});
v = particleswarm(@(q) (q - b)^2, 1, 0, 9, ${OPT});
function J = custo(x)\n  J = 0;\n  for k = 1:2\n    J = J + quad1(x(k), k);\n  end\nend\nfunction y = quad1(v, k)\n  if v > k, y = 2*(v - k)^2; else, y = (v - k)^2; end\nend`, ['x', 'J', 'flag', 'n', 'z', 'y', 'K', 'v']);
    assert.equal(r.regions, 39);   // 13 avaliações do enxame em cada uma das três buscas
    assert.doesNotMatch(r.text, /série/);
    assert.ok(host.requests.some((q) => q.workers === w));
  }
});

test('função recebida como parâmetro e chamada dentro de uma função do usuário', async () => {
  const r = await same(`alvo = 2; [x, J] = busca(@(p) (p - alvo)^2);\nfunction [x, J] = busca(g)\n  [x, J] = particleswarm(g, 1, -5, 5, ${OPT});\nend`, ['x', 'J']);
  assert.equal(r.regions, 13);
});

const FIT = "\nfunction J = custo(p)\n  r = simulate('rc.evlm', 'R', p(1), 'C', p(2)*1e-6);\n  J = (r.signals.VM(end) - 6)^2 + (r.signals.VM(6) - 4)^2;\nend";
test('simulate na função objetivo: igual à série', async () => {
  const r = await same(`rng(1); [x, J] = particleswarm(@custo, 2, [100 0.1], [5000 5], 'SwarmSize', 8, 'MaxIterations', 5, 'UseParallel', true);${FIT}`, ['x', 'J']);
  assert.equal(r.regions, 6);
});

test('simulação que falha em algumas partículas: mesma busca, mesma contagem, sem sair do paralelo', async () => {
  const r = await same(`rng(2); [x, J, flag, out] = particleswarm(@custo, 2, [-3000 0.1], [5000 5], 'SwarmSize', 8, 'MaxIterations', 5, 'UseParallel', true);\nn = out.failedcount;${FIT}`, ['x', 'J', 'flag', 'n']);
  assert.ok(r.ref.env.n > 0);
  assert.equal(r.regions, 6);
  assert.match(r.text, /simulações falharam.*Primeira falha: O modelo 'rc.evlm'/);
  assert.match(r.ref.text, /Primeira falha: O modelo 'rc.evlm'/);
  assert.doesNotMatch(r.text, /série/);
});

test('todo o enxame inicial falha: o erro real do modelo, na linha da chamada', async () => {
  for (const mode of ['debug', 'fast']) {
    const r = await run(`x = particleswarm(@custo, 2, [-9 1], [-5 2], 'UseParallel', true);${FIT}`, mode);
    assert.equal(r.error?.code, 'evlmInvalid', mode);
    assert.equal(r.error.line, 3);
  }
});

test('função que não pode ir aos Workers: em série, com um aviso só e o mesmo resultado', async () => {
  const cases = [
    [`x = particleswarm(@f, 1, -1, 1, ${OPT});\nfunction J = f(x)\n  J = x^2;\n  disp('oi');\nend`, /linha 4/],                    // console
    [`x = particleswarm(@(x) x^2 + 0*rand, 1, -1, 1, ${OPT});`, /linha 1/],                                                        // aleatória
    [`c.a = 2; x = particleswarm(@(x) (x - c.a)^2, 1, -5, 5, ${OPT});`, /em série/],                                                 // estrutura capturada: só na execução
    [`g = @(x) x^2; x = particleswarm(@(x) g(x), 1, -5, 5, ${OPT});`, /em série/],                                                   // função capturada
  ];
  for (const [src, re] of cases) {
    const r = await same(src, ['x']);
    assert.match(r.text, re, src);
    assert.equal(r.text.match(/avaliadas em série/g).length, 1, src);
  }
});

test('erro da função em paralelo aparece como em série: mesmo código e mesma linha', async () => {
  const src = `x = particleswarm(@f, 1, 0, 1, ${OPT});\nfunction J = f(x)\n  v = [1 2];\n  J = v(2 + 3);\nend`;
  const ref = await run(serial(src), 'debug');
  for (const mode of ['debug', 'fast']) {
    const r = await run(src, mode);
    assert.deepEqual([r.error?.code, r.error?.line], [ref.error.code, ref.error.line], mode);
  }
});

test('sem executor de parfor, roda em série com aviso; sem UseParallel o código gerado não muda', async () => {
  const src = `x = particleswarm(@(x) x^2, 1, -1, 1, ${OPT});`;
  const a = await run(src, 'fast', { parfor: undefined }), b = await run(serial(src), 'fast');
  assert.deepEqual(a.env.x, b.env.x);
  assert.match(a.text, /em série/);
  assert.doesNotMatch(translate(serial(src), { mode: 'fast' }).code, /withParallel|await/);
  assert.equal((await run("x = particleswarm(@(x) x^2, 1, 0, 1, 'Workers', 0);", 'fast')).error?.code, 'badArgument');
  for (const bad of ['1e20', '2.5']) assert.equal((await run(`x = particleswarm(@(x) x^2, 1, 0, 1, 'Workers', ${bad});`, 'fast')).error?.code, 'badArgument', bad);
  assert.equal((await run(`x = particleswarm(@(x) x^2, 1, 0, 1, 'UseParallel', true, 'Workers', 1e20);`, 'fast')).error?.code, 'badArgument');
  assert.match(localizeWarning('EEVL:particleswarm:serial', { line: 4 }, 'x', 'en'), /in parallel \(line 4\); the particles/);
  assert.match(localizeWarning('EEVL:particleswarm:serial', { detail: 'z' }, 'x', 'es'), /en paralelo: z; las/);
});

test('UseParallel vindo de uma variável: em série, com aviso que diz o que fazer', async () => {
  const src = "op = 'UseParallel'; rng(1); x = particleswarm(@(x) x^2, 1, -1, 1, 'MaxIterations', 3, op, true);";
  const ref = await run(src.replace(', op, true', ''), 'fast');
  for (const mode of ['debug', 'fast']) {
    const r = await run(src, mode);
    assert.equal(r.error, null);
    assert.deepEqual(r.env.x, ref.env.x);
    assert.equal(r.text.match(/escreva a opção 'UseParallel' como texto/g)?.length, 1, mode);
  }
  assert.match(localizeWarning('EEVL:particleswarm:serial', { option: true }, 'x', 'en'), /as text in the call/);
});

test('falha do Worker de depuração libera os Workers de cálculo, ociosos ou no meio de um lote; a sessão continua', async () => {
  const { createSession } = await import('../assets/js/script/exec/host.js');
  const until = async (cond) => { for (let k = 0; k < 400 && !cond(); k++) await new Promise((r) => setTimeout(r, 1)); assert.ok(cond()); };
  const text = JSON.stringify({ index: 'i', body: 'f(i)=0; e(i)=0;', inputs: [], outputs: ['f', 'e'], slices: ['scalar', 'scalar'], tolerant: true, line: 1, bodyLine: 1 });
  for (const failure of ['onerror', 'onmessageerror']) for (const active of [false, true]) {
    const label = `${failure}, lote ${active ? 'ativo' : 'concluído'}`, all = [], got = [];
    class FakeWorker {
      constructor() { this.sent = []; this.terminated = false; this.listeners = []; all.push(this); }
      postMessage(m) { this.sent.push(m); }
      terminate() { this.terminated = true; }
      addEventListener(type, f) { this.listeners.push([type, f]); }
      removeEventListener(type, f) { this.listeners = this.listeners.filter(([t, g]) => t !== type || g !== f); }
      say(data) { this.onmessage?.({ data }); for (const [t, f] of [...this.listeners]) if (t === 'message') f({ data }); }
    }
    const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m.type), createWorker: () => new FakeWorker() }), main = all[0];
    main.say({ type: 'ready' }); s.run('x = 1');
    const region = { type: 'parfor', id: 1, text, bounds: [1, 1, 2], inputs: [], workers: 1, widths: [1, 1], lang: 'en' };
    main.say(region);
    await until(() => all.length === 2 && all[1].sent.length === 1);
    const child = all[1];
    if (!active) {
      child.say({ type: 'parfor-task-result', id: child.sent[0].id, values: new Float64Array(4) });
      await until(() => main.sent.some((m) => m.type === 'parfor-result'));
      assert.equal(child.terminated, false, `${label}: guardado para a próxima iteração do enxame`);
    }
    main[failure]({ message: 'boom', type: 'error' });
    assert.deepEqual(got, ['error', 'done'], label); assert.equal(s.isRunning(), false, label);
    assert.equal(child.terminated, true, label);
    // o Worker que falhou foi encerrado, e nada que ele ou o lote ainda mandem chega à página
    const sent = main.sent.length;
    main.say({ type: 'out', text: 'tarde' }); main.say({ type: 'done' });
    if (active) child.say({ type: 'parfor-task-result', id: child.sent[0].id, values: new Float64Array(4) });
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(main.terminated, true, label); assert.equal(main.sent.length, sent, label); assert.deepEqual(got, ['error', 'done'], label);
    // a próxima execução usa Workers novos, também para o cálculo
    assert.equal(all.length, 2, `${label}: nada é recriado antes de um pedido`);
    assert.equal(s.run('x = 2'), true); assert.equal(all.length, 3);
    all[2].say({ type: 'ready' }); assert.deepEqual(all[2].sent.map((m) => m.type), ['restore', 'run']);
    all[2].say({ ...region, id: 2 });
    await until(() => all.length === 4 && all[3].sent.length === 1);
    s.dispose(); assert.ok(all.every((w) => w.terminated), label);
  }
});
