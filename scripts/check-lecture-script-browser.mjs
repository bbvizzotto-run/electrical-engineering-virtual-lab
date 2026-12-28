// The scripts of a lesson in the saved file, opened from the computer and in a frame without origin: same results as in EEVL Scripts, a loop
// that never ends, and no network. The editor opens that file again without the engine.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import { createLectureAlgorithm } from '../assets/js/lecture/question-algorithm.js';
import { createLectureAnswers } from '../assets/js/lecture/question-answers.js';
import { createLectureScripts } from '../assets/js/lecture/script-run.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-script-'));
const { engine } = JSON.parse(await readFile(new URL('data/lecture-script-engine.json', repository), 'utf8'));
const lesson = blankLecture('pt-BR', 'Aula com script', 'Início');

/** What teachers write: formulas, vectors, control, signals and numerical methods. */
const FUNCTIONS = [
  ['function fc = resposta(R, C)\n  fc = 1/(2*pi*R*C*1e-9);\nend', [[1000, 100], [100, 10]]],
  ['function [m, f] = resposta(R, X)\n  z = R + 1i*X;\n  m = abs(z);\n  f = angle(z)*180/pi;\nend', [[3, 4], [1, -1]]],
  ['function [x, y] = resposta(a, b)\n  x = [a 1; 1 b]\\[1; 2];\n  y = sum(x.^2);\nend', [[3, 4], [10, 0.5]]],
  ['function [mp, polos] = resposta(wn, zeta)\n  G = tf(wn^2, [1 2*zeta*wn wn^2]);\n  y = step(G, linspace(0, 10/wn, 200));\n  mp = max(y);\n  polos = pole(G);\nend', [[10, 0.5], [2, 0.2]]],
  ['function y = resposta(n, k)\n  x = cos(2*pi*k*(0:n-1)/n);\n  y = fft(x);\nend', [[16, 3], [64, 5]]],
  ['function v = resposta(R, C)\n  tau = R*C;\n  [~, x] = ode45(@(t, x) (1 - x)/tau, [0 5*tau], 0);\n  v = x(end);\nend', [[1, 1], [2, 0.1]]],
  ['function raiz = resposta(a, n)\n  raiz = a;\n  for k = 1:n\n    raiz = (raiz + a/raiz)/2;\n  end\nend', [[2, 6], [9, 20]]],
];
/** The same functions with the modules of the site, in the same browser: the last digit of a cosine can change from one to another. */
const reference = async functions => {
  const { bindFunction, compileScript, createScriptContext, loadModule } = await import('/assets/js/script/exec/function-module.js');
  const plain = PLAIN, values = [];
  for (const [source, cases] of functions) {
    const { code, functionArity } = compileScript(source, { exportFunctions: ['resposta'] });
    const module = await loadModule(code);
    values.push(cases.map(inputs => bindFunction(module, createScriptContext(), 'resposta', { nargout: functionArity.resposta.nout })(inputs).map(plain)));
  }
  return values;
};
/** Lists that can leave the page. */
const list = value => (value.length === undefined ? [value] : [...value]);
const plain = value => (value.re === undefined ? list(value) : { re: list(value.re), im: list(value.im) });
const PLAIN = `(() => { const list = ${list}; return ${plain}; })()`;

/** Runs in the lesson. */
const probe = async (create, functions, address) => {
  const scripts = create(async () => document.querySelector('template[data-eevl-lecture-engine]').content.textContent, { case: 1000 });
  const failed = promise => promise.then(() => 'sem erro', ({ kind, at, line, message }) => ({ kind, at, line, message }));
  const plain = PLAIN;
  const values = [];
  for (const [source, cases] of functions) values.push((await scripts.run(await scripts.compile(source), cases)).map(outputs => outputs.map(plain)));
  const loop = await scripts.compile('function y = resposta(x)\n  y = x;\n  while x > 1\n    y = y + 1;\n  end\nend');
  const started = performance.now();
  const endless = await failed(scripts.run(loop, [[0], [1], [2]]));
  const time = performance.now() - started;
  const formula = await scripts.compile(functions[0][0]);
  const many = performance.now();
  await scripts.run(formula, Array.from({ length: 200 }, (_, k) => [100 + k, 10]));
  // The policy of the lesson, and not only the locks of the engine: a Worker with nothing else in it.
  const network = await new Promise(done => {
    const text = `const no = () => 'barrado'; (async () => postMessage([await fetch('${address}', { mode: 'no-cors' }).then(() => 'passou', no), await import(URL.createObjectURL(new Blob([''], { type: 'text/javascript' }))).then(() => 'passou', no)]))()`;
    const worker = new Worker(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })));
    worker.onmessage = ({ data }) => { worker.terminate(); done(data); };
  });
  return { values, endless, time, many: performance.now() - many, network, syntax: await failed(scripts.compile('y = 1')), origin: self.origin };
};

/** The function of the student against the one of the teacher, also in the lesson. */
const exercise = async (create, answers, algorithm) => {
  const rules = answers();
  const scripts = create(async () => document.querySelector('template[data-eevl-lecture-engine]').content.textContent, { case: 700 });
  const parameters = [{ name: 'n', ...rules.range('0', '40', '1') }, { name: 'x', ...rules.range('-2', '2', '0.001') }];
  const teacher = 'function [y, V] = resposta(n, x)\n  y = sum(x.^(0:n));\n  V = exp(1i*x)*[1 n; 0 1];\nend';
  const check = (source, count) => algorithm(rules).check({ parameters, outputs: [{ name: 'y', absolute: 1e-9, relative: 1e-6 }, { name: 'V', absolute: 0, relative: 1e-9 }], script: teacher, count }, source, scripts, { seed: 11 });
  const own = body => `function [s, M] = resposta(n, x)\n${body}\nend`;
  const horner = '  s = 1;\n  for k = 1:n\n    s = s*x + 1;\n  end\n  M = [1 n; 0 1]*(cos(x) + 1i*sin(x));';
  const started = performance.now();
  const right = await check(own(horner), 1000);
  const time = performance.now() - started;
  const loop = await check(own(`${horner}\n  while n > 0\n  end`), 20);
  // The first case that is wrong comes before the one that never ends.
  const both = await check(own(`${horner}\n  s = s + (n == 0);\n  while n > 0\n  end`), 20);
  const brief = ({ state, at, inputs, reason, cases, output }) => ({ state, at, inputs, reason, cases, output });
  return { right: brief(right), time, loop: brief(loop), both: brief(both) };
};

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev, cdp, wait } = page;
  const save = async (name, html) => { await writeFile(join(folder, name), html, 'utf8'); return pathToFileURL(join(folder, name)).href; };
  const open = async address => {
    await cdp('Page.navigate', { url: address });
    await wait(() => ev(`location.href.startsWith(${JSON.stringify(address)}) && !!document.querySelector('.lecture-bar')`), address);
  };
  await page.navigate('/locales/es.json');
  const network = await ev("location.origin + '/locales/en.json'");
  const source = task => String(task).replace('PLAIN', () => PLAIN);
  const wanted = await ev(`(${source(reference)})(${JSON.stringify(FUNCTIONS)})`);
  assert.equal(wanted.flat(2).length, 20);
  const call = `(${source(probe)})(${createLectureScripts}, ${JSON.stringify(FUNCTIONS)}, ${JSON.stringify(network)})`;
  const same = ({ values, endless, time, network, syntax }) => {
    assert.deepEqual(values, wanted);
    assert.deepEqual([endless.kind, endless.at], ['time', 2]);
    assert.ok(time < 4000, `${time} ms`);
    assert.deepEqual(network, ['barrado', 'barrado']);
    assert.equal(syntax.kind, 'syntax');
  };

  const html = buildLecturePage(lesson, { engine });
  await open(await save('aula.html', html));
  const local = await ev(call);
  same(local);
  console.log(`OK: aula aberta do computador, com ${FUNCTIONS.length} funções iguais às do EEVL Scripts, o laço parado e sem rede. 200 casos em ${Math.round(local.many)} ms.`);

  const student = await ev(`(${exercise})(${createLectureScripts}, ${createLectureAnswers}, ${createLectureAlgorithm})`);
  assert.deepEqual(student.right, { state: 'correct', cases: 1000 });
  assert.deepEqual(student.loop, { state: 'incorrect', at: 1, inputs: [40, 2], reason: 'time' });
  assert.deepEqual(student.both, { state: 'incorrect', at: 0, inputs: [0, -2], reason: 'value', output: 0 });
  console.log(`OK: a função do aluno é comparada com a do professor em 1000 casos em ${Math.round(student.time)} ms, e um laço sem fim é apontado no caso certo.`);

  await open(await save('sem-motor.html', buildLecturePage(lesson)));
  assert.equal(await ev(`(${createLectureScripts})(async () => ${JSON.stringify(engine)}).compile('function y = resposta(x)\\n  y = x;\\nend').then(() => 'traduziu', error => error.kind)`), 'unavailable');
  console.log('OK: uma aula sem script continua sem poder criar um Worker.');

  // As in some Moodles: a frame without the origin of the page.
  await cdp('Page.navigate', { url: await save('quadro.html', '<!doctype html><title>Quadro</title><iframe onload="document.title = \'Aberto\'" sandbox="allow-scripts" src="aula.html" width="1000" height="600"></iframe>') });
  await wait(() => ev("document.title === 'Aberto'"), 'Aula carregada no quadro');
  const frame = await wait(() => page.frame(), 'Quadro');
  await wait(() => frame.ev("!!document.querySelector('.lecture-bar')"), 'Aula no quadro');
  const isolated = await frame.ev(call);
  assert.equal(isolated.origin, 'null');
  same(isolated);
  console.log('OK: a mesma aula num quadro isolado.');

  // The editor takes the lesson of the file, and none of what was derived from it.
  await page.navigate('/experiments/lecture-l2/index.html');
  await wait(() => ev("!!document.querySelector('#sheet [data-object]')"), 'Editor');
  const read = await ev(`(async () => { const { parseLectureHtml } = await import('/assets/js/lecture/html.js'); return JSON.stringify(parseLectureHtml(await (await fetch('/${folder.slice(folder.indexOf('artifacts')).replaceAll('\\', '/')}/aula.html')).text())); })()`);
  assert.doesNotMatch(read, /eevl-lecture-engine|H4sI/);
  assert.equal(JSON.parse(read).slides.length, lesson.slides.length);
  console.log('OK: o editor lê a aula sem o motor.');
  assert.deepEqual(page.runtimeErrors.filter(text => !/favicon|Content Security Policy|violates/i.test(text)), []);
} finally {
  await rm(folder, { recursive: true, force: true });
  await page?.close();
}
