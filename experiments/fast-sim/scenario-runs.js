// Runs many models at the same time, one module Worker each (assets/js/fastsim/sim-worker.js), at most `limit` at once. No DOM and no texts: the page gives the
// messages and receives what each one answers. What comes back looks like one Worker to the page: `terminate()` and `postMessage()` (pause, resume) reach them all.

/** How many Workers at once: the threads of the machine minus one (it stays with the operating system and the page), and fewer only when the browser says there is little memory (`deviceMemory` is at most 8 and 8 means 8 GB or more: a computer with many threads is not reduced). */
export function workerLimit({hardwareConcurrency = 2, deviceMemory = 8} = {}) {
  return Math.max(1, Math.min(Math.max(1, (hardwareConcurrency || 2) - 1), deviceMemory <= 2 ? 2 : deviceMemory <= 4 ? 4 : Infinity));
}

/** The most Workers a person may ask for: the threads of the machine minus one. */
export const maxThreads = ({hardwareConcurrency = 2} = {}) => Math.max(1, (hardwareConcurrency || 2) - 1);
/** What runs: `chosen` (the number in the Scenarios tab) within 1 and `maxThreads`; without a choice, `workerLimit` (which also takes the memory into account). */
export const threadsToUse = (nav, chosen) => Number.isInteger(chosen) ? Math.min(Math.max(1, chosen), maxThreads(nav)) : workerLimit(nav);

/**
 * `jobs`: [{scenario, message}]. onResult(scenario, msg), onError(scenario, {message, ...}), onLog(scenario, text), onProgress({done, fraction}).
 * -> {finished: Promise (all answered, or terminate()), terminate(), postMessage(msg)}
 */
export function runScenarios(jobs, {makeWorker, limit = 2, reuse = false, timeoutMs = 0, onResult, onError, onLog = () => {}, onProgress = () => {}}) {
  limit = Math.max(1, limit);   // never more Workers at once than `limit` (the threads of the device): the next ones start as these end
  const waiting = [...jobs.entries()], active = new Map(), idle = [], timers = new Map(), part = jobs.map(() => 0);
  let done = 0, stopped = false, paused = false, finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  const report = () => onProgress({done, fraction: part.reduce((a, b) => a + b, 0) / Math.max(1, jobs.length)});
  function next() {
    if (stopped) return;
    if (done === jobs.length) { for (const w of idle.splice(0)) w.terminate(); finish(); return; }
    while (active.size < limit && waiting.length) start(...waiting.shift());
  }
  function start(i, {scenario, message}) {
    let w;
    /** Once for each job: its Worker goes (or, with `reuse`, waits for the next job: starting a Worker costs far more than a power flow), the answer is handed over, and the next one starts. */
    const end = (answer, ok = false) => { if (stopped || active.get(i) !== w) return; clearTimeout(timers.get(i)); timers.delete(i); active.delete(i); if (reuse && ok && w) { w.onmessage = w.onerror = w.onmessageerror = null; idle.push(w); } else w?.terminate(); part[i] = 1; done++; try { answer(); } catch (e) { onError(scenario, {message: String(e?.message ?? e)}); } report(); next(); };
    try { w = idle.pop() ?? makeWorker(); } catch (e) { active.set(i, w); end(() => onError(scenario, {message: String(e?.message ?? e)})); return; }
    active.set(i, w);
    w.onerror = (e) => { e.preventDefault?.(); end(() => onError(scenario, {message: e.message || e.filename || '?'})); };
    w.onmessageerror = () => end(() => onError(scenario, {message: 'message error'}));
    w.onmessage = ({data = {}}) => {
      if (stopped || active.get(i) !== w) return;
      if (data.type === 'progress') { part[i] = Math.min(1, data.fraction ?? 0); report(); }
      else if (data.type === 'log') onLog(scenario, String(data.text ?? ''));
      else if (data.type === 'error') end(() => onError(scenario, data));
      else if (data.type === 'result' || data.type === 'flowResult') end(() => onResult(scenario, data), true);
    };
    // a Worker the system killed (little memory) never answers: after the time limit the job fails and the others go on
    if (timeoutMs > 0) timers.set(i, setTimeout(() => end(() => onError(scenario, {message: `timeout (${Math.round(timeoutMs / 1000)} s)`})), timeoutMs));
    try { w.postMessage(message); if (paused) w.postMessage({type: 'pause'}); } catch (e) { end(() => onError(scenario, {message: String(e?.message ?? e)})); }   // a message that cannot be sent: the job fails now, it does not wait for the time limit
  }
  queueMicrotask(next);
  return {
    finished,
    terminate() {
      if (stopped) return; stopped = true;
      for (const t of timers.values()) clearTimeout(t); timers.clear(); waiting.length = 0;   // no time limit is left running after Stop, and nothing more starts
      for (const w of [...active.values(), ...idle.splice(0)]) { if (w) w.onmessage = w.onerror = w.onmessageerror = null; w?.terminate(); }
      active.clear(); finish();
    },
    postMessage(msg) { if (msg?.type === 'pause') paused = true; else if (msg?.type === 'resume') paused = false; for (const w of active.values()) try { w.postMessage(msg); } catch { /* that job ends by its own answer or time limit */ } },
  };
}
