// C Code Block (`c_function`): a C project (one main `.c` and any number of `.h`) whose `eevl_step_fast()` runs every Ts, with an optional
// `eevl_step_slow()` every `slowRatio`·Ts and an optional `eevl_init()`. The block generates the glue (ports, parameters, ABI v2 exports and
// descriptor, docs/C-CONTROLLER-ABI.md) and the user includes "eevl.h", which brings math and the names of the block's pins.
// This module is pure: it builds the files of a compilation and the signature that says whether `cWasm` is still current.
import {EEVL_HEADER} from '../c-compiler/eevl-header.js';
import {createController, ControllerError} from './c-controller.js';
import {activeText} from '../evlm/c-conditionals.js';

export const C_FUNCTION_MAX_PORTS = 16;
export const C_FUNCTION_MAX_FILES = 32;
export const C_FUNCTION_ENTRY_POINTS = ['__eevl_abi', '__eevl_desc', '__eevl_inputs', '__eevl_outputs', '__eevl_step', '__eevl_step_slow', '__eevl_init', '__eevl_period', '__eevl_period_slow', '__eevl_param'];
export const DEFAULT_MAIN = 'main.c';
export const DEFAULT_SOURCE = `#include "eevl.h"

/* Pins and parameters of the block are plain names here (declare more below). Ts is the sampling period. */
static double integ;

void eevl_step_fast(void) {
    double e = x1;
    integ += 0.1 * Ts * e;
    y1 = 2.0 * e + integ;
}
`;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const C_WORDS = new Set('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Complex _Imaginary Ts'.split(' '));
const FILE_SEG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const FILE_NAME = /^(?:[A-Za-z0-9_][A-Za-z0-9_-]{0,63}\/){0,4}[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(c|h)$/;
const count = (v, what) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > C_FUNCTION_MAX_PORTS) throw new Error(`C Code Block: ${what}: expected 1–${C_FUNCTION_MAX_PORTS}`); return n; };

/** `files` text (JSON object name -> text) -> object. Tolerant: anything else is an empty project. */
export function parseCFiles(text) {
  if (text && typeof text === 'object' && !Array.isArray(text)) return {...text};
  try { const o = JSON.parse(String(text ?? '')); return o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string')) : {}; } catch { return {}; }
}
export const stringifyCFiles = (files) => JSON.stringify(Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))));
export const validFileName = (name) => FILE_NAME.test(String(name)) && String(name).split('/').every((seg) => FILE_SEG.test(seg) && !seg.includes('..')) && name !== 'eevl.h' && name !== 'eevl_ports.h' && name !== 'eevl_glue.c';

/**
 * Ports of one side: comma-separated names, `name` or `name[w]` (a vector of width w); an empty entry (or a missing one) keeps `x1…` / `y1…`.
 * Returns [{name, width}] and throws on a bad list.
 */
export function cPortList(list, n, prefix, other = []) {
  const raw = String(list ?? '').trim() === '' ? [] : String(list).split(',').map((x) => x.trim());
  if (raw.length > n) throw new Error(`C Code Block: ${raw.length} names for ${n} ports`);
  const ports = Array.from({length: n}, (_, i) => {
    const m = /^([^[\]]*)(?:\[\s*([0-9]+)\s*\])?$/.exec(raw[i] ?? '');
    if (!m) throw new Error(`C Code Block: invalid name "${raw[i]}"`);
    const name = m[1].trim() || `${prefix}${i + 1}`, width = m[2] === undefined ? 1 : Number(m[2]);
    if (m[1].trim() !== '' && (!NAME.test(name) || name.startsWith('__') || name.startsWith('eevl') || C_WORDS.has(name))) throw new Error(`C Code Block: invalid name "${name}"`);
    if (!Number.isInteger(width) || width < 1 || width > 4096) throw new Error(`C Code Block: "${name}": width must be 1–4096`);
    return {name, width};
  });
  const all = [...ports.map((p) => p.name), ...other];
  for (const p of ports) if (all.indexOf(p.name) !== all.lastIndexOf(p.name)) throw new Error(`C Code Block: duplicate name "${p.name}"`);
  return ports;
}
export function cParamList(list, taken = []) {
  const names = String(list ?? '').trim() === '' ? [] : String(list).split(',').map((x) => x.trim());
  if (names.length > C_FUNCTION_MAX_PORTS) throw new Error(`C Code Block: at most ${C_FUNCTION_MAX_PORTS} parameters`);
  for (const n of names) {
    if (!NAME.test(n) || n.startsWith('__') || n.startsWith('eevl') || C_WORDS.has(n)) throw new Error(`C Code Block: invalid parameter name "${n}"`);
    if (taken.includes(n) || names.indexOf(n) !== names.lastIndexOf(n)) throw new Error(`C Code Block: duplicate name "${n}"`);
  }
  return names;
}
/** Resolved ports of the block: {ins, outs, params}. Tolerant when `strict` is false: a bad list shows the default names (the compiler reports the error). */
export function cFunctionPorts(p, strict = true) {
  const ni = count(p.nin ?? 1, 'inputs'), no = count(p.nout ?? 1, 'outputs');
  try {
    const ins = cPortList(p.inNames, ni, 'x'), outs = cPortList(p.outNames, no, 'y', ins.map((x) => x.name));
    return {ins, outs, params: cParamList(p.parNames, [...ins, ...outs].map((x) => x.name))};
  } catch (e) {
    if (strict) throw e;
    return {ins: Array.from({length: ni}, (_, i) => ({name: `x${i + 1}`, width: 1})), outs: Array.from({length: no}, (_, i) => ({name: `y${i + 1}`, width: 1})), params: []};
  }
}
/** Names beside the pins of the symbol: a vector shows its width. */
export const cFunctionPinLabels = (p) => { const r = cFunctionPorts(p ?? {nin: 1, nout: 1}, false); const f = (x) => (x.width > 1 ? `${x.name}[${x.width}]` : x.name); return {ins: r.ins.map(f), outs: r.outs.map(f)}; };

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
const defines = (text, fn) => new RegExp(`\\bvoid\\s+${fn}\\s*\\(\\s*(?:void)?\\s*\\)\\s*\\{`).test(text);
/** Which optional functions the project defines: {fast, slow, init}. Only the main .c and the headers count: other .c files are not compiled. */
export function cFunctionTasks(files, main = DEFAULT_MAIN) {
  const texts = Object.entries(files).filter(([n]) => n === main || n.endsWith('.h')).map(([, t]) => stripComments(t));
  // the functions of the code the build can take: a definition inside `#if 0` (or a branch the project's own #defines rule out) is not a task
  const defs = {};
  for (const t of texts) for (const m of t.matchAll(/^\s*#\s*define\s+([A-Za-z_]\w*)(?!\()[ \t]*([^\n]*)$/gm)) defs[m[1]] = m[2].trim();
  const all = texts.map((t) => activeText(t, defs)).join('\n');
  return {fast: defines(all, 'eevl_step_fast'), slow: defines(all, 'eevl_step_slow'), init: defines(all, 'eevl_init')};
}

/** The generated header: the declarations and the names of the pins as macros (`vo` is `eevl_in[0]`, a vector `iabc` is a pointer to its first element). */
function portsHeader({ins, outs, params}) {
  const lines = ['#ifndef EEVL_PORTS_H', '#define EEVL_PORTS_H', 'extern double eevl_in[], eevl_out[], Ts;'];
  for (const n of params) lines.push(`extern double ${n};`);
  const side = (list, arr) => { let at = 0; for (const p of list) { lines.push(p.width === 1 ? `#define ${p.name} ${arr}[${at}]` : `#define ${p.name} (${arr} + ${at})`); at += p.width; } };
  side(ins, 'eevl_in'); side(outs, 'eevl_out');
  lines.push('#endif', '');
  return lines.join('\n');
}
function glueSource({ins, outs, params}, tasks, slowRatio) {
  const nin = ins.reduce((a, p) => a + p.width, 0), nout = outs.reduce((a, p) => a + p.width, 0);
  const desc = JSON.stringify({abi: 2, prec: 8, inputs: ins, outputs: outs, params, slow: tasks.slow});
  const ptrs = params.length ? `double *__eevl_p[${params.length}] = {${params.map((n) => `&${n}`).join(', ')}}; return __eevl_i >= 0 && __eevl_i < ${params.length} ? __eevl_p[__eevl_i] : 0;` : 'return 0;';
  return `#include "eevl.h"
double eevl_in[${nin}], eevl_out[${nout}], Ts, eevl_ts_slow${params.map((n) => `, ${n}`).join('')};
void eevl_step_fast(void);${tasks.slow ? '\nvoid eevl_step_slow(void);' : ''}${tasks.init ? '\nvoid eevl_init(void);' : ''}
static const char eevl_desc_json[] = ${JSON.stringify(desc)};
int __eevl_abi(void) { return 2; }
const char *__eevl_desc(void) { return eevl_desc_json; }
double *__eevl_inputs(void) { return eevl_in; }
double *__eevl_outputs(void) { return eevl_out; }
double *__eevl_period(void) { return &Ts; }
double *__eevl_period_slow(void) { return &eevl_ts_slow; }
double *__eevl_param(int __eevl_i) { ${ptrs} }
void __eevl_step(void) { eevl_step_fast(); }${tasks.slow ? '\nvoid __eevl_step_slow(void) { eevl_step_slow(); }' : ''}${tasks.init ? '\nvoid __eevl_init(void) { eevl_init(); }' : ''}
`;
}

/** Everything a compilation needs: {files, entryPoints, noMain} (the `.c` that is compiled is the main one plus the generated glue; the `.h` all go along), or throws. */
export function cFunctionJob(p) {
  const files = parseCFiles(p.cFiles), main = String(p.cMain || DEFAULT_MAIN);
  if (typeof files[main] !== 'string') throw new Error(`C Code Block: the main file ${main} does not exist`);
  if (Object.keys(files).length > C_FUNCTION_MAX_FILES) throw new Error(`C Code Block: at most ${C_FUNCTION_MAX_FILES} files`);
  for (const n of Object.keys(files)) if (!validFileName(n)) throw new Error(`C Code Block: invalid file name "${n}"`);
  if (!main.endsWith('.c')) throw new Error(`C Code Block: the main file must be a .c`);
  const ports = cFunctionPorts(p), tasks = cFunctionTasks(files, main);
  if (!tasks.fast) throw new Error('C Code Block: define "void eevl_step_fast(void)"');
  const slow = Number(p.slowRatio ?? 0);
  if (!Number.isInteger(slow) || slow < 0) throw new Error('C Code Block: the slow-task ratio must be a whole number ≥ 0');
  if (tasks.slow && slow < 1) throw new Error('C Code Block: eevl_step_slow is defined, so the slow-task ratio must be ≥ 1');
  if (!tasks.slow && slow >= 1) throw new Error('C Code Block: the slow-task ratio is set but eevl_step_slow is not defined');
  const out = {'eevl.h': EEVL_HEADER.replace('#endif\n', '#include "eevl_ports.h"\n#endif\n'), 'eevl_ports.h': portsHeader(ports), 'eevl_glue.c': glueSource(ports, tasks, slow)};
  for (const [n, t] of Object.entries(files)) if (n === main || n.endsWith('.h')) out[n] = t;
  return {files: out, entryPoints: C_FUNCTION_ENTRY_POINTS.filter((n) => n !== '__eevl_step_slow' || tasks.slow).filter((n) => n !== '__eevl_init' || tasks.init), noMain: true};
}

function fnv(text, seed) { let h = seed >>> 0; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
/** Short fingerprint of what the compilation depends on (main file and headers only; a `.c` that is not main does not enter). */
export function cFunctionSignature(p) {
  const files = parseCFiles(p.cFiles), main = String(p.cMain || DEFAULT_MAIN);
  const used = Object.entries(files).filter(([n]) => n === main || n.endsWith('.h')).sort(([a], [b]) => (a < b ? -1 : 1));
  const text = JSON.stringify([used, Number(p.nin ?? 1), Number(p.nout ?? 1), String(p.inNames ?? '').trim(), String(p.outNames ?? '').trim(), String(p.parNames ?? '').trim(), Number(p.slowRatio ?? 0) || 0, main]);
  return [fnv(text, 2166136261), fnv(text, 0x9747b28c), text.length].map((x) => x.toString(16)).join('-');
}
export const cFunctionIsCurrent = (p) => Boolean(p.cWasm) && p.cStamp === cFunctionSignature(p);

/** One running instance (c-controller.js). `values` follow `parNames`. */
export function createCFunctionInstance(params, {id = 'C Code Block', values = [], Ts = Number(params.Ts)} = {}) {
  if (!cFunctionIsCurrent(params)) throw new ControllerError('abi', 'compile the current code and port configuration before simulation', {id});
  let bytes; try { bytes = Uint8Array.from(atob(params.cWasm), (c) => c.charCodeAt(0)); } catch { throw new ControllerError('module', 'invalid compiled code', {id}); }
  const slow = Number(params.slowRatio ?? 0) || 0;
  return {controller: createController(bytes, {id, values, Ts, TsSlow: slow * Ts}), slow};
}

/** Translates `/work/<file>(line)` diagnostics of the compiler into `file:line` and hides the generated files. */
export const cFunctionDiagnostics = (message) => String(message).replace(/\/work\/([A-Za-z0-9_.-]+)\((\d+)\)/g, '$1:$2');
