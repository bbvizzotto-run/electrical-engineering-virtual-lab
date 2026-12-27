// The Worker that translates and runs the scripts of a lesson. scripts/build-lecture-engine.mjs puts it, with the translator and the runtime
// of EEVL Scripts, in data/lecture-script-engine.json, that goes inside the file of the lesson. The page that talks to it is script-run.js.
//
//   { task: 'compile', source, name, lang } -> { compiled: { code, name, inputs, outputs } } | { errors: [{ code, message, line }] }
//   { task: 'run', name, outputs, elements, lang, cases } -> { values } for each case, and { done } | { failed: { code, message, line, at } }
//
// `elements` is for all the cases together: the page keeps every value, and a script could fill its memory before any limit of time.
//
// The first answer is { ready }. To run, the page adds the text that the translator gave after this one, as `eevlLessonModule`.
import { bindFunction, compileScript, createScriptContext } from '../script/exec/function-module.js';
import { neutralize } from '../script/exec/neutralize.js';
import { localizeError } from '../script/messages/index.js';

const send = globalThis.postMessage.bind(globalThis);
neutralize();

function compile({ source, name, lang }) {
  const { ok, code, errors, functionArity } = compileScript(source, { exportFunctions: [name], name: 'lesson', lang });
  if (!ok) return { errors: errors.map(({ code, message, loc }) => ({ code, message, line: loc?.line ?? null })) };
  return { compiled: { code, name, inputs: functionArity[name].nin, outputs: functionArity[name].nout } };
}

function run({ name, outputs, elements, lang, cases }) {
  let at = 0, sent = 0;
  try {
    for (; at < cases.length; at += 1) {
      // Another module and another context each time: a persistent variable does not go from one case to the next.
      const values = bindFunction(globalThis.eevlLessonModule(), createScriptContext({ lang }), name, { nargout: outputs })(cases[at]);
      for (const value of values) sent += value.re === undefined ? value.length ?? 1 : 2 * (value.re.length ?? 1);
      if (sent > elements) { send({ failed: { code: 'output-size', message: '', line: null, at } }); return; }
      send({ values });
    }
    send({ done: true });
  } catch (error) {
    send({ failed: { code: error.code ?? null, message: String(localizeError(error.code, error.params, lang, error.message || undefined)).slice(0, 500), line: error.line ?? null, at } });
  }
}

globalThis.onmessage = ({ data }) => {
  send({ ready: true });
  if (data.task === 'compile') send(compile(data));
  else run(data);
};
