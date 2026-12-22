import { findLectureApp, isLectureApp, lectureAppLink } from '../../assets/js/lecture/app.js';
import { drawSlide, makeElement } from './canvas.js';

const get = id => document.getElementById(id);
const pictures = content => typeof content === 'string' ? [] : [...(content.tag === 'img' ? [content] : []), ...content.children.flatMap(pictures)];

/** What does not fit or needs attention, as { slide, id, code, detail }. The slides are measured out of sight. */
export async function checkLesson(lesson, { theme, label, math, apps }) {
  const issues = [];
  // An image has no size until it is read, and the slide would seem to have room.
  const embedded = [...new Set(lesson.slides.flatMap(({ objects }) => objects.flatMap(({ content }) => pictures(content).map(({ attrs }) => attrs.src))))].filter(src => src.startsWith('data:'));
  const ready = await Promise.all(embedded.map(src => { const image = new Image(); image.src = src; return image.decode().then(() => image, () => null); }));
  const room = makeElement('div', 'measure-room');
  room.setAttribute('aria-hidden', 'true');
  document.body.append(room);
  try {
    for (const [index, slide] of lesson.slides.entries()) {
      const add = (code, id, detail = '') => issues.push({ slide: index, id, code, detail });
      const sheet = drawSlide(slide, { theme: theme(slide), label, math });
      room.replaceChildren(sheet);
      await Promise.all(Array.from(sheet.querySelectorAll('img'), image => image.decode().catch(() => {})));
      const area = sheet.querySelector('.blocks').getBoundingClientRect();
      const page = sheet.getBoundingClientRect();
      const first = issues.length;
      if (!slide.objects.some(({ content, show }) => show !== 'reading' && content.tag !== 'aside')) add('empty', null);
      for (const { id, content, layout, show } of slide.objects) {
        if (pictures(content).some(({ attrs }) => !attrs.alt.trim())) add('alt', id);
        if (pictures(content).some(({ attrs }) => !attrs.src.startsWith('data:'))) add('linked', id);
        if (isLectureApp(content) && apps && findLectureApp(lectureAppLink(content).attrs.href, apps)?.id !== content.attrs['data-app']) add('app', id);
        const object = show !== 'reading' && layout && sheet.querySelector(`[data-preview="${id}"]`);
        if (!object) continue;
        const box = object.getBoundingClientRect();
        if (box.left < page.left - 1 || box.right > page.right + 1 || area.top + layout.y < page.top - 1 || box.bottom > page.top + 541) add('outside', id);
        const body = object.querySelector('.object-content');
        const text = body.querySelector('.shape-label') ?? body;
        const height = text === body ? body.scrollHeight - body.clientHeight : text.offsetHeight + 4 - box.height;
        const width = text === body ? body.scrollWidth - body.clientWidth : text.offsetWidth + 4 - box.width;
        if (['arrow', 'line'].includes(content.attrs['data-shape'])) continue;
        if (height > 1) add('text-height', id, `${Math.ceil(layout.height + height)} / ${Math.round(layout.height)}`);
        else if (width > 1) add('text-width', id, `${Math.ceil(layout.width + width)} / ${Math.round(layout.width)}`);
      }
      // The presentation shrinks a slide that is only a little taller. An object out of the slide explains the height by itself.
      if (page.height > 550 && !issues.slice(first).some(({ code }) => code === 'outside')) issues.splice(first, 0, { slide: index, id: null, code: 'tall', detail: `${Math.round(page.height)} / 540` });
    }
  } finally { room.remove(); ready.length = 0; }
  return issues;
}

export function createCheckDialog({ label, onGo, say }) {
  const dialog = get('check-dialog');
  let text = '';
  get('check-close').addEventListener('click', () => dialog.close());
  get('check-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); say('copied'); dialog.close(); } catch (error) { say('error-copy', error); }
  });
  return {
    open(lesson, issues) {
      const line = ({ slide, id, code, detail }) => `${label('slide')} ${slide + 1}${id ? ` (${id})` : ''}: ${label(`check-${code}`)}${detail ? ` ${detail}` : ''}`;
      text = `${lesson.title}\n${issues.map(issue => `- ${line(issue)}`).join('\n')}\n`;
      get('check-summary').textContent = issues.length ? label('check-found') : label('check-fine');
      get('check-copy').hidden = !issues.length;
      get('check-list').replaceChildren(...issues.map(issue => {
        const item = makeElement('li');
        const button = makeElement('button', 'check-issue', line(issue));
        button.type = 'button';
        button.dataset.code = issue.code;
        button.addEventListener('click', () => { dialog.close(); onGo(lesson.slides[issue.slide].id, issue.id); });
        item.append(button);
        return item;
      }));
      dialog.showModal();
    },
  };
}
