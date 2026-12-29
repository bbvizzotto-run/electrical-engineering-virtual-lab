// Texts that go with a slide without being on it: the notes of the presenter, an `aside` with data-role="speaker-note", and the
// reading text, a text box with data-show="reading" (reading.js). At most one of each in a slide, written as it looks, by the lines of
// rich-text.js, or as Markdown, one block per line, like any other text box (text-box.js). The notes are never presented. No DOM here.
import { nextLectureId } from './editor-state.js';
import { visitLecture } from './numbering.js';
import { isLectureOnSlide, isLectureReadingText } from './reading.js';
import { richLinesOf, setRichLines, unitsOfInline } from './rich-text.js';
import { LECTURE_TEXT_BLOCKS, lectureTextBox } from './text.js';
import { boxToMarkdown, linesToMarkdown, setBoxMarkdown } from './text-box.js';

export const isLectureNote = ({ content }) => content.tag === 'aside';
const KINDS = {
  notes: { is: isLectureNote, prefix: 'nota', create: () => ({ content: { tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: [] } }) },
  reading: { is: isLectureReadingText, prefix: 'leitura', create: () => ({ content: lectureTextBox([]), show: 'reading' }) },
};
/** The text of a slide, of one of the kinds above. */
export const lectureNote = (slide, kind = 'notes') => slide.objects.find(KINDS[kind].is);

const plain = node => typeof node === 'string' ? node : node.tag === 'br' ? '\n' : node.children.map(plain).join('');
const BLOCKS = new Set([...LECTURE_TEXT_BLOCKS, 'li']);
/** The text of each block in a line of its own, with what is directly in an item before the blocks inside of it. */
function plainLines(node) {
  const text = node.children.filter(child => !BLOCKS.has(child.tag)).map(plain).join('');
  return [...(text.trim() ? text.split('\n').map(line => line.trim()) : []), ...node.children.filter(child => BLOCKS.has(child.tag)).flatMap(plainLines)];
}

/** { text, faithful }. A note with a structure that the marks do not have is given as plain text, and writing it would lose that. */
export function readLectureNote(slide, kind = 'notes') {
  const note = lectureNote(slide, kind);
  const text = note ? boxToMarkdown(note.content) : '';
  if (text !== null) return { text, faithful: true };
  return { text: linesToMarkdown(plainLines(note.content).map(line => ({ type: 'p', depth: 0, units: unitsOfInline([line]) }))) ?? '', faithful: false };
}

/** The same text as lines of rich-text.js, for editing it as it looks, or null when its structure has more than they can say. */
export function readLectureNoteLines(slide, kind = 'notes') {
  const note = lectureNote(slide, kind);
  return note?.content.children.length ? richLinesOf(note.content) : [{ depth: 0, type: 'p', units: [] }];
}

/** Is there a link to it? The reference would be broken without the note. */
const isTarget = (lesson, id) => lesson.slides.some(({ objects }) => objects.some(({ content }) => {
  let found = false;
  visitLecture(content, ({ attrs }) => { if (attrs.href === `#${id}` || attrs['data-ref'] === id) found = true; });
  return found;
}));

function writeNote(lesson, slideId, kind, empty, write) {
  const slide = lesson.slides.find(({ id }) => id === slideId);
  let note = lectureNote(slide, kind);
  if (empty && !(note && isTarget(lesson, note.id))) {
    slide.objects = slide.objects.filter(object => object !== note);
    return;
  }
  if (!note) slide.objects.push(note = { id: nextLectureId(lesson, KINDS[kind].prefix), ...KINDS[kind].create() });
  write(note.content);
}
export const writeLectureNote = (lesson, slideId, source, kind = 'notes') =>
  writeNote(lesson, slideId, kind, !source.trim(), content => setBoxMarkdown(content, source));
/** Lines without any text are no text: the object goes away with the last letter. */
export const isEmptyLectureNote = lines => lines.every(({ units }) => units.every(({ node, text }) => node ? node.tag === 'br' : !text.trim()));
export const writeLectureNoteLines = (lesson, slideId, lines, kind = 'notes') =>
  writeNote(lesson, slideId, kind, isEmptyLectureNote(lines), content => setRichLines(content, lines));

/** True when the reading text comes before what is on the slide. Its place in the file says it. */
export function isLectureReadingFirst({ objects }) {
  const start = objects.findIndex(isLectureOnSlide);
  return start !== -1 && objects.findIndex(isLectureReadingText) < start;
}
export function placeLectureReading(slide, first) {
  const text = lectureNote(slide, 'reading');
  if (!text) return;
  slide.objects = slide.objects.filter(object => object !== text);
  if (first) slide.objects.unshift(text);
  else slide.objects.push(text);
}
/** A text written on an empty slide stays after the first objects that arrive. `before`: the lesson before the change. */
export function settleLectureReading(lesson, before) {
  for (const slide of lesson.slides) {
    const old = before.slides.find(({ id }) => id === slide.id);
    if (old && lectureNote(old, 'reading') && !old.objects.some(isLectureOnSlide) && isLectureReadingFirst(slide)) placeLectureReading(slide, false);
  }
}

/** A file written elsewhere can have several texts of a kind in a slide, or a place for a note: they become one, in reading order. */
export function joinLectureNotes(lesson) {
  const moved = new Map();
  for (const slide of lesson.slides) for (const { is } of Object.values(KINDS)) {
    const [first, ...others] = slide.objects.filter(is);
    if (!first) continue;
    delete first.layout;
    for (const { id, content } of others) {
      first.content.children.push(...content.children);
      moved.set(id, first.id);
    }
    if (others.length) slide.objects = slide.objects.filter(object => !others.includes(object));
  }
  if (!moved.size) return;
  for (const { objects } of lesson.slides) for (const { content } of objects) visitLecture(content, ({ attrs }) => {
    if (moved.has(attrs.href?.slice(1))) attrs.href = `#${moved.get(attrs.href.slice(1))}`;
    if (moved.has(attrs['data-ref'])) attrs['data-ref'] = moved.get(attrs['data-ref']);
  });
}
