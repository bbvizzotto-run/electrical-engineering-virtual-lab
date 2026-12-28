// The Worker that translates and runs the scripts of a lesson. scripts/build-lecture-engine.mjs puts it, with the translator and the runtime
// of EEVL Scripts, in data/lecture-script-engine.json, that goes inside the file of the lesson. The page that talks to it is script-run.js.
//
//   { task: 'compile', source, name, lang } -> { compiled: { code, name, inputs, outputs } } | { errors: [{ code, message, line }] } | { closed }
//   { task: 'run', name, outputs, elements, lang, cases, shaped } -> { values } for each case, and { done } | { failed: { code, message, line, at } }
//
// The source of a script with a password is { text, iv, key }, that is opened here, and what is wrong with it is not told. `closed`: this Worker has no
// WebCrypto, as in a frame that is isolated from its page. `elements` is for all the cases together: the page keeps every value, and a script could fill its memory before any limit of time.
//
// The first answer is { ready }. To run, the page adds the text that the translator gave after this one, as `eevlLessonModule`.
import { bindFunction, compileScript, createScriptContext } from '../script/exec/function-module.js';
import { neutralize } from '../script/exec/neutralize.js';
import { localizeError } from '../script/messages/index.js';
import { ENTRIES as EVLM } from '../script/runtime/fn-evlm.js';
import { ENTRIES as FILES } from '../script/runtime/fn-fileio.js';
import { ENTRIES as GRAPHICS } from '../script/runtime/fn-graphics.js';
import { ENTRIES as GRAPHICS_3D } from '../script/runtime/fn-graphics3d.js';
import { ENTRIES as GRAPHICS_MORE } from '../script/runtime/fn-graphics-more.js';
import { registry } from '../script/runtime/registry.js';
import { resetRandom } from '../script/runtime/runtime.js';
import { openLectureScript } from './script-lock.js';

const send = globalThis.postMessage.bind(globalThis);
const subtle = globalThis.crypto?.subtle;
neutralize();

/**
 * A question only calculates, and the same values always have the same key: no figures, files, random numbers or clock. They leave the
 * registry of this copy of the runtime, and so nothing finds them, neither the translator nor a function that takes a name.
 */
const REFUSED = new Set([...[...GRAPHICS, ...GRAPHICS_MORE, ...GRAPHICS_3D, ...FILES, ...EVLM].flatMap(({ name, aliases }) => [name, ...aliases]),
  'rand', 'randn', 'randi', 'randperm', 'rng', 'tic', 'toc', 'print']);
for (const name of REFUSED) registry.delete(name);
const REFUSAL = {
  'pt-BR': name => `'${name}' não pode ser usada em uma questão, que só tem cálculos.`,
  en: name => `'${name}' cannot be used in a question, which only has calculations.`,
  es: name => `'${name}' no se puede usar en una pregunta, que solo tiene cálculos.`,
};
/** The functions that the script asks for and do not exist, with their lines. After ?? it is a variable that may have no value yet. */
function missing(code, lang) {
  const found = [];
  let line = null;
  for (const [, at, before, name] of code.matchAll(/\bln = (\d+);|(\?\? )?rt\.undefinedName\("(\w+)"/g)) {
    if (at) line = Number(at);
    else if (!before) found.push(REFUSED.has(name) ? { code: 'not-calculation', message: (REFUSAL[lang] ?? REFUSAL.en)(name), line } : { code: 'undefinedFunction', message: localizeError('undefinedFunction', { name }, lang), line });
  }
  return found;
}

function compile({ source, name, lang }) {
  const { ok, code, errors, functionArity } = compileScript(source, { exportFunctions: [name], name: 'lesson', lang });
  if (!ok) return { errors: errors.map(({ code, message, loc }) => ({ code, message, line: loc?.line ?? null })) };
  const wrong = missing(code, lang);
  if (wrong.length) return { errors: wrong };
  return { compiled: { code, name, inputs: functionArity[name].nin, outputs: functionArity[name].nout } };
}

function run({ name, outputs, elements, lang, cases, shaped = false }) {
  let at = 0, sent = 0;
  try {
    for (; at < cases.length; at += 1) {
      // particleswarm draws from the generator: it starts from the same place in every case.
      resetRandom();
      // Another module and another context each time: a persistent variable does not go from one case to the next.
      const values = bindFunction(globalThis.eevlLessonModule(), createScriptContext({ lang }), name, { nargout: outputs, shaped })(cases[at]);
      for (const value of values) sent += shaped ? (value?.re.length ?? 0) * (value?.im ? 2 : 1) : value.re === undefined ? value.length ?? 1 : 2 * (value.re.length ?? 1);
      if (sent > elements) { send({ failed: { code: 'output-size', message: '', line: null, at } }); return; }
      send({ values });
    }
    send({ done: true });
  } catch (error) {
    send({ failed: { code: error.code ?? null, message: String(localizeError(error.code, error.params, lang, error.message || undefined)).slice(0, 500), line: error.line ?? null, at } });
  }
}

async function compileSealed(data) {
  if (!subtle) return { closed: true };
  const source = await openLectureScript(data.source, subtle).catch(() => null);
  const result = source === null ? {} : compile({ ...data, source });
  return result.compiled ? result : { errors: [{ code: 'sealed', message: '', line: null }] };
}

globalThis.onmessage = ({ data }) => {
  send({ ready: true });
  if (data.task === 'compile' && typeof data.source === 'object') compileSealed(data).then(send);
  else if (data.task === 'compile') send(compile(data));
  else run(data);
};
