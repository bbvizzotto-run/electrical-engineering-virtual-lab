#!/usr/bin/env node
// Runs an EEVL Scripts file (.m or .evls) in Node with the real translator and runtime, as Fast Run does, and prints what the Command Window would show.
//   node scripts/run-script.mjs <file.m> [--debug]      exit 0 when it runs; 1 with the error (code, message and line) when it does not
// Only SELF-CONTAINED scripts: reading a file (readmatrix, load…) fails with "No folder is open", as in the page without a folder, because no file is given to the run. Figures are not
// drawn: calls to plot and the like run, so errors in them show. Trusted scripts only (they run on this machine).
import {readFileSync, existsSync} from 'node:fs';
import {runScript} from '../tests/helpers/run-script.mjs';

const file = process.argv[2], debug = process.argv.includes('--debug');
if (!file || file.startsWith('--') || !existsSync(file)) { console.error('usage: node scripts/run-script.mjs <file.m> [--debug]'); process.exit(2); }
const r = await runScript(readFileSync(file, 'utf8'), {mode: debug ? 'debug' : 'fast', format: 'short', lang: 'en'});
process.stdout.write(r.text.endsWith('\n') || !r.text ? r.text : `${r.text}\n`);
if (!r.ok) { console.error(`${file}:${r.error?.line ?? '?'}: ${r.error?.code}: ${r.error?.message}`); process.exit(1); }
