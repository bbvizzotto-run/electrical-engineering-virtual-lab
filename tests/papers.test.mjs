// The page of papers to simulate: data/papers.json against the models, the search and the filters (docs/ARTIGOS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildPapers, modelPart, papersJson, scriptFile, scriptPart} from '../scripts/build-papers.mjs';
import {appOf, authorMatches, doiUrl, openPath, filterPapers, hasInitial, isNameQuery, modelPath, sameName, venueDetails, venueLine} from '../assets/js/papers-core.js';
import {buildEvlmPack, buildScriptsPack, PACK, SCRIPTS_PACK} from '../scripts/build-ai-packs.mjs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runScript} from './helpers/run-script.mjs';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';

const text = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), read = (path) => JSON.parse(text(path));
const {papers} = read('data/papers.json'), categories = read('data/categories.json'), LANGS = ['en', 'es', 'pt-BR'];

test('what comes from the models is up to date', () => assert.equal(text('data/papers.json'), papersJson(buildPapers()), 'run node scripts/build-papers.mjs'));

test('each paper is complete, in the three languages, and its model is a reference example that opens protected, or its script runs', async () => {
  const topics = new Set(categories.map((c) => c.id)), references = read('data/reference-examples.json').examples;
  assert.equal(new Set(papers.map((p) => p.id)).size, papers.length);
  for (const p of papers) {
    assert.ok(p.topics.length && p.topics.every((id) => topics.has(id)), `${p.id}: topics`);
    assert.ok(['open', 'closed'].includes(p.access) && ['full', 'partial'].includes(p.reproduces), p.id); assert.match(p.added, /^\d{4}-\d\d-\d\d$/); assert.match(p.model.doi, /^10\.\d{4,9}\/\S+$/);
    for (const field of ['summary', 'keywords', ...(p.reproduces === 'partial' || p.differences ? ['differences'] : [])]) { assert.deepEqual(Object.keys(p[field]).sort(), LANGS, `${p.id}: ${field}`); assert.ok(Object.values(p[field]).every((v) => v.length)); }
    assert.match(p.model.year, /^\d{4}$/);
    if (p.app === 'scripts') {
      const source = text(scriptFile(p)); assert.equal(createHash('sha256').update(source).digest('hex'), p.model.sha256, `${p.id}: the file of the script changed, run node scripts/build-papers.mjs`);
      const r = await runScript(source, {mode: 'fast', format: 'short', lang: 'en'});   // the reference of a script: it runs, and its checks against the numbers of the paper print FAIL when they fail
      assert.ok(r.ok, `${p.id}: ${r.error?.code} ${r.error?.message} (line ${r.error?.line})`); assert.ok(!/\bFAIL\b/.test(r.text), `${p.id}: a check of the script fails:\n${r.text}`);
    } else { assert.ok(EXAMPLES.some((e) => e.id === p.example), `${p.id}: example`); assert.ok(references[p.example], `${p.id}: reference`); }
  }
});

test('a model without the publication or without a scenario of a figure is refused, saying what is missing', () => {
  const body = '  netlist\n    G = ground(p=gnd)\n    V1 = vdc(p=a, n=gnd, V=10)\n    R1 = resistor(p=a, n=gnd, R=10)\n  end\n  simulation = transient(tStop=1e-3, dt=1e-5)\nend\n';
  assert.throws(() => modelPart(`evlm 1\nmodel m\n${body}`, 'm'), /m: missing publication: title, publication: year.*doi, publication: authors, scenario with shows/);
  const work = "  publication = paper(authors='Ana Souza; Bia Lima', title='PLL', year=2027, venue='Revista', doi='10.1234/abc')\n", scenario = "  scenarios\n    a = scenario(tStop=2e-3, shows=['Fig. 10', 'Fig. 2'])\n    b = scenario(tStop=1e-3, shows=['Fig. 2'])\n  end\n";
  const m = modelPart(`evlm 1\nmodel m\n${work}${scenario}${body}`);
  assert.deepEqual([m.authors, m.shows, m.year], [['Ana Souza', 'Bia Lima'], ['Fig. 2', 'Fig. 10'], '2027']); assert.match(m.citation, /SOUZA, Ana; LIMA, Bia\. PLL/);
});

const paper = (id, more, model) => ({id, example: id, topics: ['control-systems'], access: 'open', added: '2026-01-01', keywords: {}, summary: {}, ...more, model: {title: id, authors: ['Ana Conceição'], venue: 'Revista', year: '2020', doi: '10.1/x', shows: ['Fig. 1'], ...model}});
const list = [paper('b', {}, {year: '2024'}), paper('a', {access: 'closed', added: '2026-02-01', keywords: {'pt-BR': ['inversor'], en: ['inverter']}}, {doi: '10.2/yy'}), paper('c', {topics: ['power-systems']}, {year: '2022'})];
const ids = (options) => filterPapers(list, {categories, ...options}).map((p) => p.id).join('');

test('the search finds title, author, DOI and subject, without accents, in any language and order', () => {
  assert.equal(ids({query: 'CONCEICAO ana', sort: 'title'}), 'abc'); assert.equal(ids({query: 'inverter'}), 'a'); assert.equal(ids({query: 'inversor revista'}), 'a');
  assert.equal(ids({query: 'https://doi.org/10.2/yy'}), 'a'); assert.equal(ids({query: 'Sistemas Elétricos de Potência'}), 'c'); assert.equal(ids({query: 'inverter 2024'}), ''); assert.equal(ids({query: '  '}), 'abc');
});
test('the filters add up and the list is ordered', () => {
  assert.equal(ids({topic: 'power-systems'}), 'c'); assert.equal(ids({openOnly: true, sort: 'year'}), 'bc'); assert.equal(ids({topic: 'control-systems', openOnly: true}), 'b'); assert.equal(ids({sort: 'year'}), 'bca');
  assert.deepEqual(list.map((p) => p.id), ['b', 'a', 'c'], 'the list itself is not changed');
});
test('links and the line of the journal', () => {
  assert.equal(doiUrl('10.1109/OJIA.2026.3687471'), 'https://doi.org/10.1109/OJIA.2026.3687471'); assert.equal(doiUrl('10.1/a#b?c/d<1>'), 'https://doi.org/10.1/a%23b%3Fc/d%3C1%3E'); assert.equal(modelPath({example: 'pv-boost-mrac'}), 'experiments/fast-sim/index.html?example=pv-boost-mrac');
  assert.equal(venueLine({venue: 'Revista', volume: '7', pages: '1-2', year: '2026'}), 'Revista, vol. 7, pp. 1-2, 2026'); assert.equal(venueLine({venue: 'Revista', year: '2026'}), 'Revista, 2026');
});

test('a name with initials or inverted finds the author, with the initials in the right order', () => {
  const authors = ['Lucas V. Bellinaso', 'Leandro Michels', 'Ana Conceição'];
  for (const q of ['L. V. Bellinaso', 'Bellinaso, L.', 'bellinaso l v', 'L Bellinaso', 'LV Bellinaso'.replace('LV', 'L V'), 'Bellinaso, Lucas V.', 'lucas bellinaso', 'ANA CONCEICAO', 'Conceição, A.', 'Michels, L.', 'Bellinaso Lucas']) assert.ok(authorMatches(authors, q), q);
  for (const q of ['V Bellinaso', 'V. Bellinaso', 'Bellinaso, M.', 'Bellinaso, V.', 'V. Michels', 'Souza, L.', 'L. V. Michels', 'L. V. W. Bellinaso', 'Bellinaso', 'l', '']) assert.ok(!authorMatches(authors, q), q);
  assert.ok(hasInitial('Bellinaso L') && !hasInitial('"L. V. Bellinaso"') && !hasInitial('mrac 6') && !hasInitial('Fig. 6') && !hasInitial('10.2/yy'));
});
const people = [paper('p', {}, {title: 'Solar power', authors: ['Lucas V. Bellinaso'], venue: 'Congresso A'}), paper('q', {summary: {en: 'Follows Lucas V. Bellinaso'}}, {title: 'Solar power', authors: ['Maria Bellinaso'], venue: 'Congresso AB'}), paper('r', {}, {title: 'Wind', authors: ['Lucas Silva'], venue: 'Congresso A'})];
const find = (options) => filterPapers(people, {categories, sort: 'title', ...options}).map((p) => p.id).join('');
test('the search reads a name with an initial as a name, not as letters of the text', () => {
  assert.equal(find({query: 'Bellinaso'}), 'pq'); assert.equal(find({query: 'Bellinaso, L.'}), 'p'); assert.equal(find({query: 'L. V. Bellinaso'}), 'p'); assert.equal(find({query: 'L Bellinaso'}), 'p', 'the l of "solar" and of "Bellinaso" does not count');
  assert.equal(find({query: 'Bellinaso L'}), 'p'); assert.equal(find({query: 'Bellinaso M'}), 'q'); assert.equal(find({query: 'V Bellinaso'}), ''); assert.equal(find({query: 'solar'}), 'pq'); assert.equal(find({query: '"Congresso A"'}), 'pqr', 'a manual phrase is a text search');
});
test('a query of the text that has a one-letter word still searches the text; a DOI too', () => {
  const texts = [paper('t', {summary: {en: 'Control of a solar converter', 'pt-BR': 'controle e energia'}}, {title: 'Control of a solar converter', authors: ['Maria Bellinaso'], doi: '10.1000/a.123'})];
  const hit = (query) => filterPapers(texts, {query, categories}).length;
  for (const q of ['Control of a solar converter', 'controle e energia', '10.1000/a.123', 'https://doi.org/10.1000/a.123', 'a', 'solar converter', 'energia e']) assert.equal(hit(q), 1, q);
  assert.equal(hit('Bellinaso L'), 0); assert.equal(hit('Bellinaso M'), 1); assert.equal(hit('control of a wind'), 0);
  assert.ok(!isNameQuery(texts, 'a') && !isNameQuery(texts, 'Control of a solar converter') && isNameQuery(texts, 'Bellinaso, L.') && !isNameQuery(texts, 'Bellinaso'));
});
test('the buttons of the card are exact: the author and the venue, not the text', () => {
  assert.equal(find({author: 'Lucas V. Bellinaso'}), 'p', 'the paper that only quotes the name in the summary is not his'); assert.equal(find({author: 'Maria Bellinaso'}), 'q'); assert.equal(find({author: 'bellinaso, l.'}), 'p'); assert.equal(filterPapers([paper('z', {}, {authors: ['L. V. Bellinaso']})], {author: 'Lucas V. Bellinaso', categories}).length, 1, 'full name selected, paper has initials');
  assert.equal(find({venue: 'Congresso A'}), 'pr', 'Congresso AB is another one'); assert.equal(find({venue: 'congresso ab'}), 'q'); assert.equal(find({author: 'Lucas V. Bellinaso', venue: 'Congresso A'}), 'p'); assert.equal(find({author: 'Lucas V. Bellinaso', venue: 'Congresso AB'}), '');
  assert.equal(find({author: 'Lucas V. Bellinaso', query: 'wind'}), ''); assert.ok(sameName('Congresso  A.', 'congresso a'));
});
test('the venue may be a conference and its details follow it', () => {
  assert.equal(venueDetails({volume: '7', pages: '1-2', year: '2026'}), 'vol. 7, pp. 1-2, 2026'); assert.equal(venueDetails({year: '2026'}), '2026'); assert.equal(venueLine({venue: 'Congresso Brasileiro', year: '2026'}), 'Congresso Brasileiro, 2026');
});

const SCRIPT = `% @title Tuning of a PI controller
% @author Ana Souza; institution=UFSM
% @license CC-BY-4.0
% @publication authors=Ana Souza; Bia Lima; title=PI tuning; year=2027; venue=Congresso Brasileiro de Automatica; pages=1-8; doi=10.1234/cba.1
% @reference A. Souza and B. Lima, "PI tuning," in Congresso Brasileiro de Automatica, 2027, pp. 1-8, doi: 10.1234/cba.1
% @shows Fig. 3; Fig. 2; Table 1
x = 1;
`;
test('a paper reproduced in EEVL Scripts: the data come from the header of the script', () => {
  const m = scriptPart(SCRIPT, 'pi');
  assert.deepEqual([m.title, m.authors, m.venue, m.year, m.doi, m.shows], ['PI tuning', ['Ana Souza', 'Bia Lima'], 'Congresso Brasileiro de Automatica', '2027', '10.1234/cba.1', ['Fig. 2', 'Fig. 3', 'Table 1']]);
  assert.match(m.citation, /Souza and B\. Lima/); assert.equal(m.sha256, createHash('sha256').update(SCRIPT).digest('hex'));
  assert.equal(scriptPart(SCRIPT, 'pi').sha256, m.sha256); assert.notEqual(scriptPart(`${SCRIPT}y = 2;\n`, 'pi').sha256, m.sha256);
  assert.throws(() => scriptPart(SCRIPT.replace(/% @shows.*\n/, ''), 'pi'), /pi: missing @shows/);
  assert.throws(() => scriptPart(SCRIPT.replace(/% @reference.*\n/, '').replace('doi=10.1234/cba.1', 'doi=10.1/x'), 'pi'), /@reference/);
  assert.throws(() => scriptPart('x = 1;\n', 'pi'), /@publication: title, @publication: year, @publication: venue, @publication: doi, @publication: authors, @shows, @reference.*@author.*@license/);
  assert.throws(() => scriptPart(SCRIPT.replace(/% @author.*\n/, ''), 'pi'), /missing @author/); assert.throws(() => scriptPart(SCRIPT.replace(/% @license.*\n/, ''), 'pi'), /missing @license/);
  assert.throws(() => scriptPart(SCRIPT.replace('year=2027', 'year=nope'), 'pi'), /year "nope" is not a year/);
  const bad = SCRIPT.replace('doi=10.1234/cba.1', 'doi=NOT-A-DOI').replace('doi: 10.1234/cba.1', 'doi: NOT-A-DOI'); assert.throws(() => scriptPart(bad, 'pi'), /doi "NOT-A-DOI" is not a DOI/);
  assert.equal(scriptFile({id: 'pi', script: 'data/paper-scripts/pi.m'}), 'data/paper-scripts/pi.m');
  assert.throws(() => scriptFile({id: '../x', script: 'data/paper-scripts/../x.m'}), /one segment/); for (const id of ['A', 'a b', 'a/b', '.hidden', '']) assert.throws(() => scriptFile({id, script: `data/paper-scripts/${id}.m`}), /one segment/, id);
  for (const script of ['data/paper-scripts/other.m', '../x.m', 'assets/js/papers.js', 'data/paper-scripts/pi.m/../pi.m']) assert.throws(() => scriptFile({id: 'pi', script}), /"script" must be data\/paper-scripts\/pi\.m/);
  assert.equal(scriptPart(`% @shows Fig. 1\n${SCRIPT.replace(/% @shows.*\n/, '')}`, 'pi').shows.join(), 'Fig. 1', 'the header may be in any order');
  assert.equal(scriptPart(`${SCRIPT}% @shows Fig. 9\n`, 'pi').shows.length, 3, 'only the block of comments before the code is read');
});
test('the card opens a script in EEVL Scripts by link, pinned to its content, and a model in FastSim', () => {
  const s = paper('pi', {app: 'scripts', script: 'data/paper-scripts/pi tuning.m', example: undefined}, {sha256: 'ab12'}), repo = 'https://github.com/lucasbellinaso/electrical-engineering-virtual-lab';
  assert.equal(appOf(s), 'scripts'); assert.equal(appOf(paper('a', {}, {})), 'fastsim');
  const url = new URL(openPath(s, repo), 'https://x.test/'), link = new URL(url.searchParams.get('script'));
  assert.equal(url.pathname, '/experiments/scripts/index.html'); assert.equal(link.origin, 'https://raw.githubusercontent.com');
  assert.equal(link.pathname, '/lucasbellinaso/electrical-engineering-virtual-lab/main/data/paper-scripts/pi%20tuning.m'); assert.equal(link.hash, '#sha256=ab12');
  for (const repository of ['', undefined, 'https://example.org/x', 'not a url']) assert.equal(new URL(new URL(openPath(s, repository), 'https://x.test/').searchParams.get('script')).pathname, '/lucasbellinaso/electrical-engineering-virtual-lab/main/data/paper-scripts/pi%20tuning.m', 'without a usable configuration: the default repository, never "undefined"');
  assert.match(openPath(paper('a', {}, {}), repo), /^experiments\/fast-sim\/index\.html\?example=a$/);
  assert.equal(filterPapers([s, paper('b', {}, {})], {query: 'scripts', categories}).map((p) => p.id).join(), 'pi'); assert.equal(filterPapers([s, paper('b', {}, {})], {query: 'fastsim', categories}).map((p) => p.id).join(), 'b');
});
test('the files for the AI are up to date and ask for the file, not the paper', async () => {
  assert.equal(text(PACK), buildEvlmPack(), 'run node scripts/build-ai-packs.mjs'); assert.equal(text(SCRIPTS_PACK), await buildScriptsPack(), 'run node scripts/build-ai-packs.mjs');
  for (const [file, words] of [[PACK, ['evlm 1', 'shows=', 'NOT IN THE PAPER', 'node scripts/evlm.mjs check', 'resistor(', '## Grammar']], [SCRIPTS_PACK, ['@publication', '@shows', '@reference', 'NOT IN THE PAPER', 'node scripts/run-script.mjs', 'plot', 'statementAfterFunction']]]) {
    const pack = text(file); for (const w of words) assert.ok(pack.includes(w), `${file}: ${w}`); assert.ok(!/@[A-Z]+@/.test(pack), `${file}: a placeholder is left`);
  }
  const html = text('papers.html'); for (const id of ['prompt-fastsim', 'prompt-scripts']) assert.ok(html.includes(`id="${id}"`));
  for (const file of [PACK, SCRIPTS_PACK]) assert.ok(html.includes(`./${file}`), `${file} is linked`);
  const keys = ['papersAiTitle', 'papersAiIntro', 'papersAiChoose', 'papersAiPromptFastsim', 'papersAiPromptScripts', 'papersAiCopy', 'papersAiCopied', 'papersAiDownload', 'papersAiAfter', 'papersOpenScript', 'papersShowsScript'];
  for (const lang of LANGS) { const l = read(`locales/${lang}.json`); for (const k of keys) assert.ok(l[k], `${lang}: ${k}`); assert.match(l.papersAiPromptFastsim, /\.evlm/); assert.match(l.papersAiPromptScripts, /\.m\)/); }
});

test('the command line runs a self-contained script and says the line of an error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'run-script-')), run = (name, code) => { writeFileSync(join(dir, name), code); return spawnSync(process.execPath, [new URL('../scripts/run-script.mjs', import.meta.url).pathname, join(dir, name)], {encoding: 'utf8'}); };
  const ok = run('ok.m', 'x = 6*7;\ndisp(x)\n'); assert.equal(ok.status, 0); assert.match(ok.stdout, /42/);
  const syntax = run('syntax.m', 'x = 1;\ny = (2 +;\n'); assert.equal(syntax.status, 1); assert.match(syntax.stderr, /syntax\.m:2:/);
  const runtime = run('runtime.m', 'a = 1;\nb = naofunc(a);\n'); assert.equal(runtime.status, 1); assert.match(runtime.stderr, /runtime\.m:2: undefinedFunction/);
  writeFileSync(join(dir, 'a.csv'), '1,2\n3,4\n'); const files = run('files.m', "A = readmatrix('a.csv');\ndisp(A)\n"); assert.equal(files.status, 1, 'a file next to the script is not read: the command line is for self-contained scripts'); assert.match(files.stderr, /files\.m:1:/);
  assert.equal(spawnSync(process.execPath, [new URL('../scripts/run-script.mjs', import.meta.url).pathname], {encoding: 'utf8'}).status, 2);
});
