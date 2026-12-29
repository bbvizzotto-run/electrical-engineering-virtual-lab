// What needs attention in a lesson, as far as its contents say. No DOM here: what does not fit is measured by the editor.
import { findLectureApp, isLectureApp, lectureAppLink } from './app.js';
import { isLecturePlaceholder } from './layouts.js';
import { isLectureOnSlide, isLectureReadingText, lectureSteps } from './reading.js';
import { lectureStandIn } from './stand-in.js';
import { isLectureQuestion } from './question.js';
import { lectureQuestionNotices } from './question-form.js';
import { isPlainTextBox } from './text.js';

/** Codes that ask for a look, and not for a correction. */
export const LECTURE_CHECK_NOTICES = Object.freeze(['empty', 'uncaptioned', 'unspoken', 'cues', 'alt', 'linked', 'figure', 'question-exact', 'question-unreached', 'question-bare']);

const nodesOf = (content, wanted) => typeof content === 'string' ? [] : [...(wanted(content) ? [content] : []), ...content.children.flatMap(child => nodesOf(child, wanted))];
const textOf = node => typeof node === 'string' ? node : node.children.map(textOf).join('');
const line = text => text.replace(/\s+/g, ' ').trim();

/** The first words of an object, to tell it from the others of the slide. */
export function lectureExcerpt(content, size = 40) {
  // Without the blocks apart, the end of one would be joined to the start of the next.
  const words = node => typeof node === 'string' ? node : node.children.map(words).join(/^(?:strong|em|u|s|sub|sup|a|code|p|h[345]|li|td|th)$/.test(node.tag) ? '' : ' ');
  const text = line(words(content));
  return text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text;
}

/**
 * Issues of the contents, in the order of the slides: { slide, id, code, detail }. `slide` is an index and `id` an object, or null for
 * the whole slide. `apps`: the catalog, or null when it is not known. `broken`: the ones of lectureNumbers. `mathError(latex, mode)`:
 * the mistake of an equation, or nothing.
 */
export function checkLectureContents({ slides }, { apps = null, broken = [], mathError = () => null } = {}) {
  const issues = [];
  const reads = slides.some(({ objects }) => objects.some(isLectureReadingText));
  const speaks = slides.some(({ narration, skip }) => narration?.audio && !skip);
  for (const [slide, { id: slideId, layout, skip, objects, narration }] of slides.entries()) {
    const add = (code, id = null, detail = '') => issues.push({ slide, id, code, detail });
    const shown = objects.filter(object => isLectureOnSlide(object) && !isLecturePlaceholder(object));
    if (!shown.length && layout !== 'cover') add('empty');
    // The bullets are only for the talk, and nothing took their place in the reading. A hidden slide is out of it on purpose.
    if (reads && !skip && layout !== 'cover' && shown.length && shown.every(({ show }) => show === 'slides') && !objects.some(isLectureReadingText)) add('unread');
    if (narration?.audio && !narration.text) add('uncaptioned');
    if (speaks && !skip && !narration) add('unspoken');
    if (narration?.cues && narration.cues.length !== lectureSteps({ objects }).length) add('cues', null, `${narration.cues.length} / ${lectureSteps({ objects }).length}`);
    for (const { id, content } of objects) {
      const images = nodesOf(content, ({ tag }) => tag === 'img');
      if (images.some(({ attrs }) => !attrs.alt?.trim())) add('alt', id);
      for (const { attrs } of images) if (!attrs.src.startsWith('data:')) add('linked', id, attrs.src);
      if (isLectureApp(content) && apps && findLectureApp(lectureAppLink(content).attrs.href, apps)?.id !== content.attrs['data-app']) add('app', id);
      if (isLectureQuestion(content)) for (const { code, detail } of lectureQuestionNotices(content)) add(`question-${code}`, id, detail);
      // As the instructions for an AI ask, and as the import leaves what it could not convert: [Figure: what it shows].
      const missing = isPlainTextBox(content) && lectureStandIn(textOf(content));
      if (missing) add('figure', id, missing);
      for (const node of nodesOf(content, ({ attrs }) => Object.hasOwn(attrs, 'data-math'))) {
        const mistake = textOf(node).trim() && mathError(textOf(node), node.attrs['data-math']);
        if (mistake) add('math', id, line(mistake));
      }
      for (const reference of broken) if (reference.slideId === slideId && reference.objectId === id) add('broken', id, reference.id);
    }
  }
  return issues;
}
