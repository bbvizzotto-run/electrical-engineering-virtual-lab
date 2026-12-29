// Worker de módulo do simulador rápido (docs/FAST-SIM.md). Recebe {type:'run', model, params} (ou {type:'script', role: 'init'|'post', model, params, result}: só aquele script, resposta {type:'scriptResult', output, figures, workspace}); responde
// Com `msg.live = {names, chunkMs?}` (modo ao vivo) envia também {type:'chunk', t, signals, times, final} (times: instantes das amostras novas de cada sinal discreto) a cada ~100 ms (só os sinais escolhidos; sem
// nomes válidos, probes e depois os primeiros sinais escalares gravados) e {type:'live', names} antes. Respostas: {type:'progress', fraction} | {type:'log', text} | {type:'result', t, signals, times, rates, figures, stats, output, workspace} (times/rates: sinais discretos, só as amostras) | {type:'error', message}.
import { changesByRun, resolveComponents, runModel, runReaderScript, runScriptRole, scriptHostOf } from './runner.js';
import { withReferenceFigures } from './reference-figures.js';
import { summarizeVars, workspaceRows } from './workspace-summary.js';
import { initKernels } from '../core/wasm-kernels.js';
import { createInstruments, rowsBuffers, keptBuffers } from './instruments.js';
import { scopeInstruments } from '../editor/domains/fastsim-widgets.js?v=1.1.183';
import { createCommandQueue, createTimedReplay } from '../editor/widgets/command-queue.js?v=1.1.183';

let lastProgress = 0;
let commandQueue = null;   // commands of the widgets of the run in progress: {type:'input', id, kind:'level'|'event', value, seq} arrive between slices and are applied at a step boundary
let instruments = null;   // oscilloscopes of the run in progress (`msg.instruments`, instruments.js): {type:'instrument', id, action, settings?} -> {type:'instrumentReply', ...}
let paused = false;   // {type:'pause'} / {type:'resume'} reach the Worker between slices of the run (the engine yields, see simulateSteps)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Kernels WebAssembly opcionais (docs/WASM-KERNELS.md): carregados uma vez por motor pedido; `msg.engine` = 'auto' (padrão) | 'js' | 'wasm'.
// Em 'auto' qualquer falha cai no JavaScript; o motor em uso vai para o log.
let kernelsReady = null, kernelsMode = null, loggedStatus = null;
const ensureKernels = (mode = 'auto') => {
  if (mode !== kernelsMode) { kernelsMode = mode; kernelsReady = initKernels({ mode }); }
  return kernelsReady;
};
const engineLog = (s) => `kernels: ${s.engine}${s.simd ? ' + simd' : ''}${s.reason && s.reason !== 'forced' ? ` (${s.reason})` : ''}`;
self.onmessage = async (ev) => {
  const msg = ev.data ?? {};
  if (msg.type === 'pause') { paused = true; self.postMessage({ type: 'paused' }); return; }
  if (msg.type === 'input') {   // `channels`: the commands of one gesture, [{id, value}], which reach the same step
    for (const q of msg.channels ?? [msg]) try { if (commandQueue && (msg.kind === 'event' ? commandQueue.edge : commandQueue.level)(String(q.id), Number(q.value)) === 0) self.postMessage({ type: 'log', text: `input: command of ${q.id} refused (queue full)` }); } catch (e) { self.postMessage({ type: 'log', text: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'instrument') {   // also while the run is paused: the buffer can be read and the trigger changed
    const r = instruments ? instruments.control(String(msg.id), msg.action, msg.settings) : { error: 'no-run' };
    self.postMessage({ type: 'instrumentReply', id: msg.id, action: msg.action, request: msg.request, ...r }, [...rowsBuffers(r.rows), ...keptBuffers(r.data)]);
    return;
  }
  if (msg.type === 'collect') {   // the page is stopping the run: it waits (this Worker is ended next) and gives the raw samples that would be lost with it
    paused = true;
    const list = instruments?.report({ last: true }) ?? [], kept = instruments?.all() ?? {};   // also the last screens: the stop may come before the first report
    self.postMessage({ type: 'collected', list, instruments: kept }, Object.values(kept).flatMap(keptBuffers));
    return;
  }
  if (msg.type === 'resume') { paused = false; self.postMessage({ type: 'resumed' }); return; }
  if (msg.type === 'sweep') {   // DC / AC analyses: many runs of the same model (assets/js/fastsim/analysis.js)
    try {
      await ensureKernels(msg.engine);
      const { runDcSweep, runAcSweep } = await import('./analysis.js');
      const run = (m, p, extra) => runModel(m, { ...(msg.params ?? {}), ...p }, { ...extra });
      const hooks = { run, onProgress: (f) => self.postMessage({ type: 'progress', fraction: f }), onLog: (text) => self.postMessage({ type: 'log', text }) };
      const r = msg.kind === 'dc' ? await runDcSweep(msg.model, msg.spec, hooks) : await runAcSweep(msg.model, msg.spec, hooks);
      self.postMessage({ type: 'sweepResult', kind: msg.kind, result: r });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'reader') {   // the analysis of who reads the model ({model, params, code, result, scenario}) -> {type:'readerResult', output, figureOps, files, rows, changed, error}
    try {
      await ensureKernels(msg.engine);
      const { vars, changed, ...r } = await runReaderScript(msg.model, msg.code, msg.params ?? {}, { result: msg.result, scenario: msg.scenario ?? '' });
      self.postMessage({ type: 'readerResult', ...r, rows: summarizeVars(vars), changed: summarizeVars(changed) });
    } catch (e) { self.postMessage({ type: 'error', message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'script') {   // ▶ of the init / post tab: only that script ({role, model, params, result: {t, signals, times} for post}) -> {type:'scriptResult', workspace, output, figures}
    try {
      await ensureKernels(msg.engine);
      const lines = [];
      const r = await runScriptRole(msg.model, msg.role === 'post' ? 'post' : 'init', msg.params ?? {}, { onLog: (text) => lines.push(String(text)), result: msg.result ?? null, scenario: msg.scenario ?? '' });
      self.postMessage({ type: 'scriptResult', role: msg.role, output: lines, figures: r.figures, files: r.files, workspace: workspaceRows({ initVars: r.initVars, postVars: r.postVars, instances: r.instances, constants: msg.model.constants, parameters: msg.model.parameters }) });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'flow') {   // operating point of drawn SEP regions (algebraic power flow, sep-flow.js): {model, params, regions} -> {type:'flowResult', results}, one per region
    try {
      await ensureKernels(msg.engine);
      const { solveRegionFlow } = await import('./sep-flow.js');
      const comps = await resolveComponents(msg.model, msg.params ?? {}, { onLog: (text) => self.postMessage({ type: 'log', text }) }), t0 = performance.now();
      self.postMessage({ type: 'flowResult', results: msg.regions.map((r) => solveRegionFlow(comps, r)), ms: performance.now() - t0 });   // ms: the algebraic solution only, not the model build
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type === 'rms') {   // RMS dynamics of drawn SEP regions (sep-rms.js): {model, params, regions, options} -> {type:'rmsResult', results}, one per region
    try {
      await ensureKernels(msg.engine);
      const { solveRegionRms, claimOrphanControls } = await import('./sep-rms.js');
      const comps = await resolveComponents(msg.model, msg.params ?? {}, { onLog: (text) => self.postMessage({ type: 'log', text }) });
      const scriptHost = await scriptHostOf(msg.model, msg.params ?? {});   // blocos script do controle (scripts.functions)
      self.postMessage({ type: 'rmsResult', results: claimOrphanControls(msg.regions.map((r) => solveRegionRms(comps, r, {
        ...(msg.options ?? {}), scriptHost,   // várias regiões no modelo: cada uma lê só os seus membros e os controles ligados às suas máquinas
        multi: msg.regions.length > 1, otherMembers: msg.regions.filter((o) => o !== r).flatMap((o) => o.members ?? []),
      }))) });
    } catch (e) { self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) }); }
    return;
  }
  if (msg.type !== 'run') return;
  paused = false;
  // `msg.commands` = [{t, id, kind, value}]: the recorded commands of a scenario are replayed, and the run takes no others
  const replay = Array.isArray(msg.commands) ? createTimedReplay(msg.commands) : null;
  commandQueue = replay ? null : createCommandQueue();
  instruments = null;
  try {
    const ks = await ensureKernels(msg.engine);
    if (ks !== loggedStatus) { loggedStatus = ks; self.postMessage({ type: 'log', text: engineLog(ks) }); }
    const live = msg.live ? msg.live : null;
    let wall0 = Date.now();
    const pickNames = (rec) => {
      const ok = (live.names ?? []).filter((n) => rec.includes(n));
      const plain = rec.filter((n) => !n.includes('.')), names = ok.length ? ok : (plain.length ? plain : rec).slice(0, 4);
      self.postMessage({ type: 'live', names });
      return names;
    };
    const newInputs = () => { const log = (replay ?? commandQueue).drainLog(); return log.length ? { inputs: log } : {}; };   // the commands applied since the last chunk: a continuous run is stopped without a result
    const sendChunk = (c) => {
      const seen = new Set(), tr = [];
      const add = (a) => { if (a.buffer.byteLength && !seen.has(a.buffer)) { seen.add(a.buffer); tr.push(a.buffer); } };
      add(c.t);
      for (const v of Object.values(c.signals)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
      for (const v of Object.values(c.times ?? {})) add(v);
      self.postMessage({ type: 'chunk', t: c.t, signals: c.signals, times: c.times ?? {}, final: c.final, ...newInputs() }, tr);
    };
    let lastReport = Date.now();
    const report = (force = false) => {   // what the screen of each oscilloscope shows: reduced traces; the raw samples stay in the Worker until they are asked for
      if (!instruments || (!force && Date.now() - lastReport < (msg.instrumentMs ?? 100))) return;
      lastReport = Date.now();
      const list = instruments.report(); if (list.length) self.postMessage({ type: 'instruments', list });
    };
    if (msg.scopes || msg.instruments?.length) instruments = createInstruments(msg.scopes ? scopeInstruments : msg.instruments);   // `scopes`: the scope widgets of the model
    const r = await runModel(msg.model, msg.params ?? {}, {
      instruments,
      scenario: msg.scenario ?? '', keepResult: true,
      ...(live ? { onChunk: sendChunk, chunkSignals: pickNames, chunkMs: live.chunkMs ?? 100 } : {}),
      continuous: !!msg.continuous, yieldMs: 30, commands: replay ?? commandQueue,
      onYield: async ({t}) => {   // lets pause / resume messages in; `realtime` paces the simulated time to the wall clock
        report();
        const p0 = Date.now();
        if (paused) self.postMessage({ type: 'pausedWait' });   // the page may now stop watching for a stall: the Worker is really idle
        while (paused) await sleep(40);
        wall0 += Date.now() - p0;
        if (msg.realtime) { const ahead = t / (msg.speed || 1) * 1000 - (Date.now() - wall0); if (ahead > 2) await sleep(Math.min(ahead, 100)); else await sleep(0); } else await sleep(0);
      },
      onProgress: (f) => { const t = Date.now(); if (t - lastProgress >= 50 || f >= 1) { lastProgress = t; self.postMessage({ type: 'progress', fraction: f }); } },
      onWidgetParams: (params) => self.postMessage({ type: 'widgets', params }),   // the page enables the commands after this: the faces then show what the engine uses
      onLog: (text) => self.postMessage({ type: 'log', text }),
    });
    report(true);
    const kept = instruments?.all();   // the raw buffers go with the result: this Worker ends with it
    const seen = new Set();   // buffers transferidos (sem cópia); sinais compartilhados entre nomes entram uma vez
    const add = (a) => { if (a instanceof Float64Array && a.buffer.byteLength && !seen.has(a.buffer)) seen.add(a.buffer); };
    add(r.t);
    for (const v of Object.values(r.signals)) { if (Array.isArray(v)) v.forEach(add); else add(v); }
    for (const v of Object.values(r.times ?? {})) add(v);
    for (const k of Object.values(kept ?? {})) for (const b of keptBuffers(k)) seen.add(b);
    self.postMessage({ type: 'result', ...(kept ? { instruments: kept } : {}), inputLog: r.inputLog, inputRefused: (r.inputRefused ?? 0) + (commandQueue?.refused ?? 0), inputDiscarded: r.inputDiscarded, t: r.t, signals: r.signals, times: r.times, rates: r.rates, figures: withReferenceFigures(r), ...(changesByRun(msg.model) ? { scriptVars: { init: r.initVars, post: r.postVars } } : {}), stats: r.stats, output: r.output, sigInfo: r.sigInfo, checks: r.checks, files: r.files, ...(r.postError ? { postError: r.postError } : {}), workspace: workspaceRows({ initVars: r.initVars ?? r.vars, postVars: r.postVars, instances: r.instances, constants: msg.model.constants, parameters: msg.model.parameters }) }, [...seen]);
  } catch (e) {
    self.postMessage({ type: 'error', code: e?.code, regions: e?.regions, message: String(e?.message ?? e) });
  }
};
