/**
 * The page of papers that can be simulated (papers.html): what is searched, filtered and linked. No DOM.
 * The data is data/papers.json. In each entry, `model` is written by scripts/build-papers.mjs from the .evlm; the rest is written by hand (docs/ARTIGOS.md).
 * @module papers-core
 */
import {normalizeText} from './catalog.js';

/** A DOI may have `#`, `?` or `%` in it: each part is encoded, the bars stay. */
export const doiUrl = (doi) => `https://doi.org/${doi.split('/').map(encodeURIComponent).join('/')}`;
/** Address of the model in FastSim, relative to the root of the site. */
export const modelPath = (paper) => `experiments/fast-sim/index.html?example=${encodeURIComponent(paper.example)}`;
/** What follows the name of the journal or conference: 'vol. 7, pp. 547-562, 2026'. */
export const venueDetails = ({volume, number, pages, year}) => [volume && `vol. ${volume}`, number && `no. ${number}`, pages && `pp. ${pages}`, year].filter(Boolean).join(', ');
/** A phrase for the search box that finds the papers of this author or venue (`"Name"`; a quote inside the name is dropped). */
export const phraseQuery = (text) => `"${String(text).replace(/"/g, '')}"`;
/** 'IEEE Open Journal of Industry Applications, vol. 7, pp. 547-562, 2026' */
export function venueLine({venue, volume, number, pages, year}) {
  return [venue, venueDetails({volume, number, pages, year})].filter(Boolean).join(', ');
}
/** Letters and digits of a name, in words: no accents, case, dots or commas ('Bellinaso, L.' -> ['bellinaso', 'l']). */
const nameWords = (name) => normalizeText(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
/**
 * The ways a person's name is written in citations, as words joined by a space and without accents, dots or commas:
 * 'Lucas V. Bellinaso' -> 'lucas v bellinaso', 'bellinaso lucas v', 'l v bellinaso', 'bellinaso l v', 'l bellinaso', 'bellinaso l', 'bellinaso'.
 * The last word is the surname, or the part before the comma in 'Bellinaso, Lucas V.'.
 */
export function authorForms(name) {
  const comma = String(name).split(',');
  const words = comma.length > 1 ? [...nameWords(comma.slice(1).join(' ')), ...nameWords(comma[0])] : nameWords(name);
  const last = comma.length > 1 ? nameWords(comma[0]) : words.slice(-1), given = comma.length > 1 ? words.slice(0, words.length - last.length) : words.slice(0, -1);
  const sur = last.join(' '), full = given.join(' '), initials = given.map((w) => w[0]).join(' ');
  return [...new Set([`${full} ${sur}`, `${sur} ${full}`, `${initials} ${sur}`, `${sur} ${initials}`, `${given[0] ?? ''} ${sur}`, `${sur} ${given[0] ?? ''}`, `${given[0]?.[0] ?? ''} ${sur}`, `${sur} ${given[0]?.[0] ?? ''}`, sur].map((f) => f.trim()).filter(Boolean))];
}
/** The query as a name ('Bellinaso, L.', 'L. V. Bellinaso'): does it say one of the authors of the paper, with initials or inverted? Needs a surname and at least one more word. */
export function authorMatches(authors, query) {
  const q = nameWords(query).join(' ');
  return q.includes(' ') && authors.some((a) => authorForms(a).some((f) => f === q || (f.includes(' ') && f.startsWith(`${q} `)) || f.endsWith(` ${q}`)));
}
/** Words of the search and phrases between quotes: `"Lucas V. Bellinaso" mrac` -> a phrase and a word. */
export const queryTerms = (query) => [...normalizeText(query.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean);
/** All the text of a paper that the search sees, in the three languages, whatever the language of the page. */
export function searchText(paper, categories = []) {
  const m = paper.model, all = (v) => Object.values(v ?? {}).flat();
  return normalizeText([m.title, ...m.authors, m.venue, m.year, m.doi, ...m.shows, ...all(paper.keywords), ...all(paper.summary),
    ...categories.filter((c) => paper.topics.includes(c.id)).flatMap((c) => all(c.name))].join(' '));
}
/** Papers with every word (or phrase between quotes) of `query`, in any order, the topic and the access asked for; a name with initials or inverted also finds the author. `sort`: 'newest' (added to the page), 'year' or 'title'. */
export function filterPapers(papers, {query = '', topic = '', openOnly = false, sort = 'newest', categories = []} = {}) {
  const words = queryTerms(query), name = query.replace(/"/g, ' ');
  const title = (a, b) => a.model.title.localeCompare(b.model.title, 'en');
  const order = {title, year: (a, b) => Number(b.model.year) - Number(a.model.year) || title(a, b), newest: (a, b) => b.added.localeCompare(a.added) || title(a, b)};
  const found = (p) => words.every((w) => searchText(p, categories).includes(w)) || authorMatches(p.model.authors, name);
  return papers.filter((p) => (!topic || p.topics.includes(topic)) && (!openOnly || p.access === 'open') && found(p)).sort(order[sort] ?? order.newest);
}
