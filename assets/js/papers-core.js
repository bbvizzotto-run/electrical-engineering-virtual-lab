/**
 * The page of papers that can be simulated (papers.html): what is searched, filtered and linked. No DOM.
 * The data is data/papers.json. In each entry, `model` is written by scripts/build-papers.mjs from the .evlm; the rest is written by hand (docs/ARTIGOS.md).
 * @module papers-core
 */
import {normalizeText} from './catalog.js';

/** A DOI may have `#`, `?` or `%` in it: each part is encoded, the bars stay. */
export const doiUrl = (doi) => `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
/** `fastsim` (a model .evlm that is an example of FastSim) or `scripts` (a script of EEVL Scripts, in `data/paper-scripts/`). */
export const appOf = (paper) => (paper.app === 'scripts' ? 'scripts' : 'fastsim');
/** Address of the model in FastSim, relative to the root of the site. */
export const modelPath = (paper) => `experiments/fast-sim/index.html?example=${encodeURIComponent(paper.example)}`;
/** Where the scripts of the papers are published when the configuration (`repositoryUrl` of data/config.json) cannot be read. */
export const DEFAULT_REPOSITORY = 'https://github.com/lucasbellinaso/electrical-engineering-virtual-lab';
/**
 * Address, relative to the root of the site, that opens the paper in its application: the example in FastSim, or the script in EEVL Scripts by link
 * (`?script=`, docs/SCRIPT-STUDIO.md "Scripts por link"): the file of the repository, with its `#sha256=` so that only that content opens. The revision is `main`, or
 * the commit in `scriptRef` of the entry (a script that must stay available as it was, even if the file is later changed or removed).
 */
export function openPath(paper, repositoryUrl = '') {
  if (appOf(paper) !== 'scripts') return modelPath(paper);
  const [, owner, repo] = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)\/?$/.exec(repositoryUrl) ?? /^https:\/\/github\.com\/([^/]+)\/([^/]+?)\/?$/.exec(DEFAULT_REPOSITORY);
  const raw = `https://raw.githubusercontent.com/${owner}/${repo}/${paper.scriptRef ?? 'main'}/${paper.script.split('/').map(encodeURIComponent).join('/')}#sha256=${paper.model.sha256}`;
  return `experiments/scripts/index.html?script=${encodeURIComponent(raw)}`;
}
/** What follows the name of the journal or conference: 'vol. 7, pp. 547-562, 2026'. */
export const venueDetails = ({volume, number, pages, year}) => [volume && `vol. ${volume}`, number && `no. ${number}`, pages && `pp. ${pages}`, year].filter(Boolean).join(', ');
/** 'IEEE Open Journal of Industry Applications, vol. 7, pp. 547-562, 2026' */
export function venueLine({venue, volume, number, pages, year}) {
  return [venue, venueDetails({volume, number, pages, year})].filter(Boolean).join(', ');
}
/** Letters and digits of a name, in words: no accents, case, dots or commas ('Bellinaso, L.' -> ['bellinaso', 'l']). */
const nameWords = (name) => normalizeText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
/** Given names and surname of a name written 'Lucas V. Bellinaso' or 'Bellinaso, Lucas V.' (the surname is the last word, or what comes before the comma). */
function nameParts(name) {
  const comma = String(name).split(',');
  if (comma.length > 1) return {surname: nameWords(comma[0]).join(' '), given: nameWords(comma.slice(1).join(' '))};
  const words = nameWords(name); return {surname: words.slice(-1).join(' '), given: words.slice(0, -1)};
}
/** One word of a query against a given name, in order from the first: the initial ('v') or the whole name ('lucas'); never the initial of another name. */
const givenFits = (words, given) => words.length > 0 && words.length <= given.length && words.every((w, i) => w === given[i] || (w.length === 1 && w === given[i][0]));
/** A query with an initial (a one-letter word outside quotes): `L. V. Bellinaso`, `Bellinaso, L.`, `bellinaso l`. */
export const hasInitial = (query) => nameWords(query.replace(/"[^"]*"/g, ' ')).some((w) => w.length === 1 && /\p{L}/u.test(w));
/** The query is a name when it has an initial and the surname of one of the authors: 'Control of a solar converter', 'a' or a DOI are not, whatever their letters. */
export function isNameQuery(papers, query) {
  if (!hasInitial(query)) return false;
  const text = ` ${nameWords(query.replace(/"[^"]*"/g, ' ')).join(' ')} `;
  return papers.some((p) => p.model.authors.some((a) => { const {surname} = nameParts(a); return surname && text.includes(` ${surname} `); }));
}
/**
 * Is the query a name of one of the authors, written with initials or inverted? `Surname Initials` or `Initials Surname` (with or without dots and comma);
 * the initials follow the order of the given names, starting at the first: 'V. Bellinaso' is not 'Lucas V. Bellinaso'. A query of one word is left to the ordinary search.
 */
export function authorMatches(authors, query) {
  const q = nameWords(String(query).replace(/"/g, ' '));
  return q.length > 1 && authors.some((a) => { const {surname, given} = nameParts(a), n = surname.split(' ').length;
    return (q.slice(-n).join(' ') === surname && givenFits(q.slice(0, -n), given)) || (q.slice(0, n).join(' ') === surname && givenFits(q.slice(n), given)); });
}
/** The same person, written the same way (no accents, case, dots or commas): the author or venue that a button of the card asks for. */
export const sameName = (a, b) => nameWords(a).join(' ') === nameWords(b).join(' ');
/** Words of the search and phrases between quotes: `"Lucas V. Bellinaso" mrac` -> a phrase and a word. */
export const queryTerms = (query) => [...normalizeText(query.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean);
/** All the text of a paper that the search sees, in the three languages, whatever the language of the page. */
export function searchText(paper, categories = []) {
  const m = paper.model, all = (v) => Object.values(v ?? {}).flat();
  return normalizeText([m.title, appOf(paper) === 'scripts' ? 'scripts' : 'fastsim', ...m.authors, m.venue, m.year, m.doi, ...m.shows, ...all(paper.keywords), ...all(paper.summary),
    ...categories.filter((c) => paper.topics.includes(c.id)).flatMap((c) => all(c.name))].join(' '));
}
/**
 * Papers with every word (or phrase between quotes) of `query`, in any order, the topic and the access asked for. `author` and `venue` are exact: the papers
 * of that author (written in full, with initials or inverted) or published in that journal or conference, whatever the text of the paper says.
 * A query with an initial and the surname of an author ('Bellinaso, L.') is read as a name only; any other query, with or without one-letter words, is a search of the text. `sort`: 'newest' (added to the page), 'year' or 'title'.
 */
export function filterPapers(papers, {query = '', topic = '', openOnly = false, sort = 'newest', author = '', venue = '', categories = []} = {}) {
  const words = queryTerms(query), name = isNameQuery(papers, query);
  const title = (a, b) => a.model.title.localeCompare(b.model.title, 'en');
  const order = {title, year: (a, b) => Number(b.model.year) - Number(a.model.year) || title(a, b), newest: (a, b) => b.added.localeCompare(a.added) || title(a, b)};
  const found = (p) => (name ? authorMatches(p.model.authors, query) : words.every((w) => searchText(p, categories).includes(w)));
  const by = (p) => !author || p.model.authors.some((a) => sameName(a, author) || authorMatches([a], author) || authorMatches([author], a));
  return papers.filter((p) => (!topic || p.topics.includes(topic)) && (!openOnly || p.access === 'open') && by(p) && (!venue || sameName(p.model.venue, venue)) && found(p)).sort(order[sort] ?? order.newest);
}
