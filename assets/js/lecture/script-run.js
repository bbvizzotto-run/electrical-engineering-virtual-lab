// Runs the scripts of a lesson, in Workers that can be stopped. See "Execução" in docs/EEVL-LECTURE-QUESTIONS.md.

/**
 * Everything is inside one function because its source is embedded in the saved lesson: it must not use anything outside its own body.
 * `packed` gives the engine as it is in the file: gzip, in Base64. The times are in ms.
 *
 * What fails is an Error with a `kind`:
 *   'unavailable'  this browser or page does not allow it;
 *   'syntax'       the translator refuses the script: `errors` has { code, message, line };
 *   'time'         a limit was reached: `at` is the case, when there is one;
 *   'run'          the script stopped with an error: `code`, `message`, `line` and `at`;
 *   'stopped'      by the `signal`.
 */
export function createLectureScripts(packed, limits = {}) {
  const LIMITS = { start: 10000, compile: 5000, case: 2000, total: 30000, elements: 1e6, ...limits };
  const failure = (kind, details = {}) => Object.assign(new Error(details.message || kind), { kind }, details);

  let engine = null;
  async function unpack() {
    const text = await packed();
    const bytes = Uint8Array.from(atob(text.trim()), character => character.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }

  /**
   * One Worker for each task: nothing of a script stays for the next one. `next` receives each answer, and gives the time for the one
   * after it, or { result }, that ends the task.
   */
  async function work(module, message, { first, signal }, next) {
    let text;
    try { text = await (engine ??= unpack()); } catch { engine = null; throw failure('unavailable'); }
    if (signal?.aborted) throw failure('stopped');
    let worker, address, timer, total, stop;
    try {
      return await new Promise((resolve, reject) => {
        let ready = false, at = null;
        const wait = time => { clearTimeout(timer); timer = setTimeout(() => reject(ready ? failure('time', { at }) : failure('unavailable')), time); };
        stop = () => reject(failure('stopped'));
        signal?.addEventListener('abort', stop);
        address = URL.createObjectURL(new Blob([text, module], { type: 'text/javascript' }));
        // Where the page forbids Workers, some browsers throw here and others send an error.
        try { worker = new Worker(address); } catch { reject(failure('unavailable')); return; }
        worker.onerror = event => { event.preventDefault(); reject(ready ? failure('run', { code: null, line: null, at }) : failure('unavailable')); };
        worker.onmessage = ({ data }) => {
          if (data.ready) {
            ready = true;
            if ('cases' in message) { at = 0; total = setTimeout(() => reject(failure('time', { at })), LIMITS.total); }
            wait(first);
            return;
          }
          try {
            const answer = next(data);
            if (typeof answer === 'number') { at += 1; wait(answer); } else resolve(answer.result);
          } catch (error) { reject(error); }
        };
        wait(LIMITS.start);
        worker.postMessage(message);
      });
    } finally {
      clearTimeout(timer);
      clearTimeout(total);
      signal?.removeEventListener('abort', stop);
      worker?.terminate();
      if (address) URL.revokeObjectURL(address);
    }
  }

  /** Translates a script that defines the function `name`. The result is for `run`: it is never kept in a file. */
  const compile = (source, { name = 'resposta', lang = 'pt-BR', signal } = {}) =>
    work('', { task: 'compile', source, name, lang }, { first: LIMITS.compile, signal }, ({ compiled, errors }) => {
      if (errors) throw failure('syntax', { errors });
      return { result: compiled };
    });

  /** The outputs of the function for each case, a list with its inputs. Each output is a number, a Float64Array by columns or { re, im }. */
  function run({ code, name, outputs }, cases, { lang = 'pt-BR', signal } = {}) {
    const results = [];
    if (!cases.length) return Promise.resolve(results);
    // The text of the translator is a module, and here it goes into the script of the Worker, that needs no other permission of the page.
    const module = `\nglobalThis.eevlLessonModule=()=>{"use strict";\n${code.replace(/^\/\/.*\n/, '').replace(/^export /gm, '')}\nreturn{__userFunctions};};`;
    return work(module, { task: 'run', name, outputs, elements: LIMITS.elements, lang, cases }, { first: LIMITS.case, signal }, ({ values, failed, done }) => {
      if (failed) throw failure('run', failed);
      if (done) return { result: results };
      results.push(values);
      return LIMITS.case;
    });
  }

  return { compile, run };
}
