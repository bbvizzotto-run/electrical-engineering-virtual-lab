// Runs the scripts of a lesson, in Workers that can be stopped. See "Execução" in docs/EEVL-LECTURE-QUESTIONS.md.

/**
 * Everything is inside one function because its source is embedded in the saved lesson: it must not use anything outside its own body.
 * `open` is openLectureScript, for the scripts with a password. `packed` gives the engine as it is in the file: gzip, in Base64. The times are in ms.
 * `load` is for the engine to arrive and `start` for the Worker to answer. `elements` is the sum of what the cases of a check give.
 *
 * What fails is an Error with a `kind`:
 *   'unavailable'  this browser or page does not allow it;
 *   'syntax'       the translator refuses the script: `errors` has { code, message, line };
 *   'time'         a limit was reached: `at` is the case, when there is one;
 *   'run'          the script stopped with an error: `code`, `message`, `line` and `at`;
 *   'stopped'      by the `signal`.
 */
export function createLectureScripts(packed, limits = {}, open = null) {
  const LIMITS = { load: 30000, start: 10000, compile: 5000, case: 2000, total: 30000, cases: 1000, elements: 1e6, ...limits };
  const failure = (kind, details = {}) => Object.assign(new Error(details.message || kind), { kind }, details);

  let engine = null, waiting = 0;
  async function unpack() {
    const text = await packed();
    const bytes = Uint8Array.from(atob(text.trim()), character => character.charCodeAt(0));
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }

  /**
   * One Worker for each task: nothing of a script stays for the next one. `next` receives each answer, and gives the time for the one
   * after it, or { result }, that ends the task. The limits of time and the signal are there from the start, also while the engine loads.
   */
  async function work(module, message, { first, signal }, next) {
    let worker, address, timer, total, stop, leave, arrived = false;
    try {
      return await new Promise((resolve, reject) => {
        let ready = false, at = null, over = false;
        const end = error => { over = true; reject(error); };
        const wait = (time, late = () => (ready ? failure('time', { at }) : failure('unavailable'))) => { clearTimeout(timer); timer = setTimeout(() => end(late()), time); };
        stop = () => end(failure('stopped'));
        if (signal?.aborted) { stop(); return; }
        signal?.addEventListener('abort', stop);

        const start = text => {
          arrived = true;
          if (over) return;
          address = URL.createObjectURL(new Blob([text, module], { type: 'text/javascript' }));
          // Where the page forbids Workers, some browsers throw here and others send an error.
          try { worker = new Worker(address); } catch { end(failure('unavailable')); return; }
          const broken = () => end(ready ? failure('run', { code: null, line: null, at }) : failure('unavailable'));
          worker.onerror = event => { event.preventDefault(); broken(); };
          worker.onmessageerror = broken;
          worker.onmessage = ({ data }) => {
            if (over) return;
            if (data.ready) {
              ready = true;
              if ('cases' in message) { at = 0; total = setTimeout(() => end(failure('time', { at })), LIMITS.total); }
              wait(first);
              return;
            }
            try {
              const answer = next(data);
              if (typeof answer === 'number') { at += 1; wait(answer); } else resolve(answer.result);
            } catch (error) { end(error); }
          };
          wait(LIMITS.start);
          worker.postMessage(message);
        };
        // One load serves all the tasks. The one that failed, took too long or lost all who waited for it is not kept for the next.
        const load = engine ??= unpack();
        const forget = () => { if (engine === load) engine = null; };
        waiting += 1;
        leave = () => { waiting -= 1; if (!arrived && !waiting) forget(); };
        wait(LIMITS.load, () => { forget(); return failure('unavailable'); });
        load.then(start, () => { forget(); end(failure('unavailable')); });
      });
    } finally {
      leave?.();
      clearTimeout(timer);
      clearTimeout(total);
      signal?.removeEventListener('abort', stop);
      worker?.terminate();
      if (address) URL.revokeObjectURL(address);
    }
  }

  /**
   * Translates a script that defines the function `name`. The result is for `run`: it is never kept in a file. A script with a password comes as
   * { text, iv, key }, and the Worker opens it. In a frame that is isolated from its page only the page can do it.
   */
  async function compile(source, { name = 'resposta', lang = 'pt-BR', signal } = {}) {
    const translate = given => work('', { task: 'compile', source: given, name, lang }, { first: LIMITS.compile, signal }, ({ compiled, errors, closed }) => {
      if (errors) throw failure('syntax', { errors });
      return { result: closed ? null : compiled };
    });
    const compiled = await translate(source);
    if (compiled) return compiled;
    if (!open || !globalThis.crypto?.subtle) throw failure('unavailable');
    const text = await open(source).catch(() => { throw failure('syntax', { errors: [{ code: 'sealed', message: '', line: null }] }); });
    return translate(text);
  }

  /**
   * The outputs of the function for each case, a list with its inputs. Each output is a number, a Float64Array by columns or { re, im }.
   * With `shaped`, it is always { rows, cols, re, im }, or null when it is not of numbers. What stops it has in `results` the cases of before.
   */
  function run({ code, name, outputs }, cases, { lang = 'pt-BR', signal, shaped = false } = {}) {
    const results = [];
    if (!cases.length) return Promise.resolve(results);
    if (cases.length > LIMITS.cases) return Promise.reject(failure('run', { code: 'cases', line: null, at: null }));
    // The text of the translator is a module, and here it goes into the script of the Worker, that needs no other permission of the page.
    const module = `\nglobalThis.eevlLessonModule=()=>{"use strict";\n${code.replace(/^\/\/.*\n/, '').replace(/^export /gm, '')}\nreturn{__userFunctions};};`;
    return work(module, { task: 'run', name, outputs, elements: LIMITS.elements, lang, cases, shaped }, { first: LIMITS.case, signal }, ({ values, failed, done }) => {
      if (failed) throw failure('run', failed);
      if (done) return { result: results };
      results.push(values);
      return LIMITS.case;
    }).catch(error => { throw Object.assign(error, { results }); });
  }

  return { compile, run };
}
