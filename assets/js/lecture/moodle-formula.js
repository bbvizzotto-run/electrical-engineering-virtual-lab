// The script of a calculated question as formulas of Moodle, when it is only that. No DOM here. See docs/EEVL-LECTURE-MOODLE-XML.md.
// A formula of Moodle 4.5 (qtype_calculated_find_formula_errors) is one expression, with + - * / and some functions: `^` is another thing there.
import { parse } from '../script/parser.js';

/**
 * Each function has its text there and what it does here. A name that is not here is not a formula.
 * `fn` is the operation as it is written, step by step, and not a better one: moodle-calculated.js compares it with the script to know what Moodle will find.
 */
const same = (name, fn = Math[name]) => ({ text: a => `${name}(${a})`, fn });
const FUNCTIONS = {
  ...Object.fromEntries(['abs', 'sqrt', 'exp', 'log10', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'floor', 'ceil'].map(name => [name, same(name)])),
  log: same('log'), log2: { text: a => `log(${a},2)`, fn: Math.log2 },
  // The one of PHP takes 28.499999999999996 as 28.5 and gives 29. This one only differs in a negative half, that the comparison finds.
  round: { text: a => `floor(${a}+0.5)`, fn: a => Math.floor(a + .5) },
};
const PAIRS = {
  atan2: { text: (a, b) => `atan2(${a},${b})`, fn: Math.atan2 }, power: { text: (a, b) => `pow(${a},${b})`, fn: Math.pow },
  rem: { text: (a, b) => `fmod(${a},${b})`, fn: (a, b) => a % b }, hypot: { text: (a, b) => `sqrt(pow(${a},2)+pow(${b},2))`, fn: (a, b) => Math.sqrt(a ** 2 + b ** 2) },
  min: { text: (a, b) => `min(${a},${b})`, fn: Math.min }, max: { text: (a, b) => `max(${a},${b})`, fn: Math.max },
};
/** `rank` says when it needs parentheses inside another one. */
const OPERATORS = { '+': [1, (a, b) => a + b], '-': [1, (a, b) => a - b], '*': [2, (a, b) => a * b], '/': [2, (a, b) => a / b] };
const LONGEST = 2000;

class NotFormula extends Error { constructor(node) { super('not a formula'); this.line = node?.loc?.line ?? null; } }
const inside = ({ rank, text }, least) => (rank < least ? `(${text})` : text);

/** One value of the script: { rank, text, of }, with `of(values)` for the values of the parameters. */
function unary(node, { text, fn }, a) {
  if (Array.isArray(a)) return a.map(item => unary(node, { text, fn }, item));
  return checked(node, { rank: 3, text: text(a.text), of: values => fn(a.of(values)) });
}
/** With a list on one side, it is done with each item. Two lists would need the rules of the matrices. */
function pair(node, make, a, b) {
  if (Array.isArray(a) && Array.isArray(b)) throw new NotFormula(node);
  if (Array.isArray(a)) return a.map(item => pair(node, make, item, b));
  if (Array.isArray(b)) return b.map(item => pair(node, make, a, item));
  return checked(node, make(a, b));
}
function checked(node, value) {
  if (value.text.length > LONGEST) throw new NotFormula(node);
  return value;
}
const called = ({ text, fn }) => (a, b) => ({ rank: 3, text: text(a.text, b.text), of: values => fn(a.of(values), b.of(values)) });
const operated = sign => {
  const [rank, fn] = OPERATORS[sign];
  return (a, b) => ({ rank, text: `${inside(a, rank)}${sign}${inside(b, rank + 1)}`, of: values => fn(a.of(values), b.of(values)) });
};

function valueOf(node, known) {
  const read = item => valueOf(item, known);
  switch (node.type) {
    case 'Paren': return read(node.expression);
    case 'Number':
      if (node.imaginary || !Number.isFinite(node.value)) throw new NotFormula(node);
      return { rank: 3, text: String(node.value), of: () => node.value };
    case 'Ident':
      if (known.has(node.name)) return known.get(node.name);
      if (node.name === 'pi' || node.name === 'π') return { rank: 3, text: 'pi()', of: () => Math.PI };
      throw new NotFormula(node);
    case 'Unary': {
      const value = read(node.operand);
      if (node.operator === '+') return value;
      if (node.operator !== '-') throw new NotFormula(node);
      // Two signs together are another operator there.
      const minus = item => checked(node, { rank: 3, text: `(-${inside(item, 3)})`, of: values => -item.of(values) });
      return Array.isArray(value) ? value.map(minus) : minus(value);
    }
    case 'Binary': {
      const left = read(node.left), right = read(node.right), dotted = node.operator.startsWith('.'), sign = node.operator.replace(/^\./, '');
      // Without the dot, these are of matrices: a list only takes a number after it.
      if (!dotted && ((sign === '/' && Array.isArray(right)) || (sign === '^' && (Array.isArray(left) || Array.isArray(right))))) throw new NotFormula(node);
      if (sign === '^') return pair(node, called(PAIRS.power), left, right);
      if (!Object.hasOwn(OPERATORS, sign)) throw new NotFormula(node);
      return pair(node, operated(sign), left, right);
    }
    case 'Matrix': {
      const items = node.rows.flat().map(read);
      if (!items.length || (node.rows.length > 1 && node.rows.some(row => row.length > 1)) || items.some(Array.isArray)) throw new NotFormula(node);
      return items.length === 1 ? items[0] : items;
    }
    case 'CallOrIndex': {
      const { callee, args } = node;
      if (callee.type !== 'Ident' || known.has(callee.name)) throw new NotFormula(node);
      if (args.length === 1 && Object.hasOwn(FUNCTIONS, callee.name)) return unary(node, FUNCTIONS[callee.name], read(args[0]));
      if (args.length === 2 && Object.hasOwn(PAIRS, callee.name)) return pair(node, called(PAIRS[callee.name]), read(args[0]), read(args[1]));
      throw new NotFormula(node);
    }
    default: throw new NotFormula(node);
  }
}

/**
 * { outputs }, with one { text, of } for each output, or a list of them; or { line }, the place of the script with what is not a formula, or null.
 * `parameters` are the names of the lesson, in the order of the inputs: they are the ones in the text of the formula, as {R}.
 */
export function lectureMoodleFormula(source, parameters) {
  const { ast, errors } = parse(source);
  if (errors.length) return { line: errors[0].loc?.line ?? null };
  try {
    const [main, other] = ast.functions;
    if (!main || other || ast.body.some(({ type }) => type !== 'Section') || main.name !== 'resposta' || main.argumentBlocks.length || main.params.length !== parameters.length) throw new NotFormula(other ?? ast.body[0] ?? main);
    const known = new Map();
    main.params.forEach(({ name, ignored }, index) => { if (!ignored) known.set(name, { rank: 3, text: `{${parameters[index]}}`, of: values => values[index] }); });
    for (const step of main.body) {
      if (step.type !== 'Assign' || step.bracket || step.targets.length !== 1 || step.targets[0].type !== 'Ident') throw new NotFormula(step);
      known.set(step.targets[0].name, valueOf(step.value, known));
    }
    return { outputs: main.outputs.map(output => { if (!known.has(output.name)) throw new NotFormula(output); return known.get(output.name); }) };
  } catch (error) {
    if (error instanceof NotFormula) return { line: error.line };
    throw error;
  }
}
