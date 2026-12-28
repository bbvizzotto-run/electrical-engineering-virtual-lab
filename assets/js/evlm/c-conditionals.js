// A small, conservative look at the C conditionals (#if/#ifdef/#ifndef/#elif/#else/#endif) of a project, to know which lines the build can take. It is not a
// preprocessor: it knows `#define NAME [integer]` / `#undef`, evaluates `0`, `1`, `defined(X)`, names, `! && || == != < > <= >= + -` and parentheses, and treats whatever it
// cannot decide as UNKNOWN, in which case the branch stays (both branches stay). So a line is dropped only when the project itself shows it never builds.
// Used to follow `#include "x.h"` (folder-sources.js) and to see which of eevl_init / eevl_step_fast / eevl_step_slow the project really defines (c-function.js).
// No eval: the expressions are read by the small parser below.

const UNKNOWN = Symbol('unknown');

function evalExpr(src, defs) {
  const toks = src.replace(/\/\*[\s\S]*?\*\//g, ' ').match(/defined|[A-Za-z_]\w*|0[xX][0-9a-fA-F]+|\d+|&&|\|\||==|!=|<=|>=|[()!<>+\-]/g);
  if (!toks) return UNKNOWN;
  let i = 0, bad = false;
  const peek = () => toks[i], next = () => toks[i++];
  const num = (t) => /^0[xX]/.test(t) ? parseInt(t, 16) : parseInt(t, 10);
  function name(n) {   // value of an identifier: its #define (an integer) or 0 when the project never defines it; unknown for compiler names (`__x`) and non-integer values
    if (n.startsWith('_')) return UNKNOWN;
    if (!(n in defs)) return 0;
    const v = defs[n];
    return v === '' ? UNKNOWN : /^\s*-?(0[xX][0-9a-fA-F]+|\d+)\s*$/.test(v) ? num(v.trim().replace(/^-/, '')) * (v.trim().startsWith('-') ? -1 : 1) : UNKNOWN;
  }
  const bin = (op, a, b) => {
    if (a === UNKNOWN || b === UNKNOWN) return (op === '&&' && (a === 0 || b === 0)) ? 0 : (op === '||' && ((a !== UNKNOWN && a !== 0) || (b !== UNKNOWN && b !== 0))) ? 1 : UNKNOWN;
    switch (op) { case '&&': return a && b ? 1 : 0; case '||': return a || b ? 1 : 0; case '==': return +(a === b); case '!=': return +(a !== b); case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b); case '+': return a + b; case '-': return a - b; }
  };
  function primary() {
    const t = next();
    if (t === undefined) { bad = true; return UNKNOWN; }
    if (t === '(') { const v = or(); if (next() !== ')') bad = true; return v; }
    if (t === '!') { const v = primary(); return v === UNKNOWN ? UNKNOWN : +!v; }
    if (t === 'defined') {
      const par = peek() === '('; if (par) next();
      const n = next(); if (par && next() !== ')') bad = true;
      if (!n || !/^[A-Za-z_]/.test(n)) { bad = true; return UNKNOWN; }
      return n.startsWith('_') ? UNKNOWN : +(n in defs);
    }
    if (/^(0[xX][0-9a-fA-F]+|\d+)$/.test(t)) return num(t);
    if (/^[A-Za-z_]/.test(t)) return name(t);
    bad = true; return UNKNOWN;
  }
  const level = (ops, sub) => () => { let a = sub(); while (ops.includes(peek())) { const op = next(); a = bin(op, a, sub()); } return a; };
  const add = level(['+', '-'], primary), cmp = level(['<', '>', '<=', '>='], add), eq = level(['==', '!='], cmp), and = level(['&&'], eq);
  const or = level(['||'], and);
  const v = or();
  return bad || i < toks.length ? UNKNOWN : v;
}

/**
 * The text of the lines the build can take, comments left as they are (strip them first). `defs` ({NAME: value text}) is read and updated by the #define / #undef
 * of the active lines, so headers and the main file can be passed one after another with the same object. `loose` decides only a literal `#if 0`.
 */
export function activeText(text, defs = {}, {loose = false} = {}) {
  const out = [], stack = [];   // {parentOn, taken: a branch of this #if was surely taken, on: this branch builds}
  const on = () => stack.every((f) => f.on);
  for (const line of String(text).split('\n')) {
    const d = /^\s*#\s*(ifdef|ifndef|if|elif|else|endif|define|undef)\b(.*)$/.exec(line);
    if (!d) { if (on()) out.push(line); continue; }
    const [, kw, rest] = d;
    if (kw === 'if' || kw === 'ifdef' || kw === 'ifndef') {
      let v;
      if (loose) v = kw === 'if' && /^\s*0\s*(?:$|\/[/*])/.test(rest) ? 0 : UNKNOWN;   // loose: only a literal `#if 0` is known (to follow includes, a superset of the files is harmless)
      else if (kw === 'if') v = evalExpr(rest, defs);
      else { const n = rest.trim().split(/\s+/)[0] ?? ''; v = !n || n.startsWith('_') ? UNKNOWN : +(n in defs); if (kw === 'ifndef' && v !== UNKNOWN) v = +!v; }
      stack.push({on: v === UNKNOWN || v !== 0, taken: v !== UNKNOWN && v !== 0, unknown: v === UNKNOWN});
      if (on()) out.push(line);
    } else if (kw === 'elif') {
      const f = stack.at(-1); if (!f) { out.push(line); continue; }
      const v = f.taken ? 0 : loose ? UNKNOWN : evalExpr(rest, defs);
      f.on = v === UNKNOWN || v !== 0; if (v !== UNKNOWN && v !== 0) f.taken = true; if (v === UNKNOWN) f.unknown = true;
    } else if (kw === 'else') {
      const f = stack.at(-1); if (!f) { out.push(line); continue; }
      f.on = f.unknown || !f.taken; f.taken = f.taken || f.on;
    } else if (kw === 'endif') { stack.pop(); }
    else if (on()) {
      const m = /^\s*([A-Za-z_]\w*)(?:\([^)]*\))?\s*(.*)$/.exec(rest);
      if (m) { if (kw === 'define') defs[m[1]] = /\(/.test(rest.slice(m[1].length, m[1].length + 1)) ? '(fn)' : m[2].trim(); else delete defs[m[1]]; }
      out.push(line);
    }
  }
  return out.join('\n');
}

export const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
/** The `#include "x.h"` names of a C source (angle-bracket includes are the compiler's own headers; comments and the branch of a literal `#if 0` do not count, its `#else` does; any other condition keeps both branches: a file that turns out not needed is harmless, one that is needed must be there). */
export const includesOf = (text) => [...activeText(stripComments(String(text)), {}, {loose: true}).matchAll(/^\s*#\s*include\s*"([^"\n]+)"/gm)].map((m) => m[1]);
