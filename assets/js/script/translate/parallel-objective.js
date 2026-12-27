// Função objetivo avaliada em paralelo (particleswarm com 'UseParallel'; docs/SCRIPT-PARFOR.md, "particleswarm em paralelo").
// Módulo ESM puro. Um valor de função não atravessa para outro Worker. Aqui, na tradução, cada função que pode chegar a particleswarm
// ganha o plano de uma região equivalente a
//     parfor k = 1:S
//         x = X(k, :);  J(k) = <corpo da função>;  E(k) = 0;
//     end
// conferido por analyzeParfors, com as mesmas restrições de um parfor escrito no script. O valor de função leva o plano e as variáveis
// que capturou (rt.withParallel); quem o executa é o mesmo executor do parfor. Sem plano, a avaliação é em série.
import { walk } from '../ast.js';
import { parse } from '../parser.js';
import { resolve } from './resolve.js';
import { analyzeParfors } from './parfor.js';

const P = 'pso__';   // nomes da região; um script que use o prefixo fica sem plano
/** Nomes das variáveis da região: o enxame (uma partícula por linha), os custos, a marca de simulação que falhou e o índice. */
export const REGION = Object.freeze({ points: `${P}X`, cost: `${P}J`, failed: `${P}E`, index: `${P}k` });

/** A chamada é particleswarm(..., 'UseParallel', ...) escrita com a opção em texto? */
export const asksParallel = (n) => n.type === 'CallOrIndex' && n.callee.type === 'Ident' && n.callee.name === 'particleswarm'
  && n.args.some((a) => a.type === 'String' && String(a.value).toLowerCase() === 'useparallel');

/** Map(nó AnonFn ou FuncHandle → {plan: texto ou null, inputs: nomes capturados, line}); vazio se nenhuma chamada pede paralelismo. */
export function parallelObjectives(ast, info, source) {
  const out = new Map();
  let asked = false;
  walk(ast, (n) => { if (asksParallel(n)) asked = true; });
  if (!asked) return out;
  const functions = [...info.funcs.values()].map((f) => source.slice(f.loc.start, f.loc.end)).join('\n');
  walk(ast, (n) => {
    if (n.type === 'AnonFn') { out.set(n, build(n, info.anon.get(n)?.captures ?? [])); return false; }
    if (n.type === 'FuncHandle' && info.handle.get(n) === 'func') out.set(n, build(n, []));
  });
  return out;

  function build(n, captures) {
    const none = (line = n.loc.line) => ({ plan: null, inputs: [], line });
    if (source.includes(P)) return none();
    const { points, cost, failed, index } = REGION;
    let body;
    if (n.type === 'AnonFn') {
      if (n.params.length !== 1 || n.params[0].ignored) return none();
      body = `${n.params[0].name} = ${points}(${index}, :); ${cost}(${index}) = ${source.slice(n.body.loc.start, n.body.loc.end)}; ${failed}(${index}) = 0;`;
    } else body = `${cost}(${index}) = ${n.name}(${points}(${index}, :)); ${failed}(${index}) = 0;`;
    const text = `parfor ${index} = 1:1\n${body}\nend\n${functions}`;
    const knownVariables = [points, cost, failed, ...captures];
    const parsed = parse(text, { knownVariables });
    if (!parsed.ok || parsed.ast.body.length !== 1) return none();
    const resolved = resolve(parsed.ast, { knownVariables });
    if (resolved.errors.length) return none();
    const { plans, errors } = analyzeParfors(parsed.ast, resolved.info, text);
    // a linha recusada, na numeração do script: a do corpo da função do usuário em que ela está, ou a da função anônima
    const scriptLine = (line) => {
      for (const [name, f] of resolved.info.funcs) if (line >= f.loc.line && line <= f.loc.line + text.slice(f.loc.start, f.loc.end).split('\n').length - 1) return info.funcs.get(name).loc.line + line - f.loc.line;
      return n.loc.line;
    };
    if (errors.length) return none(scriptLine(errors[0].loc?.line ?? 0));
    const { targets, ...plan } = plans.get(parsed.ast.body[0]);
    plan.line = plan.bodyLine = n.loc.line;
    plan.functions = plan.functions.map((f) => ({ ...f, line: info.funcs.get(f.name).loc.line }));
    plan.tolerant = true;   // uma simulação que falha marca a partícula (exec/parfor-task.js) em vez de encerrar a região
    return { plan: JSON.stringify(plan), inputs: plan.inputs, line: n.loc.line };
  }
}
