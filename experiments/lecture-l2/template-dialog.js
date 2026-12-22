import { LECTURE_TEMPLATES, lectureTemplateSlide } from '../../assets/js/lecture/templates.js';
import { drawSlide, makeElement } from './canvas.js';

const get = id => document.getElementById(id);

/** Gallery of slides to start from, drawn with the theme of the lesson. */
export function createTemplateDialog({ label, math, theme }) {
  const dialog = get('template-dialog');
  let choose = null;
  get('template-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (!dialog.open) get('template-list').replaceChildren(); });
  return {
    open(lesson, callback) {
      choose = callback;
      get('template-list').replaceChildren(...LECTURE_TEMPLATES.map(name => {
        const item = makeElement('li');
        const button = makeElement('button', 'template-choice');
        button.type = 'button';
        button.dataset.template = name;
        const preview = makeElement('span', 'template-preview');
        preview.setAttribute('aria-hidden', 'true');
        preview.append(drawSlide(lectureTemplateSlide(name, lesson), { theme: theme(), label, math }));
        button.append(preview, makeElement('span', '', label(`template-${name}`)));
        button.addEventListener('click', () => { dialog.close(); choose(name); });
        item.append(button);
        return item;
      }));
      dialog.showModal();
      get('template-list').querySelector('button').focus();
    },
  };
}
