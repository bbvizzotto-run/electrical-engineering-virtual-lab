import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { createLectureScripts } from '../assets/js/lecture/script-run.js';

const packed = JSON.parse(readFileSync(new URL('../data/lecture-script-engine.json', import.meta.url), 'utf8')).engine;
const plain = value => (value?.re ? { re: [...value.re], im: [...value.im] } : typeof value === 'object' && Symbol.iterator in value ? [...value] : value);

/** A Worker of the package in a context of its own, with what script-run.js uses. A loop without end cannot be stopped here: see the browser check. */
class PackageWorker {
  static texts = new Map();
  constructor(address) { this.text = PackageWorker.texts.get(address); PackageWorker.last = this; }
  terminate() { this.ended = true; }
  async postMessage(message) {
    const scope = { console, performance, URL, TextEncoder, TextDecoder, Blob, setTimeout, clearTimeout,
      fetch: () => 'network', postMessage: data => setTimeout(() => this.ended || this.onmessage({ data: structuredClone(data) })) };
    scope.self = vm.createContext(scope);
    vm.runInContext(await this.text, scope);
    this.scope = scope;
    scope.onmessage({ data: message });
  }
}
async function withWorker(use, Worker = PackageWorker) {
  const before = [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL];
  let count = 0;
  globalThis.Worker = Worker;
  URL.createObjectURL = blob => { PackageWorker.texts.set(`blob:${count += 1}`, blob.text()); return `blob:${count}`; };
  URL.revokeObjectURL = address => PackageWorker.texts.delete(address);
  try { await use(); assert.equal(PackageWorker.texts.size, 0); } finally { [globalThis.Worker, URL.createObjectURL, URL.revokeObjectURL] = before; }
}
const scripts = limits => createLectureScripts(async () => packed, limits);
const fails = (promise, expected) => assert.rejects(promise, error => { for (const [key, value] of Object.entries(expected)) assert.deepEqual(error[key], value, key); return true; });

test('Lecture L11e: o pacote traduz e roda a função do professor', () => withWorker(async () => {
  const { compile, run } = scripts();
  const cutoff = await compile('function fc = resposta(R, C)\n  fc = 1/(2*pi*R*C*1e-9);\nend');
  assert.deepEqual([cutoff.name, cutoff.inputs, cutoff.outputs], ['resposta', 2, 1]);
  const [[first], [second]] = await run(cutoff, [[1000, 100], [100, 10]]);
  assert.ok(Math.abs(first - 1591.5494309189535) < 1e-9 && Math.abs(second - 159154.94309189535) < 1e-7);
  assert.equal(PackageWorker.last.scope.fetch.toString().includes('network'), false);
  assert.throws(() => PackageWorker.last.scope.fetch('x'), /capacidade desativada/);
  // Several outputs, other functions, a matrix and a complex number.
  const several = await compile('function [a, b, c] = resposta(n)\n  a = dobro(n); b = [1 2; 3 4]*n; c = complexsqrt(-n);\nend\nfunction y = dobro(x)\n  y = 2*x;\nend');
  assert.deepEqual((await run(several, [[4]]))[0].map(plain), [8, [4, 12, 8, 16], { re: 0, im: 2 }]);
  assert.deepEqual(await run(cutoff, []), []);
}));

test('Lecture L11e: nada passa de um caso para o outro', () => withWorker(async () => {
  const { compile, run } = scripts();
  const counter = await compile('function y = resposta(x)\n  persistent n\n  if isempty(n)\n    n = 0;\n  end\n  n = n + x;\n  y = n;\nend');
  assert.deepEqual((await run(counter, [[1], [1], [5]])).flat(), [1, 1, 5]);
}));

test('Lecture L11e: cada falha tem o seu tipo, com a linha e o idioma', () => withWorker(async () => {
  const { compile, run } = scripts({ elements: 10 });
  await fails(compile('function y = resposta(R)\n  y = (R +;\nend'), { kind: 'syntax', errors: [{ code: 'unexpectedToken', message: "Esperava uma expressão, mas encontrou ';'.", line: 2 }] });
  await fails(compile('x = 1;', { lang: 'en' }), { kind: 'syntax', errors: [{ code: 'unknownExportFunction', message: "The exported function 'resposta' is not defined in the code.", line: null }] });
  const broken = await compile('function y = resposta(x)\n  v = [1 2];\n  y = v(x);\nend');
  await fails(run(broken, [[1], [5]]), { kind: 'run', code: 'indexOutOfBounds', line: 3, at: 1, message: 'Índice 5 fora dos limites: o arranjo tem 2 elemento(s).' });
  await fails(run(broken, [[5]], { lang: 'es' }), { kind: 'run', line: 3, at: 0, message: 'El índice 5 está fuera de los límites: el arreglo tiene 2 elemento(s).' });
  const large = await compile('function y = resposta(n)\n  y = zeros(n, 1);\nend');
  assert.equal((await run(large, [[10]]))[0][0].length, 10);
  await fails(run(large, [[10], [11]]), { kind: 'run', code: 'output-size', at: 1 });
  // The limit is for all the cases and outputs together, with the imaginary parts. What goes over it is not sent.
  assert.equal((await run(large, [[4], [4], [2]])).length, 3);
  await fails(run(large, [[4], [4], [3], [1]]), { kind: 'run', code: 'output-size', at: 2 });
  const several = await compile('function [a, b] = resposta(n)\n  a = n*ones(1, 3); b = complexsqrt(-a);\nend');
  assert.equal((await run(several, [[1]])).length, 1);
  await fails(run(several, [[1], [1]]), { kind: 'run', code: 'output-size', at: 1 });
  await fails(run(large, Array(1001).fill([0])), { kind: 'run', code: 'cases' });
  const wordy = await compile("function y = resposta(n)\n  error(repmat('x', 1, n));\nend");
  await assert.rejects(run(wordy, [[5000]]), ({ kind, message }) => kind === 'run' && message.length <= 500);
  const signal = AbortSignal.abort();
  await fails(run(large, [[1]], { signal }), { kind: 'stopped' });
}));

test('Lecture L11f: o motor recusa o que não é cálculo, e a mesma entrada dá sempre a mesma saída', () => withWorker(async () => {
  const { compile, run } = scripts();
  const refused = async (line, name, code = 'not-calculation', lang) => {
    await assert.rejects(compile(`function y = resposta(x)\n  y = x;\n  ${line}\nend`, { lang }), ({ kind, errors: [error] }) => {
      assert.deepEqual([kind, error.code, error.line], ['syntax', code, 3], line);
      assert.ok(error.message.includes(`'${name}'`), error.message);
      return true;
    });
  };
  await refused('y = y + rand;', 'rand');
  await refused('y = randi(6);', 'randi', 'not-calculation', 'en');
  await refused("rng('shuffle');", 'rng');
  await refused('y = toc;', 'toc');
  await refused('plot(1:3, 1:3);', 'plot');
  await refused("y = readmatrix('a.csv');", 'readmatrix');
  await refused('f = @rand; y = f(1);', 'rand');
  await refused('y = nada(x);', 'nada', 'undefinedFunction');
  await refused("y = input('x');", 'input', 'undefinedFunction');
  await refused("y = feval('rand', 1);", 'feval', 'undefinedFunction');
  // The search of a minimum draws points, always the same ones.
  const swarm = await compile('function y = resposta(a)\n  x = particleswarm(@(x) (x - a)^2, 1, -10, 10);\n  y = x;\nend');
  const [[first], [second]] = await run(swarm, [[3], [3]]);
  assert.equal(first, second);
  assert.equal((await run(swarm, [[3]]))[0][0], first);
  assert.ok(Math.abs(first - 3) < 1e-2, String(first));
}));

test('Lecture L11e: sem resposta, a execução termina no limite e fecha o Worker', async () => {
  const workers = [];
  /** Answers what the test says, and never more. */
  class Silent {
    constructor() { workers.push(this); }
    terminate() { this.ended = true; }
    postMessage() { for (const data of Silent.answers) queueMicrotask(() => this.onmessage({ data })); }
  }
  const compiled = { code: '', name: 'resposta', inputs: 1, outputs: 1 };
  const { compile, run } = scripts({ start: 20, compile: 20, case: 20, total: 60 });
  await withWorker(async () => {
    Silent.answers = [];
    await fails(compile(''), { kind: 'unavailable' });
    Silent.answers = [{ ready: true }];
    await fails(compile(''), { kind: 'time', at: null });
    await fails(run(compiled, [[1], [2]]), { kind: 'time', at: 0 });
    Silent.answers = [{ ready: true }, { values: [1] }];
    await fails(run(compiled, [[1], [2]]), { kind: 'time', at: 1 });
    const stop = new AbortController();
    const running = run(compiled, [[1], [2]], { signal: stop.signal });
    setTimeout(() => stop.abort(), 5);
    await fails(running, { kind: 'stopped' });
  }, Silent);
  assert.equal(workers.length, 5);
  assert.ok(workers.every(({ ended }) => ended));
  await withWorker(() => fails(compile(''), { kind: 'unavailable' }), class { constructor() { throw new Error('CSP'); } });
  await withWorker(() => fails(createLectureScripts(async () => 'AAAA').compile(''), { kind: 'unavailable' }));
});

test('Lecture L11e: o limite de tempo e o cancelamento valem também para o carregamento do motor', () => withWorker(async () => {
  const source = 'function y = resposta(x)\n  y = x;\nend';
  // An engine that never arrives.
  let loads = 0;
  const { compile } = createLectureScripts(() => { loads += 1; return new Promise(() => {}); }, { load: 40 });
  const stop = new AbortController();
  const waiting = compile(source, { signal: stop.signal });
  stop.abort();
  await fails(waiting, { kind: 'stopped' });
  // A load that no one waits for is not kept. One serves all who wait, until its limit, and then the next one asks again.
  await Promise.all([fails(compile(source), { kind: 'unavailable' }), fails(compile(source), { kind: 'unavailable' })]);
  assert.equal(loads, 2);
  await fails(compile(source), { kind: 'unavailable' });
  assert.equal(loads, 3);
  // One that fails is not kept, and one that arrives is. With the usual limits: a busy computer takes its time to unpack it.
  const answers = [async () => { throw new Error('rede'); }, async () => packed];
  const later = createLectureScripts(() => answers.shift()());
  await fails(later.compile(source), { kind: 'unavailable' });
  assert.equal((await later.compile(source)).inputs, 1);
  assert.equal((await later.compile(source)).inputs, 1);
  assert.deepEqual(answers, []);
}));

test('Lecture L11e: uma mensagem que não pode ser lida termina a execução', async () => {
  class Broken { terminate() { this.ended = true; Broken.last = this; } postMessage() { queueMicrotask(() => { this.onmessage({ data: { ready: true } }); this.onmessageerror(); }); } }
  await withWorker(() => fails(scripts().compile(''), { kind: 'run' }), Broken);
  assert.ok(Broken.last.ended);
});

test('Lecture L11e: só a aula com script leva o motor e aceita um Worker', () => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  const [without, with_] = [buildLecturePage(data), buildLecturePage(data, { engine: packed })];
  assert.doesNotMatch(without, /worker-src|data-eevl-lecture-engine/);
  const policy = html => /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.equal(policy(with_).replace('worker-src blob:; ', ''), policy(without));
  assert.equal(with_.replace('worker-src blob:; ', '').replace(`<template data-eevl-lecture-engine>${packed}</template>\n`, ''), without);
  assert.throws(() => buildLecturePage(data, { engine: '</template><script>' }), /Base64/);
});
