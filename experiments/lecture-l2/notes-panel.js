import {
  isEmptyLectureNote, isLectureReadingFirst, lectureNote, placeLectureReading, readLectureNote, readLectureNoteLines, writeLectureNote, writeLectureNoteLines,
} from '../../assets/js/lecture/notes.js';
import { setRichLines } from '../../assets/js/lecture/rich-text.js';
import { lectureTextBox } from '../../assets/js/lecture/text.js';
import { storage } from '../../assets/js/i18n.js';
import { bindSplitter } from '../../assets/js/ui/panel-layout.js?v=1.1.138';
import { createLinkEdit } from './link-edit.js';
import { createListKeys } from './list-keys.js';
import { createMathEdit } from './math-edit.js';
import { createNarrationPanel } from './narration-panel.js';
import { createRichEdit } from './rich-edit.js';
import { typeInField } from './symbols.js';

const get = id => document.getElementById(id);
const HEIGHT = { min: 76, def: 84 };
const KINDS = ['notes', 'reading', 'narration'];
/** Do two texts say the same? The lines without text of the start and the ones of an object that does not exist are the same. */
function sameLines(one, other) {
  if (isEmptyLectureNote(one) && isEmptyLectureNote(other)) return true;
  const [first, second] = [one, other].map(lines => {
    const box = lectureTextBox([]);
    setRichLines(box, lines);
    return JSON.stringify(box.children);
  });
  return first === second;
}
/** Height that is always left for the slide. */
const SLIDE = 150;

/**
 * Notes of the presenter, reading text and narration (narration-panel.js), below the slide. The first two are written as they look, by the
 * same editor of the texts of the slide (rich-edit.js), or with marks, as Markdown, for who prefers it. What is written until the field
 * loses the focus is one step of the history. `math`, `references` and `bindSymbols` are the ones of the texts of the slide, and
 * travel('undo' or 'redo') moves in the history of the lesson.
 */
export function createNotesPanel({ stage, edit, endGroup, bindMarks, slide, lesson, revision, label, language, say, onShow, math, references, bindSymbols, travel }) {
  const [panel, field, splitter, convert, first, markup] = ['notes-panel', 'notes-field', 'split-notes', 'notes-convert', 'reading-first', 'notes-markup'].map(get);
  const narration = createNarrationPanel({ edit, endGroup, slide, lesson, revision, label, language, say });
  // Kept as text: "" is the choice of the program, which hides the notes when the window is too low for them.
  let choice = storage.get('eevl-lecture-notes') ?? '';
  let height = Number(storage.get('eevl-lecture-notes-height')) || null;
  const tall = matchMedia('(min-height: 540px)');
  let kind = KINDS[0];
  let shown = null;
  let spoken = null;
  let marks = storage.get('eevl-lecture-notes-markup') === 'on';
  const keyOf = () => `${kind}:${slide().id}`;

  const equation = createMathEdit({ label, math, place: () => { if (equation.atom) { equation.fit(); placeNear(equation.element, equation.atom.getBoundingClientRect()); } } });
  const link = createLinkEdit({ label, place: () => placeNear(link.element, linked()) });
  let linked = null;
  const rich = createRichEdit({
    label, math, references, bindSymbols, onChange: write, onState() {}, onMove() { if (equation.active) placeNear(equation.element, equation.atom.getBoundingClientRect()); },
    onMath: opened => equation.open(opened),
    flow: {
      link(opened) { linked = opened.box; link.open(opened); },
      history(name, own = false) { if (!own || wrote) travel(name); },
    },
  });
  const { host, bar } = rich;
  host.id = 'notes-rich';
  host.dataset.kind = 'box';
  host.classList.add('object-content', 'notes-rich');
  bar.id = 'notes-tools';
  field.before(host);
  /** The tools are on the page only while the text is being written. */
  const writing = () => bar.isConnected;
  const showTools = shown => { if (!shown) bar.remove(); else if (!writing()) host.before(bar); };
  document.body.append(equation.element, link.element);
  const popups = [equation, link];
  for (const { element } of popups) element.classList.add('is-loose');
  // Did the text change since the field took the focus?
  let wrote = false;

  /** Below the text or, without room there, above it. */
  function placeNear(element, box) {
    const { clientWidth, clientHeight } = document.documentElement;
    const [width, height] = [element.offsetWidth, element.offsetHeight];
    const below = box.bottom + 6;
    element.style.setProperty('left', `${Math.max(6, Math.min(box.left, clientWidth - width - 6))}px`);
    element.style.setProperty('top', `${below + height <= clientHeight - 6 ? below : Math.max(6, box.top - height - 6)}px`);
  }
  function write(lines) {
    const { id } = slide();
    const before = revision();
    edit(draft => writeLectureNoteLines(draft, id, lines, kind), { group: keyOf(), preserveFields: true });
    if (revision() !== before) wrote = true;
    paintEmpty();
  }
  const paintEmpty = () => host.toggleAttribute('data-empty', rich.lines.length === 1 && rich.lines[0].type === 'p' && isEmptyLectureNote(rich.lines));
  const isOurs = element => !!element && [host, bar, ...popups.map(popup => popup.element)].some(part => part.contains(element));
  function closePopups() { for (const popup of popups) popup.close(false); }
  /** The focus left the text and its tools: the next change is another step of the history. */
  function leave(event) {
    const next = event.relatedTarget;
    if (equation.active && host.contains(next)) { equation.close(true); return; }
    if (link.active && host.contains(next)) { link.close(false); return; }
    if (isOurs(next) || next?.closest?.('[data-keeps-text]')) return;
    closePopups();
    showTools(false);
    endGroup();
    arrange();
  }
  function enter(event) {
    if (!writing() && !isOurs(event.relatedTarget) && !event.relatedTarget?.closest?.('[data-keeps-text]')) {
      endGroup();
      rich.settle();
      wrote = false;
    }
    showTools(true);
  }
  for (const part of [host, bar, ...popups.map(popup => popup.element)]) part.addEventListener('focusout', leave);
  host.addEventListener('focus', enter);
  host.addEventListener('keydown', event => {
    if (event.isComposing) return;
    // Tab is a level of the lists here, so the keyboard needs another way out.
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); tabs[KINDS.indexOf(kind)].focus(); return; }
    if (rich.key(event)) { event.preventDefault(); event.stopPropagation(); }
  });
  window.addEventListener('resize', () => { if (equation.active) equation.close(true); });
  host.addEventListener('scroll', () => { if (equation.active) placeNear(equation.element, equation.atom.getBoundingClientRect()); });
  markup.addEventListener('click', () => {
    endGroup();
    marks = !marks;
    storage.set('eevl-lecture-notes-markup', marks ? 'on' : 'off');
    render();
    focusText();
  });
  function focusText() {
    if (kind === 'narration') narration.field.focus();
    else if (host.hidden) field.focus();
    else rich.focus();
  }

  const bounds = () => ({ min: HEIGHT.min, max: Math.max(HEIGHT.min, stage.clientHeight - SLIDE) });
  function setHeight(value) {
    height = value;
    if (value) stage.style.setProperty('--notes-height', `${Math.round(value)}px`);
    else stage.style.removeProperty('--notes-height');
  }
  setHeight(height);
  const divider = bindSplitter({
    el: splitter, axis: 'y', sign: -1, container: stage, getBounds: bounds,
    getSize: () => panel.offsetHeight || height || HEIGHT.def,
    setSize(value, final) { setHeight(value); if (final) storage.set('eevl-lecture-notes-height', String(Math.round(value))); },
    reset() { setHeight(null); storage.set('eevl-lecture-notes-height', ''); },
  });

  const wanted = () => choice ? choice === 'on' : tall.matches;
  function arrange() {
    // The keyboard of a phone makes the window low while the notes are being written.
    const visible = wanted() || (!choice && [field, host, narration.field].includes(document.activeElement));
    panel.hidden = splitter.hidden = !visible;
    if (!visible) narration.stop();
    divider.paint();
  }
  tall.addEventListener('change', arrange);
  field.addEventListener('blur', () => { endGroup(); arrange(); });
  narration.field.addEventListener('blur', arrange);

  field.addEventListener('input', () => {
    const { id } = slide();
    edit(draft => writeLectureNote(draft, id, field.value, kind), { group: keyOf(), preserveFields: true });
  });
  // Another edit starts here, also after a change made somewhere else.
  field.addEventListener('focus', endGroup);
  field.addEventListener('keydown', createListKeys(field));
  bindMarks(field);
  // A structure that the marks do not have is only changed after a decision. It can be undone.
  convert.addEventListener('click', () => {
    endGroup();
    edit(draft => writeLectureNote(draft, slide().id, readLectureNote(slide(), kind).text, kind));
    focusText();
  });
  first.addEventListener('change', () => {
    const { id } = slide();
    endGroup();
    edit(draft => placeLectureReading(draft.slides.find(item => item.id === id), first.checked), { preserveFields: true });
  });
  const tabs = KINDS.map(name => get(`tab-${name}`));
  function choose(name) {
    if (kind !== name) { closePopups(); endGroup(); }
    kind = name;
    if (kind !== 'narration') narration.stop();
    render();
    onShow();
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => choose(KINDS[index]));
    tab.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const other = (index + (event.key === 'ArrowRight' ? 1 : KINDS.length - 1)) % KINDS.length;
      choose(KINDS[other]);
      tabs[other].focus();
    });
  });

  function render(typing = false) {
    const current = slide();
    panel.dataset.kind = kind;
    const speaks = kind === 'narration';
    get('narration-box').hidden = !speaks;
    narration.render(typing);
    tabs.forEach((tab, index) => {
      tab.setAttribute('aria-selected', String(KINDS[index] === kind));
      tab.tabIndex = KINDS[index] === kind ? 0 : -1;
      // A mark says that the other text exists.
      tab.toggleAttribute('data-written', KINDS[index] === 'narration' ? !!current.narration : !!lectureNote(current, KINDS[index]));
    });
    first.parentElement.hidden = kind !== 'reading' || !lectureNote(current, kind);
    first.checked = isLectureReadingFirst(current);
    convert.parentElement.hidden = true;
    markup.hidden = speaks;
    markup.setAttribute('aria-pressed', String(marks));
    markup.title = label('notes-markup');
    const lines = speaks || marks ? null : readLectureNoteLines(current, kind);
    host.hidden = !lines;
    field.hidden = speaks || !!lines;
    if (!lines) { closePopups(); showTools(false); }
    if (speaks) return;
    const name = label(kind === 'notes' ? 'notes' : 'reading-text');
    if (lines) {
      renderRich(lines, name);
      return;
    }
    const { text, faithful: sameText } = readLectureNote(current, kind);
    // Without the marks, the field is only here because the text cannot be written as it looks either.
    const faithful = marks && sameText;
    // While it is being written, the field is what the person typed, and not how the program would write it.
    if (!(typing && document.activeElement === field && shown === keyOf()) && field.value !== text) field.value = text;
    if (shown !== keyOf()) field.scrollTop = 0;
    shown = keyOf();
    field.readOnly = !faithful;
    convert.parentElement.hidden = faithful;
    field.setAttribute('aria-label', name);
    field.placeholder = label(`${kind}-placeholder`);
  }

  /** The text as it looks. What is on the screen stays while it says the same: the caret, the marks waiting and an open equation. */
  function renderRich(lines, name) {
    host.setAttribute('aria-label', name);
    host.dataset.placeholder = label(`${kind}-placeholder`);
    host.setAttribute('aria-placeholder', host.dataset.placeholder);
    // The bar is made with the names in the language of the editor.
    const other = shown !== keyOf() || spoken !== language();
    // For the spelling checker of the browser.
    host.lang = lesson().lang;
    if (!rich.lines || other) {
      closePopups();
      spoken = language();
      rich.open(lines, null);
      host.scrollTop = 0;
    } else if (!sameLines(rich.lines, lines)) rich.replace(lines);
    else rich.renumber();
    shown = keyOf();
    paintEmpty();
  }

  panel.dataset.kind = kind;
  arrange();
  return {
    /** Kind of the text that is shown, or null. */
    get visible() { return panel.hidden ? null : kind; },
    render,
    show(visible) {
      choice = visible ? 'on' : 'off';
      storage.set('eevl-lecture-notes', choice);
      arrange();
    },
    focus(name = kind) {
      if (panel.hidden) this.show(true);
      if (name !== kind) choose(name);
      focusText();
    },
    /** Writes a sign in what has the focus here: the text, the LaTeX or the address. False when the focus is somewhere else. */
    insert(text, place) {
      const popup = popups.find(({ active }) => active);
      if (!isOurs(place) && !(popup && isOurs(document.activeElement))) return false;
      if (popup) typeInField(popup.field, text);
      else rich.insert(text);
      return true;
    },
    /** Keeps the selection while a window chooses a reference. False when the text here is not the one being written. */
    hold() {
      if (!isOurs(document.activeElement)) return false;
      equation.close(true);
      rich.hold();
      return true;
    },
    resume: () => rich.resume(),
    reference: (id, word) => rich.insertReference(id, word),
  };
}
