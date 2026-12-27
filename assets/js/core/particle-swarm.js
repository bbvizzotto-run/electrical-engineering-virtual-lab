// Otimização por enxame de partículas (PSO) com limites, minimização. Módulo ESM puro, sem DOM.
//
// Variante de vizinhança aleatória e inércia adaptativas, com a interface de opções do particleswarm do MATLAB:
//   v ← W·v + y1·u1·(p − x) + y2·u2·(g − x);   x ← x + v
// p é a melhor posição da partícula, g a melhor entre N vizinhas sorteadas, u1 e u2 uniformes por componente. Num limite, x fica no
// limite e aquela componente de v zera. Quando o melhor custo melhora, N volta ao mínimo e o contador c diminui; senão N cresce e c
// aumenta. A cada iteração, c < 2 dobra W e c > 5 o reduz à metade, dentro de InertiaRange.
//
// Atualização SÍNCRONA: todas as partículas se movem, todas são avaliadas e só então os melhores mudam. A ordem em que os custos são
// calculados não altera o resultado, o que permite avaliar o enxame em paralelo. Todos os sorteios vêm de `random`, antes da avaliação.
//
// Custo NaN (ou +Inf) é um ponto inviável: nunca é o melhor. Sem nenhum ponto viável, as partículas seguem por inércia e as iterações contam
// como estagnação: a busca termina com exitflag -2 depois de MaxStallIterations. O primeiro ponto viável, em qualquer iteração, reinicia essa
// contagem. Custo -Inf atinge o ObjectiveLimit padrão (-Inf) e encerra com -3. O método é estocástico e não garante o mínimo global.

const number = (v, name, ok, what) => {
  if (typeof v !== 'number' || !ok(v)) throw new RangeError(`${name} deve ser ${what}.`);
  return v;
};
/** Máximo de números no enxame (SwarmSize × nvars), para uma opção errada não esgotar a memória. */
export const SWARM_MAX_ELEMENTS = 1e6;

const integer = (min) => (v) => Number.isInteger(v) && v >= min;
const positive = (v) => v > 0;            // aceita Inf
const notNaN = (v) => !Number.isNaN(v);

function pair(v, name) {
  if (!v || v.length !== 2 || !(v[0] >= 0) || !(v[1] >= v[0]) || !Number.isFinite(v[1])) throw new RangeError(`${name} deve ser [mínimo máximo], com 0 <= mínimo <= máximo.`);
  return v;
}

/**
 * PSO como gerador: rende o enxame inteiro (array de S pontos, cada um um array novo de n números) e recebe os S custos, na mesma
 * ordem. Devolve {x, fval, exitflag, iterations, funccount}.
 *   lb, ub  arrays finitos de n números, lb <= ub;
 *   random  função que devolve uniformes em [0, 1);
 *   now     relógio em ms, só para MaxTime.
 * exitflag: 1 variação relativa do melhor custo em MaxStallIterations <= FunctionTolerance; 0 limite de iterações; -2 nenhum ponto
 * viável; -3 ObjectiveLimit atingido; -5 MaxTime.
 */
export function* particleSwarmSteps(lb, ub, options = {}, random = Math.random, now = () => Date.now()) {
  const n = lb.length;
  if (!n || ub.length !== n) throw new RangeError('lb e ub devem ter um valor por variável.');
  for (let j = 0; j < n; j++) {
    if (!Number.isFinite(lb[j]) || !Number.isFinite(ub[j])) throw new RangeError('lb e ub devem ser finitos.');
    if (lb[j] > ub[j]) throw new RangeError('lb deve ser menor ou igual a ub em cada variável.');
  }
  const o = options;
  const S = number(o.SwarmSize ?? Math.min(100, 10 * n), 'SwarmSize', integer(2), 'um inteiro maior ou igual a 2');
  if (S * n > SWARM_MAX_ELEMENTS) throw new RangeError(`SwarmSize × nvars não pode passar de ${SWARM_MAX_ELEMENTS}.`);
  const maxIter = number(o.MaxIterations ?? 200 * n, 'MaxIterations', integer(0), 'um inteiro não negativo');
  const maxStall = number(o.MaxStallIterations ?? 20, 'MaxStallIterations', integer(1), 'um inteiro positivo');
  const tol = number(o.FunctionTolerance ?? 1e-6, 'FunctionTolerance', (v) => v >= 0, 'um número não negativo');
  const [wMin, wMax] = pair(o.InertiaRange ?? [0.1, 1.1], 'InertiaRange');
  const y1 = number(o.SelfAdjustmentWeight ?? 1.49, 'SelfAdjustmentWeight', Number.isFinite, 'um número finito');
  const y2 = number(o.SocialAdjustmentWeight ?? 1.49, 'SocialAdjustmentWeight', Number.isFinite, 'um número finito');
  const fraction = number(o.MinNeighborsFraction ?? 0.25, 'MinNeighborsFraction', (v) => v >= 0 && v <= 1, 'um número entre 0 e 1');
  const limit = number(o.ObjectiveLimit ?? -Infinity, 'ObjectiveLimit', notNaN, 'um número');
  const maxTime = number(o.MaxTime ?? Infinity, 'MaxTime', positive, 'um número positivo');
  const initial = o.InitialSwarmMatrix ?? [];
  if (initial.length > S || initial.some((x) => x.length !== n || !x.every(Number.isFinite))) {
    throw new RangeError('InitialSwarmMatrix deve ter uma linha finita por partícula, uma coluna por variável e no máximo SwarmSize linhas.');
  }
  const clamp = (v, j) => Math.min(ub[j], Math.max(lb[j], v));
  const minN = Math.min(S - 1, Math.max(2, Math.floor(S * fraction)));
  const started = now();

  const x = [], v = [];
  for (let i = 0; i < S; i++) {
    x.push(Array.from(lb, (l, j) => { const u = random(); return i < initial.length ? clamp(initial[i][j], j) : clamp(l + u * (ub[j] - l), j); }));
    v.push(Array.from(lb, (l, j) => (2 * random() - 1) * (ub[j] - l)));
  }
  let funccount = 0;
  const evaluate = function* () {
    const f = yield x.map((p) => p.slice());
    funccount += S;
    return Array.from(f, (c) => (Number.isNaN(c) ? Infinity : c));
  };
  const pf = yield* evaluate();
  const p = x.map((q) => q.slice());
  let g = 0;
  for (let i = 1; i < S; i++) if (pf[i] < pf[g]) g = i;
  const history = [pf[g]];
  let W = wMax, N = minN, c = 0, iterations = 0;
  const order = Array.from({ length: S }, (_, i) => i);
  const done = (exitflag) => ({ x: p[g].slice(), fval: pf[g], exitflag: pf[g] === Infinity ? -2 : exitflag, iterations, funccount });

  for (;;) {
    if (pf[g] <= limit) return done(-3);
    if (iterations >= maxStall) {
      const before = history[iterations - maxStall], change = before === pf[g] ? 0 : before - pf[g];
      if (change <= tol * Math.max(1, Math.abs(pf[g]))) return done(1);
    }
    if (iterations >= maxIter) return done(0);
    if (now() - started >= maxTime * 1000) return done(-5);

    for (let i = 0; i < S; i++) {
      // N vizinhas distintas, sem a própria (Fisher–Yates parcial, com i fora do sorteio na última posição)
      const at = order.indexOf(i); order[at] = order[S - 1]; order[S - 1] = i;
      let b = -1;
      for (let k = 0; k < N; k++) {
        const r = k + Math.floor(random() * (S - 1 - k)), t = order[k];
        order[k] = order[r]; order[r] = t;
        if (b < 0 || pf[order[k]] < pf[b]) b = order[k];
      }
      for (let j = 0; j < n; j++) {
        const u1 = random(), u2 = random();
        v[i][j] = W * v[i][j] + y1 * u1 * (p[i][j] - x[i][j]) + y2 * u2 * (p[b][j] - x[i][j]);
      }
    }
    for (let i = 0; i < S; i++) for (let j = 0; j < n; j++) {
      const next = x[i][j] + v[i][j];
      if (next >= lb[j] && next <= ub[j]) x[i][j] = next;
      else { x[i][j] = next > ub[j] ? ub[j] : lb[j]; v[i][j] = 0; }
    }
    const f = yield* evaluate();
    iterations++;
    const before = pf[g];
    for (let i = 0; i < S; i++) if (f[i] < pf[i]) { pf[i] = f[i]; p[i] = x[i].slice(); }
    for (let i = 0; i < S; i++) if (pf[i] < pf[g]) g = i;
    history.push(pf[g]);
    if (pf[g] < before) { c = Math.max(0, c - 1); N = minN; } else { c++; N = Math.min(N + minN, S - 1); }
    if (c < 2) W = Math.min(wMax, 2 * W); else if (c > 5) W = Math.max(wMin, W / 2);
  }
}

/** Conduz particleSwarmSteps com uma função de um ponto: fun(array) → número. */
export function particleSwarm(fun, lb, ub, options, random, now) {
  const it = particleSwarmSteps(lb, ub, options, random, now);
  let r = it.next();
  while (!r.done) r = it.next(r.value.map((x) => fun(x)));
  return r.value;
}
