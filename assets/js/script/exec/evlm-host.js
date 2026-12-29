// simulate/validate do EEVL Scripts na página (docs/SCRIPT-EXECUTION.md, "Chamadas que esperam"): o Worker do script pede, a página
// compila o .evlm e simula no Worker do FastSim, como a AI Connection faz, com o mesmo núcleo (assets/js/evlm/run.js). O Worker
// do script não carrega o compilador do .evlm nem cria Workers (ele os desliga); a página é dona do Worker de simulação e o encerra
// num Stop ou no fim da sessão.
//
//   const h = createEvlmHost({ createSimWorker? }); await h.handle({op: 'simulate' | 'validate' | 'powerflow', text, values, lang, files?, path?}); h.dispose();
//
// `files` ({caminho: texto}) são os .evlm da pasta que component('x.evlm') pede, já lidos pelo Worker do script (a pré-passagem,
// fn-evlm.js); `path` é o caminho do arquivo principal, de onde os caminhos relativos partem.
//
// `simulate` responde o que runEvlm responde, com TODAS as amostras gravadas (Float64Array, transferidos sem cópia); `validate`
// responde {ok, canSimulate, problems}. Um pedido de cada vez por sessão: o script espera cada resposta antes de seguir.

const SIM_URL = new URL('../../fastsim/sim-worker.js', import.meta.url);

export function createEvlmHost({ createSimWorker } = {}) {
  let core = null, sim = null, compiler = null, disposed = false;
  const load = () => (core ??= import('../../evlm/run.js'));
  function dropSim() { if (sim) { sim.onmessage = null; sim.onerror = null; sim.terminate(); sim = null; } }
  function run(model, params, extra = {}) {
    return new Promise((resolve, reject) => {
      if (disposed) { reject(new Error('session closed')); return; }
      const w = sim ??= (createSimWorker ? createSimWorker(SIM_URL) : new Worker(SIM_URL, { type: 'module' }));
      w.onmessage = (e) => {
        const m = e.data ?? {};
        if (m.type === 'result') resolve(m);
        else if (m.type === 'error') reject(new Error(m.message ?? 'simulation failed'));
      };
      w.onerror = (e) => { dropSim(); reject(new Error((e && e.message) || 'simulation Worker failed')); };
      w.postMessage({ type: 'run', model, params, ...extra });
    });
  }
  function flow(model, params, regions) {
    return new Promise((resolve, reject) => {
      if (disposed) { reject(new Error('session closed')); return; }
      const w = sim ??= (createSimWorker ? createSimWorker(SIM_URL) : new Worker(SIM_URL, { type: 'module' }));
      w.onmessage = (e) => {
        const m = e.data ?? {};
        if (m.type === 'flowResult') resolve({ results: m.results, ms: m.ms });
        else if (m.type === 'error') reject(new Error(m.message ?? 'power flow failed'));
      };
      w.onerror = (e) => { dropSim(); reject(new Error((e && e.message) || 'simulation Worker failed')); };
      w.postMessage({ type: 'flow', model, params, regions });
    });
  }
  async function compileC(job) {
    const { createCCompiler } = await import('../../c-compiler/index.js');
    if (disposed) throw Object.assign(new Error('session closed'), { disposed: true });   // Stop during the import: no compiler is created for a host that was shut down
    return (compiler ??= createCCompiler()).compile(job);
  }
  return {
    async handle({ op, text, values, lang, files, path }) {
      const { validateEvlm, runEvlm, powerflowEvlm } = await load();
      if (op === 'validate') {
        const { ok, canSimulate, problems } = validateEvlm(String(text), { values: values ?? {}, lang, files: files ?? null, path: path ?? '' });
        return { ok, canSimulate, problems };
      }
      if (op === 'powerflow') return powerflowEvlm(String(text), { values: values ?? {}, lang, flow, files: files ?? null, path: path ?? '' });
      if (op !== 'simulate') throw new Error(`unknown request ${op}`);
      return runEvlm(String(text), { values: values ?? {}, lang, run, compileC, files: files ?? null, path: path ?? '' });
    },
    /** Before a parfor region: compiles once the C of the blocks with a program file in `files` ({path: text}, the .evlm payload of the region); {stamp: base64 module}. */
    async prepare({ files, lang }) {
      const { compileProgramsOf } = await load();
      if (disposed) throw Object.assign(new Error('session closed'), { disposed: true });
      return compileProgramsOf(files ?? {}, { compileC, lang: lang || 'en' });
    },
    dispose() { disposed = true; dropSim(); compiler?.dispose?.(); compiler = null; },
  };
}

/** Buffers (sem repetição) de um resultado de simulate, para transferir ao Worker do script sem copiar. */
export function transferList(r) {
  const seen = new Set();
  const add = (a) => { if (ArrayBuffer.isView(a) && a.buffer.byteLength && !seen.has(a.buffer)) seen.add(a.buffer); };
  if (r && r.t) add(r.t);
  for (const v of Object.values(r?.signals ?? {})) { if (Array.isArray(v)) v.forEach(add); else add(v); }
  for (const v of Object.values(r?.times ?? {})) add(v);
  return [...seen];
}
