// Function Registry do EEVL Scripts: funções que recebem função (handle): ode45, ode23, fzero, fsolve, integral, fminsearch, fminbnd,
// particleswarm.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Valor função (contrato do tradutor): { type: 'function', name, text, call, callSync(args, nargout) → array de saídas }.
// Aqui só se usa `callSync(args, 1)[0]`; ScriptErrors lançados pela função do usuário atravessam os algoritmos
// sem alteração. Erros dos algoritmos do core (RangeError/TypeError/Error) viram `badArgument` com a mensagem original.
// fzero, fminsearch, fminbnd e particleswarm também têm `steps(args)` (gerador que pede cada avaliação a quem chama): o tradutor usa esse caminho
// para esperar uma função objetivo que simula (`simulate`; translate/support.js callSteps e callStepsAsync).
//
// Assinaturas (sem structs na v1: opções vão como pares nome/valor no fim, sem diferenciar maiúsculas):
//   [t, y] = ode45(f, tspan, y0, 'RelTol', v, 'AbsTol', v|vetor, 'InitialStep', v, 'MaxStep', v, 'Refine', k)
//   [t, y] = ode23(f, tspan, y0, ...)          mesmas opções
//   [x, fval, exitflag] = fzero(f, x0, 'TolX', v, 'MaxIter', v, 'MaxFunEvals', v)
//   [x, fval, exitflag] = fsolve(f, x0, 'TolFun', v, 'TolX', v, 'MaxIter', v, 'DiffType', t, 'LineSearch', b, 'Jacobian', J)
//   [q, errbnd] = integral(f, a, b, 'AbsTol', v, 'RelTol', v)
//   [x, fval, exitflag] = fminsearch(f, x0, 'TolX', v, 'TolFun', v, 'MaxIter', v, 'MaxFunEvals', v)
//   [x, fval, exitflag] = fminbnd(f, x1, x2, 'TolX', v, 'MaxIter', v, 'MaxFunEvals', v)
//   [x, fval, exitflag, output] = particleswarm(f, nvars, lb, ub, 'SwarmSize', v, 'MaxIterations', v, ...)
//
// Divergências deliberadas em relação ao MATLAB / Octave 8.4:
//  1. Opções como pares nome/valor (ou omitidas), não como struct (optimset/odeset não existem). Nomes desconhecidos
//     dão `badArgument`. Sem `Events`, `Mass`, `OutputFcn`, `Display`.
//  2. ode45/ode23: f(t, y) recebe t escalar e y COLUNA (escalar se há 1 componente) e pode devolver coluna ou
//     linha com o mesmo número de elementos. Saída [t, y]: t coluna, y com uma linha por instante (m×n). Com uma só
//     saída pedida devolve t (o MATLAB devolveria uma struct `sol`). Os passos vêm do core (core/ode.js), que segue
//     o ode45/ode23 do MATLAB: com tspan de 2 elementos o número de pontos de saída coincide com o do Octave só
//     aproximadamente (ver os testes), com ≥ 3 instantes a saída é exatamente neles.
//  3. fzero: x0 escalar ou [a b]; devolve [x, fval, exitflag] (sem a 4ª saída `output`). exitflag 1 raiz, 0 limite de
//     iterações/avaliações, -5 provável polo (o Octave devolve sempre 1). Sem mudança de sinal, `badArgument`.
//  4. integral: usa a quadratura de Simpson adaptativa do core (core/numeric.js quad), não a de Gauss–Kronrod do MATLAB:
//     RelTol 1e-8 e AbsTol 1e-10 por padrão (o MATLAB usa 1e-6 e 1e-10). f é chamada com ESCALARES, um ponto por vez
//     (não precisa ser vetorizada; o MATLAB a chama com vetores). Limites infinitos são aceitos por mudança de
//     variável e supõem que f decai (o valor em ±Inf é tomado como 0). Singularidades nos extremos (1/sqrt(x) em 0) dão
//     erro; use um extremo ligeiramente deslocado. Não convergir emite um aviso e devolve a melhor estimativa.
//     errbnd é a estimativa de erro do core. Sem 'ArrayValued', 'Waypoints' nem integrando complexo.
//  5. fminsearch: o core não tem Nelder–Mead (só BFGS); este módulo traz o simplex do MATLAB (fminsearch.m: simplex inicial
//     com +5% por coordenada, ρ=1, χ=2, ψ=½, σ=½; TolX = TolFun = 1e-4, MaxIter = MaxFunEvals = 200·n). O Octave usa outro
//     algoritmo (nmsmax): os resultados coincidem só até a tolerância (~1e-4), não dígito a dígito. f recebe x com o mesmo
//     formato de x0. exitflag 1 convergiu, 0 limite atingido.
//  6. fminbnd: método de Brent (seção áurea + parábola) do core (core/solvers.js fminbnd), o algoritmo do fminbnd.m do
//     MATLAB, com TolX 1e-4, MaxIter 500 e MaxFunEvals 500 (o Octave usa outros padrões, como TolX 1e-8; os resultados
//     coincidem só até a tolerância, por isso as comparações usam TolX explícito). f é chamada com escalares reais, nunca
//     nos extremos; mínimo na fronteira dá x a cerca de TolX dela. Mínimo LOCAL. x1 > x2 é `badArgument`. Sem a 4ª saída
//     `output` nem opções em struct (como as demais funções deste módulo).
//  7. particleswarm: core/particle-swarm.js. Não reproduz os sorteios do MATLAB (o gerador é o de rand; use rng antes para repetir).
//     lb e ub são obrigatórios e finitos (escalar vale para todas as variáveis). f recebe x em LINHA. Uma simulação que falha
//     (evlmFailed, evlmInvalid) ou um custo NaN torna a partícula inviável e a busca continua; se todas as do enxame inicial falham, o
//     erro da primeira aparece. Os demais erros param o script. exitflag -2 = nenhum ponto viável. Sem HybridFcn, OutputFcn, Display,
//     UseVectorized nem optimoptions.
//
// Metadados do registro: pure false (chamam código do usuário, que pode ter efeitos, p.ex. disp), retClass
// 'alwaysReal', onComplex 'n/a' (argumentos numéricos reais; complexo é erro).

import { ScriptError } from './errors.js';
import { makeMatrix, canon, toRealScalar } from './value.js';
import { numeric, bad, entry } from './fnlib.js';
import { emitWarning, getSession } from './io.js';
import { ode45 as coreOde45, ode23 as coreOde23 } from '../../core/ode.js';
import { fzeroSteps, fsolve as coreFsolve, fminbndSteps, driveSteps } from '../../core/solvers.js';
import { quad as coreQuad } from '../../core/numeric.js';
import { particleSwarmSteps, SWARM_MAX_ELEMENTS } from '../../core/particle-swarm.js';
import { nextUniform } from './fn-env.js';
import { scalarStruct } from './struct.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry({ pure: false, onComplex: 'n/a', retClass: 'alwaysReal', maxIn: Infinity, ...e }));

// ---- utilidades --------------------------------------------------------------------------------

function needFn(v, name, which = 'o primeiro argumento') {
  if (!v || typeof v !== 'object' || v.type !== 'function' || typeof v.callSync !== 'function') {
    bad(name, `${which} deve ser uma função (por exemplo @(x) x.^2 ou @sin).`);
  }
  return v;
}

/** Executa um algoritmo do core convertendo seus erros; ScriptError (da função do usuário) passa intacto. */
function guarded(name, thunk) {
  try {
    return thunk();
  } catch (e) {
    if (e instanceof ScriptError) throw e;
    if (e instanceof Error) return bad(name, e.message);
    throw e;
  }
}

function realVector(v, name, what) {
  const M = numeric(v, name);
  if (M.im) bad(name, `${what} deve ser real.`);
  return Array.from(M.re);
}

/** Matriz real como array de linhas. */
function realRows(v, name, what) {
  const M = numeric(v, name);
  if (M.im) bad(name, `${what} deve ser real.`);
  return Array.from({ length: M.rows }, (_, i) => Array.from({ length: M.cols }, (_, j) => M.re[j * M.rows + i]));
}

/** Valor de retorno da função do usuário como número real. */
function realOut(res, name) {
  if (res === undefined) return bad(name, 'a função não devolveu valor.');
  return toRealScalar(res, `valor da função em ${name}`);
}

// ---- avaliação pedida a quem chama (fzero, fminsearch, fminbnd) ------------------------------------------------------
// Os três rodam como gerador: a entrada do registro tem `steps(args)`, que rende cada avaliação como {fn, args} e recebe a primeira
// saída da função. `fn` conduz o gerador chamando a função direto (callSync); o tradutor usa `steps` quando a função pode esperar uma
// simulação (simulate dentro da função objetivo): translate/support.js callSteps (depuração) e callStepsAsync (rápido).

/** Roda um algoritmo-gerador do core pedindo f(argOf(x)) a quem chama; os erros do algoritmo viram erro da função (como guarded). */
function* evaluating(name, steps, f, argOf) {
  let r = guarded(name, () => steps.next());
  while (!r.done) {
    const out = yield { fn: f, args: [argOf(r.value)] };
    const y = realOut(out, name);
    r = guarded(name, () => steps.next(y));
  }
  return r.value;
}

/** Conduz o gerador `steps` de uma entrada chamando cada função pedida de forma síncrona. */
export function runStepsSync(it) {
  let r = it.next();
  while (!r.done) {
    const { fn, args, batch } = r.value;
    if (batch) r = it.next(Object.assign(batch.map((a) => attempt(() => fn.callSync(a, 1)[0])), { serial: { option: true } }));
    else r = it.next(fn.callSync(args, 1)[0]);
  }
  return r.value;
}

// Um pedido de lote, {fn, batch: [args, ...]} (particleswarm), recebe um resultado por ponto, na ordem: {value} ou, quando a simulação
// daquele ponto falhou, {error}. Só a falha de simulação vira resultado; qualquer outro erro atravessa e para o script.
const SIMULATION_FAILURES = new Set(['evlmFailed', 'evlmInvalid']);
/** {error} de uma simulação que falhou num ponto do lote; os demais erros são lançados de novo. */
export function failedPoint(error) {
  if (error instanceof ScriptError && SIMULATION_FAILURES.has(error.code)) return { error };
  throw error;
}
function attempt(f) {
  try { return { value: f() }; } catch (e) { return failedPoint(e); }
}

/** Pares nome/valor → objeto com as chaves canônicas. `spec`: nome minúsculo → { key, vector? }. */
function parseOptions(args, name, spec) {
  if (args.length % 2 !== 0) bad(name, 'as opções devem vir em pares nome/valor.');
  const out = {};
  for (let k = 0; k < args.length; k += 2) {
    if (typeof args[k] !== 'string') bad(name, 'o nome de cada opção deve ser um texto.');
    const s = spec[args[k].toLowerCase()];
    if (!s) bad(name, `opção '${args[k]}' desconhecida (opções: ${Object.values(spec).map((x) => x.key).join(', ')}).`);
    const v = args[k + 1];
    if (s.matrix) { out[s.key] = realRows(v, name, s.key); continue; }
    if (s.flag) { out[s.key] = toRealScalar(v, s.key) !== 0; continue; }
    out[s.key] = s.vector ? (numel(v) === 1 && !s.array ? realOut(v, name) : realVector(v, name, s.key)) : toRealScalar(v, s.key);
  }
  return out;
}
const numel = (v) => (typeof v === 'number' || typeof v === 'boolean' ? 1 : v && v.rows !== undefined ? v.rows * v.cols : 1);

const column = (arr) => canon(makeMatrix(arr.length, 1, Float64Array.from(arr)));

// ---- ode45 / ode23 -----------------------------------------------------------------------------

const ODE_OPTS = {
  reltol: { key: 'RelTol' }, abstol: { key: 'AbsTol', vector: true }, initialstep: { key: 'InitialStep' },
  maxstep: { key: 'MaxStep' }, refine: { key: 'Refine' },
};

function odeFn(core, name) {
  return (args) => {
    const f = needFn(args[0], name);
    const tspan = realVector(args[1], name, 'tspan');
    const y0 = realVector(args[2], name, 'y0');
    const opts = parseOptions(args.slice(3), name, ODE_OPTS);
    const n = y0.length;
    const rhs = (t, y) => {
      const yArg = n === 1 ? y[0] : column(y);
      const res = f.callSync([t, yArg], 1)[0];
      if (res === undefined) bad(name, 'a função não devolveu valor.');
      const M = numeric(res, name);
      if (M.im) bad(name, 'a função deve devolver valores reais.');
      if (M.rows * M.cols !== n) bad(name, `a função devolveu ${M.rows * M.cols} elemento(s), mas y0 tem ${n}.`);
      return Array.from(M.re);
    };
    const r = guarded(name, () => core(rhs, tspan, n === 1 ? y0[0] : y0, opts));
    const m = r.t.length;
    const Y = new Float64Array(m * n);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) Y[j * m + i] = r.y[i][j];
    return [column(r.t), canon(makeMatrix(m, n, Y))];
  };
}

const ODE_DOC = (m, b) => `[t, y] = ${m}(f, tspan, y0): resolve y' = f(t, y) com ${b} de passo adaptativo. f(t, y) recebe t escalar e y coluna; `
  + 'y devolve uma linha por instante. Opções em pares: "RelTol", "AbsTol", "InitialStep", "MaxStep", "Refine".';
add({
  name: 'ode45', fn: odeFn(coreOde45, 'ode45'), minIn: 3, maxOut: 2,
  doc: ODE_DOC('ode45', 'Dormand–Prince 5(4)'), example: '[t, y] = ode45(@(t, y) -2*y, [0 1], 1)',
});
add({
  name: 'ode23', fn: odeFn(coreOde23, 'ode23'), minIn: 3, maxOut: 2,
  doc: ODE_DOC('ode23', 'Bogacki–Shampine 3(2)'), example: '[t, y] = ode23(@(t, y) -2*y, [0 1], 1)',
});

// ---- fzero -------------------------------------------------------------------------------------

const FZERO_OPTS = { tolx: { key: 'TolX' }, maxiter: { key: 'MaxIter' }, maxfunevals: { key: 'MaxFunEvals' } };

function* fzeroGen(args) {
  const f = needFn(args[0], 'fzero');
  const x0v = realVector(args[1], 'fzero', 'x0');
  if (x0v.length !== 1 && x0v.length !== 2) bad('fzero', 'x0 deve ser um escalar ou um intervalo [a b].');
  const opts = parseOptions(args.slice(2), 'fzero', FZERO_OPTS);
  const r = yield* evaluating('fzero', fzeroSteps(x0v.length === 1 ? x0v[0] : x0v, opts), f, (x) => x);
  return [r.x, r.fval, r.exitflag];
}
add({
  name: 'fzero', fn: (args) => runStepsSync(fzeroGen(args)), steps: fzeroGen, minIn: 2, maxOut: 3,
  doc: '[x, fval, exitflag] = fzero(f, x0): raiz de f(x) = 0 (Brent–Dekker) a partir de um ponto x0 ou de um intervalo [a b] com mudança de sinal. Opções em pares: "TolX", "MaxIter", "MaxFunEvals".',
  example: '[x, fval] = fzero(@(x) cos(x) - x, 0.5)',
});

// ---- fsolve ------------------------------------------------------------------------------------

function fsolveFn(args) {
  const f = needFn(args[0], 'fsolve');
  const X0 = numeric(args[1], 'fsolve');
  if (X0.im) bad('fsolve', 'x0 deve ser real.');
  const x0 = Array.from(X0.re);
  if (x0.length === 0) bad('fsolve', 'x0 não pode ser vazio.');
  const { rows, cols } = X0;
  const shapeX = (x) => (x.length === 1 ? x[0] : canon(makeMatrix(rows, cols, Float64Array.from(x))));
  let fRows = rows, fCols = cols;
  const fun = (x) => {
    const res = f.callSync([shapeX(x)], 1)[0];
    if (res === undefined) bad('fsolve', 'a função não devolveu valor.');
    const M = numeric(res, 'fsolve');
    if (M.im) bad('fsolve', 'a função deve devolver valores reais.');
    if (M.rows * M.cols !== x0.length) bad('fsolve', `a função deve devolver ${x0.length} componente(s), mas devolveu ${M.rows * M.cols}.`);
    fRows = M.rows; fCols = M.cols;
    return Array.from(M.re);
  };
  const opts = {};
  const rest = args.slice(2);
  if (rest.length % 2 !== 0) bad('fsolve', 'as opções devem vir em pares nome/valor.');
  for (let k = 0; k < rest.length; k += 2) {
    if (typeof rest[k] !== 'string') bad('fsolve', 'o nome de cada opção deve ser um texto.');
    const key = rest[k].toLowerCase();
    const v = rest[k + 1];
    if (key === 'tolfun') opts.tolFun = toRealScalar(v, 'TolFun');
    else if (key === 'tolx') opts.tolX = toRealScalar(v, 'TolX');
    else if (key === 'maxiter') opts.maxIter = toRealScalar(v, 'MaxIter');
    else if (key === 'difftype') {
      if (typeof v !== 'string' || !['forward', 'central'].includes(v.toLowerCase())) bad('fsolve', 'DiffType deve ser "forward" ou "central".');
      opts.diffType = v.toLowerCase();
    } else if (key === 'linesearch') opts.lineSearch = Boolean(toRealScalar(v, 'LineSearch'));
    else if (key === 'jacobian') {
      const j = needFn(v, 'fsolve', 'a opção Jacobian');
      opts.jacobian = (x) => {
        const res = j.callSync([shapeX(x)], 1)[0];
        if (res === undefined) bad('fsolve', 'a função Jacobian não devolveu valor.');
        const M = numeric(res, 'fsolve');
        if (M.im || M.rows !== x0.length || M.cols !== x0.length) bad('fsolve', `Jacobian deve devolver uma matriz real ${x0.length}×${x0.length}.`);
        return Array.from({ length: M.rows }, (_, i) => Array.from({ length: M.cols }, (_, j2) => M.re[j2 * M.rows + i]));
      };
    } else bad('fsolve', `opção '${rest[k]}' desconhecida (opções: TolFun, TolX, MaxIter, DiffType, LineSearch, Jacobian).`);
  }
  const r = guarded('fsolve', () => coreFsolve(fun, x0, opts));
  const shapeF = (v) => (v.length === 1 ? v[0] : canon(makeMatrix(fRows, fCols, Float64Array.from(v))));
  return [shapeX(r.x), shapeF(r.fval), r.exitflag];
}
add({
  name: 'fsolve', fn: fsolveFn, minIn: 2, maxOut: 3,
  doc: '[x, fval, exitflag] = fsolve(f, x0): resolve o sistema não linear F(x) = 0 por Newton–Raphson. x mantém o formato de x0 e fval o formato devolvido por f. Opções em pares: "TolFun", "TolX", "MaxIter", "DiffType", "LineSearch", "Jacobian".',
  example: '[x, fval] = fsolve(@(x) [x(1)^2 + x(2)^2 - 5; x(1) - x(2) - 1], [1.5; 0.5])',
});

// ---- integral ----------------------------------------------------------------------------------

const INTEGRAL_OPTS = { abstol: { key: 'epsAbs' }, reltol: { key: 'epsRel' } };

/** Integrando em [0, 1] equivalente a ∫ f sobre limites possivelmente infinitos (extremos de t valem 0). */
function transformed(g, a, b) {
  const safe = (v) => (Number.isFinite(v) ? v : 0);
  if (Number.isFinite(a) && Number.isFinite(b)) return { h: g, lo: a, hi: b };
  if (Number.isFinite(a)) return { h: (t) => (t >= 1 ? 0 : safe(g(a + t / (1 - t)) / ((1 - t) * (1 - t)))), lo: 0, hi: 1 };
  if (Number.isFinite(b)) return { h: (t) => (t >= 1 ? 0 : safe(g(b - t / (1 - t)) / ((1 - t) * (1 - t)))), lo: 0, hi: 1 };
  return {
    h: (t) => (Math.abs(t) >= 1 ? 0 : safe(g(t / (1 - t * t)) * (1 + t * t) / ((1 - t * t) * (1 - t * t)))), lo: -1, hi: 1,
  };
}

function integralFn(args) {
  const f = needFn(args[0], 'integral');
  let a = toRealScalar(args[1], 'a');
  let b = toRealScalar(args[2], 'b');
  const opts = parseOptions(args.slice(3), 'integral', INTEGRAL_OPTS);
  if (Number.isNaN(a) || Number.isNaN(b)) bad('integral', 'os limites não podem ser NaN.');
  if (a === b) return [0, 0];
  let sign = 1;
  if (a > b) { [a, b] = [b, a]; sign = -1; }
  const g = (x) => realOut(f.callSync([x], 1)[0], 'integral');
  const { h, lo, hi } = transformed(g, a, b);
  const r = guarded('integral', () => coreQuad(h, lo, hi, opts));
  if (!r.converged) emitWarning('integral: a tolerância não foi atingida; o resultado pode ser impreciso.', 'EEVL:integral:tolerance');
  return [sign * r.value, r.error];
}
add({
  name: 'integral', fn: integralFn, minIn: 3, maxOut: 2,
  doc: '[q, errbnd] = integral(f, a, b): integral definida (Simpson adaptativo). f é chamada com escalares; a e b podem ser ±Inf se f decai. Opções em pares: "AbsTol", "RelTol".',
  example: 'integral(@(x) x.^2, 0, 1)',
});

// ---- fminsearch (Nelder–Mead, como o fminsearch.m do MATLAB) -----------------------------------

const FMIN_OPTS = { tolx: { key: 'TolX' }, tolfun: { key: 'TolFun' }, maxiter: { key: 'MaxIter' }, maxfunevals: { key: 'MaxFunEvals' } };
const EPS = 2.220446049250313e-16;

/** Simplex de Nelder–Mead. fun(arrayDeNúmeros) → número. Devolve { x, fval, exitflag, iterations, funcCount }. */
export function nelderMead(fun, x0, opts) { return driveSteps(nelderMeadSteps(x0, opts), fun); }

/** Nelder–Mead como gerador (como fzeroSteps em core/solvers.js): rende cada ponto (array novo) e recebe o valor da função nele. */
export function* nelderMeadSteps(x0, { TolX = 1e-4, TolFun = 1e-4, MaxIter, MaxFunEvals } = {}) {
  const n = x0.length;
  const maxIter = MaxIter ?? 200 * n;
  const maxFun = MaxFunEvals ?? 200 * n;
  const rho = 1, chi = 2, psi = 0.5, sigma = 0.5;
  let funcCount = 0;
  const F = function* (x) { funcCount++; return yield x.slice(); };
  let v = [x0.slice()];
  let fv = [yield* F(x0)];
  for (let j = 0; j < n; j++) {
    const y = x0.slice();
    y[j] = y[j] !== 0 ? 1.05 * y[j] : 0.00025;
    v.push(y);
    fv.push(yield* F(y));
  }
  const sortSimplex = () => {
    const idx = fv.map((_, i) => i).sort((p, q) => (fv[p] - fv[q]) || (p - q)); // estável; NaN vai para o fim
    const fvs = idx.map((i) => fv[i]);
    const vs = idx.map((i) => v[i]);
    fv = fvs; v = vs;
  };
  sortSimplex();
  let iter = 0;
  const comb = (a, p, q) => a.map((xa, i) => (1 + p) * xa - p * q[i]); // (1+p)·a − p·q
  while (funcCount < maxFun && iter < maxIter) {
    let dF = 0, dX = 0;
    for (let k = 1; k <= n; k++) {
      dF = Math.max(dF, Math.abs(fv[0] - fv[k]));
      for (let i = 0; i < n; i++) dX = Math.max(dX, Math.abs(v[k][i] - v[0][i]));
    }
    if (dF <= Math.max(TolFun, 10 * EPS * Math.abs(fv[0])) && dX <= Math.max(TolX, 10 * EPS * Math.max(...v[0].map(Math.abs)))) break;
    const xbar = v[0].map((_, i) => { let s = 0; for (let k = 0; k < n; k++) s += v[k][i]; return s / n; });
    const last = v[n];
    const xr = comb(xbar, rho, last);
    const fxr = yield* F(xr);
    let shrink = false;
    if (fxr < fv[0]) {
      const xe = comb(xbar, rho * chi, last);
      const fxe = yield* F(xe);
      if (fxe < fxr) { v[n] = xe; fv[n] = fxe; } else { v[n] = xr; fv[n] = fxr; }
    } else if (fxr < fv[n - 1]) {
      v[n] = xr; fv[n] = fxr;
    } else if (fxr < fv[n]) {
      const xc = comb(xbar, psi * rho, last);
      const fxc = yield* F(xc);
      if (fxc <= fxr) { v[n] = xc; fv[n] = fxc; } else shrink = true;
    } else {
      const xcc = xbar.map((xb, i) => (1 - psi) * xb + psi * last[i]);
      const fxcc = yield* F(xcc);
      if (fxcc < fv[n]) { v[n] = xcc; fv[n] = fxcc; } else shrink = true;
    }
    if (shrink) {
      for (let k = 1; k <= n; k++) {
        v[k] = v[k].map((xk, i) => v[0][i] + sigma * (xk - v[0][i]));
        fv[k] = yield* F(v[k]);
      }
    }
    sortSimplex();
    iter++;
  }
  return { x: v[0], fval: fv[0], exitflag: funcCount < maxFun && iter < maxIter ? 1 : 0, iterations: iter, funcCount };
}

function* fminsearchGen(args) {
  const f = needFn(args[0], 'fminsearch');
  const X0 = numeric(args[1], 'fminsearch');
  if (X0.im) bad('fminsearch', 'x0 deve ser real.');
  const x0 = Array.from(X0.re);
  if (x0.length === 0) bad('fminsearch', 'x0 não pode ser vazio.');
  const opts = parseOptions(args.slice(2), 'fminsearch', FMIN_OPTS);
  const { rows, cols } = X0;
  const shape = (x) => (x.length === 1 ? x[0] : canon(makeMatrix(rows, cols, Float64Array.from(x))));
  const r = yield* evaluating('fminsearch', nelderMeadSteps(x0, opts), f, shape);
  return [shape(r.x), r.fval, r.exitflag];
}
add({
  name: 'fminsearch', fn: (args) => runStepsSync(fminsearchGen(args)), steps: fminsearchGen, minIn: 2, maxOut: 3,
  doc: '[x, fval, exitflag] = fminsearch(f, x0): mínimo local sem derivadas (simplex de Nelder–Mead). f recebe x com o formato de x0. Opções em pares: "TolX", "TolFun", "MaxIter", "MaxFunEvals".',
  example: '[x, fval] = fminsearch(@(x) (x(1)-1)^2 + (x(2)-2)^2, [0 0])',
});

// ---- fminbnd (Brent: seção áurea + interpolação parabólica) --------------------------------------

const FMINBND_OPTS = { tolx: { key: 'TolX' }, maxiter: { key: 'MaxIter' }, maxfunevals: { key: 'MaxFunEvals' } };

function* fminbndGen(args) {
  const f = needFn(args[0], 'fminbnd');
  const x1 = toRealScalar(args[1], 'x1');
  const x2 = toRealScalar(args[2], 'x2');
  const opts = parseOptions(args.slice(3), 'fminbnd', FMINBND_OPTS);
  const r = yield* evaluating('fminbnd', fminbndSteps(x1, x2, opts), f, (x) => x);
  return [r.x, r.fval, r.exitflag];
}
add({
  name: 'fminbnd', fn: (args) => runStepsSync(fminbndGen(args)), steps: fminbndGen, minIn: 3, maxOut: 3,
  doc: '[x, fval, exitflag] = fminbnd(f, x1, x2): mínimo local de f(x) no intervalo [x1, x2] (Brent: seção áurea e parábola). f nunca é avaliada nos extremos. Opções em pares: "TolX" (1e-4), "MaxIter", "MaxFunEvals".',
  example: '[x, fval] = fminbnd(@(x) (x - 2).^2, 0, 5)',
});

// ---- particleswarm (PSO com limites) -------------------------------------------------------------------------------------

const PSO_OPTS = {
  swarmsize: { key: 'SwarmSize' }, maxiterations: { key: 'MaxIterations' }, maxstalliterations: { key: 'MaxStallIterations' },
  functiontolerance: { key: 'FunctionTolerance' }, inertiarange: { key: 'InertiaRange', vector: true, array: true },
  selfadjustmentweight: { key: 'SelfAdjustmentWeight' }, socialadjustmentweight: { key: 'SocialAdjustmentWeight' },
  minneighborsfraction: { key: 'MinNeighborsFraction' }, objectivelimit: { key: 'ObjectiveLimit' }, maxtime: { key: 'MaxTime' },
  initialswarmmatrix: { key: 'InitialSwarmMatrix', matrix: true }, useparallel: { key: 'UseParallel', flag: true }, workers: { key: 'Workers' },
};
const PSO_MESSAGES = {
  'pt-BR': { 1: 'O melhor custo parou de mudar (FunctionTolerance).', 0: 'Limite de iterações atingido (MaxIterations).', '-2': 'Nenhum ponto viável foi encontrado.', '-3': 'Custo desejado atingido (ObjectiveLimit).', '-5': 'Tempo máximo atingido (MaxTime).' },
  en: { 1: 'The best cost stopped changing (FunctionTolerance).', 0: 'Iteration limit reached (MaxIterations).', '-2': 'No feasible point was found.', '-3': 'Target cost reached (ObjectiveLimit).', '-5': 'Time limit reached (MaxTime).' },
  es: { 1: 'El mejor costo dejó de cambiar (FunctionTolerance).', 0: 'Límite de iteraciones alcanzado (MaxIterations).', '-2': 'No se encontró ningún punto viable.', '-3': 'Costo deseado alcanzado (ObjectiveLimit).', '-5': 'Tiempo máximo alcanzado (MaxTime).' },
};

/** Confere limites e opções com as mensagens do Scripts (o core confere de novo, com os mesmos critérios). */
function checkSwarm(name, n, lb, ub, o) {
  for (let j = 0; j < n; j++) {
    if (!Number.isFinite(lb[j]) || !Number.isFinite(ub[j])) bad(name, 'lb e ub devem ser finitos.');
    if (lb[j] > ub[j]) bad(name, 'lb deve ser menor ou igual a ub em cada variável.');
  }
  const has = (key) => o[key] !== undefined;
  const whole = (v, min) => Number.isInteger(v) && v >= min;
  if (has('SwarmSize') && !whole(o.SwarmSize, 2)) bad(name, 'SwarmSize deve ser um inteiro maior ou igual a 2.');
  if ((o.SwarmSize ?? Math.min(100, 10 * n)) * n > SWARM_MAX_ELEMENTS) bad(name, `SwarmSize × nvars não pode passar de ${SWARM_MAX_ELEMENTS}.`);
  if (has('MaxIterations') && !whole(o.MaxIterations, 0)) bad(name, 'MaxIterations deve ser um inteiro não negativo.');
  if (has('MaxStallIterations') && !whole(o.MaxStallIterations, 1)) bad(name, 'MaxStallIterations deve ser um inteiro positivo.');
  if (has('FunctionTolerance') && !(o.FunctionTolerance >= 0)) bad(name, 'FunctionTolerance deve ser um número não negativo.');
  if (has('MaxTime') && !(o.MaxTime > 0)) bad(name, 'MaxTime deve ser um número positivo.');
  if (has('ObjectiveLimit') && Number.isNaN(o.ObjectiveLimit)) bad(name, 'ObjectiveLimit não pode ser NaN.');
  if (has('MinNeighborsFraction') && !(o.MinNeighborsFraction >= 0 && o.MinNeighborsFraction <= 1)) bad(name, 'MinNeighborsFraction deve ser um número entre 0 e 1.');
  for (const key of ['SelfAdjustmentWeight', 'SocialAdjustmentWeight']) if (has(key) && !Number.isFinite(o[key])) bad(name, `${key} deve ser um número finito.`);
  const w = o.InertiaRange;
  if (has('InertiaRange') && !(w.length === 2 && w[0] >= 0 && w[1] >= w[0] && Number.isFinite(w[1]))) bad(name, 'InertiaRange deve ser [mínimo máximo], com 0 <= mínimo <= máximo.');
  const m = o.InitialSwarmMatrix;
  if (has('InitialSwarmMatrix') && (m.length > (o.SwarmSize ?? Math.min(100, 10 * n)) || m.some((x) => x.length !== n || !x.every(Number.isFinite)))) {
    bad(name, 'InitialSwarmMatrix deve ter uma linha finita por partícula, uma coluna por variável e no máximo SwarmSize linhas.');
  }
}

/** O enxame como matriz, uma partícula por linha. */
function swarmMatrix(points) {
  const S = points.length, n = points[0].length, m = makeMatrix(S, n);
  for (let i = 0; i < S; i++) for (let j = 0; j < n; j++) m.re[j * S + i] = points[i][j];
  return m;
}
const serialText = ({ line, detail }) => `particleswarm: a função objetivo não pode ser avaliada em paralelo${line ? ` (linha ${line})` : ''}${detail ? `: ${detail}` : ''}; as partículas são avaliadas em série.`;
const optionText = "particleswarm: para avaliar em paralelo, escreva a opção 'UseParallel' como texto na própria chamada; as partículas são avaliadas em série.";

function* particleswarmGen(args) {
  const name = 'particleswarm';
  const f = needFn(args[0], name);
  const n = toRealScalar(args[1], 'nvars');
  if (!Number.isInteger(n) || n < 1) bad(name, 'nvars deve ser um inteiro positivo.');
  if (n * 2 > SWARM_MAX_ELEMENTS) bad(name, `SwarmSize × nvars não pode passar de ${SWARM_MAX_ELEMENTS}.`);   // antes de alocar lb e ub
  const bound = (v, what) => {
    const b = realVector(v, name, what);
    if (b.length === 1) return new Array(n).fill(b[0]);
    if (b.length !== n) bad(name, `${what} deve ter um valor por variável (${n}).`);
    return b;
  };
  const lb = bound(args[2], 'lb'), ub = bound(args[3], 'ub');
  const { UseParallel, Workers, ...opts } = parseOptions(args.slice(4), name, PSO_OPTS);
  if (Workers !== undefined && !(Number.isInteger(Workers) && Workers >= 1 && Workers <= 32)) bad(name, 'Workers deve ser um inteiro entre 1 e 32.');
  checkSwarm(name, n, lb, ub, opts);
  let parallel = UseParallel === true;
  const row = (x) => (n === 1 ? x[0] : canon(makeMatrix(1, n, Float64Array.from(x))));
  const steps = guarded(name, () => particleSwarmSteps(lb, ub, opts, nextUniform));
  let r = guarded(name, () => steps.next());
  let failed = 0, total = 0, first = null, lost = null;   // lost: o primeiro ponto que falhou num Worker, de onde o erro não volta
  while (!r.done) {
    const batch = r.value.map((x) => [row(x)]);
    const results = yield { fn: f, batch, ...(parallel ? { parallel: { points: swarmMatrix(r.value), workers: Workers } } : {}) };
    if (parallel && results.serial) {   // a função não pôde ir aos Workers: em série daqui em diante, com o mesmo resultado
      parallel = false;
      const why = results.serial;
      emitWarning(why.option ? optionText : serialText(why), 'EEVL:particleswarm:serial', why);
    }
    const costs = results.map((q, k) => {
      if (!q.error && !q.failed) return realOut(q.value, name);
      failed++; first ??= q.error;
      if (!first) lost ??= batch[k];
      return Infinity;   // simulação que falhou: ponto inviável
    });
    if (total === 0 && failed === costs.length) {   // nem o enxame inicial simula: o problema é do modelo ou do script
      first ??= (yield { fn: f, batch: batch.slice(0, 1) })[0].error;   // em paralelo o erro não volta: avalia o primeiro ponto aqui
      if (first) throw first;
    }
    total += costs.length;
    r = guarded(name, () => steps.next(costs));
  }
  if (failed) {
    if (!first && lost) first = (yield { fn: f, batch: [lost] })[0].error;   // repete a primeira falha aqui, só para o aviso dizer a causa
    const detail = first ? String(first.message) : '';
    emitWarning(`particleswarm: ${failed} de ${total} simulações falharam e receberam custo infinito (pontos inviáveis).${detail ? ` Primeira falha: ${detail}` : ''}`, 'EEVL:particleswarm:infeasible', { failed, total, detail });
  }
  const { x, fval, exitflag, iterations, funccount } = r.value;
  const lang = getSession()?.lang?.();
  const message = (PSO_MESSAGES[lang] ?? PSO_MESSAGES['pt-BR'])[exitflag];
  return [row(x), fval, exitflag, scalarStruct([['iterations', iterations], ['funccount', funccount], ['message', message], ['failedcount', failed]])];
}
add({
  name: 'particleswarm', fn: (args) => runStepsSync(particleswarmGen(args)), steps: particleswarmGen, minIn: 4, maxOut: 4,
  outputs: [null, null, null, { onComplex: 'n/a', retKind: 'struct' }],
  doc: '[x, fval, exitflag, output] = particleswarm(f, nvars, lb, ub): busca global do mínimo por enxame de partículas, dentro dos limites lb e ub. f recebe x em linha. O método é aleatório: use rng para repetir e compare várias sementes. Opções em pares: "SwarmSize", "MaxIterations", "MaxStallIterations", "FunctionTolerance", "ObjectiveLimit", "MaxTime", "InitialSwarmMatrix", "InertiaRange", "SelfAdjustmentWeight", "SocialAdjustmentWeight", "MinNeighborsFraction", "UseParallel", "Workers".',
  example: '[x, fval] = particleswarm(@(x) (x(1)-1)^2 + (x(2)-2)^2, 2, [-5 -5], [5 5])',
});
