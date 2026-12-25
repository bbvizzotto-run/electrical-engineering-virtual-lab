// Compact view of an application inside a slide of EEVL Lecture: ?lesson=1&lang=pt-BR&theme=light
// The page shows no header and one part at a time. An application takes part by declaring "lessonView": true in
// data/simulators.json, marking its sections with data-part and calling setupLessonParts. See docs/LESSON-VIEW.md.

/** Request of the address: null for the ordinary page. */
export function readLessonView(search = '') {
  const query = new URLSearchParams(search);
  if (query.get('lesson') !== '1') return null;
  const theme = query.get('theme');
  return {lang: query.get('lang') ?? '', theme: ['light', 'dark'].includes(theme) ? theme : ''};
}
/**
 * Inside the file of a lesson the application has no address of its own, and its style is already in the page. The page brings the
 * address on the site that it stands for: see assets/js/lecture/embedded-app.js.
 */
const embedded = globalThis.document?.documentElement?.dataset?.lessonPage;
const address = embedded ? new URL(embedded) : globalThis.location;
/** The ordinary page of the application. */
const page = embedded ? address.origin + address.pathname : address?.pathname;
// A page without parts has no compact view: it stays as it is, whatever the address says.
export const lessonView = globalThis.document?.querySelector('[data-part]') ? readLessonView(address?.search) : null;

/**
 * The link always has the present state, for a click, for the keyboard, for another tab or to be copied: it changes in the same
 * event as the state, and gets its shorter form a moment later.
 */
function keepState(link, stateHash) {
  let last = 0;
  const update = async () => {
    let hash;
    // A value that is not accepted does not change the results on the page, nor the link.
    try { hash = stateHash(); } catch { return; }
    const turn = ++last;
    // Without an address for this state yet, the link waits: the one of another state would be wrong.
    if (hash.now) link.href = page + hash.now;
    else link.removeAttribute('href');
    const short = await hash.short;
    if (turn === last) link.href = page + short;
  };
  // The controls of the application answer first: these events reach the document after them. What changes later comes in appstatechange.
  for (const type of ['input', 'change', 'click', 'appstatechange']) document.addEventListener(type, update);
  update();
}

/**
 * Buttons that show one part at a time. A section may be in more than one part: data-part="source tree".
 * `label` gives the short name of a part. `fullPage` is the text of the link to the ordinary page, which opens with the
 * present values when `stateHash` gives them, as appStateHash of app-state.js does. Does nothing in the ordinary page.
 */
export function setupLessonParts({label, fullPage, stateHash}) {
  if (!lessonView) return;
  const sections = [...document.querySelectorAll('[data-part]')];
  const partsOf = section => section.dataset.part.split(' ');
  const bar = document.createElement('div');
  bar.className = 'lesson-parts';
  bar.setAttribute('role', 'group');
  const show = part => {
    sections.forEach(section => { section.hidden = !partsOf(section).includes(part); });
    bar.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.show === part)));
  };
  for (const part of new Set(sections.flatMap(partsOf))) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.show = part;
    button.textContent = label(part);
    button.addEventListener('click', () => show(part));
    bar.append(button);
  }
  const link = document.createElement('a');
  link.href = page;
  link.textContent = fullPage;
  bar.append(link);
  if (stateHash) keepState(link, stateHash);
  sections[0].before(bar);
  // The equations have a part of their own.
  document.querySelectorAll('details.equations-panel').forEach(panel => { panel.open = true; });
  // The slide keeps the application: its links open elsewhere.
  document.querySelectorAll('a[href]').forEach(anchor => { anchor.target = '_blank'; anchor.rel = 'noopener'; });
  show(bar.querySelector('button').dataset.show);
}

if (lessonView && globalThis.document) {
  document.documentElement.dataset.lessonView = '';
  if (!embedded) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = new URL('../css/lesson-view.css', import.meta.url).href;
    document.head.append(style);
  }
}
