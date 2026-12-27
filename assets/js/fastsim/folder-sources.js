// Sources that live in the project folder (the same folder the EEVL Scripts and the model files use): the C project of a C Code Block / Simulated DSP is
// `file='controladores/principal.c'` plus the headers it includes, a BlackBox module is `file='controladores/observador.wasm'`. They are read when a run
// starts (main thread, before compiling) and put into the copy of the model the run uses; the document keeps only the path.
// `reader` = {readPath(path) -> text | null | {error}, readBytes(path) -> Uint8Array | null | {error}} (the folder panel).
import {validFileName, stringifyCFiles, C_FUNCTION_MAX_FILES} from './c-function.js';
import {programmableBlocks} from './programmable-blocks.js';
import {bytesToBase64} from './simple-c.js';
import {BLACKBOX_MAX_BYTES} from './blackbox.js';

import {joinPath as sharedJoinPath} from '../evlm/files.js';

const dirOf = (p) => p.split('/').slice(0, -1).join('/');
/** `a/b` + `../c.h` -> `a/c.h`; null when the path leaves the folder, is absolute, has a scheme or a backslash (the same rule as the .evlm files of the folder). */
export const joinPath = (dir, rel) => sharedJoinPath(dir, rel);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
/** Drops what `#if 0 ... #endif` leaves out of the build (nested conditionals counted), so an include there is not asked for. */
function dropIfZero(text) {
  const out = []; let skip = 0, depth = 0;
  for (const line of text.split('\n')) {
    const d = /^\s*#\s*(if|ifdef|ifndef|endif)\b(.*)/.exec(line);
    if (skip) {
      if (d) { if (d[1] === 'endif') { depth--; if (depth === 0) skip = 0; } else if (d[1] !== 'else') depth++; }
      continue;
    }
    if (d && d[1] === 'if' && /^\s*0\s*$/.test(d[2])) { skip = 1; depth = 1; continue; }
    out.push(line);
  }
  return out.join('\n');
}
/** The `#include "x.h"` names of a source (angle-bracket includes are the compiler's own headers; `#if 0` blocks and comments do not count). */
export const includesOf = (text) => [...dropIfZero(stripComments(String(text))).matchAll(/^\s*#\s*include\s*"([^"\n]+)"/gm)].map((m) => m[1]);

/**
 * The project of a C block kept in the folder: the main .c and, recursively, every `#include "x.h"` found beside the file that includes it or at the root of
 * the folder. Returns {cMain, cFiles} (cFiles: path -> text, paths relative to the folder). Throws an Error with the reason.
 */
export async function collectCProject(mainPath, reader) {
  const main = joinPath('', mainPath);
  if (!main || !/\.c$/.test(main)) throw new Error(`the C file "${mainPath}" must be a .c file inside the folder`);
  const files = {}, queue = [main];
  while (queue.length) {
    const path = queue.shift();
    if (path in files) continue;
    if (!validFileName(path)) throw new Error(`"${path}": the name of a C file may only use letters, digits, _ . - and folders of that kind`);
    const text = await reader.readPath(path);
    if (text === null || text === undefined) throw new Error(path === main ? `"${path}" is not in the project folder` : `"${path}" (included) is not in the project folder`);
    if (typeof text !== 'string') throw new Error(`"${path}": the file is too large`);
    files[path] = text;
    if (Object.keys(files).length > C_FUNCTION_MAX_FILES) throw new Error(`the project uses more than ${C_FUNCTION_MAX_FILES} files`);
    for (const inc of includesOf(text)) {
      if (inc === 'eevl.h') continue;
      // an include that is not in the folder (or leaves it) is not an error here: it may sit in a conditional (#ifdef) the build never takes; if the build needs it, the compiler stops at that line
      const beside = joinPath(dirOf(path), inc), root = joinPath('', inc);
      for (const cand of [beside, root]) if (cand && (cand in files || (await reader.readPath(cand)) !== null)) { queue.push(cand); break; }
    }
  }
  return {cMain: main, cFiles: files};
}

/** The bytes of a .wasm of the folder, as base64 (at most 4 MiB). */
export async function readFolderWasm(path, reader) {
  const p = joinPath('', path);
  if (!p || !/\.wasm$/i.test(p)) throw new Error(`the module "${path}" must be a .wasm file inside the folder`);
  const bytes = await reader.readBytes(p);
  if (!bytes) throw new Error(`"${p}" is not in the project folder`);
  if (!(bytes instanceof Uint8Array)) throw new Error(`"${p}": the file is larger than ${BLACKBOX_MAX_BYTES / 1048576} MiB`);
  if (bytes.length > BLACKBOX_MAX_BYTES) throw new Error(`"${p}": the file is larger than ${BLACKBOX_MAX_BYTES / 1048576} MiB`);
  return bytesToBase64(bytes);
}

/**
 * Before a run: every block with `file` set takes its code (C) or module (.wasm) from the folder, in place in `model` (the copy of the run).
 * Without a folder (`reader` null) a block that names a file stops the run with a message that says to open the folder.
 */
export async function resolveFolderSources(model, reader) {
  for (const c of programmableBlocks(model, ['c_function', 'blackbox', 'sim_dsp'])) {
    const file = String(c.params?.file ?? '').trim();
    if (!file) continue;
    const prog = c.type === 'sim_dsp' ? String(c.params.prog ?? 'c') : c.type === 'blackbox' ? 'blackbox' : 'c';
    if (prog === 'none') continue;
    if (!reader) throw new Error(`${c.id}: the file "${file}" lives in the project folder: open the folder to simulate`);
    try {
      if (prog === 'c') { const {cMain, cFiles} = await collectCProject(file, reader); c.params.cMain = cMain; c.params.cFiles = stringifyCFiles(cFiles); }
      else c.params.cWasm = await readFolderWasm(file, reader);
    } catch (e) { throw new Error(`${c.id}: ${e.message}`); }
  }
}
