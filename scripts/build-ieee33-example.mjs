import { readFileSync, writeFileSync } from 'node:fs';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { exampleText } from './lib/ieee33-example.mjs';
const file = new URL('../experiments/fast-sim/examples/ieee33-contingencias.evlm', import.meta.url);
const {view} = createEvlmDocument(exampleText());
const problems = [...view.problems.syntax, ...view.problems.validation, ...view.problems.engine];
if (problems.length) throw new Error(JSON.stringify(problems));
const out = printEvlmModel(view.model), text = typeof out === 'string' ? out : out.text;
if (process.argv.includes('--check')) {
  if (readFileSync(file,'utf8') !== text) throw new Error('IEEE 33 example differs from generator');
} else writeFileSync(file,text);
