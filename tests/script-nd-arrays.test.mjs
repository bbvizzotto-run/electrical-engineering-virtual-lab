// Arranjos 3-D no EEVL Scripts: criação, indexação, atribuição, operadores, funções por dimensão e mensagens.
// Casos analíticos próprios, nos dois modos (Run e Fast Run) e nos três idiomas onde há texto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { callFunction } from '../assets/js/script/runtime/registry.js';
import { makeND, fromRows } from '../assets/js/script/runtime/value.js';
import { subsref, subsasgn } from '../assets/js/script/runtime/indexing.js';

const vals = (v) => (typeof v === 'number' ? [v] : typeof v === 'boolean' ? [v ? 1 : 0] : Array.from(v.re));
const dimsOf = (v) => (v.dims ? v.dims : [v.rows, v.cols]);
const MODES = ['debug', 'fast'];

async function run(source, mode, lang = 'pt-BR') {
  const r = await runScript(source, { mode, lang });
  return r;
}

for (const mode of MODES) {
  test(`3-D (${mode}): criação, size, ndims, numel, length, isempty`, async () => {
    const r = await run(`
A = zeros(2, 3, 4);
sz = size(A);
[a, b, c] = size(A);
[r1, r2] = size(A);
d3 = size(A, 3);
d4 = size(A, 4);
nd = ndims(A);
ne = numel(A);
le = length(A);
em = isempty(zeros(2, 0, 3));
B = ones([2 2 2]);
C = rand(2, 2, 2);
D = ones(2, 3, 1);
nB = ndims(B);
nD = ndims(D);
E = zeros(0, 3, 2);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual(vals(e.sz), [2, 3, 4]);
    assert.deepEqual([e.a, e.b, e.c], [2, 3, 4]);
    assert.deepEqual([e.r1, e.r2], [2, 12]);
    assert.deepEqual([e.d3, e.d4, e.nd, e.ne, e.le], [4, 1, 3, 24, 4]);
    assert.equal(e.em, true);
    assert.deepEqual(dimsOf(e.B), [2, 2, 2]);
    assert.equal(vals(e.B).every((x) => x === 1), true);
    assert.deepEqual(dimsOf(e.C), [2, 2, 2]);
    assert.deepEqual([e.nB, e.nD], [3, 2]);
    assert.deepEqual(dimsOf(e.D), [2, 3]);
    assert.deepEqual(dimsOf(e.E), [0, 3, 2]);
  });

  test(`3-D (${mode}): leitura e escrita por A(i,j,k), páginas, fatias, end e crescimento`, async () => {
    const r = await run(`
A = zeros(2, 2, 3);
A(:,:,1) = [1 2; 3 4];
A(:,:,2) = [5 6; 7 8];
A(1,2,3) = 9;
p2 = A(:,:,2);
x = A(2,1,2);
row = A(1,:,1);
tube = squeeze(A(1,2,:));
last = A(end,end,end);
lin = A(7);
flat = A(:)';
B = [];
B(:,:,1) = [1 2; 3 4];
B(:,:,2) = [5 6; 7 8];
G = 5;
G(2,2,2) = 1;
H = zeros(2,2,2);
H(:,:,:) = 3;
H(1,1,:) = [10 20];
Z = zeros(2,2,2);
Z(2,:,:) = 1;
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual(vals(e.p2), [5, 7, 6, 8]);
    assert.equal(e.x, 7);
    assert.deepEqual(vals(e.row), [1, 2]);
    assert.deepEqual(vals(e.tube), [2, 6, 9]);
    assert.equal(e.last, 0);
    assert.equal(e.lin, 6);
    assert.deepEqual(vals(e.flat), [1, 3, 2, 4, 5, 7, 6, 8, 0, 0, 9, 0]);
    assert.deepEqual(dimsOf(e.B), [2, 2, 2]);
    assert.deepEqual(vals(e.B), [1, 3, 2, 4, 5, 7, 6, 8]);
    assert.deepEqual(dimsOf(e.G), [2, 2, 2]);
    assert.deepEqual(vals(e.G), [5, 0, 0, 0, 0, 0, 0, 1]);
    assert.deepEqual(vals(e.H), [10, 3, 3, 3, 20, 3, 3, 3]);
    assert.deepEqual(vals(e.Z), [0, 1, 0, 1, 0, 1, 0, 1]);
  });

  test(`3-D (${mode}): recorrência de covariância P(:,:,k) = P(:,:,k-1)/2 + I tem forma fechada`, async () => {
    const r = await run(`
n = 2; N = 12;
P = zeros(n, n, N);
P(:,:,1) = eye(n);
p11 = zeros(1, N);
for k = 2:N
  P(:,:,k) = 0.5*P(:,:,k-1) + eye(n);
  p11(k) = P(1,1,k);
end
p11(1) = P(1,1,1);
off = P(1,2,N);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    for (let k = 1; k <= 12; k++) assert.ok(Math.abs(e.p11.re[k - 1] - (2 - 2 ** (1 - k))) < 1e-14, `k=${k}`);
    assert.equal(e.off, 0);
    assert.deepEqual(dimsOf(e.P), [2, 2, 12]);
  });

  test(`3-D (${mode}): operadores elemento a elemento, escalares, comparações e transmissão`, async () => {
    const r = await run(`
A = reshape(1:8, 2, 2, 2);
B = A + 1;
C = A .* A;
D = 2 * A;
E = A / 2;
F = A > 4;
G = -A;
H = A - A;
I = A + reshape([10 20], 1, 1, 2);
J = A .^ 2;
K = ~(A > 4);
s = sum(F(:));
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual(vals(e.B), [2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(vals(e.C), [1, 4, 9, 16, 25, 36, 49, 64]);
    assert.deepEqual(vals(e.D), [2, 4, 6, 8, 10, 12, 14, 16]);
    assert.deepEqual(vals(e.E), [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
    assert.deepEqual(vals(e.F), [0, 0, 0, 0, 1, 1, 1, 1]);
    assert.deepEqual(vals(e.G), [-1, -2, -3, -4, -5, -6, -7, -8]);
    assert.deepEqual(vals(e.H), [0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(vals(e.I), [11, 12, 13, 14, 25, 26, 27, 28]);
    assert.deepEqual(vals(e.J), [1, 4, 9, 16, 25, 36, 49, 64]);
    assert.deepEqual(vals(e.K), [1, 1, 1, 1, 0, 0, 0, 0]);
    assert.equal(e.s, 4);
    for (const k of ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']) assert.deepEqual(dimsOf(e[k]), [2, 2, 2], k);
  });

  test(`3-D (${mode}): reshape, squeeze, permute, cat e transposição de páginas`, async () => {
    const r = await run(`
A = reshape(1:8, 2, 2, 2);
R = reshape(A, 4, 2);
R3 = reshape(1:12, [], 2, 3);
P = permute(A, [2 1 3]);
Q = permute(A, [3 1 2]);
C = cat(3, [1 2; 3 4], [5 6; 7 8]);
S = squeeze(ones(1, 1, 4));
S2 = squeeze(reshape(1:6, 1, 2, 3));
T = squeeze(A(:,1,:));
nd = ndims(squeeze(ones(2, 1, 3)));
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual(dimsOf(e.R), [4, 2]);
    assert.deepEqual(vals(e.R), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(dimsOf(e.R3), [2, 2, 3]);
    assert.deepEqual(vals(e.P), [1, 3, 2, 4, 5, 7, 6, 8]);
    assert.deepEqual(dimsOf(e.Q), [2, 2, 2]);
    assert.deepEqual(vals(e.Q), [1, 5, 2, 6, 3, 7, 4, 8]);
    assert.deepEqual(dimsOf(e.C), [2, 2, 2]);
    assert.deepEqual(vals(e.C), [1, 3, 2, 4, 5, 7, 6, 8]);
    assert.deepEqual(dimsOf(e.S), [4, 1]);
    assert.deepEqual(dimsOf(e.S2), [2, 3]);
    assert.deepEqual(vals(e.S2), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(vals(e.T), [1, 2, 5, 6]);
    assert.equal(e.nd, 2);
  });

  test(`3-D (${mode}): sum, prod, mean, max, min, any, all e cumsum ao longo de cada dimensão`, async () => {
    const r = await run(`
A = reshape(1:8, 2, 2, 2);
s1 = sum(A, 1);
s2 = sum(A, 2);
s3 = sum(A, 3);
sd = sum(A);
pr = prod(A, 3);
me = mean(A, 3);
md = median(A, 3);
[m, im] = max(A, [], 3);
mn = min(A, [], 1);
an = any(A > 7, 3);
al = all(A > 0, 3);
cs = cumsum(A, 3);
big = max(A, 5);
ab = abs(-A);
ro = sqrt(A.^2);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual(dimsOf(e.s1), [1, 2, 2]);
    assert.deepEqual(vals(e.s1), [3, 7, 11, 15]);
    assert.deepEqual(dimsOf(e.s2), [2, 1, 2]);
    assert.deepEqual(vals(e.s2), [4, 6, 12, 14]);
    assert.deepEqual(vals(e.s3), [6, 8, 10, 12]);
    assert.deepEqual(dimsOf(e.s3), [2, 2]);
    assert.deepEqual(vals(e.sd), vals(e.s1));
    assert.deepEqual(vals(e.pr), [5, 12, 21, 32]);
    assert.deepEqual(vals(e.me), [3, 4, 5, 6]);
    assert.deepEqual(vals(e.md), [3, 4, 5, 6]);
    assert.deepEqual(vals(e.m), [5, 6, 7, 8]);
    assert.deepEqual(vals(e.im), [2, 2, 2, 2]);
    assert.deepEqual(vals(e.mn), [1, 3, 5, 7]);
    assert.deepEqual(vals(e.an), [0, 0, 0, 1]);
    assert.deepEqual(vals(e.al), [1, 1, 1, 1]);
    assert.deepEqual(dimsOf(e.cs), [2, 2, 2]);
    assert.deepEqual(vals(e.cs), [1, 2, 3, 4, 6, 8, 10, 12]);
    assert.deepEqual(vals(e.big), [5, 5, 5, 5, 5, 6, 7, 8]);
    assert.deepEqual(vals(e.ab), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(vals(e.ro), [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test(`3-D (${mode}): isequal, predicados de forma, for sobre colunas e display`, async () => {
    const r = await run(`
A = reshape(1:8, 2, 2, 2);
B = A;
t1 = isequal(A, B);
B(1,1,2) = 0;
t2 = isequal(A, B);
v = isvector(A);
m = ismatrix(A);
acc = 0;
for col = A
  acc = acc + col(1);
end
A
disp(A(:,:,2))
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.deepEqual([e.t1, e.t2, e.v, e.m, e.acc], [true, false, false, false, 1 + 3 + 5 + 7 - 0]);
    if (mode === 'debug') assert.match(r.text, /A\(:,:,1\) =\n\s+1\s+3\n\s+2\s+4\n\nA\(:,:,2\) =\n\s+5\s+7\n\s+6\s+8/);
  });
}

for (const mode of MODES) for (const lang of ['pt-BR', 'en', 'es']) {
  test(`3-D (${mode}, ${lang}): erros com código e mensagem traduzida`, async () => {
    const cases = [
      ['A = zeros(2, 2, 2, 2);', 'tooManyDims'],
      ['A = zeros(2, 2, 2); B = A\'', 'ndUnsupported'],
      ['A = ones(2, 2, 2); B = A * A', 'ndUnsupported'],
      ['A = ones(2, 2, 2); B = A \\ A', 'ndUnsupported'],
      ['A = ones(2, 2, 2); B = [A, A]', 'ndUnsupported'],
      ['A = ones(2, 2, 2); B = sort(A)', 'ndUnsupported'],
      ['A = ones(2, 2, 2); plot(A)', 'ndUnsupported'],
      ['A = ones(2, 2, 2); B = ones(2, 3, 2); C = A + B', 'dimMismatch'],
      ['A = ones(2, 2, 2); A(3, 1) = 1', 'ndResize'],
      ['A = ones(2, 2, 2); A(9)', 'indexOutOfBounds'],
      ['A = ones(2, 2, 2); A(1, 1, 3)', 'indexOutOfBounds'],
      ['A = ones(2, 2, 2); A(:, :, 1) = ones(3, 3)', 'assignCountMismatch'],
      ['A = ones(2, 2, 2); A(1, 2, :) = []', 'ndDelete'],
      ['A = ones(2, 2, 2); A(1, 1, 1, 2) = 1', 'tooManyDims'],
    ];
    for (const [source, code] of cases) {
      const r = await run(source, mode, lang);
      assert.equal(r.error?.code, code, `${source}: ${JSON.stringify(r.error)}`);
      assert.ok(r.error.message.length > 10 && !/undefined|\[object/.test(r.error.message), r.error.message);
    }
    const r = await run('A = ones(2, 2, 2); B = sort(A)', mode, lang);
    assert.ok(r.error.message.includes('sort'));
    assert.ok(/3/.test(r.error.message));
  });
}

test('3-D: remoção de páginas e de linhas com A(...) = []', async () => {
  for (const mode of MODES) {
    const r = await run(`
A = reshape(1:12, 2, 2, 3);
A(:,:,2) = [];
B = reshape(1:8, 2, 2, 2);
B(1,:,:) = [];
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.deepEqual(dimsOf(r.env.A), [2, 2, 2]);
    assert.deepEqual(vals(r.env.A), [1, 2, 3, 4, 9, 10, 11, 12]);
    assert.deepEqual(dimsOf(r.env.B), [1, 2, 2]);
    assert.deepEqual(vals(r.env.B), [2, 4, 6, 8]);
  }
});

test('3-D: format long e e c2dm com numerador completo (zeros à esquerda)', async () => {
  for (const mode of MODES) {
    const r = await run(`
format long e
x = 1/3
y = 12345.5
format short e
z = 1/3
format long
w = 1/3
[nz, dz] = c2dm(0.5, [1 1], 0.01, 'zoh');
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    if (mode === 'debug') assert.match(r.text, /x = 3\.333333333333333e-01/);
    if (mode === 'debug') assert.match(r.text, /y = 1\.234550000000000e\+04/);
    if (mode === 'debug') assert.match(r.text, /z = 3\.3333e-01/);
    if (mode === 'debug') assert.match(r.text, /w = 0\.333333333333333/);
    assert.equal(r.env.nz.cols, 2);
    assert.equal(r.env.nz.re[0], 0);
    assert.ok(Math.abs(r.env.nz.re[1] - 0.5 * (1 - Math.exp(-0.01))) < 1e-15);
    assert.ok(Math.abs(r.env.dz.re[1] + Math.exp(-0.01)) < 1e-15);
  }
});

test('3-D: núcleo do runtime (subsref/subsasgn e callFunction) sem o tradutor', () => {
  const A = makeND([2, 2, 2], Float64Array.from([1, 2, 3, 4, 5, 6, 7, 8]));
  assert.equal(subsref(A, [2, 1, 2]), 6);
  const B = subsasgn(A, [1, 1, 1], 100);
  assert.equal(B.re[0], 100);
  assert.equal(A.re[0], 1, 'o argumento não é alterado');
  assert.deepEqual(B.dims, [2, 2, 2]);
  const S = callFunction('sum', [A, 3])[0];
  assert.deepEqual(Array.from(S.re), [6, 8, 10, 12]);
  assert.deepEqual(callFunction('size', [A])[0].re, Float64Array.from([2, 2, 2]));
  assert.equal(callFunction('ndims', [fromRows([[1, 2]])])[0], 2);
  assert.throws(() => callFunction('sort', [A]), (e) => e.code === 'ndUnsupported' && e.params.name === 'sort');
});

for (const mode of MODES) {
  test(`3-D (${mode}): escrita de página no próprio arranjo preserva copy-on-write`, async () => {
    const r = await run(`
P = zeros(2, 2, 3);
P(:,:,1) = [1 2; 3 4];
Q = P;
P(:,:,2) = [5 6; 7 8];
P(2,2,3) = 9;
R = P;
P(:,1,3) = [10; 11];
P(1,:,1) = [20 21];
s = P(:,:,2);
P(:,:,2) = 0;
t = sum(Q(:));
u = sum(R(:));
v = sum(P(:));
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    const e = r.env;
    assert.equal(e.t, 10);                    // Q ficou como era
    assert.equal(e.u, 10 + 26 + 9);           // R guarda o estado antes de P(:,1,3) e P(1,:,1)
    assert.deepEqual(vals(e.s), [5, 7, 6, 8]);
    assert.deepEqual(vals(e.P), [20, 3, 21, 4, 0, 0, 0, 0, 10, 11, 0, 9]);
    assert.equal(e.v, 20 + 3 + 21 + 4 + 10 + 11 + 9);
  });

  test(`3-D (${mode}): a covariância P(:,:,k) de um laço longo roda em tempo linear`, async () => {
    const t0 = Date.now();
    const r = await run(`
N = 20000; P = zeros(3, 3, N); P(:,:,1) = eye(3);
for k = 2:N
  P(:,:,k) = 0.5*P(:,:,k-1) + eye(3);
end
v = P(2,2,N);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.ok(Math.abs(r.env.v - 2) < 1e-12);
    assert.ok(Date.now() - t0 < 5000, `levou ${Date.now() - t0} ms: a escrita de página copia o arranjo inteiro?`);
  });

  test(`3-D (${mode}): declarações preservam e conferem as três dimensões`, async () => {
    let r = await run('complex A;\nA = ones(2, 2, 2);\nb = size(A);', mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.deepEqual(vals(r.env.b), [2, 2, 2]);
    r = await run('real R = zeros(2, 2, 2);\nR = zeros(2, 4);', mode);
    assert.equal(r.error?.code, 'declSize', JSON.stringify(r.error));
    assert.match(r.error.message, /2×2×2/);
    r = await run('real R = zeros(2, 2, 2);\nR(:,:,2) = ones(2);\nn = ndims(R);', mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.equal(r.env.n, 3);
  });

  test(`3-D (${mode}): limites antes de alocar, dim enorme e validação de argumentos`, async () => {
    for (const source of [
      'A = ones(2, 2, 2); i = ones(1, 2000); B = A(i, i, i);',
      'A = ones(2, 2, 2); i = ones(1, 2000); A(i, i, i) = 1;',
      'A = zeros(100000, 100000, 100);',
    ]) {
      const r = await run(source, mode);
      assert.equal(r.error?.code, 'matrixTooLarge', `${source}: ${JSON.stringify(r.error)}`);
    }
    const r = await run(`
A = reshape(1:8, 2, 2, 2);
s = sum(A, 4294967296);
c = cumsum(A, 7);
m = max(A, [], 9);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.deepEqual(vals(r.env.s), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(dimsOf(r.env.s), [2, 2, 2]);
    assert.deepEqual(vals(r.env.c), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(vals(r.env.m), [1, 2, 3, 4, 5, 6, 7, 8]);
    for (const f of ['max', 'min']) {
      const e = await run(`A = reshape(1:8, 2, 2, 2); B = ${f}(A, 42, 3);`, mode);
      assert.equal(e.error?.code, 'badArgument', JSON.stringify(e.error));
    }
  });

  test(`3-D (${mode}): dimensões vazias: a escrita de página dá o mesmo resultado com e sem cópia`, async () => {
    const base = `A = zeros(2, 2, 3);\nA(:, 1:2, :) = [];\n`;
    const [a, b] = [await run(`${base}A(:,:,1) = 5;\ns = size(A);`, mode), await run(`${base}B = A;\nA(:,:,1) = 5;\ns = size(A);`, mode)];
    assert.equal(a.error, null, JSON.stringify(a.error));
    assert.equal(b.error, null, JSON.stringify(b.error));
    assert.deepEqual(vals(a.env.s), [2, 1, 3]);
    assert.deepEqual(vals(a.env.s), vals(b.env.s));
    assert.deepEqual(vals(a.env.A), vals(b.env.A));
    for (const dims of ['2,0,3', '0,2,3', '2,3,0']) {
      const x = await run(`A = zeros(${dims});\nA(:,:,1) = 7;\ns = size(A);`, mode);
      const y = await run(`A = zeros(${dims});\nB = A;\nA(:,:,1) = 7;\ns = size(A);`, mode);
      assert.equal(x.error, null, JSON.stringify(x.error));
      assert.deepEqual(vals(x.env.s), vals(y.env.s), dims);
      assert.deepEqual(vals(x.env.A), vals(y.env.A), dims);
    }
  });

  test(`3-D (${mode}): extensões enormes com outra dimensão vazia não alocam listas de índices`, async () => {
    const r = await run(`
A = zeros(0, 1e9, 2);
p = A(:,:,1);
sp = size(p);
q = A;
q(:,:,1) = [];
sq = size(q);
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.deepEqual(vals(r.env.sp), [0, 1e9]);
    assert.deepEqual(vals(r.env.sq), [0, 1e9]);
    // escrever em A(:,:,1) criaria 1×1e9 elementos: recusado antes de alocar
    const w = await run('A = zeros(0, 1e9, 2);\nA(:,:,1) = 5;', mode);
    assert.equal(w.error?.code, 'matrixTooLarge', JSON.stringify(w.error));
  });

  test(`3-D (${mode}): cat(3, ...) promove a classe com os vazios, como dim 1 e 2`, async () => {
    const r = await run(`
a = class(cat(3, true, false, []));
b = class(cat(3, true, false));
c = isreal(cat(3, [1 2], complex([], [])));
d = size(cat(3, [1 2], [], [3 4]));
`, mode);
    assert.equal(r.error, null, JSON.stringify(r.error));
    assert.equal(r.env.a, 'double');
    assert.equal(r.env.b, 'logical');
    assert.equal(r.env.c, false);
    assert.deepEqual(vals(r.env.d), [1, 2, 2]);
  });
}

test('3-D: resumo do Workspace, literal e gráfico usam as três dimensões', async () => {
  const { summarizeValue } = await import('../assets/js/script/exec/conductor.js');
  const { varInfo, plotKind, valueLiteral } = await import('../experiments/scripts/ws-core.js');
  const A = makeND([2, 3, 4]);
  assert.deepEqual(summarizeValue(A).size, [2, 3, 4]);
  assert.deepEqual(summarizeValue(fromRows([[1, 2], [3, 4]])).size, [2, 2]);
  const info = varInfo({ value: null, summary: summarizeValue(A) });
  assert.equal(info.nd, true);
  assert.equal(plotKind(info), null);
  assert.equal(plotKind(varInfo({ value: { type: 'matrix', rows: 2, cols: 12, dims: [2, 3, 4], re: new Float64Array(24), im: null, logical: false } })), null);
  const lit = valueLiteral({ type: 'matrix', rows: 2, cols: 4, dims: [2, 2, 2], re: Float64Array.from([1, 2, 3, 4, 5, 6, 7, 8]), im: null, logical: false });
  assert.equal(lit.ok, true);
  assert.match(lit.text, /^reshape\(.*, \[2 2 2\]\)$/);
  const back = await run(`A = ${lit.text};\nok = isequal(A, reshape(1:8, 2, 2, 2));`, 'debug');
  assert.equal(back.error, null, JSON.stringify(back.error));
  assert.equal(back.env.ok, true);
});

// Regressões de travamento: extensões enormes com zero elementos não podem alocar nem iterar sobre o tamanho
// "virtual". Cada caso roda em subprocesso com timeout, para um travamento reprovar o teste em vez de prender a suíte.
import { spawnSync } from 'node:child_process';
const HANG_CASES = [
  ['A=zeros(0,1000000,2); B=A(:,:); disp(size(B))', '0 2000000'],
  ['A=zeros(0,1e7,1e7); B=A+1; disp(size(B))', '0 10000000 10000000'],
  ['A=zeros(0,1e7,1e7); B=permute(A,[1 3 2]); disp(size(B))', '0 10000000 10000000'],
  ['A=zeros(0,1e7,1e7); B=cumsum(A,2); disp(size(B))', '0 10000000 10000000'],
  ['A=zeros(0,1e7,1e7); B=cat(3,A,A); disp(size(B))', '0 10000000 20000000'],
  ['A=zeros(0,1e7,1e7); B=sum(A,2); disp(size(B))', '0 1 10000000'],
  ['A=zeros(0,1e7,1e7); disp(size(A(:))); disp(size(squeeze(A))); disp(isequal(A,A.*A))', '0 1\n0 10000000 10000000\n1'],
  ['A=zeros(0,1e7,1e7); A(:,:,2)=[]; A(:)=[]; disp(size(A))', null],
];
for (const [src, expected] of HANG_CASES) {
  test(`sem travar com extensão vazia enorme: ${src}`, () => {
    // exige sucesso e a forma esperada (não só a ausência de timeout); expected null = só termina sem travar
    const code = `import { runScript } from ${JSON.stringify(new URL('./helpers/run-script.mjs', import.meta.url).href)};
const r = await runScript(${JSON.stringify(src)}, { mode: 'fast' }); process.stdout.write(JSON.stringify({ ok: r.ok, err: r.error && r.error.code, text: r.text })); process.exit(0);`;
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 5000, encoding: 'utf8' });
    assert.equal(p.error, undefined, `travou ou falhou: ${p.error && p.error.message}`);
    assert.equal(p.status, 0);
    const out = JSON.parse(p.stdout);
    if (expected === null) return;
    assert.equal(out.err, null, `erro: ${out.err}`);
    assert.equal(out.text.replace(/ +/g, ' ').trim().split('\n').map((l) => l.trim()).join('\n'), expected);
  });
}

// Limite reduzido: sum/prod/mean sobre uma dimensão vazia com saída não vazia acima do limite rejeitam ANTES de alocar o buffer.
import { limits } from '../assets/js/script/runtime/value.js';
for (const src of ['A=zeros(0,200); B=sum(A,1);', 'A=zeros(0,100,2); B=prod(A,1);', 'A=zeros(0,60,2); B=mean(A,1);']) {
  test(`limite reduzido: ${src} rejeita sem alocar o resultado`, async () => {
    const saved = limits.maxElements; const OF = Float64Array; let biggest = 0;
    globalThis.Float64Array = new Proxy(OF, { construct(t, a, n) { if (typeof a[0] === 'number') biggest = Math.max(biggest, a[0]); return Reflect.construct(t, a, n); } });
    limits.maxElements = 100;
    try {
      const r = await runScript(src, { mode: 'fast' });
      assert.equal(r.error?.code, 'matrixTooLarge');
      assert.ok(biggest <= 100, `alocou ${biggest} elementos`);
    } finally { limits.maxElements = saved; globalThis.Float64Array = OF; }
  });
}
