// simulate do EEVL Scripts (for e parfor) com blocos que guardam o programa na pasta: `file='ctl/principal.c'` (C Code Block, com cabeçalho) e `file='obs.wasm'` (BlackBox).
// A página lê os arquivos da pasta (prepareRunFiles), o Worker do script os reúne na pré-passagem (evlm/files.js) e o runEvlm os resolve.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {translate} from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import {runEvlm} from '../assets/js/evlm/run.js';
import {blockFileRefs, collectFiles} from '../assets/js/evlm/files.js';
import {createFileSession} from '../assets/js/script/exec/files-session.js';
import {prepareRunFiles} from '../experiments/scripts/files-io.js';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {cFunctionJob, stringifyCFiles} from '../assets/js/fastsim/c-function.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const wcc = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const compileC = (job) => compileWithWcc(job, {wasmBytes: wcc, sysroot});
const dir = await mkdtemp(join(tmpdir(), 'script-programs-')); let n = 0;
const loader = async (code) => { const f = join(dir, `${n++}.mjs`); await writeFile(f, code); return import(pathToFileURL(f).href); };
test.after(() => rm(dir, {recursive: true, force: true}));
const rt = {...runtime, ...support};

// a pasta simulada (getFile com text e arrayBuffer)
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
const gainWasm = async () => {   // um BlackBox de ganho 3
  const params = {Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: 'adc', outNames: 'est', parNames: 'tau', args: '1e-3', cMain: 'main.c', cFiles: stringifyCFiles({'main.c': '#include "eevl.h"\nvoid eevl_step_fast(void) { est = 3.0 * adc; }\n'})};
  const r = await compileC(cFunctionJob(params)); assert.equal(r.exitCode, 0, r.stderr); return Buffer.from(r.wasm);
};
const MAIN = `evlm 1
model m
  netlist
    K = constant(y=a, value=2)
    C1 = c_function(inputs={x1: a}, outputs={y1: b}, Ts=1e-4, file='ctl/principal.c')
    B1 = blackbox(inputs={adc: b}, outputs={est: o}, parameters={tau: 1e-3}, Ts=1e-4, file='obs.wasm')
    P = probe(u=o, name='o')
  end
  simulation = transient(tStop=0.0005, dt=1e-4, decimation=1)
end
`;
const folder = async () => new FakeDir().put('main.evlm', MAIN)
  .put('ctl/principal.c', '#include "eevl.h"\n#include "ganho.h"\nvoid eevl_step_fast(void) { y1 = G * x1; }\n').put('ctl/ganho.h', '#define G 4.0\n')
  .put('obs.wasm', await gainWasm()).put('outro.c', 'int nao_usado;');

test('blockFileRefs: só os file= de .c e .wasm, fora de comentários e textos, relativos à raiz', () => {
  assert.deepEqual(blockFileRefs("C1 = c_function(file='ctl/p.c')\n% B = x(file='no.c')\nB = blackbox(file = 'o/a.WASM', x='f.csv')\nS = note(text='file=\\'q.c\\'')\nD = from_file(file='dados.csv')"),
    [{path: 'ctl/p.c', kind: 'c'}, {path: 'o/a.WASM', kind: 'wasm'}]);
  const disk = {'ctl/p.c': '#include "g.h"\n#include "r.h"', 'ctl/g.h': '', 'r.h': '#include "s.h"', 's.h': '', 'o.wasm': 'AAAA'};
  const got = collectFiles("B = blackbox(file='o.wasm')\nC = c_function(file='ctl/p.c')\nM = c_function(file='falta.c')", {read: (p) => disk[p] ?? null});
  assert.deepEqual(Object.keys(got.files).sort(), ['ctl/g.h', 'ctl/p.c', 'o.wasm', 'r.h', 's.h']);
  assert.deepEqual(got.missing, [], 'um programa ausente não é um .evlm ausente: quem simula diz qual falta');
});

test('prepareRunFiles lê da pasta os .c, os .h e o .wasm (base64) que os blocos pedem, e nada além', async () => {
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: await folder()});
  assert.deepEqual(Object.keys(out.files).sort(), ['ctl/ganho.h', 'ctl/principal.c', 'main.evlm', 'obs.wasm']);
  assert.equal(Buffer.from(out.files['obs.wasm'], 'base64').subarray(0, 4).toString('hex'), '0061736d');
});

async function script(src, mode, files, problems = null) {
  const r = translate(src, {mode, validate: true}); assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null), calls = [];
  const fs = createFileSession({files, folder: 'proj', problems});   // a sessão de arquivos real: os problemas (fileNotSent) chegam ao runtime como no Worker
  const session = {format: () => 'short', setFormat() {}, lang: () => 'en', clc() {}, clearVars() {}, variableNames: () => Object.keys(env), readTextFile: (p) => fs.readTextFile(p)};
  const hooks = () => { rt.setOutputSink(() => {}); rt.setSession(session); rt.setFileSession({files, folder: 'proj', problems}); };
  const evlm = async (req) => { calls.push(req); try { return await runEvlm(req.text, {...req, run: (m, p) => runModel(m, p, {loader}), compileC}); } finally { hooks(); } };
  const io = {env, decls: Object.create(null), format: 'short', lang: 'en', write() {}, evlm, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {}};
  hooks(); rt.setActiveIo(io);
  try {
    if (mode === 'fast') await mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); for (let s = g.next(); !s.done;) s = s.value && typeof s.value.then === 'function' ? g.next(await s.value) : g.next(); }
  } catch (e) { return {env, err: e, calls}; }
  return {env, err: null, calls};
}
const col = (m) => Array.from(m.re);
test('simulate no EEVL Scripts (for) com blocos C e BlackBox da pasta: 2 · 4 · 3 = 24, nos dois modos', async () => {
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: await folder()});
  for (const mode of ['debug', 'fast']) {
    const {env, err, calls} = await script("r = simulate('main.evlm');", mode, out.files);
    assert.equal(err, null, String(err?.message));
    assert.equal(col(env.r.elems[0].get('signals').elems[0].get('o')).at(-1), 24, mode);
    assert.deepEqual(Object.keys(calls[0].files).sort(), ['ctl/ganho.h', 'ctl/principal.c', 'obs.wasm']);
  }
});
test('sem o arquivo na pasta o simulate diz qual falta, em vez de falhar no compilador', async () => {
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: new FakeDir().put('main.evlm', MAIN)});
  const {err} = await script("r = simulate('main.evlm');", 'fast', out.files);
  assert.match(String(err?.message), /ctl\/principal\.c.*not in the project folder|not in the project folder/);
});
test('nome de modelo calculado: o .wasm vai como base64 dos bytes reais (não como texto lido), e o simulate roda 2 · 4 · 3 = 24', async () => {
  const d = await folder();
  const src = "name = 'main.evlm'; r = simulate(name);";
  const out = await prepareRunFiles({source: 'r = simulate(name);', dirHandle: d, knownVariables: ['name']});   // o nome vem do espaço de trabalho: a página lê tudo que não é binário
  assert.equal(out.all, true, 'o caminho dinâmico: todos os arquivos que não são binários');
  const real = Buffer.from(out.files['obs.wasm'], 'base64');
  assert.equal(real.subarray(0, 4).toString('hex'), '0061736d');
  assert.ok(real.some((b) => b > 0x7f), 'bytes não ASCII: um texto UTF-8 os corromperia');
  assert.equal(out.files['obs.wasm'], (await (await d.getFileHandle('obs.wasm')).getFile().then((f) => f.arrayBuffer()).then((b) => Buffer.from(b))).toString('base64'));
  for (const mode of ['debug', 'fast']) {
    const {env, err} = await script(src, mode, out.files);
    assert.equal(err, null, String(err?.message));
    assert.equal(col(env.r.elems[0].get('signals').elems[0].get('o')).at(-1), 24, mode);
  }
});
test('o orçamento total vale também para as dependências: .wasm demais viram "não enviado", sem parecer ausentes; o limite de 4 MiB é outro diagnóstico', async () => {
  const big = Buffer.alloc(4 * 1048576 - 16, 7);   // base64: 5,6 milhões de caracteres cada
  const model = (n) => `evlm 1\nmodel m\n  netlist\n    K = constant(y=a, value=1)\n${Array.from({length: n}, (_, k) => `    B${k} = blackbox(inputs={adc: a}, outputs={est: o${k}}, Ts=1e-4, file='m${k}.wasm')`).join('\n')}\n  end\nend\n`;
  let d = new FakeDir().put('main.evlm', model(5));
  for (let k = 0; k < 5; k++) d = d.put(`m${k}.wasm`, big);
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: d});
  const sent = Object.keys(out.files).filter((n) => n.endsWith('.wasm')), notSent = Object.entries(out.fileProblems ?? {}).filter(([, p]) => p.code === 'fileNotSent').map(([n]) => n);
  assert.equal(sent.length, 3, 'três cabem em 20 MB (3 × 5,6 M)');
  assert.deepEqual([...sent, ...notSent].sort(), ['m0.wasm', 'm1.wasm', 'm2.wasm', 'm3.wasm', 'm4.wasm']);
  assert.ok(out.sentBytes <= 20 * 1048576, String(out.sentBytes));
  // acima de 4 MiB: fileTooLarge, não ausente
  const huge = new FakeDir().put('main.evlm', model(1)).put('m0.wasm', Buffer.alloc(4 * 1048576 + 1, 1));
  const over = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: huge});
  assert.equal(over.fileProblems['m0.wasm'].code, 'fileTooLarge'); assert.ok(!('m0.wasm' in over.files));
  // o que o runEvlm diz de um módulo que não foi enviado
  const r = await runEvlm(model(1), {files: {'m0.wasm': {skipped: 'budget'}}, path: 'main.evlm', run: (m, p) => runModel(m, p, {loader}), compileC});
  assert.equal(r.ok, false); assert.match(JSON.stringify(r.problems), /not sent|exceed the size limit/);
});
test('um .wasm compartilhado por vários modelos é cobrado uma vez só do orçamento (nome calculado e literal)', async () => {
  const mk = (w) => `evlm 1\nmodel m\n  netlist\n    K = constant(y=a, value=1)\n    B = blackbox(inputs={adc: a}, outputs={est: o}, Ts=1e-4, file='${w}')\n  end\nend\n`;
  let d = new FakeDir();
  for (const n of ['a', 'b', 'c', 'd', 'e']) d = d.put(`${n}.evlm`, mk('shared.wasm'));
  d = d.put('z.evlm', mk('unique.wasm')).put('shared.wasm', Buffer.alloc(3 * 1048576, 5)).put('unique.wasm', Buffer.alloc(3 * 1048576, 6));
  for (const [src, known] of [["r = simulate(name);", ['name']], ["r = simulate('a.evlm'); q = simulate('z.evlm');", []]]) {
    const out = await prepareRunFiles({source: src, dirHandle: d, knownVariables: known});
    assert.ok(!out.fileProblems, JSON.stringify(out.fileProblems));
    assert.ok('shared.wasm' in out.files && 'unique.wasm' in out.files);
    const real = Object.values(out.files).reduce((n, t) => n + t.length, 0);
    assert.equal(out.sentBytes, real, 'o contador é o tamanho do mapa único');
    assert.equal(out.sentCount, Object.keys(out.files).length);
  }
});
test('um programa que o orçamento deixou de enviar chega ao simulate real como "não enviado", não como ausente', async () => {
  const out = await prepareRunFiles({source: "r = simulate('main.evlm');", dirHandle: await folder()});
  const files = {...out.files}; delete files['obs.wasm'];
  const {err} = await script("r = simulate('main.evlm');", 'fast', files, {'obs.wasm': {code: 'fileNotSent', params: {limit: 20}}});
  assert.match(String(err?.message), /not sent|exceed/i);
  assert.doesNotMatch(String(err?.message), /not in the project folder/);
});
test('includes que não são .h/.c não são seguidos (um projeto C é só .c e .h)', () => {
  const disk = {'a.c': '#include "x.inc"\n#include "y.h"', 'x.inc': '', 'y.h': ''};
  assert.deepEqual(Object.keys(collectFiles("C = c_function(file='a.c')", {read: (p) => disk[p] ?? null}).files).sort(), ['a.c', 'y.h']);
});
test('programs: false (parfor, empacotar modelo, script aberto por link) não lê nenhum programa de bloco', () => {
  const disk = {'ctl/p.c': '', 'o.wasm': 'AAAA'}; let reads = 0;
  const got = collectFiles("B = blackbox(file='o.wasm')\nC = c_function(file='ctl/p.c')", {programs: false, read: (p) => { reads++; return disk[p] ?? null; }});
  assert.equal(reads, 0); assert.deepEqual(got.files, {});
});
