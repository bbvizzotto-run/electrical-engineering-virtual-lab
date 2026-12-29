import { lectureHref } from '../../assets/js/lecture/text.js';
import { makeElement } from './canvas.js';

/** Field with the address of a link, for the text that is chosen in rich-edit.js. `place()` puts `element` beside the text. */
export function createLinkEdit({ label, place }) {
  const element = makeElement('div', 'math-edit link-edit');
  const field = makeElement('input', 'inline-edit');
  field.type = 'text';
  field.inputMode = 'url';
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.placeholder = 'https://';
  const actions = makeElement('div', 'math-modes');
  const [apply, remove] = ['link-apply', 'link-remove'].map(() => makeElement('button'));
  const problem = makeElement('p', 'math-problem');
  problem.setAttribute('role', 'status');
  for (const button of [apply, remove]) { button.type = 'button'; button.addEventListener('mousedown', event => event.preventDefault()); }
  apply.dataset.link = 'apply';
  remove.dataset.link = 'remove';
  actions.append(apply, remove);
  element.append(field, actions, problem);
  element.hidden = true;
  let link = null;

  function close(focus) {
    if (!link) return;
    const { close: done } = link;
    link = null;
    element.hidden = true;
    done(focus);
  }
  /** Changes the text and closes. */
  function finish(href) {
    const { change } = link;
    link = null;
    element.hidden = true;
    change(href);
  }
  function write() {
    const href = lectureHref(field.value);
    if (href) { finish(href); return; }
    problem.textContent = label('link-problem');
    place();
    field.focus({ preventScroll: true });
  }
  apply.addEventListener('click', write);
  remove.addEventListener('click', () => finish(null));
  field.addEventListener('input', () => { problem.textContent = ''; });
  element.addEventListener('keydown', event => {
    if (event.key === 'F5') return;
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    else if (event.key === 'Enter' && event.target === field) { event.preventDefault(); write(); }
  });

  return {
    element, field, close,
    /** `opened`: { href, change(href or null), close(focus) }, with an empty href for a new link. */
    open(opened) {
      link = opened;
      field.value = opened.href;
      field.setAttribute('aria-label', label('link-address'));
      apply.textContent = label('link-apply');
      remove.textContent = label('link-remove');
      remove.hidden = !opened.href;
      problem.textContent = '';
      element.hidden = false;
      place();
      field.focus({ preventScroll: true });
      field.select();
    },
    get active() { return !!link; },
  };
}
