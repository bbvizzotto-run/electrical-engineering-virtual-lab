import { makeElement } from './canvas.js';

/** Choice of a number for a centered equation. */
export function createNumberCheck({ label, onChange }) {
  const element = makeElement('label', 'math-number');
  const input = makeElement('input');
  input.type = 'checkbox';
  const text = makeElement('span');
  element.append(input, text);
  input.addEventListener('change', () => onChange(input.checked));
  // The LaTeX keeps the focus.
  element.addEventListener('mousedown', event => event.preventDefault());
  return { element, show(visible, checked) { element.hidden = !visible; input.checked = checked; text.textContent = label('math-number'); } };
}

/**
 * Field of the LaTeX of an equation that is in the middle of a text (rich-edit.js), for a text over the slide or below it.
 * `place()` puts `element` beside the drawing, which is `atom`, and `onClose(focus)` comes after the equation is back in the text.
 */
export function createMathEdit({ label, math, place, onClose = () => {} }) {
  const element = makeElement('div', 'math-edit');
  const field = makeElement('textarea', 'inline-edit is-code');
  field.setAttribute('aria-label', 'LaTeX');
  field.spellcheck = false;
  const modes = makeElement('div', 'math-modes');
  const problem = makeElement('p', 'math-problem');
  problem.setAttribute('role', 'status');
  let equation = null;
  const number = createNumberCheck({ label, onChange: shown => { equation.numbered = shown; write(); field.focus({ preventScroll: true }); } });
  element.append(field, modes, number.element, problem);
  element.hidden = true;

  function open(opened) {
    equation = { ...opened, serial: 0 };
    field.value = opened.latex;
    modes.replaceChildren(...['inline', 'display'].map(mode => {
      const button = makeElement('button', '', label(`math-${mode}`));
      button.type = 'button';
      button.dataset.mathMode = mode;
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => { equation.mode = mode; write(); field.focus({ preventScroll: true }); });
      return button;
    }));
    element.hidden = false;
    show();
    field.focus({ preventScroll: true });
    field.select();
  }
  function write() {
    equation.change(field.value, equation.mode, equation.numbered);
    show();
  }
  function show() {
    for (const button of modes.children) button.setAttribute('aria-pressed', String(button.dataset.mathMode === equation.mode));
    number.show(equation.mode === 'display', equation.numbered);
    place();
    // The mistake is explained here, and what was typed stays in the text.
    const [current, serial] = [equation, ++equation.serial];
    const latex = field.value;
    if (!latex.trim()) { problem.textContent = ''; return; }
    void Promise.resolve(math.request({ latex, mode: equation.mode })).then(({ error }) => {
      if (equation === current && current.serial === serial) { problem.textContent = error ? `${label('math-error')} ${error}` : ''; place(); }
    });
  }
  function close(focus) {
    if (!equation) return;
    const { close: done } = equation;
    equation = null;
    element.hidden = true;
    done(focus);
    onClose(focus);
  }
  field.addEventListener('input', write);
  element.addEventListener('keydown', event => {
    if (event.key === 'F5') return;
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey && event.target === field)) { event.preventDefault(); close(true); }
  });

  return {
    element, field, open, close,
    get active() { return !!equation; },
    /** The drawing of the equation in the text, or null. */
    get atom() { return equation?.element() ?? null; },
    /** The field takes the height of its text. */
    fit() {
      field.style.setProperty('height', '0');
      field.style.setProperty('height', `${Math.max(40, field.scrollHeight + 4)}px`);
    },
  };
}
