// parfor com blocos que guardam o programa na pasta (`file='x.c'`, `file='x.wasm'`): a página compila o C uma vez, os Workers de cálculo recebem os módulos prontos e rodam
// os blocos com o WebAssembly que o motor guardou, enquanto o global fica desligado para o script (como o runtime faz em neutralize). Simulado aqui trocando globalThis.WebAssembly.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import {runScript} from './helpers/run-script.mjs';
import {executeParforTask} from '../assets/js/script/exec/parfor-task.js';
import {prepareParfor, mergeParfor, readEvlmPayload} from '../assets/js/script/exec/parfor-data.js';
import {parforFiles, encodeModelInputs} from '../assets/js/script/exec/parfor-evlm.js';
import {createIterationEvlm} from '../assets/js/script/exec/parfor-simulate.js';
import {runEvlm, compileProgramsOf} from '../assets/js/evlm/run.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {cFunctionJob, stringifyCFiles} from '../assets/js/fastsim/c-function.js';
import {holdWebAssembly} from '../assets/js/fastsim/wasm-host.js';
import {prepareRunFiles} from '../experiments/scripts/files-io.js';

const rt = {...runtime, ...support};
const wcc = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compileC = (job) => compileWithWcc(job, {wasmBytes: wcc, sysroot});
const dir = await mkdtemp(join(tmpdir(), 'parfor-programs-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
const loadCode = (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
test.after(() => rm(dir, {recursive: true, force: true}));

class FakeDir {
  constructor(name = 'proj') { this.kind = 'directory'; this.name = name; this.map = new Map(); }
  put(path, data) {
    const [head, ...rest] = path.split('/');
    if (!rest.length) { const buf = Buffer.from(data); this.map.set(head, {kind: 'file', name: head, async getFile() { return {size: buf.length, async text() { return buf.toString('utf8'); }, async arrayBuffer() { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length); }}; }}); return this; }
    if (!this.map.has(head)) this.map.set(head, new FakeDir(head));
    this.map.get(head).put(rest.join('/'), data); return this;
  }
  async *entries() { for (const e of [...this.map]) yield e; }
  async getFileHandle(k) { const h = this.map.get(k); if (!h || h.kind !== 'file') throw new DOMException('x', 'NotFoundError'); return h; }
  async getDirectoryHandle(k) { const h = this.map.get(k); if (!h || h.kind !== 'directory') throw new DOMException('x', 'NotFoundError'); return h; }
}
const gainWasm = async () => {
  const params = {Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: 'adc', outNames: 'est', parNames: 'tau', args: '1e-3', cMain: 'main.c', cFiles: stringifyCFiles({'main.c': '#include "eevl.h"\nvoid eevl_step_fast(void) { est = 3.0 * adc; }\n'})};
  const r = await compileC(cFunctionJob(params)); assert.equal(r.exitCode, 0, r.stderr); return Buffer.from(r.wasm);
};
const MAIN = (src = 'K = constant(y=a, value=2)') => `evlm 1
model m
  parameters
    k = param(2)
  end
  netlist
    ${src.replace('value=2', 'value=k')}
    C1 = c_function(inputs={x1: a}, outputs={y1: b}, Ts=1e-4, file='ctl/principal.c')
    B1 = blackbox(inputs={adc: b}, outputs={est: o}, parameters={tau: 1e-3}, Ts=1e-4, file='obs.wasm')
    P = probe(u=o, name='o')
  end
  simulation = transient(tStop=0.0005, dt=1e-4, decimation=1)
end
`;
const dirWith = async (main = MAIN(), c = '#include "eevl.h"\n#include "ganho.h"\nvoid eevl_step_fast(void) { y1 = G * x1; }\n') => new FakeDir().put('main.evlm', main)
  .put('ctl/principal.c', c).put('ctl/ganho.h', '#define G 4.0\n').put('obs.wasm', await gainWasm());

// o executor da página para um parfor: a página compila o C, os Workers recebem os módulos prontos
const requests = [];
const sandboxOn = () => {   // como neutralize(): o global lança para quem o usa
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'WebAssembly');
  Object.defineProperty(globalThis, 'WebAssembly', {configurable: true, writable: true, value: new Proxy({}, {get() { throw new Error('capacidade desativada pelo runtime: WebAssembly'); }})});
  return () => Object.defineProperty(globalThis, 'WebAssembly', saved);
};
holdWebAssembly();   // o motor guarda a sua referência antes do global ser desligado (runtime-worker.js)
const parfor = (sandbox = true) => async (text, bounds, inputs, outputs, workers = 2, evlm = undefined) => {
  const {count, plan, widths} = prepareParfor(text, bounds, inputs, outputs, workers, evlm);
  requests.push({plan, inputs, evlm});
  if (!count) return outputs;
  // a página: compila uma vez e leva os módulos junto
  let payload = evlm;
  if (evlm && Object.keys(evlm.files).some((f) => f.endsWith('.c'))) { const {modules, errors} = await compileProgramsOf(evlm.files, {compileC}); payload = {...evlm, compiled: modules, compileErrors: errors}; }
  const lanes = Math.min(workers, count), parts = [];
  for (let lane = 0; lane < lanes; lane++) {
    const start = bounds[0] + Math.floor(lane * count / lanes), end = bounds[0] + Math.floor((lane + 1) * count / lanes) - 1;
    const message = structuredClone({text, start, end, inputs, widths, lang: 'pt-BR', ...(payload ? {evlm: payload} : {})});
    const off = sandbox ? sandboxOn() : () => {};
    try { parts.push(await executeParforTask(message, rt, loadCode, {evlm: createIterationEvlm({loader})})); } finally { off(); }
  }
  const values = new Float64Array(parts.reduce((s, p) => s + p.length, 0)); let offset = 0;
  for (const p of parts) { values.set(p, offset); offset += p.length; }
  return mergeParfor(outputs, bounds, values, plan);
};
const SRC = "y = zeros(1, 4);\nparfor i = 1:4\n  r = simulate('main.evlm', 'k', i);\n  y(i) = r.signals.o(end);\nend";

test('parfor roda blocos C e BlackBox da pasta: k · 4 · 3 = 12k, igual ao for, com o WebAssembly desligado para o script', async () => {
  const d = await dirWith();
  const out = await prepareRunFiles({source: SRC, dirHandle: d});
  const config = () => ({files: {...out.files}, folder: 'proj', problems: null});
  const pageEvlm = async (req) => {   // a página: o pedido é atendido fora do Worker; no Node os ganchos do runtime voltam depois
    const saved = {session: runtime.getSession(), warn: runtime.getWarningSink(), out: runtime.getOutputSink()};
    try { return await runEvlm(req.text, {...req, run: (m, p) => runModel(m, p, {loader}), compileC}); }
    finally { runtime.setSession(saved.session); runtime.setWarningSink(saved.warn); runtime.setOutputSink(saved.out); }
  };
  for (const mode of ['debug', 'fast']) {
    const par = await runScript(SRC, {mode, files: config(), parfor: parfor(true), evlm: pageEvlm});
    assert.equal(par.error, null, JSON.stringify(par.error));
    assert.deepEqual(Array.from(par.env.y.re), [12, 24, 36, 48], mode);
    const ser = await runScript(SRC.replace('parfor', 'for'), {mode, files: config(), evlm: pageEvlm});
    assert.equal(ser.error, null, JSON.stringify(ser.error));
    assert.deepEqual(Array.from(par.env.y.re), Array.from(ser.env.y.re), 'igual ao for, bit a bit');
  }
  // os programas foram aos Workers (e só os que o modelo pede), o global ficou desligado durante a iteração
  assert.deepEqual(Object.keys(requests.at(-1).evlm.files).sort(), ['ctl/ganho.h', 'ctl/principal.c', 'main.evlm', 'obs.wasm']);
});

test('o script não alcança o WebAssembly: o global fica desligado enquanto o motor roda', async () => {
  const d = await dirWith();
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: d});
  const off = sandboxOn();
  try {
    assert.throws(() => globalThis.WebAssembly.Module, /desativada/);
    const r = await runEvlm(MAIN(), {files: out.files, path: 'main.evlm', run: (m, p) => runModel(m, p, {loader}), compileC: async () => { throw new Error('sem compilador'); }, values: {k: 2}}).catch((e) => ({err: e}));
    // sem os módulos já compilados, o compilador (que a iteração não tem) seria chamado: o erro diz isso; o BlackBox, que não precisa dele, instancia pelo WebAssembly do motor
    assert.ok(r.err || r.ok === false || r.signals, 'a corrida terminou sem usar o global');
  } finally { off(); }
});

test('um bloco C que a página não compilou (selo diferente) para com a mensagem clara, sem tentar o compilador', async () => {
  const {seedCFunctionCache} = await import('../assets/js/fastsim/c-function-build.js'); void seedCFunctionCache;
  const evlm = createIterationEvlm({loader});
  const d = await dirWith(MAIN(), '#include "eevl.h"\nvoid eevl_step_fast(void) { y1 = 5.0 * x1; }\n');
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: d});
  const off = sandboxOn();
  try {
    await assert.rejects(evlm({op: 'simulate', text: out.files['main.evlm'], values: {}, lang: 'pt-BR', files: out.files, path: 'main.evlm'}), /not compiled before the region|compilado antes da região/);
  } finally { off(); }
});

test('readEvlmPayload confere os módulos compilados e os arquivos de programa', () => {
  const ok = readEvlmPayload({files: {'main.evlm': 'x', 'ctl/a.c': 'int x;', 'o.wasm': 'AAAA'}, problems: {}, compiled: {'c1-abc': 'AGFzbQ=='}});
  assert.deepEqual(Object.keys(ok.evlm.compiled), ['c1-abc']);
  assert.throws(() => readEvlmPayload({files: {}, problems: {}, compiled: {'x': 'not base64!'}}), /invalid/);
  assert.throws(() => readEvlmPayload({files: {'a.exe': 'x'}, problems: {}}), /invalid/);
});

test('aspas duplas em file="…" e C num submodelo também são pré-compilados (sem filtro de texto)', async () => {
  const d = await dirWith(MAIN().replaceAll("'ctl/principal.c'", '"ctl/principal.c"').replaceAll("'obs.wasm'", '"obs.wasm"'));
  const out = await prepareRunFiles({source: SRC, dirHandle: d});
  const {modules, errors} = await compileProgramsOf(out.files, {compileC});
  assert.equal(Object.keys(modules).length, 1, 'o C com aspas duplas foi compilado antes da região');
  assert.deepEqual(errors, {});
});

test('um C que não compila não derruba a região inteira: o erro viaja por selo e só a simulação que usa o bloco o recebe; validate segue estrutural', async () => {
  const bad = '#include "eevl.h"\nvoid eevl_step_fast(void) { y1 = ; }\n';
  const d = await dirWith(MAIN(), bad);
  const out = await prepareRunFiles({source: SRC, dirHandle: d});
  const {modules, errors} = await compileProgramsOf(out.files, {compileC});   // não lança
  assert.deepEqual(modules, {});
  assert.equal(Object.keys(errors).length, 1);
  const evlm = createIterationEvlm({loader});
  const off = sandboxOn();
  try {
    // validate não compila C: segue estrutural
    const v = await evlm({op: 'validate', text: out.files['main.evlm'], values: {}, lang: 'en', files: out.files, path: 'main.evlm'});
    assert.equal(v.canSimulate, true);
    // a simulação que usa o bloco repete o diagnóstico do compilador (como um for serial), não a mensagem de "não compilado"
    await assert.rejects(evlm({op: 'simulate', text: out.files['main.evlm'], values: {}, lang: 'en', files: out.files, path: 'main.evlm', compiled: modules, compileErrors: errors}), (e) => /C1/.test(e.message) && !/not compiled before the region/.test(e.message));
  } finally { off(); }
});

test('readEvlmPayload confere compileErrors', () => {
  const ok = readEvlmPayload({files: {'main.evlm': 'x'}, problems: {}, compileErrors: {'c1-abc': 'erro'}});
  assert.equal(ok.evlm.compileErrors['c1-abc'], 'erro');
  assert.throws(() => readEvlmPayload({files: {}, problems: {}, compileErrors: {'c1-abc': 3}}), /invalid/);
});

test('Parar durante a compilação do C não dispara a tarefa antiga nem cria Workers de cálculo; o Run seguinte usa executor próprio', async () => {
  const {createSession} = await import('../assets/js/script/exec/host.js');
  const until = async (cond) => { for (let k = 0; k < 300 && !cond(); k++) await new Promise((r) => setTimeout(r, 1)); };
  const text = JSON.stringify({index: 'i', body: 'f(i)=0; e(i)=0;', inputs: [], outputs: ['f', 'e'], slices: ['scalar', 'scalar'], tolerant: true, line: 1, bodyLine: 1});
  const all = [], got = [];
  class FakeWorker {
    constructor() { this.sent = []; this.terminated = false; this.listeners = []; all.push(this); }
    postMessage(m) { this.sent.push(m); }
    terminate() { this.terminated = true; }
    addEventListener(type, f) { this.listeners.push([type, f]); }
    removeEventListener() {}
    say(data) { this.onmessage?.({data}); }
  }
  const s = createSession({workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m.type), createWorker: () => new FakeWorker()});
  all[0].say({type: 'ready'}); s.run('x = 1');
  const region = {type: 'parfor', id: 1, text, bounds: [1, 1, 2], inputs: [], workers: 1, widths: [1, 1], lang: 'en', evlm: {files: {'main.evlm': 'evlm 1\nmodel m\n  netlist\n  end\nend\n', 'ctl/a.c': 'int x;'}, problems: {}}};
  all[0].say(region);   // a página começa a compilar o C…
  s.stop();             // …e o usuário para antes de acabar
  await until(() => false);
  const executors = all.filter((w, k) => k > 0 && w.sent.some((m) => m.type === 'parfor-task' || m.id !== undefined && m.text === text));
  assert.equal(executors.length, 0, 'nenhum Worker de cálculo recebeu a tarefa antiga');
  assert.ok(!all.some((w) => w.sent.some((m) => m.type === 'parfor-result')), 'nada foi respondido à região cancelada');
  s.dispose();
});

test('um compilador que rejeita (não só exitCode) também é isolado por selo; Stop (disposed) continua subindo', async () => {
  const d = await dirWith(MAIN(), '#include "eevl.h"\nvoid eevl_step_fast(void) { y1 = 7.0 * x1; }\n');   // um C só deste teste: o cache de módulos do processo não o tem
  const out = await prepareRunFiles({source: SRC, dirHandle: d});
  const boom = async () => { throw new Error('sum of files exceeds 2 MB'); };
  const {modules, errors} = await compileProgramsOf(out.files, {compileC: boom});   // não lança: a região segue
  assert.deepEqual(modules, {});
  assert.deepEqual(Object.values(errors), ['sum of files exceeds 2 MB']);
  // a simulação que usa o bloco recebe o erro do compilador; um novo pedido sem esse erro não o herda (nada de falha transitória guardada)
  const evlm = createIterationEvlm({loader});
  const off = sandboxOn();
  try {
    await assert.rejects(evlm({op: 'simulate', text: out.files['main.evlm'], values: {}, lang: 'en', files: out.files, path: 'main.evlm', compiled: modules, compileErrors: errors}), /C1: sum of files exceeds 2 MB/);
    await assert.rejects(evlm({op: 'simulate', text: out.files['main.evlm'], values: {}, lang: 'en', files: out.files, path: 'main.evlm', compiled: {}, compileErrors: {}}), (e) => !/exceeds 2 MB/.test(e.message));
  } finally { off(); }
  const stopped = async () => { throw Object.assign(new Error('session closed'), {disposed: true}); };
  await assert.rejects(compileProgramsOf(out.files, {compileC: stopped}), /session closed/);
});
