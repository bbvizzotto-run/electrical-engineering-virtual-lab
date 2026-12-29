#!/usr/bin/env node
// Writes in data/papers.json what the page of papers takes from each model (title, authors, journal, DOI, citation and the figures of its scenarios),
// (or from the header of its script, for a paper reproduced in EEVL Scripts), so the page does not load the .evlm and the two never disagree. The rest of each entry is written by hand: docs/ARTIGOS.md.
//   node scripts/build-papers.mjs            # writes the file
//   node scripts/build-papers.mjs --check    # writes nothing (exit 1 if it is out of date)
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {workCitations} from '../assets/js/citation.js';
import {readHeader} from '../assets/js/script-header.js';

/** The scripts of papers live here, one file per paper: `data/paper-scripts/<id>.m`. */
export const SCRIPT_DIR = 'data/paper-scripts';
const at = (path) => new URL(`../${path}`, import.meta.url), FILE = at('data/papers.json');
/** The part of an entry that comes from the text of the model. Throws, with what is missing, when the model cannot be on the page. */
export function modelPart(text, id = 'model') {
  const m = createEvlmDocument(text).view.model, p = m.work?.publication ?? {};
  const authors = String(p.authors ?? '').split(';').map((a) => a.trim()).filter(Boolean), shows = [...new Set((m.scenarios ?? []).flatMap((s) => s.shows ?? []))].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  const missing = [...['title', 'year', 'venue', 'doi'].filter((k) => !p[k]).map((k) => `publication: ${k}`), ...(authors.length ? [] : ['publication: authors']), ...(shows.length ? [] : ['scenario with shows=[...]'])];
  if (missing.length) throw new Error(`${id}: missing ${missing.join(', ')}`);
  const {paper} = workCitations({title: p.title, work: {...m.work, authors: (m.work.authors ?? []).map((a) => a.name ?? a)}, references: m.references});
  return {title: p.title, authors, venue: p.venue, volume: p.volume, number: p.number, pages: p.pages, year: String(p.year), doi: p.doi, citation: paper.text || paper.abnt, shows};
}
/**
 * The same, from the text of a script of EEVL Scripts (docs/ARTIGOS.md): the data of the paper come from its header (`@publication`, `@reference` with the citation, `@shows`), and
 * `sha256` is the digest of the file, which the page puts in the link that opens it (so only this content opens).
 */
export function scriptPart(text, id = 'script') {
  const {work, references} = readHeader(text), p = work?.publication ?? {};
  const block = String(text).replace(/^\uFEFF/, '').split(/\r\n?|\n/); const header = block.slice(0, Math.max(0, block.findIndex((l) => !/^\s*(%(?!\{)|$)/.test(l))) || block.length);
  const shows = [...new Set(header.flatMap((l) => /^\s*%+\s*@shows\b[ \t]*(.*)$/i.exec(l)?.[1].split(';') ?? []).map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', {numeric: true}));
  const authors = String(p.authors ?? '').split(';').map((a) => a.trim()).filter(Boolean);
  const citation = references.find((r) => p.doi && r.toLowerCase().includes(p.doi.toLowerCase()));
  const missing = [...['title', 'year', 'venue', 'doi'].filter((k) => !p[k]).map((k) => `@publication: ${k}`), ...(authors.length ? [] : ['@publication: authors']), ...(shows.length ? [] : ['@shows']), ...(citation ? [] : ['@reference with the citation of the paper (it must contain the DOI)']),
    ...(work?.authors?.length ? [] : ['@author (who wrote the script)']), ...(work?.license ? [] : ['@license'])];
  if (missing.length) throw new Error(`${id}: missing ${missing.join(', ')}`);
  const wrong = [...(/^\d{4}$/.test(String(p.year)) ? [] : [`@publication year "${p.year}" is not a year`]), ...(/^10\.\d{4,9}\/\S+$/.test(p.doi) ? [] : [`@publication doi "${p.doi}" is not a DOI (10.xxxx/…)`])];
  if (wrong.length) throw new Error(`${id}: ${wrong.join('; ')}`);
  return {title: p.title, authors, venue: p.venue, volume: p.volume, number: p.number, pages: p.pages, year: String(p.year), doi: p.doi, citation, shows, sha256: createHash('sha256').update(text).digest('hex')};
}
/** The file of the script of an entry: only `data/paper-scripts/<id>.m`, so that an entry cannot point elsewhere in the repository. */
export function scriptFile(entry) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(entry.id))) throw new Error(`${entry.id}: the id of a paper with a script is one segment of lowercase letters, digits and hyphens`);
  if (entry.script !== `${SCRIPT_DIR}/${entry.id}.m`) throw new Error(`${entry.id}: "script" must be ${SCRIPT_DIR}/${entry.id}.m`);
  return entry.script;
}
export function buildPapers(data = JSON.parse(readFileSync(FILE, 'utf8'))) {
  const part = (entry) => entry.app === 'scripts' ? scriptPart(readFileSync(at(scriptFile(entry)), 'utf8'), entry.id) : modelPart(readFileSync(at(`experiments/fast-sim/examples/${entry.example}.evlm`), 'utf8'), entry.id);
  return {...data, papers: data.papers.map(({model, ...entry}) => ({...entry, model: part(entry)}))};
}
/** Lists of texts stay on one line. */
export const papersJson = (data) => JSON.stringify(data, null, 2).replace(/\[\s+("(?:[^"\\]|\\.)*"(?:,\s+"(?:[^"\\]|\\.)*")*)\s+\]/g, (_, inner) => `[${inner.replace(/",\s+"/g, '", "')}]`) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = papersJson(buildPapers());
  if (!process.argv.includes('--check')) writeFileSync(FILE, text);
  else if (text !== readFileSync(FILE, 'utf8')) { console.error('data/papers.json is out of date: run node scripts/build-papers.mjs'); process.exitCode = 1; }
}
