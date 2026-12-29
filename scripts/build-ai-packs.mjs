#!/usr/bin/env node
// Builds the files that an author gives to an AI, with the PDF of a paper, so that it writes the model or the script of the paper (docs/ARTIGOS.md):
//   assets/ai/evlm-fastsim-para-ia.md   the FastSim model (.evlm); the task is docs/evlm/AI-ARTIGO.template.md
//   assets/ai/scripts-para-ia.md        the EEVL Scripts script (.m); the task is docs/SCRIPT-ARTIGO.template.md
// The language, the rules, the checks, the catalog and the examples are read from their own sources (docs/evlm/README.md, GRAMATICA.md, AI-GUIDE.md, catalog.json,
// the examples; the help of EEVL Scripts and its registry of functions), so the files do not go out of date: a test fails when one differs from the generated one.
//   node scripts/build-ai-packs.mjs            # writes the files
//   node scripts/build-ai-packs.mjs --check    # writes nothing (exit 1 if one is out of date)
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const at = (path) => new URL(`../${path}`, import.meta.url), read = (path) => readFileSync(at(path), 'utf8');
export const PACK = 'assets/ai/evlm-fastsim-para-ia.md', SCRIPTS_PACK = 'assets/ai/scripts-para-ia.md';
/** Headings of docs/evlm/README.md that the AI needs (a heading takes its text up to the next heading of the same or a higher level). */
export const README_SECTIONS = ['## 1. ', '## 2. ', '### Versão', '### `ports`', '### `constants` e `parameters`', '### `states` e `probes`', '### Scripts em cercas', '### `netlist`',
  '### Arrays de componentes', '### Ordem de execução', '### `simulation` e `analysis`', '### `requirements`', '### `checks`', '## 4. ', '## 5. '];
const level = (line) => /^(#{1,6}) /.exec(line)?.[1].length ?? 0;
/** The text of the section that starts with `heading`, inside code fences headings are not read. */
export function section(md, heading) {
  const lines = md.split('\n'); let fence = '', start = -1, depth = 0;
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s*(`{3,}|~{3,})/.exec(lines[i])?.[1], close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[i])?.[1];   // a fence closes with a line of the same mark alone, at least as long
    if (open && !fence) { fence = open; continue; }
    if (close && fence && close[0] === fence[0] && close.length >= fence.length) { fence = ''; continue; }
    if (fence || !level(lines[i])) continue;
    if (start < 0) { if (lines[i].startsWith(heading)) { start = i; depth = level(lines[i]); } }
    else if (level(lines[i]) <= depth) return lines.slice(start, i).join('\n').trimEnd();
  }
  if (start < 0) throw new Error(`section "${heading}" not found`);
  return lines.slice(start).join('\n').trimEnd();
}
/** One line per component: type(pins | parameters with default and unit). */
export function catalogText(catalog) {
  const out = [];
  for (const category of catalog.categories) {
    const items = Object.entries(catalog.components).filter(([, c]) => c.category === category);
    if (!items.length) continue;
    out.push(`### ${category}`, '', '```');
    for (const [id, c] of items) {
      const pins = (c.ports ?? []).map((p) => `${p.id}${p.vector ? '[]' : ''}${p.optional ? '?' : ''}:${p.kind}`).join(', ');
      const params = Object.entries(c.params ?? {}).map(([name, p]) => `${name}${p.default !== undefined && p.default !== '' ? `=${JSON.stringify(p.default)}` : ''}${p.unit ? ` ${p.unit}` : ''}${p.choices?.length ? ` {${p.choices.filter(Boolean).join('|')}}` : ''}`).join(', ');
      out.push(`${id}(${pins} | ${params})`);
    }
    out.push('```', '');
  }
  return out.join('\n').trimEnd();
}
/** Links to other files of the repository are no use to an AI that has only this file: the text stays, the link goes (code and links to https:// stay). */
export function unlink(md) {
  let fence = '';
  return md.split('\n').map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) { if (!fence) fence = mark; else if (/^\s*(`{3,}|~{3,})\s*$/.test(line) && mark[0] === fence[0] && mark.length >= fence.length) fence = ''; return line; }
    return fence ? line : line.replace(/\[([^\]\n]+)\]\((?!https?:)[^)\s]*\)/g, '$1');
  }).join('\n');
}
const demote = (md, by = 1) => md.replace(/^(#{1,6}) /gm, (m, h) => `${'#'.repeat(Math.min(6, h.length + by))} `);
/** The file as it must be on disk. */
export function buildEvlmPack() {
  const readme = read('docs/evlm/README.md');
  const paper = read('experiments/fast-sim/examples/pv-boost-mrac.evlm');
  const scenarios = (() => { const a = paper.indexOf('\n  scenarios\n'), b = paper.indexOf('\n  end\n', a); return paper.slice(a + 1, b + 7); })();
  const fences = (text) => `\`\`\`\`\n${text.trimEnd()}\n\`\`\`\``;
  const parts = {
    CATALOG: catalogText(JSON.parse(read('docs/evlm/catalog.json'))),
    README: README_SECTIONS.map((h) => demote(section(readme, h))).join('\n\n'),
    GRAMMAR: demote(read('docs/evlm/GRAMATICA.md').replace(/^# .*\n/, '')),
    GUIDE: demote(read('docs/evlm/AI-GUIDE.md').replace(/^# .*\n/, '')),
    EXAMPLE: `The scenarios of the paper model \`pv-boost-mrac\` (\`shows\` names the figures; \`disabled\` takes the averaged converter out of the scenarios that use the switched one):\n\n${fences(scenarios)}\n\nA small complete model, with checks, is in section 5 of the reference above.`,
  };
  const text = read('docs/evlm/AI-ARTIGO.template.md').replace(/@([A-Z]+)@/g, (m, k) => parts[k] ?? m);
  return `<!-- Generated by scripts/build-ai-packs.mjs from docs/evlm/AI-ARTIGO.template.md and the documents it reads. Do not edit by hand. -->\n${unlink(text).trimEnd()}\n`;
}
const helpMarkdown = (LANGUAGE) => LANGUAGE.topics.map((topic) => [`### ${topic.title}`, ...topic.blocks.map((b) => b.k === 'p' ? b.t : b.k === 'ul' ? b.items.map((i) => `- ${i}`).join('\n')
  : b.k === 'table' ? [`| ${b.head.join(' | ')} |`, `|${b.head.map(() => '---').join('|')}|`, ...b.rows.map((r) => `| ${r.join(' | ')} |`)].join('\n') : `\`\`\`matlab\n${b.code.trimEnd()}\n\`\`\``)].join('\n\n')).join('\n\n');
/** The names of the functions of EEVL Scripts, in lines of about 110 characters. */
export function functionList(names) {
  const lines = []; let line = '';
  for (const n of [...names].sort()) { if ((line + n).length > 110) { lines.push(line.trimEnd()); line = ''; } line += `${n} `; }
  return `${[...lines, line.trimEnd()].join('\n')}`;
}
export async function buildScriptsPack() {
  const {LANGUAGE} = await import('../experiments/scripts/help-content/language.js'), {names} = await import('../assets/js/script/runtime/registry.js');
  const studio = read('docs/SCRIPT-STUDIO.md');
  const parts = {
    LANGUAGE: helpMarkdown(LANGUAGE),
    FUNCTIONS: `\`\`\`\n${functionList(names())}\n\`\`\``,
    HEADER: demote(section(studio, '## Scripts por link e dados do trabalho'), 1),
  };
  const text = read('docs/SCRIPT-ARTIGO.template.md').replace(/@([A-Z]+)@/g, (m, k) => parts[k] ?? m);
  return `<!-- Generated by scripts/build-ai-packs.mjs from docs/SCRIPT-ARTIGO.template.md and the documents it reads. Do not edit by hand. -->\n${unlink(text).trimEnd()}\n`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const packs = [[PACK, buildEvlmPack()], [SCRIPTS_PACK, await buildScriptsPack()]];
  for (const [path, text] of packs) {
    if (!process.argv.includes('--check')) { mkdirSync(at('assets/ai'), {recursive: true}); writeFileSync(at(path), text); console.log(`${path}: ${text.length} characters`); }
    else if (text !== readFileSync(at(path), 'utf8')) { console.error(`${path} is out of date: run node scripts/build-ai-packs.mjs`); process.exitCode = 1; }
  }
}
