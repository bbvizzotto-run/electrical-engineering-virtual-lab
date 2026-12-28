// Arranjos 3-D no registro de funções do EEVL Scripts. Módulo ESM puro.
//
// Um arranjo 3-D é uma Matrix com `dims` = [d1, d2, d3] (value.js); `rows` = d1 e `cols` = d2·d3 formam a visão
// 2-D desdobrada. Como o código das funções 2-D enxerga só essa visão, callFunction passa por `dispatchND` quando
// algum argumento é 3-D, e cada função cai em uma de quatro classes:
//   - NATIVE: trata `dims` por conta própria (size, ndims, numel, reshape, cat, squeeze, permute, predicados...);
//   - MAP: aplica uma função elemento a elemento e mantém `dims` (abs, sqrt, exp, round, mod, atan2, max(A,B)...);
//   - REDUCE / CUMULATIVE: operam ao longo de uma dimensão (sum, prod, mean, max, min, any, all, cumsum, cumprod,
//     median), fatiando o arranjo em colunas e chamando a mesma implementação 2-D (resultados idênticos);
//   - qualquer outra: erro `ndUnsupported`, com a sugestão de indexar uma página, A(:,:,k).
// Referência: docs/SCRIPT-RUNTIME.md ("Arranjos 3-D").

import { fail } from './errors.js';
import {
  isMatrix, toMatrix, canon, makeMatrix, makeND, setDims, normDims, dimsOf, newReal, MAX_DIMS, toRealScalar,
} from './value.js';
import { entry, numeric, bad } from './fnlib.js';

/** Algum argumento é um arranjo 3-D? */
export function hasND(args) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a !== null && typeof a === 'object' && a.dims) return true;
  }
  return false;
}

const prod = (a) => a.reduce((x, y) => x * y, 1);

/** Funções que tratam arranjos 3-D por conta própria. */
const NATIVE = new Set([
  'size', 'ndims', 'numel', 'length', 'isempty', 'class', 'isa', 'isnumeric', 'isreal', 'isfloat', 'islogical', 'ischar',
  'isscalar', 'reshape', 'cat', 'squeeze', 'permute', 'disp', 'display', 'fprintf', 'sprintf', 'print',
  'zeros', 'ones', 'nan', 'inf', 'rand', 'randn',
]);

/** Um argumento de dados, elemento a elemento; os demais argumentos devem ser escalares ou textos. */
const MAP1 = new Set([
  'abs', 'sign', 'sqrt', 'exp', 'log', 'log2', 'log10', 'log1p', 'expm1', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'sec', 'csc', 'cot', 'floor', 'ceil', 'round', 'fix', 'real', 'imag',
  'conj', 'angle', 'arg', 'isnan', 'isinf', 'isfinite', 'double', 'logical', 'not', 'sind', 'cosd', 'tand', 'deg2rad',
  'rad2deg', 'complexsqrt', 'complexlog', 'gamma', 'erf', 'erfc', 'sinc', 'sign', 'cbrt', 'nthroot', 'realsqrt', 'reallog',
  'db2mag', 'mag2db', 'pow2db', 'db2pow', 'square', 'isreal_elem',
]);

/** Dois argumentos de dados, elemento a elemento, com os mesmos tamanhos 3-D ou escalares. */
const MAP2 = new Set(['mod', 'rem', 'atan2', 'hypot', 'max', 'min', 'power', 'plus', 'minus', 'times', 'rdivide', 'idivide']);

const REDUCE = new Set(['sum', 'prod', 'mean', 'median', 'any', 'all', 'max', 'min']);
const CUMULATIVE = new Set(['cumsum', 'cumprod']);

const isND = (v) => isMatrix(v) && !!v.dims;
const isTextArg = (v) => typeof v === 'string';

/** Dimensões de um arranjo preenchidas com 1 até `n` entradas. */
function padDims(d, n) { const o = d.slice(); while (o.length < n) o.push(1); return o; }

/** Matriz 2-D ou 3-D a partir de dimensões e buffers (classe lógica opcional). */
function fromBuffers(dims, re, im, logical) {
  const d = normDims(dims);
  if (d.length > MAX_DIMS) fail('tooManyDims');
  const m = makeND(d, re, im, logical);
  return canon(m);
}

/** Reaplica `dims` ao resultado de uma função elemento a elemento sobre a visão desdobrada. */
function reattach(res, dims, total) {
  const m = Array.isArray(res) ? res[0] : res;
  if (!isMatrix(m) || m.rows * m.cols !== total) return res;
  const out = makeMatrix(m.rows, m.cols, m.re, m.im, m.logical);
  setDims(out, dims);
  return Array.isArray(res) ? [out, ...res.slice(1)] : out;
}

// ---- fatias ao longo de uma dimensão -------------------------------------------------------------

/** Dimensão padrão: a primeira não unitária. */
function firstNonSingleton(d) {
  const k = d.findIndex((x) => x !== 1);
  return k < 0 ? 1 : k + 1;
}

/** Reorganiza M em uma matriz n × (pre·post) cujas colunas são as fatias ao longo de `dim`. */
function toSlices(M, d, dim) {
  // dim acima do número de dimensões: a dimensão é singleton (n = 1, uma fatia por elemento); nada é construído com o tamanho de dim
  const dd = d.slice();
  const n = dim <= dd.length ? dd[dim - 1] : 1;
  const pre = dim <= dd.length ? prod(dd.slice(0, dim - 1)) : prod(dd);
  const post = dim <= dd.length ? prod(dd.slice(dim)) : 1;
  const X = makeMatrix(n, pre * post, null, M.im ? true : null, M.logical);
  for (let p = 0; p < post && M.re.length > 0; p++) {   // sem elementos, nenhum laço (as extensões podem ser enormes)
    for (let t = 0; t < n; t++) {
      for (let i = 0; i < pre; i++) {
        const src = i + pre * (t + n * p);
        const dst = t + n * (p * pre + i);
        X.re[dst] = M.re[src];
        if (M.im) X.im[dst] = M.im[src];
      }
    }
  }
  return { X, dd, n, pre, post };
}

/** Inverso de toSlices: R tem outN linhas e pre·post colunas. */
function fromSlices(R, dd, dim, pre, post, logical) {
  const outN = R.rows;
  const od = dd.slice();
  if (dim <= od.length) od[dim - 1] = outN;   // acima das dimensões o resultado tem uma linha por fatia (outN = 1)
  const m = makeND(od, null, R.im ? true : null, logical ?? R.logical);
  for (let p = 0; p < post && m.re.length > 0; p++) {
    for (let t = 0; t < outN; t++) {
      for (let i = 0; i < pre; i++) {
        const dst = i + pre * (t + outN * p);
        const src = t + outN * (p * pre + i);
        m.re[dst] = R.re[src];
        if (R.im) m.im[dst] = R.im[src];
      }
    }
  }
  return canon(m);
}

const asMatrix = (v) => toMatrix(v);

function reduceND(name, e, args, want) {
  const M = args[0];
  const d = M.dims;
  let dimArgIdx = 1;
  let tail = [];
  if (name === 'max' || name === 'min') {
    // max(A), max(A, [], dim); max(A, B) é elemento a elemento (MAP2)
    if (args.length === 3) {
      // max(A, [], dim): o segundo argumento tem de ser [] (a mesma regra do caminho 2-D)
      if (!(isMatrix(args[1]) && args[1].rows === 0 && args[1].cols === 0)) bad(name, 'com três argumentos, o segundo deve ser [] (use max(A, [], dim)).');
      dimArgIdx = 2; tail = [makeMatrix(0, 0)];
    } else if (args.length !== 1) fail('ndUnsupported', { name });
  } else if (args.length > 2) fail('ndUnsupported', { name });
  const dim = args.length > dimArgIdx ? toRealScalar(args[dimArgIdx], 'dim') : firstNonSingleton(d);
  if (!Number.isInteger(dim) || dim < 1) bad(name, 'dim deve ser um inteiro positivo.');
  const { X, dd, pre, post } = toSlices(M, d, dim);
  const call = tail.length ? [X, tail[0], 1] : [X, 1];
  const raw = e.fn(call, want);
  const outs = (Array.isArray(raw) ? raw : [raw]).map((o) => {
    const R = asMatrix(o);
    return fromSlices(R, dd, dim, pre, post, R.logical);
  });
  return outs;
}

function cumulativeND(name, e, args, want) {
  const M = args[0];
  if (args.length > 2) fail('ndUnsupported', { name });
  const d = M.dims;
  const dim = args.length > 1 ? toRealScalar(args[1], 'dim') : firstNonSingleton(d);
  if (!Number.isInteger(dim) || dim < 1) bad(name, 'dim deve ser um inteiro positivo.');
  const { X, dd, pre, post } = toSlices(M, d, dim);
  const raw = e.fn([X, 1], want);
  return (Array.isArray(raw) ? raw : [raw]).map((o) => fromSlices(asMatrix(o), dd, dim, pre, post));
}

/**
 * Chamada de uma função do registro com algum argumento 3-D. `e` é a entrada; `want` o número de saídas.
 * Devolve o array de saídas, ou null quando a função trata 3-D por conta própria (o chamador segue o caminho normal).
 */
export function dispatchND(e, args, want) {
  const name = e.name;
  if (NATIVE.has(name)) return null;
  if (name === 'isvector' || name === 'isrow' || name === 'iscolumn' || name === 'issquare') return [false];
  if (name === 'ismatrix') return [false];   // como o MATLAB: só valores 2-D
  if (name === 'isequal') return [isequalND(args)];
  if (MAP2.has(name) && args.length === 2 && args.every((a) => !isTextArg(a))) {
    const A = isND(args[0]) ? args[0] : null;
    const B = isND(args[1]) ? args[1] : null;
    const ref = A || B;
    const sameOrScalar = (x) => !isND(x) || x.dims.every((v, i) => v === ref.dims[i]);
    const scalarLike = (x) => !isND(x) && (typeof x === 'number' || typeof x === 'boolean' || (isMatrix(x) && x.rows * x.cols === 1));
    if ((!A || scalarLike(args[0]) || sameOrScalar(args[0])) && (!B || scalarLike(args[1]) || sameOrScalar(args[1]))
      && args.every((x) => isND(x) || scalarLike(x))) {
      const res = e.fn(args.map((x) => (isND(x) ? stripDims(x) : x)), want);
      return [].concat(reattach(res, ref.dims, ref.rows * ref.cols));
    }
    fail('ndUnsupported', { name });
  }
  if (REDUCE.has(name) && isND(args[0]) && !args.slice(1).some(isND)) return reduceND(name, e, args, want);
  if (CUMULATIVE.has(name) && isND(args[0]) && !args.slice(1).some(isND)) return cumulativeND(name, e, args, want);
  if (MAP1.has(name) && isND(args[0]) && !args.slice(1).some(isND)) {
    const A = args[0];
    const res = e.fn([stripDims(A), ...args.slice(1)], want);
    return [].concat(reattach(res, A.dims, A.rows * A.cols));
  }
  return fail('ndUnsupported', { name });
}

/** isequal com arranjos 3-D: mesmas dimensões e mesmos elementos (NaN ≠ NaN, como no MATLAB). */
function isequalND(args) {
  if (!args.every((a) => typeof a === 'number' || typeof a === 'boolean' || isMatrix(a))) return false;
  const ms = args.map((a) => toMatrix(a));
  const d0 = dimsOf(ms[0]);
  for (const m of ms) {
    const d = dimsOf(m);
    if (d.length !== d0.length || d.some((x, i) => x !== d0[i])) return false;
    for (let k = 0; k < m.re.length; k++) {
      if (m.re[k] !== ms[0].re[k]) return false;
      if ((m.im ? m.im[k] : 0) !== (ms[0].im ? ms[0].im[k] : 0)) return false;
    }
  }
  return true;
}

/** Visão 2-D (desdobrada) de um arranjo 3-D, sem copiar os dados. */
function stripDims(A) {
  const m = makeMatrix(A.rows, A.cols, A.re, A.im, A.logical);
  return m;
}

// ---- funções nativas: squeeze e permute ----------------------------------------------------------

function squeeze(args) {
  const A = args[0];
  if (!isND(A)) return [A];
  const d = A.dims.filter((x) => x !== 1);
  while (d.length < 2) d.push(1);
  // MATLAB: squeeze de 1×n×p dá n×p; de n×1×p dá n×p; de n×p×1 já é 2-D
  const out = makeND(d, A.re.slice(), A.im ? A.im.slice() : null, A.logical);
  return [canon(out)];
}

function permute(args) {
  const A = args[0];
  const P = numeric(args[1], 'permute');
  if (P.im) bad('permute', 'a ordem das dimensões deve ser real.');
  const order = Array.from(P.re);
  if (order.length < 2 || order.length > MAX_DIMS) {
    if (order.length > MAX_DIMS && order.slice(MAX_DIMS).every((x, i) => x === MAX_DIMS + i + 1)) order.length = MAX_DIMS;
    else bad('permute', `a ordem deve ser uma permutação de 1:n com n entre 2 e ${MAX_DIMS}.`);
  }
  const n = order.length;
  const sorted = order.slice().sort((x, y) => x - y);
  if (!sorted.every((x, i) => x === i + 1)) bad('permute', 'a ordem deve ser uma permutação de 1:n, sem repetições.');
  const M = numeric(A, 'permute');
  const d0 = padDims(dimsOf(M), n);
  if (d0.length > n) bad('permute', 'a ordem deve citar todas as dimensões do arranjo.');
  const nd = order.map((o) => d0[o - 1]);
  const total = prod(d0);
  const out = makeND(nd, null, M.im ? true : null, M.logical);
  if (total === 0) return [canon(out)];
  const st = [1];
  for (let j = 1; j < n; j++) st.push(st[j - 1] * d0[j - 1]);
  const ost = order.map((o) => st[o - 1]);
  const dn = padDims(nd, 3);
  const so = padDims(ost, 3).map((x, i) => (i < ost.length ? x : 0));
  let k = 0;
  for (let c = 0; c < dn[2]; c++) {
    for (let j = 0; j < dn[1]; j++) {
      for (let i = 0; i < dn[0]; i++, k++) {
        const src = i * so[0] + j * so[1] + c * so[2];
        out.re[k] = M.re[src];
        if (M.im) out.im[k] = M.im[src];
      }
    }
  }
  if (k !== total) bad('permute', 'tamanho inconsistente.');
  return [canon(out)];
}

/** cat(3, A, B, ...) e cat(dim, ...) com arranjos 3-D. */
export function catND(dim, values) {
  const all = values.map((v) => numeric(v, 'cat'));
  const mats = all.filter((m) => !(m.rows === 0 && m.cols === 0 && !m.dims));   // [] some do resultado, mas conta na promoção de classe
  if (mats.length === 0) return makeMatrix(0, 0);
  if (dim > MAX_DIMS) fail('tooManyDims');
  const ds = mats.map((m) => padDims(dimsOf(m), MAX_DIMS));
  const ref = ds[0];
  for (const d of ds) {
    for (let j = 0; j < MAX_DIMS; j++) {
      if (j !== dim - 1 && d[j] !== ref[j]) fail('concatMismatch', { dir: dim === 1 ? 'v' : 'h', a: ref[j], b: d[j] });
    }
  }
  const od = ref.slice();
  od[dim - 1] = ds.reduce((s, d) => s + d[dim - 1], 0);
  const complex = all.some((m) => m.im);
  const logical = all.every((m) => m.logical);
  const out = makeND(od, null, complex ? true : null, logical);
  const pre = prod(od.slice(0, dim - 1));
  const post = prod(od.slice(dim));
  const outN = od[dim - 1];
  if (out.re.length === 0) return canon(out);   // sem elementos: nada a copiar
  let at = 0;
  for (let q = 0; q < mats.length; q++) {
    const m = mats[q];
    const n = ds[q][dim - 1];
    if (m.re.length === 0) { at += n; continue; }
    for (let p = 0; p < post; p++) {
      for (let t = 0; t < n; t++) {
        for (let i = 0; i < pre; i++) {
          const src = i + pre * (t + n * p);
          const dst = i + pre * (at + t + outN * p);
          out.re[dst] = m.re[src];
          if (complex) out.im[dst] = m.im ? m.im[src] : 0;
        }
      }
    }
    at += n;
  }
  return canon(out);
}

export const ENTRIES = [
  entry({
    name: 'squeeze', fn: squeeze, retKind: 'sameAsInput', onComplex: 'sameAsInput',
    doc: 'Remove as dimensões de tamanho 1 de um arranjo 3-D: squeeze(P(1,1,:)) dá um vetor coluna.', example: 'squeeze(ones(1,1,4))',
  }),
  entry({
    name: 'permute', fn: permute, minIn: 2, maxIn: 2, retKind: 'sameAsInput', onComplex: 'sameAsInput',
    doc: 'Reordena as dimensões: permute(A, [2 1 3]) troca linhas e colunas de cada página.', example: 'permute(ones(2,3,4), [3 1 2])',
  }),
];
