import {initialize, siteRoot} from './common.js';
import {t, localized, formatNumber} from './i18n.js';
import {escapeHtml as escape} from './util.js?v=1.1.183';
import {appOf, doiUrl, filterPapers, openPath, venueDetails} from './papers-core.js';

const $ = (s) => document.querySelector(s);
let papers = [], categories = [], repositoryUrl = '', author = '', venue = '';
const topicName = (id) => localized(categories.find((c) => c.id === id)?.name) || id;

/** A name that is a button: it asks for the papers of this author or venue (an exact filter, not a search of the text). */
const filterButton = (kind, text, label) => `<button type="button" class="link-button" data-${kind}="${escape(text)}" title="${escape(t(label, {name: text}))}">${escape(text)}</button>`;
function card(p) {
  const m = p.model;
  return `<article class="paper-card" data-paper="${escape(p.id)}"><div class="card-category">${p.topics.map((id) => escape(topicName(id))).join(' · ')}</div>
<h2>${escape(m.title)}</h2><p class="paper-authors">${m.authors.map((a) => filterButton('author', a, 'papersByAuthor')).join(' · ')}</p>
<p class="paper-venue">${filterButton('venue', m.venue, 'papersByVenue')}${venueDetails(m) ? `, ${escape(venueDetails(m))}` : ''} · <a href="${escape(doiUrl(m.doi))}" target="_blank" rel="noopener noreferrer">DOI ${escape(m.doi)}</a></p>
<ul class="paper-badges"><li class="${p.access === 'open' ? 'is-open' : ''}">${t(p.access === 'open' ? 'papersOpen' : 'papersClosed')}${p.license ? ` · ${escape(p.license)}` : ''}</li><li>${t(p.reproduces === 'full' ? 'papersFull' : 'papersPartial')}</li><li>${appOf(p) === 'scripts' ? 'EEVL Scripts' : 'FastSim'}</li></ul>
<p>${escape(localized(p.summary))}</p>
<p><strong>${t(appOf(p) === 'scripts' ? 'papersShowsScript' : 'papersShows')}</strong> ${m.shows.map(escape).join(', ')}</p>
${localized(p.differences) ? `<details><summary>${t('papersDifferences')}</summary><p>${escape(localized(p.differences))}</p></details>` : ''}
<div class="paper-actions"><a class="button primary" href="${escape(new URL(openPath(p, repositoryUrl), siteRoot).href)}" target="_blank" rel="noopener">${t(appOf(p) === 'scripts' ? 'papersOpenScript' : 'papersOpenModel')} <span aria-hidden="true">↗</span></a><button type="button" class="button" data-cite="${escape(p.id)}">${t('papersCite')}</button><span role="status" aria-live="polite"></span></div></article>`;
}
/** The address says what is on the screen: ?q=…&author=…&venue=…, the other parameters and the hash stay. */
function syncAddress() {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of [['q', $('#search').value], ['author', author], ['venue', venue]]) value ? params.set(key, value) : params.delete(key);
  const query = params.toString(); history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
}
function renderChips() {
  $('#active-filters').innerHTML = [['author', author, 'papersAuthor'], ['venue', venue, 'papersVenue']].filter(([, value]) => value)
    .map(([kind, value, label]) => `<button type="button" class="chip" data-remove="${kind}" aria-label="${escape(t('papersRemoveFilter', {name: value}))}">${t(label)}: ${escape(value)} <span aria-hidden="true">×</span></button>`).join('');
}
function render() {
  const topic = $('#topic').value, used = categories.filter((c) => papers.some((p) => p.topics.includes(c.id)));
  $('#topic').replaceChildren(...[['', t('papersAllTopics')], ...used.map((c) => [c.id, localized(c.name)])].map(([value, text]) => new Option(text, value, false, value === topic)));
  const shown = filterPapers(papers, {query: $('#search').value, topic, openOnly: $('#open-only').checked, sort: $('#sort').value, author, venue, categories});
  renderChips(); syncAddress();
  $('#papers').innerHTML = shown.map(card).join('');
  $('#empty').hidden = shown.length > 0;
  $('#results-count').textContent = t('papersCount', {count: formatNumber(shown.length), total: formatNumber(papers.length)});
}
/** The prompt of a box of the AI section, copied; without permission to the clipboard the text stays selected to be copied by hand. */
async function copyPrompt(button) {
  const status = button.parentElement.querySelector('[role=status]'), pre = document.getElementById(button.dataset.copyPrompt);
  try { await navigator.clipboard.writeText(pre.textContent); status.textContent = t('papersAiCopied'); }
  catch { const range = document.createRange(); range.selectNodeContents(pre); getSelection().removeAllRanges(); getSelection().addRange(range); }
}
async function copyCitation(button) {
  const status = button.parentElement.querySelector('[role=status]'), paper = papers.find((p) => p.id === button.dataset.cite);
  try { await navigator.clipboard.writeText(paper.model.citation); status.textContent = t('papersCited'); }
  catch { status.textContent = paper.model.citation; }   // no permission: the text is shown, to be selected
}
async function start() {
  await initialize();
  const title = () => { document.title = `${t('papersTitle')} — EEVL`; };
  title(); document.addEventListener('languagechange', title);
  const load = async (path) => { const response = await fetch(new URL(path, siteRoot)); if (!response.ok) throw new Error(`${path} unavailable`); return response.json(); };
  const [list, fields, config] = await Promise.all([load('data/papers.json'), load('data/categories.json'), load('data/config.json').catch(() => ({}))]);   // without the configuration, the scripts come from the default repository (papers-core.js)
  papers = list.papers; categories = fields; repositoryUrl = config.repositoryUrl ?? '';
  const params = new URLSearchParams(location.search);
  $('#search').value = params.get('q') ?? ''; author = params.get('author') ?? ''; venue = params.get('venue') ?? '';   // papers.html?q=…&author=…&venue=…: a search that can be shared
  render(); document.addEventListener('languagechange', render);
  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  $('#search').addEventListener('input', render);
  for (const id of ['topic', 'open-only', 'sort']) $(`#${id}`).addEventListener('change', render);
  $('#clear').addEventListener('click', () => { $('#filters').reset(); $('#search').value = ''; author = ''; venue = ''; render(); $('#search').focus(); });
  $('#papers').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cite]'), a = e.target.closest('[data-author]'), v = e.target.closest('[data-venue]');
    if (b) copyCitation(b);
    if (a || v) { if (a) author = a.dataset.author; else venue = v.dataset.venue; render(); window.scrollTo({top: 0}); $('#search').focus(); }
  });
  document.addEventListener('click', (e) => { const c = e.target.closest('[data-copy-prompt]'); if (c) copyPrompt(c); });
  $('#active-filters').addEventListener('click', (e) => { const r = e.target.closest('[data-remove]'); if (r) { if (r.dataset.remove === 'author') author = ''; else venue = ''; render(); $('#search').focus(); } });
}
start().catch((error) => { console.error(error); const el = $('#load-error'); el.hidden = false; el.textContent = t('loadError') === 'loadError' ? 'Unable to load. Serve this folder over HTTP / Não foi possível carregar. Sirva esta pasta por HTTP.' : t('loadError'); });
