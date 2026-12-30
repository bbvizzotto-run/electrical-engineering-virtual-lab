/**
 * The scientific run of a .evlm model, shared by the AI Connection, the command line and the EEVL Scripts (`simulate`, `validate`):
 * compile with the values asked for the root parameters, run, evaluate the checks, and answer everything the simulator recorded.
 * The reductions of each caller (the AI Connection's 200 points by default, at most 5000, and its JSON without NaN) happen after this,
 * in its own code: the EEVL Scripts gets every recorded sample.
 *
 *   validateEvlm(text, {values?, lang?})                       -> {ok, canSimulate, problems, compiled}
 *   await runEvlm(text, {values?, lang?, run, compileC?})     ->
 *     {ok: false, canSimulate: false, problems} |
 *     {ok: true, canSimulate: true, problems, checks, passed, t, signals, times, parameters, output, stats}
 *
 * `values.scenario`, in a model with no parameter of that name, chooses a scenario of the text by its name or label: its values (under the others asked for), its
 * run settings, the components it takes out and the commands of the widgets recorded in it. `run` gets {scenario, commands?} as its third argument.
 * `values` ({name: number | matrix | text | true/false | model descriptor}) go to the compiler, which checks their kind, limits and requirements; the run
 * gets the same values (a text as an expression in quotes, which the init evaluates to text). `run(model, params)` answers what runModel
 * answers; `compileC(job)` compiles the C of simple_c blocks, only when the model has one. `passed` is null when there are no checks.
 * `parameters` are the effective values of the root model's parameters (after `values` and the expressions), as the compiler gives them;
 * a model parameter gives the chosen descriptor ({evlm: 'model/1', source, ref, params, pins}). `files` ({path: text}) are the .evlm files
 * of the open folder that `component('x.evlm')` reads, `path` the main file's path (references are relative to it); `dependencies` lists
 * each file read with its SHA-256.
 * Nothing here touches the DOM, the network or files.
 * @module evlm/run
 */
import { compileEvlm } from './compile-fastsim.js';
import { isOff, offId, partsOf, settingsIn, unfold, valuesOf } from '../fastsim/scenarios.js';
import { scenarioCommands } from '../editor/domains/fastsim-widgets.js?v=1.1.183';
import { FASTSIM_ENGINE } from './fastsim-engine.js';
import { formatCheck } from './checks.js';
import { buildSimpleC } from '../fastsim/simple-c-build.js';
import { buildCFunction } from '../fastsim/c-function-build.js';
import { resolveFolderSources } from '../fastsim/folder-sources.js';
import { evlmView } from './fastsim-view.js';
import { regionsOfState } from '../editor/region-component.js?v=1.1.183';
import { isFlowRegion } from '../editor/region-flow-model.js?v=1.1.183';

const problemOf = (p, where) => ({ where, severity: p.severity ?? 'error', code: p.code, ...(p.kind ? { kind: p.kind } : {}), line: p.line, col: p.col, ...(p.file ? { file: p.file, fileLine: p.fileLine } : {}), message: p.message });
/** The problems of a compile, as the Text tab lists them: syntax and meaning, then what the FastSim does not run yet. */
export function problemsOf(c) {
  return [...c.problems.syntax.map((p) => problemOf(p, 'syntax')), ...c.problems.validation.map((p) => problemOf(p, 'validation')),
    ...c.problems.engine.map((p) => problemOf({ ...p, severity: 'error' }, 'engine'))];
}

/** Compile only: the problems, whether the text is valid (`ok`: no error but the engine's) and whether the FastSim runs it. */
export function validateEvlm(text, { values = {}, lang = 'en', files = null, path = '' } = {}) {
  const chosen = Object.hasOwn(values, 'scenario') ? scenarioOf(text, values, { lang, files, path }) : null;
  const compiled = compileEvlm(text, { engine: FASTSIM_ENGINE, lang, values: chosen?.values ?? values, files, path, parts: chosen?.parts ?? null });   // checked with the circuit the scenario leaves
  const problems = [...problemsOf(compiled), ...(chosen?.problem ? [chosen.problem] : [])];
  if (chosen?.problem) compiled.canSimulate = false;
  else if (chosen && compiled.canSimulate) applyScenario(compiled, chosen, problems, lang);
  return { ok: !problems.some((p) => p.severity === 'error' && p.where !== 'engine'), canSimulate: !!compiled.canSimulate, problems, compiled };
}

/** Effective values of the root model's parameters: {name: value} (number, text, true/false or a matrix as rows). */
export function effectiveParameters(c) {
  const m = c.ir?.models?.[c.ir.root];
  // um parâmetro de modelo dá o descritor escolhido na forma de entrada (com o marcador do envelope), pronto para voltar como valor
  return Object.fromEntries(Object.entries(m?.parameters ?? {}).map(([name, p]) => [name, p.kind === 'model' ? (p.descriptor ? { evlm: 'model/1', ...p.descriptor } : null) : p.value ?? p.expr]));
}

/**
 * The reader of the project folder for the blocks that keep their C code or .wasm in a file (`file='ctl/main.c'`): `folder` ({readPath, readBytes}, the
 * folder panel of the page) or, without it, the files the caller handed in `files` ({path: text}: the C sources and headers as text, a .wasm as base64; what the
 * pre-pass of Scripts and parfor collects from the open folder, evlm/files.js). An entry a limit left out ({skipped}) reads as a file too large.
 */
function folderReader(folder, files) {
  if (folder) return folder;
  if (!files) return null;
  const bytesOf = (b64) => { try { return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return null; } };
  return {
    readPath: async (p) => (typeof files[p] === 'string' ? files[p] : files[p]?.skipped ? { error: files[p].skipped === 'budget' ? 'budget' : 'fileTooLarge' } : null),
    readBytes: async (p) => (typeof files[p] === 'string' ? bytesOf(files[p]) : files[p]?.skipped ? { error: files[p].skipped === 'budget' ? 'budget' : 'fileTooLarge' } : null),
  };
}

const SAY = {
  'pt-BR': { none: (n, all) => `O modelo não tem o cenário '${n}'${all ? ` (tem: ${all})` : ''}.`, lost: (n) => `Comandos de ${n} ignorados: não há esse widget de comando ativo no circuito.` },
  en: { none: (n, all) => `The model has no scenario '${n}'${all ? ` (it has: ${all})` : ''}.`, lost: (n) => `Commands of ${n} ignored: the circuit has no such active command widget.` },
  es: { none: (n, all) => `El modelo no tiene el escenario '${n}'${all ? ` (tiene: ${all})` : ''}.`, lost: (n) => `Comandos de ${n} ignorados: el circuito no tiene ese widget de comando activo.` },
};
const bare = (v) => (typeof v === 'string' && /^'[\s\S]*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : v);
/** What the scenarios take out of the root model, by the names of the text: {varies, out} sets. The names of `disabled` are read as the Canvas reads them (scenarios.js),
 *  over the components and editor ids of the model compiled with the scenario's values, which may change how many instances an array has. */
function partsFor(c, name) {
  if (!c.model) return null;
  const names = c.ids?.[c.ir.root] ?? {}, parts = partsOf({ components: [...(c.model.diagram?.components ?? []), ...(c.model.netlist?.components ?? [])] }, () => true, names);
  const own = Object.entries(valuesOf(unfold(c.model.scenarios ?? [], parts).find((s) => s.name === name))).filter(([k]) => isOff(k)).map(([k, off]) => [names[offId(k)] ?? offId(k), off]);
  return { varies: new Set(own.map(([n]) => n)), out: new Set(own.filter(([, off]) => off).map(([n]) => n)) };
}
/** The scenario `values.scenario` names: {name, scenario, values: what the compiler gets} or {problem}. null: the model has a parameter with that name, or does not compile. */
function scenarioOf(text, values, { lang, files, path }) {
  const { scenario, ...others } = values, c = compileEvlm(text, { engine: FASTSIM_ENGINE, lang, files, path }), root = c.ir?.models?.[c.ir.root];
  if (!root || Object.hasOwn(root.parameters ?? {}, 'scenario')) return null;
  const list = root.scenarios ?? [], name = String(bare(scenario)), found = list.find((s) => s.name === name) ?? list.find((s) => s.label === name);
  if (!found) return { values: others, problem: { where: 'validation', severity: 'error', code: 'E106', kind: 'unknownScenario', line: 1, col: 1, message: (SAY[lang] ?? SAY.en).none(name, list.map((s) => s.name).join(', ')) } };
  const known = root.parameters ?? {}, own = Object.fromEntries(Object.entries(found.values ?? {}).filter(([k]) => Object.hasOwn(known, k)).map(([k, v]) => [k, bare(v)]));
  const chosen = { ...own, ...others };
  return { name: found.name, values: chosen, parts: list.some((s) => s.disabled?.length) ? partsFor(compileEvlm(text, { engine: FASTSIM_ENGINE, lang, values: chosen, files, path }), found.name) : null };
}
/** The run settings of the scenario and its commands (`compiled.replay`); its values and the components it takes out are already in what was compiled. */
function applyScenario(c, { name }, problems, lang) {
  const s = c.model.scenarios.find((x) => x.name === name);
  c.model.simulation = { ...c.model.simulation, ...settingsIn(valuesOf(s)) };
  const comps = [...(c.model.diagram?.components ?? []), ...(c.model.netlist?.components ?? [])];
  const { commands, missing } = scenarioCommands(s.commands, comps);
  if (missing.length) problems.push({ where: 'validation', severity: 'warning', code: 'W212', kind: 'scenarioCommands', line: 1, col: 1, message: (SAY[lang] ?? SAY.en).lost(missing.join(', ')) });
  c.replay = { scenario: name, ...(commands.length ? { commands } : {}) };
}

/** The parameters a run gets: a text parameter runs as an expression in quotes, which the init evaluates to text. */
function runParams(c, model, values) {
  const textParams = new Set(Object.entries(c.ir.models[c.ir.root].parameters ?? {}).filter(([k, p]) => typeof p.value === 'string' && (typeof values[k] === 'string' || /^'.*'$/s.test(String(p.expr ?? '').trim()))).map(([k]) => k));
  return Object.fromEntries(Object.entries(model.parameters ?? {}).map(([k, p]) => [k, textParams.has(k) && !/^'.*'$/s.test(String(p.value)) ? `'${String(p.value).replace(/'/g, "''")}'` : p.value]));
}

const noView = (lang) => ({ 'pt-BR': 'Não foi possível montar o desenho do modelo para o fluxo de potência.', es: 'No se pudo construir el dibujo del modelo para el flujo de potencia.' }[lang] ?? 'The drawing of the model could not be built for the power flow.');
const NO_REGION = {
  'pt-BR': 'O desenho não tem Região SEP de fluxo de potência: powerflow resolve o ponto de operação algébrico das regiões.',
  en: 'The drawing has no SEP power-flow region: powerflow solves the algebraic operating point of the regions.',
  es: 'El dibujo no tiene Región SEP de flujo de potencia: powerflow resuelve el punto de operación algebraico de las regiones.',
};
/**
 * The algebraic operating point (power flow) of the SEP regions of a model, as the page solves it for a scenario (`flow` message of the simulation Worker, sep-flow.js):
 * the same compile, scenario and values as `runEvlm`, and no second solver. `flow(model, params, regions)` answers {results, ms}, one result per region
 * (`solveRegionFlow`: ok, buses, totals, islands, diagnostics...). A flow that does not converge is a result with ok false, not an exception.
 *   await powerflowEvlm(text, {values?, lang?, flow, files?, path?}) -> {ok: false, canSimulate, problems} | {ok: true, canSimulate: true, problems, results, ms}
 */
export async function powerflowEvlm(text, { values = {}, lang = 'en', flow, files = null, path = '' } = {}) {
  const { compiled: c, problems } = validateEvlm(text, { values, lang, files, path });
  const noRegion = () => ({ ok: false, canSimulate: false, problems: [...problems, { where: 'validation', severity: 'error', code: 'E-flow-region', line: 1, col: 1, message: NO_REGION[lang] ?? NO_REGION.en }] });
  // An electrical island without reference (E110) is the expected result of an outage in a region of power flow: the flow reports it as a de-energized island, so it
  // does not stop this run (it would stop a time simulation, which is what `canSimulate` says). Any other error does.
  const only110 = problems.filter((p) => p.severity === 'error' && p.where !== 'engine').every((p) => p.code === 'E110');
  if (!c.canSimulate && !(c.model && only110 && !problems.some((p) => p.where === 'engine'))) return { ok: false, canSimulate: false, problems };
  if (typeof flow !== 'function') throw new Error('evlm: no flow runner');
  // The regions are in the drawing of the document, not in the netlist the compile gives: the model of the page's operating point (`scenarioModel` of FastSim).
  const chosen = Object.hasOwn(values, 'scenario') ? scenarioOf(text, values, { lang, files, path }) : null, own = chosen?.values ?? values;
  const plain = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, bare(v)]));
  // the same dependencies as the compile above (`files`, `path`): a drawing that reads component('sub/model.evlm') must not lose it here
  const view = evlmView(text, { lang, values: plain, files, path });
  // the view must be what was validated: any error here other than the island without reference would be a drawing that lost something on the way
  const viewErrors = view.model ? problemsOf(view).filter((p) => p.severity === 'error' && p.where !== 'engine' && p.code !== 'E110') : [];
  if (viewErrors.length) return { ok: false, canSimulate: false, problems: [...problems, ...viewErrors] };
  if (!view.model) return { ok: false, canSimulate: false, problems: [...problems, { where: 'syntax', severity: 'error', code: 'E-flow-view', line: 1, col: 1, message: noView(lang) }] };
  if (view.layout?.refused && !view.model.diagram) return { ok: false, canSimulate: false, problems: [...problems, { where: 'layout', severity: 'error', code: 'E-flow-view', line: 1, col: 1, message: noView(lang) }] };
  const model = structuredClone(view.model), drawn = model.diagram, regions = drawn ? regionsOfState(drawn).regions.filter(isFlowRegion) : [];
  if (!regions.length) return noRegion();
  if (chosen?.name) {
    const mine = unfold(model.scenarios ?? [], partsOf(drawn, () => true, view.ids?.[view.root])).find((x) => x.name === chosen.name);
    const off = new Map(Object.entries(mine?.values ?? {}).filter(([k]) => isOff(k)).map(([k, v]) => [offId(k), v]));
    for (const comp of drawn.components ?? []) if (off.has(comp.id)) { if (off.get(comp.id)) comp.disabled = true; else delete comp.disabled; }
  }
  const r = await flow(model, runParams(c, model, values), regions);
  return { ok: true, canSimulate: true, problems: problems.map((p) => (p.code === 'E110' ? { ...p, severity: 'warning' } : p)), results: r.results, ms: r.ms ?? null };
}

export async function runEvlm(text, { values = {}, lang = 'en', run, compileC, files = null, path = '', folder = null } = {}) {
  const { compiled: c, problems } = validateEvlm(text, { values, lang, files, path });
  if (!c.canSimulate) return { ok: false, canSimulate: false, problems };
  if (typeof run !== 'function') throw new Error('evlm: no runner');
  const model = structuredClone(c.model), params = runParams(c, model, values);
  const noC = () => { throw new Error('this model has C blocks and no C compiler is available here'); };
  let folderModules = [];
  try { folderModules = (await resolveFolderSources(model, folderReader(folder, files))).modules; } catch (e) { return { ok: false, canSimulate: false, problems: [...problems, { where: 'folder', severity: 'error', code: 'folder-source', message: String(e?.message ?? e) }] }; }
  await buildSimpleC(model, compileC ?? noC);
  await buildCFunction(model, compileC ?? noC);
  const r = await run(model, params, c.replay ?? {});
  const checks = (r.checks ?? []).map((x) => ({ ...x, text: formatCheck(x, lang) }));
  return {
    ok: true, canSimulate: true, problems, checks, passed: checks.length ? checks.every((x) => x.passed) : null,
    t: r.t, signals: r.signals ?? {}, times: r.times ?? {}, parameters: effectiveParameters(c), output: r.output ?? [], stats: r.stats,
    ...(c.ir.dependencies ? { dependencies: c.ir.dependencies } : {}),
    ...(folderModules.length ? { modules: folderModules } : {}),
  };
}

/**
 * The C modules of the blocks with a program in `files` ({path: text}: the .evlm and the programs, as the pre-pass of Scripts collects them), compiled once with
 * `compileC`: {modules: {stamp: base64 module}, errors: {stamp: compiler message}}. The blocks are the ones of each compiled model (no text filter: any quoting and any
 * submodel counts). A model the compiler cannot take or whose parameters have no default is left to the run, which says why; a C error does not stop here: it travels by
 * stamp and is thrown only by the simulation that uses the block. The Workers of a parfor have no compiler: they take these (fastsim/c-function-build.js, seedCFunctionCache).
 */
export async function compileProgramsOf(files, { compileC, lang = 'en' }) {
  const modules = {}, errors = {};
  for (const [path, text] of Object.entries(files ?? {})) {
    if (!/\.evlm$/i.test(path) || typeof text !== 'string') continue;
    const c = compileEvlm(text, { engine: FASTSIM_ENGINE, lang, files, path });
    if (!c.canSimulate) continue;
    const model = structuredClone(c.model);
    try { await resolveFolderSources(model, folderReader(null, files)); } catch { continue; }
    await buildCFunction(model, compileC, modules, errors);
  }
  return { modules, errors };
}
