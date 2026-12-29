import { isLectureReadingFirst, lectureNote, placeLectureReading, readLectureNote, writeLectureNote } from '../../assets/js/lecture/notes.js';
import { storage } from '../../assets/js/i18n.js';
import { bindSplitter } from '../../assets/js/ui/panel-layout.js?v=1.1.138';
import { createListKeys } from './list-keys.js';
import { createNarrationPanel } from './narration-panel.js';

const get = id => document.getElementById(id);
const HEIGHT = { min: 76, def: 84 };
const KINDS = ['notes', 'reading', 'narration'];
/** Height that is always left for the slide. */
const SLIDE = 150;

/**
 * Notes of the presenter, reading text and narration (narration-panel.js), below the slide. The first two are written as any text of the lesson, with the same marks.
 * `keys(field)` are the shortcuts of the marks. What is typed until the field loses the focus is one step of the history.
 */
export function createNotesPanel({ stage, edit, endGroup, bindMarks, slide, lesson, revision, label, language, say, onShow }) {
  const [panel, field, splitter, convert, first] = ['notes-panel', 'notes-field', 'split-notes', 'notes-convert', 'reading-first'].map(get);
  const narration = createNarrationPanel({ edit, endGroup, slide, lesson, revision, label, language, say });
  // Kept as text: "" is the choice of the program, which hides the notes when the window is too low for them.
  let choice = storage.get('eevl-lecture-notes') ?? '';
  let height = Number(storage.get('eevl-lecture-notes-height')) || null;
  const tall = matchMedia('(min-height: 540px)');
  let kind = KINDS[0];
  let shown = null;
  const keyOf = () => `${kind}:${slide().id}`;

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
    const visible = wanted() || (!choice && [field, narration.field].includes(document.activeElement));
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
    field.focus();
  });
  first.addEventListener('change', () => {
    const { id } = slide();
    endGroup();
    edit(draft => placeLectureReading(draft.slides.find(item => item.id === id), first.checked), { preserveFields: true });
  });
  const tabs = KINDS.map(name => get(`tab-${name}`));
  function choose(name) {
    if (kind !== name) endGroup();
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
    field.hidden = speaks;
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
    if (speaks) return;
    const { text, faithful } = readLectureNote(current, kind);
    // While it is being written, the field is what the person typed, and not how the program would write it.
    if (!(typing && document.activeElement === field && shown === keyOf()) && field.value !== text) field.value = text;
    if (shown !== keyOf()) field.scrollTop = 0;
    shown = keyOf();
    field.readOnly = !faithful;
    convert.parentElement.hidden = faithful;
    field.setAttribute('aria-label', label(kind === 'notes' ? 'notes' : 'reading-text'));
    field.placeholder = label(`${kind}-placeholder`);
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
      (kind === 'narration' ? narration.field : field).focus();
    },
  };
}
