import { LECTURE_CHECK_NOTICES, checkLectureContents, lectureExcerpt } from '../../assets/js/lecture/check.js';
import { isLectureApp } from '../../assets/js/lecture/app.js';
import { isLectureSimPart } from '../../assets/js/lecture/sim.js';
import { isLectureOnSlide, isLectureReadingText } from '../../assets/js/lecture/reading.js';
import { isLectureScripted } from '../../assets/js/lecture/question.js';
import { testLectureScript } from '../../assets/js/lecture/question-test.js';
import { isLectureLine } from '../../assets/js/lecture/shape.js';
import { copyOrSave } from './ai-guide.js';
import { makeElement, TITLE } from './canvas.js';
import { createThumbnails } from './thumbnail.js';

const get = id => document.getElementById(id);
const WIDTH = 960;
const HEIGHT = 540;

/** Lines of text of an element, without the empty space above and below the letters. */
function linesOf(element) {
  const lines = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    if (!walker.currentNode.data.trim()) continue;
    range.selectNodeContents(walker.currentNode);
    for (const { left, right, top, bottom, width, height } of range.getClientRects()) {
      if (width > 1) lines.push({ left, right, top: top + height * .2, bottom: bottom - height * .2 });
    }
  }
  return lines;
}

/** Does the text leave the outline, or touch it above or below? The corners of an ellipse and of a diamond are out of them. */
function leavesShape(lines, box, kind) {
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  return lines.some(({ left, right, top, bottom }) => [[left, top], [right, top], [left, bottom], [right, bottom]].some(([px, py]) => {
    const [dx, dy] = [Math.abs(px - x) / (box.width / 2), Math.abs(py - y) / (box.height / 2)];
    return kind === 'diamond' ? dx + dy > 1.08 : kind === 'ellipse' ? dx * dx + dy * dy > 1.12 : dx > 1 || dy > .96;
  }));
}

const clip = (lines, box) => lines.map(({ left, right, top, bottom }) => ({
  left: Math.max(left, box.left), right: Math.min(right, box.right), top: Math.max(top, box.top), bottom: Math.min(bottom, box.bottom),
})).filter(({ left, right, top, bottom }) => right > left && bottom > top);

/** Measures an element without its rotation, which changes neither the lines nor the sizes. */
function unturned(element, measure) {
  const { transform } = element.style;
  element.style.transform = 'none';
  const result = measure();
  element.style.transform = transform;
  return result;
}

/** The corners of the lines, turned with the object, around the centre of its box. */
function turn(lines, box, rotation = 0) {
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const [cos, sin] = [Math.cos(rotation * Math.PI / 180), Math.sin(rotation * Math.PI / 180)];
  return lines.map(({ left, right, top, bottom }) => [[left, top], [right, top], [right, bottom], [left, bottom]]
    .map(([px, py]) => [x + (px - x) * cos - (py - y) * sin, y + (px - x) * sin + (py - y) * cos]));
}

/** Two rectangles, turned or not, are apart when they are so in the direction of one of their sides. */
function overlaps(one, other) {
  return [one, other].every(([first, second, third]) => [[first, second], [second, third]].every(([from, to]) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const [a, b] = [one, other].map(corners => corners.map(([x, y]) => (x * dx + y * dy) / Math.hypot(dx, dy)));
    return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) > 3;
  }));
}
const meet = (one, other) => one.some(a => other.some(b => overlaps(a, b)));

/** What does not fit in one slide, drawn as in the presentation. `host` is a miniature with the real size. */
function measureSlide(slide, host, add) {
  const sheet = host.shadowRoot.querySelector('.sheet');
  sheet.style.height = 'auto';
  const page = sheet.getBoundingClientRect();
  const leavesSlide = box => box.left < page.left - 2 || box.right > page.left + WIDTH + 2 || box.top < page.top - 2 || box.bottom > page.top + HEIGHT + 2;
  const title = sheet.querySelector('.sheet-title');
  const texts = [];
  if (title) {
    const layout = slide.titleLayout;
    if (layout) {
      if (leavesSlide(title.getBoundingClientRect())) add('title-outside', null);
      // In the middle or at the bottom of its box, a long title also grows up, and scrollHeight does not count that part.
      const { height } = title.style;
      title.style.height = 'auto';
      const needed = title.offsetHeight;
      title.style.height = height;
      if (needed > layout.height + 1) add('title', null, `${needed} / ${Math.round(layout.height)}`);
    }
    texts.push({ id: null, lines: unturned(title, () => turn(linesOf(title), title.getBoundingClientRect(), layout?.rotation)) });
  }
  const elements = [...sheet.querySelectorAll('.stage-object:not(.object-ghost)')];
  // An object out of the slide explains by itself what happens to the height.
  let outside = false;
  for (const element of elements) {
    const body = element.querySelector(':scope > .object-content');
    const { dataset: { objectId: id } } = element;
    const { content, layout } = slide.objects.find(object => object.id === id);
    if (layout && leavesSlide(element.getBoundingClientRect())) {
      outside = true;
      add('outside', id);
    }
    // In the place of a linked image the editor writes its description, which is not what will be there.
    if (body.querySelector('[data-image-placeholder]')) continue;
    unturned(element, () => {
      const box = element.getBoundingClientRect();
      const kind = content.attrs['data-shape'];
      const addText = lines => texts.push({ id, lines: turn(lines, box, layout?.rotation) });
      if (isLectureApp(content) || isLectureSimPart(content)) { addText([box]); return; }
      // A table is as tall as its rows, and not as its box in the file: what matters is where it really goes, and what is in the way.
      if (content.tag === 'table') {
        const wide = body.scrollWidth - body.clientWidth;
        if (layout && wide > 1) add('width', id, `${Math.ceil(layout.width + wide)} / ${Math.round(layout.width)}`);
        addText(Array.from(body.querySelectorAll('th, td, caption'), cell => cell.textContent.trim() ? cell.getBoundingClientRect() : null).filter(Boolean));
        return;
      }
      const lines = linesOf(body);
      if (kind) {
        if (!isLectureLine(kind) && leavesShape(lines, box, kind)) add('shape', id);
      } else if (layout) {
        const [height, width] = [body.scrollHeight - body.clientHeight, body.scrollWidth - body.clientWidth];
        if (height > 1) add('height', id, `${Math.ceil(layout.height + height)} / ${Math.round(layout.height)}`);
        else if (width > 1) add('width', id, `${Math.ceil(layout.width + width)} / ${Math.round(layout.width)}`);
      }
      addText(kind || !layout ? lines : clip(lines, box));
    });
  }
  texts.forEach(({ id, lines }, index) => {
    const under = id !== null && texts.slice(0, index).find(other => meet(lines, other.lines));
    if (under) add('overlap', id, '', under.id);
  });
  if (page.height > HEIGHT + 1 && !outside) add('tall', null, `${Math.round(page.height)} / ${HEIGHT}`);
}

/**
 * What does not fit or needs attention in the lesson, in the order of the slides: { slide, id, code, detail, other }.
 * `reveal(content)` gives { content, same }: the question as it can be tested here, and whether the password opens the script that the student runs.
 * `other` is the object under this one. `view(index)` returns { slide, theme, image, paint(host) }: the slide with its numbers, and how to put its theme in the miniature.
 */
export async function checkLesson(lesson, { view, label, math, apps, broken, scripts, language, reveal = content => ({ content, same: true }) }) {
  // The equations have their real size only when they are here.
  const equations = await math.all(lesson);
  const mistakes = new Map(equations.filter(({ error }) => error).map(({ latex, mode, error }) => [`${mode} ${latex}`, error]));
  const issues = checkLectureContents(lesson, { apps, broken, mathError: (latex, mode) => mistakes.get(`${mode} ${latex}`) });
  // One at a time: each script starts a Worker.
  for (const [slide, { objects }] of lesson.slides.entries()) for (const { id, content } of objects) if (isLectureScripted(content)) {
    const { content: tested, same } = await reveal(content);
    if (!same) issues.push({ slide, id, code: 'question-copies', detail: label('question-copies'), other: null });
    const problem = await testLectureScript(tested, scripts, { lang: language });
    if (problem) issues.push({ slide, id, code: 'question-script', detail: `${problem.line ? label('question-line').replace('{n}', problem.line) : ''}${label(`question-wrong-${problem.code}`).replace('{detail}', () => problem.detail)}`, other: null });
  }
  const thumbnail = createThumbnails({ label, math });
  const room = makeElement('div', 'measure-room');
  room.setAttribute('aria-hidden', 'true');
  document.body.append(room);
  try {
    for (const index of lesson.slides.keys()) {
      const { slide, theme, image, paint } = view(index);
      if (!slide.title && !slide.objects.some(isLectureOnSlide)) continue;
      const host = thumbnail(slide, theme, image);
      paint(host);
      room.replaceChildren(host);
      // A font is only asked for when a text that uses it has a place on the page.
      host.getBoundingClientRect();
      await document.fonts.ready;
      // Without its size, an image would seem to leave room. All of them are in the file: the linked ones are never asked for.
      await Promise.all(Array.from(host.shadowRoot.querySelectorAll('img'), item => item.decode().catch(() => {})));
      measureSlide(slide, host, (code, id, detail = '', other = null) => issues.push({ slide: index, id, code, detail, other }));
    }
  } finally {
    thumbnail.release();
    room.remove();
  }
  return issues.sort((a, b) => a.slide - b.slide);
}

export const needsCorrection = ({ code }) => !LECTURE_CHECK_NOTICES.includes(code);

/** The list, with a button to go to each issue and another to copy all of them for the AI that wrote the lesson. */
export function createCheckDialog({ label, onGo, say }) {
  const dialog = get('check-dialog');
  let text = '';
  get('check-close').addEventListener('click', () => dialog.close());
  get('check-copy').addEventListener('click', async () => {
    say(await copyOrSave(Promise.resolve(text), 'avisos-da-aula.txt') ? 'check-copied' : 'check-saved');
    dialog.close();
  });
  const words = ({ code, detail }) => `${label(`check-${code}`)}${detail ? `: ${detail}` : ''}`;

  function group(title, lesson, issues) {
    if (!issues.length) return [];
    const list = makeElement('ul', 'check-list');
    for (const issue of issues) {
      const { id, title: name, objects } = lesson.slides[issue.slide];
      const object = objects.find(item => item.id === issue.id);
      const excerpt = object && lectureExcerpt(object.content);
      const button = makeElement('button', 'check-issue');
      button.type = 'button';
      button.dataset.code = issue.code;
      button.append(makeElement('strong', '', `${label('slide')} ${issue.slide + 1}${name ? ` · ${name}` : ''}`), makeElement('span', '', words(issue)), ...(excerpt && issue.code !== 'figure' ? [makeElement('span', 'hint', `“${excerpt}”`)] : []));
      button.addEventListener('click', () => { dialog.close(); onGo(id, issue.id ?? (issue.code.startsWith('title') ? TITLE : null)); });
      const item = makeElement('li');
      item.append(button);
      list.append(item);
    }
    return [makeElement('h3', '', label(title)), list];
  }

  return {
    open(lesson, issues) {
      // The ids are for the AI: they find the place in the file, and mean nothing to who reads the slides.
      text = `${label('check-for-ai').replace('{title}', () => lesson.title)}\n\n${issues.map(issue =>
        `- ${label('slide')} ${issue.slide + 1} (${[lesson.slides[issue.slide].id, issue.id].filter(Boolean).map(id => `#${id}`).join(', ')}): ${words(issue)}${issue.other ? ` (#${issue.other})` : ''}`).join('\n')}\n`;
      get('check-summary').textContent = label(issues.length ? 'check-found' : 'check-fine');
      get('check-copy').hidden = !issues.length;
      get('check-report').replaceChildren(...group('check-fix', lesson, issues.filter(needsCorrection)), ...group('check-look', lesson, issues.filter(issue => !needsCorrection(issue))),
        // Said here, or the silence would seem to be an approval.
        ...(lesson.slides.some(({ objects }) => objects.some(isLectureReadingText)) ? [] : [makeElement('p', 'hint', label('check-no-reading'))]));
      dialog.showModal();
    },
  };
}
