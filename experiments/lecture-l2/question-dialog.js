import { emptyLectureForm, emptyLectureGap, keepLectureBlock, LECTURE_FORM_ROWS, lectureFormOf, lectureGapNames, lectureQuestionOf } from '../../assets/js/lecture/question-form.js';
import { LECTURE_QUESTION_TYPES } from '../../assets/js/lecture/question.js';
import { placeLectureMath } from '../../assets/js/lecture/math.js';
import { lectureLineBounds } from '../../assets/js/lecture/text-box.js';
import { toggleLectureMark } from '../../assets/js/lecture/text.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement, questionView } from './canvas.js';
import { applyListAction, createListKeys } from './list-keys.js';

const get = id => document.getElementById(id);
const GAP_TYPES = ['short', 'numeric', 'choice'];
const TOOLS = [['bold', 'strong'], ['italic', 'em'], ['sigma', 'equation'], ['list-ul', 'list'], ['image', 'image']];

/**
 * The window where the teacher writes a question, new or of the lesson, with the student's view beside it. `check(content)` returns the mistake that
 * the lesson would have with it, or nothing. `paint(host)` gives the theme of the slide. `readImage(file)` returns the source of an image.
 */
export function createQuestionDialog({ label, math, language, lessonLanguage, paint, check, readImage }) {
  const dialog = get('question-dialog');
  const [fields, preview, note, wrong, use, file] = ['question-fields', 'question-preview', 'question-note', 'question-wrong', 'question-use', 'question-image'].map(get);
  let form = null;
  let done = null;
  let original = '';
  let editing = false;
  /** The text field that the buttons act on. */
  let used = null;
  let timer = null;
  const comma = () => language() !== 'en';

  const at = path => path.split('.').slice(0, -1).reduce((owner, key) => owner[key], form);
  const keyOf = path => path.split('.').at(-1);
  const say = ({ code, detail }) => label(`question-wrong-${code}`).replace('{detail}', () => detail ?? '');
  /** A text shows all of its lines, up to a limit. */
  const grow = input => {
    input.style.height = 'auto';
    if (input.scrollHeight) input.style.height = `${Math.min(320, input.scrollHeight + input.offsetHeight - input.clientHeight)}px`;
  };

  function button(text, action, { icon = null, name = null } = {}) {
    const element = makeElement('button', '', icon ? undefined : text);
    element.type = 'button';
    if (icon) { element.append(strokeIcon(icon, { className: 'tool-icon' })); element.title = text; element.setAttribute('aria-label', text); }
    if (name) element.dataset.action = name;
    element.addEventListener('click', action);
    return element;
  }

  /** A field of the form, by its path. `text`: it takes the format of the texts of the lesson. */
  function field(title, path, { text = false, short = false, hint = '', hidden = false } = {}) {
    const line = makeElement('label', `window-field${short ? ' is-short' : ''}`);
    const input = makeElement(text ? 'textarea' : 'input');
    if (!text) input.type = 'text';
    input.dataset.field = path;
    input.value = at(path)[keyOf(path)];
    input.placeholder = hint;
    if (hidden) input.setAttribute('aria-label', title);
    else line.append(makeElement('span', '', title));
    if (text) {
      input.dataset.kind = 'box';
      input.rows = 1;
      const onList = createListKeys(input);
      input.addEventListener('focus', () => { used = input; });
      input.addEventListener('keydown', event => {
        if (onList(event)) return;
        const mark = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey ? { b: 'strong', i: 'em' }[event.key.toLowerCase()] : null;
        if (mark) { event.preventDefault(); act(mark); }
      });
      input.addEventListener('paste', event => {
        const image = [...event.clipboardData?.files ?? []].find(({ type }) => type.startsWith('image/'));
        if (image) { event.preventDefault(); used = input; void addImage(image); }
      });
    } else {
      input.autocomplete = 'off';
      input.spellcheck = false;
    }
    input.addEventListener('input', () => {
      at(path)[keyOf(path)] = input.value;
      if (text) grow(input);
      if (path === 'statement' && form.type === 'cloze') { showGaps(); fit(); }
      changed();
    });
    line.append(input);
    return line;
  }
  function flag(title, path, { redraw = false } = {}) {
    const line = makeElement('label', 'window-check');
    const box = makeElement('input');
    box.type = 'checkbox';
    box.dataset.field = path;
    box.checked = at(path)[keyOf(path)];
    box.addEventListener('change', () => { at(path)[keyOf(path)] = box.checked; if (redraw) draw(path); changed(); });
    line.append(box, title);
    return line;
  }
  function choice(title, path, options, { redraw = false } = {}) {
    const line = makeElement('label', 'window-field is-short');
    const select = makeElement('select');
    select.dataset.field = path;
    for (const [value, text] of options) select.add(new Option(text, value));
    select.value = at(path)[keyOf(path)];
    select.addEventListener('change', () => { at(path)[keyOf(path)] = select.value; if (redraw) draw(path); changed(); });
    line.append(makeElement('span', '', title), select);
    return line;
  }
  const section = (title, ...children) => {
    const element = makeElement('section', 'question-section');
    element.append(...(title ? [makeElement('h3', '', title)] : []), ...children);
    return element;
  };
  const row = (...children) => { const element = makeElement('div', 'window-row'); element.append(...children); return element; };
  /** What is not always needed stays closed, unless there is something in it. */
  const more = (title, open, ...children) => {
    const element = makeElement('details');
    element.open = open;
    element.append(makeElement('summary', '', title), ...children);
    return element;
  };
  const comment = path => more(label('question-comment'), !!at(path)[keyOf(path)], field(label('question-comment'), path, { text: true, hidden: true, hint: label('question-comment-hint') }));

  /** The rows of a list of the form, with the buttons to move, remove and add. `build(path, index)` returns the fields of one. */
  function list(path, build, { add, item, least = 1 }) {
    const name = keyOf(path);
    const values = at(path)[name];
    const redraw = focus => { draw(focus); changed(); };
    const element = makeElement('ol', 'question-rows');
    element.append(...values.map((_, index) => {
      const title = `${label(item)} ${index + 1}`;
      const line = makeElement('li');
      line.setAttribute('role', 'group');
      line.setAttribute('aria-label', title);
      const move = step => () => { values.splice(index + step, 0, ...values.splice(index, 1)); redraw(`${path}.${index + step}`); };
      const tools = makeElement('div', 'question-row-tools');
      const [up, down, remove] = [button(`${label('question-up')}: ${title}`, move(-1), { icon: 'chevron-up', name: 'up' }), button(`${label('question-down')}: ${title}`, move(1), { icon: 'chevron-down', name: 'down' }),
        button(`${label('question-remove')}: ${title}`, () => { values.splice(index, 1); redraw(`${path}.${Math.min(index, values.length - 1)}`); }, { icon: 'dismiss', name: 'remove' })];
      up.disabled = !index;
      down.disabled = index === values.length - 1;
      remove.disabled = values.length <= least;
      tools.append(up, down, remove);
      const body = makeElement('div', 'question-row');
      body.append(...build(`${path}.${index}`, index));
      line.append(body, tools);
      return line;
    }));
    const extra = button(label(add), () => { values.push(LECTURE_FORM_ROWS[name]()); redraw(`${path}.${values.length - 1}`); }, { name: 'add' });
    return [element, extra];
  }

  function optionRows(base, { several = true } = {}) {
    const owner = base ? form.gaps[base.split('.')[1]] : form;
    const flags = row(...(several ? [flag(label('question-multiple'), `${base}multiple`, { redraw: true })] : []), flag(label('question-shuffle'), `${base}shuffle`), flag(label('question-graded'), `${base}graded`, { redraw: true }));
    const build = path => {
      const parts = [];
      const line = makeElement('div', 'question-line');
      if (owner.graded) line.append(field('%', `${path}.grade`, { short: true, hint: '0' }));
      else {
        const right = makeElement('label', 'question-right-choice');
        const input = makeElement('input');
        input.type = owner.multiple && several ? 'checkbox' : 'radio';
        input.name = `question-right-${base}`;
        input.dataset.field = `${path}.right`;
        input.checked = at(`${path}.right`).right;
        input.addEventListener('change', () => {
          if (input.type === 'radio') for (const option of owner.options) option.right = false;
          at(`${path}.right`).right = input.checked;
          changed();
        });
        right.append(input, makeElement('span', '', label('question-right')));
        line.append(right);
      }
      line.append(field(label('question-option'), `${path}.text`, { text: true, hidden: true, hint: label('question-option') }));
      parts.push(line, comment(`${path}.feedback`));
      return parts;
    };
    // From grades to a single mark, the best one stays marked.
    if (!owner.graded && !(owner.multiple && several) && owner.options.filter(({ right }) => right).length > 1) {
      const first = owner.options.findIndex(({ right }) => right);
      owner.options.forEach((option, index) => { option.right = index === first; });
    }
    return [flags, ...(owner.graded ? [makeElement('p', 'hint', label(owner.multiple && several ? 'question-graded-many' : 'question-graded-one'))] : []), ...list(`${base}options`, build, { add: 'question-add-option', item: 'question-option', least: 2 })];
  }

  function answerRows(base, numeric) {
    const worth = path => field(label('question-worth'), `${path}.grade`, { short: true });
    const build = path => {
      const line = makeElement('div', 'question-line is-fields');
      line.append(field(label('question-answer'), `${path}.value`, { short: numeric }));
      if (numeric) line.append(field(label('question-tolerance'), `${path}.tolerance`, { short: true }), field(label('question-percent'), `${path}.percent`, { short: true }));
      line.append(worth(path));
      return [line, comment(`${path}.feedback`)];
    };
    const rows = list(`${base}answers`, build, { add: 'question-add-answer', item: 'question-answer' });
    if (!numeric) return [flag(label('question-case'), `${base}matchCase`), ...rows, makeElement('p', 'hint', label('question-short-hint'))];
    const owner = base ? form.gaps[base.split('.')[1]] : form;
    const unit = (path, index) => {
      const line = makeElement('div', 'question-line is-unit');
      line.append('1', field(`${label('question-unit')} ${index + 2}`, `${path}.name`, { short: true, hidden: true, hint: 'kHz' }), '=', field(label('question-unit-value'), `${path}.value`, { short: true, hidden: true, hint: '1000' }), makeElement('span', 'question-unit-main', owner.units.main));
      return [line];
    };
    const main = field(label('question-unit-main'), `${base}units.main`, { short: true, hint: 'Hz' });
    main.addEventListener('input', () => { for (const name of main.closest('.question-units').querySelectorAll('.question-unit-main')) name.textContent = owner.units.main; });
    const units = makeElement('div', 'question-units');
    units.append(main, ...list(`${base}units.others`, unit, { add: 'question-add-unit', item: 'question-unit', least: 0 }));
    return [...rows, makeElement('p', 'hint', label('question-numeric-hint')), units];
  }

  const gapPlace = makeElement('div');
  let gapNames = '';
  /** One group of fields for each blank of the statement. What was written for one that left it comes back with it. */
  function showGaps(force = false) {
    const names = lectureGapNames(form.statement);
    if (!force && names.join() === gapNames) return;
    gapNames = names.join();
    gapPlace.replaceChildren(...names.map((name, index) => {
      form.gaps[name] ??= emptyLectureGap();
      const gap = form.gaps[name];
      const base = `gaps.${name}.`;
      const group = makeElement('fieldset', 'question-gap');
      group.append(makeElement('legend', '', `${label('question-gap')} ${index + 1} · ${name}`),
        row(choice(label('question-type'), `${base}type`, GAP_TYPES.map(type => [type, label(`question-${type}`)]), { redraw: true }), field(label('question-weight'), `${base}weight`, { short: true })),
        ...(gap.type === 'choice' ? optionRows(base, { several: false }) : answerRows(base, gap.type === 'numeric')));
      return group;
    }), ...(names.length ? [] : [makeElement('p', 'hint', label('question-gap-hint'))]));
  }

  function body() {
    const { type } = form;
    if (type === 'choice') return [section(label('question-options'), ...optionRows(''))];
    if (type === 'truefalse') {
      const truth = ['true', 'false'].map(value => {
        const line = makeElement('label', 'window-check');
        const input = makeElement('input');
        input.type = 'radio';
        input.name = 'question-truth';
        input.dataset.field = value === 'true' ? 'answer' : 'answer-false';
        input.checked = form.answer === value;
        input.addEventListener('change', () => { form.answer = value; changed(); });
        line.append(input, label(`question-${value}`));
        return line;
      });
      return [section(label('question-answer'), row(...truth))];
    }
    if (type === 'numeric' || type === 'short') return [section(label('question-answers'), ...answerRows('', type === 'numeric'))];
    if (type === 'matching') {
      const build = path => {
        const line = makeElement('div', 'question-line is-pair');
        line.append(field(label('question-left'), `${path}.left`, { text: true, hidden: true, hint: label('question-left') }), makeElement('span', '', '↔'), field(label('question-matched'), `${path}.right`, { text: true, hidden: true, hint: label('question-matched') }));
        return [line];
      };
      return [section(label('question-pairs'), flag(label('question-shuffle'), 'shuffle'), ...list('pairs', build, { add: 'question-add-pair', item: 'question-pair', least: 2 }), makeElement('p', 'hint', label('question-pairs-hint')))];
    }
    if (type === 'cloze') { showGaps(true); return [section(label('question-gaps'), gapPlace)]; }
    return [section('', field(label('question-lines'), 'lines', { short: true }))];
  }

  const fit = () => { for (const input of fields.querySelectorAll('textarea')) grow(input); };
  // A text inside of what was closed has no size until it opens.
  fields.addEventListener('toggle', fit, true);

  /** Draws the fields again, and gives the focus to the one of `focus`, or to the first inside of it. */
  function draw(focus = null) {
    const { type } = form;
    const opened = new Set([...fields.querySelectorAll('details[data-part][open]')].map(({ dataset }) => dataset.part));
    const top = dialog.scrollTop;
    used = null;
    const parts = [
      section('', field(label('question-statement'), 'statement', { text: true, hint: label('question-statement-hint') })),
      ...body(),
      section(label('question-solution-title'), field(label('question-solution-title'), 'solution', { text: true, hidden: true, hint: label(type === 'essay' ? 'question-essay-hint' : 'question-solution-hint') })),
    ];
    if (type !== 'essay') {
      const moments = ['correct', ...(type === 'truefalse' ? [] : ['partial']), 'incorrect'];
      const hints = more(label('question-hints-title'), form.hints.length > 0 || opened.has('hints'), makeElement('p', 'hint', label('question-hints-hint')),
        ...list('hints', path => [field(label('question-one-hint'), path, { text: true, hidden: true, hint: label('question-one-hint') })], { add: 'question-add-hint', item: 'question-one-hint', least: 0 }));
      hints.dataset.part = 'hints';
      const options = more(label('question-more'), opened.has('more') || !!form.attempts || form.reveal !== 'done' || moments.some(moment => form.feedback[moment]),
        row(field(label('question-attempts-title'), 'attempts', { short: true, hint: label('question-attempts-hint') }), choice(label('question-reveal'), 'reveal', ['done', 'check', 'never'].map(value => [value, label(`question-reveal-${value}`)]))),
        ...moments.map(moment => field(label(`question-when-${moment}`), `feedback.${moment}`, { text: true })));
      options.dataset.part = 'more';
      parts.push(hints, options);
    }
    fields.replaceChildren(...parts);
    fit();
    dialog.scrollTop = top;
    if (!focus) return;
    const target = fields.querySelector(`[data-field="${focus}"]`) ?? [...fields.querySelectorAll('[data-field]')].find(({ dataset }) => dataset.field.startsWith(`${focus}.`) && !/\.(?:right|feedback)$/.test(dataset.field));
    target?.focus();
  }

  function drawMath() {
    for (const element of preview.querySelectorAll('code[data-math]:not([data-drawn])')) {
      const equation = { latex: element.textContent, mode: element.dataset.math };
      if (!equation.latex.trim()) continue;
      const put = result => {
        if (result.svg) { if (element.isConnected && !element.dataset.drawn) placeLectureMath(element, result); }
        else if (result.error && element.isConnected) note.textContent = `LaTeX: ${result.error}`;
      };
      // What was drawn before comes at once, so that the preview does not blink while the teacher writes.
      const ready = math.get(equation.latex, equation.mode);
      if (ready) put(ready);
      else void math.request(equation).then(put);
    }
  }
  function show() {
    timer = null;
    const result = lectureQuestionOf(form);
    note.textContent = result.content ? '' : say(result);
    preview.toggleAttribute('data-old', !result.content);
    if (!result.content) return;
    preview.replaceChildren(questionView(result.content, label, { still: false }));
    drawMath();
  }
  function changed() {
    wrong.textContent = '';
    for (const element of fields.querySelectorAll('[aria-invalid]')) element.removeAttribute('aria-invalid');
    clearTimeout(timer);
    timer = setTimeout(show, 250);
  }

  function typed(input, value, start, end = start) {
    input.focus();
    input.value = value;
    input.setSelectionRange(start, end);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  /** Puts a block in a line of its own, where the caret is. `select`: the part of it that stays selected. */
  function putLine(input, text, [from, to]) {
    const { value, selectionEnd } = input;
    const before = value.slice(0, selectionEnd);
    const after = value.slice(selectionEnd);
    const start = before.length + (before && !before.endsWith('\n') ? 1 : 0);
    typed(input, `${before}${start > before.length ? '\n' : ''}${text}${after && !after.startsWith('\n') ? '\n' : ''}${after}`, start + from, start + to);
  }
  async function addImage(image) {
    const input = used ?? fields.querySelector('[data-field="statement"]');
    const session = form;
    try {
      const { src } = await readImage(image);
      if (form !== session || !input.isConnected) return;
      // The description is what is missing: it stays selected, to be written.
      putLine(input, keepLectureBlock(form.kept, { tag: 'img', attrs: { src, alt: label('question-image-alt') }, children: [] }), [2, 2 + label('question-image-alt').length]);
    } catch (error) { if (form === session) wrong.textContent = `${label('error-image')} ${error.message ?? ''}`.trim(); }
  }
  function act(name) {
    const input = used?.isConnected ? used : fields.querySelector('[data-field="statement"]');
    const { value, selectionStart: start, selectionEnd: end } = input;
    if (name === 'strong' || name === 'em') {
      const next = toggleLectureMark(value, start, end, name, { bounds: lectureLineBounds, word: label('format-word') });
      typed(input, next.value, next.start, next.end);
    } else if (name === 'equation') {
      const chosen = value.slice(start, end) || 'x^2';
      typed(input, `${value.slice(0, start)}$${chosen}$${value.slice(end)}`, start + 1, start + 1 + chosen.length);
    } else if (name === 'list') { input.focus(); applyListAction(input, 'ul'); } else if (name === 'image') { used = input; file.click(); }
  }
  function addGap() {
    const input = fields.querySelector('[data-field="statement"]');
    const { value, selectionStart: start, selectionEnd: end } = input;
    let number = 1;
    while (Object.hasOwn(form.gaps, `lacuna-${number}`) || value.includes(`[[lacuna-${number}]]`)) number++;
    const name = `lacuna-${number}`;
    // The chosen words leave the text and become the answer.
    const chosen = value.slice(start, end).trim();
    form.gaps[name] = emptyLectureGap();
    if (chosen && !/[\n[\]$`]/.test(chosen)) form.gaps[name].answers[0].value = chosen.replaceAll('*', '\\*');
    const place = end - (value.slice(start, end).length - value.slice(start, end).trimEnd().length);
    typed(input, `${value.slice(0, start)}[[${name}]]${value.slice(chosen ? place : end)}`, start + name.length + 4);
  }

  const bar = get('question-tools');
  for (const [icon, name] of TOOLS) bar.append(button('', () => act(name), { icon, name }));
  bar.append(button('', addGap, { name: 'gap' }));
  // The field keeps its caret.
  bar.addEventListener('pointerdown', event => event.preventDefault());

  function close() {
    clearTimeout(timer);
    done = null;
    preview.replaceChildren();
    fields.replaceChildren();
    form = used = null;
    dialog.close();
  }
  const cancel = () => { if (JSON.stringify(form) === original || window.confirm(label('question-discard'))) close(); };
  dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
  get('question-cancel').addEventListener('click', cancel);
  file.addEventListener('change', () => { const [image] = file.files; file.value = ''; if (image) void addImage(image); });

  function confirm() {
    // Written again without a change, the question could still differ in its signs, and the answers kept by the students would be of another one.
    if (editing && JSON.stringify(form) === original) { close(); return; }
    const result = lectureQuestionOf(form);
    const mistake = result.content && check(result.content);
    if (!result.content || mistake) {
      wrong.textContent = mistake ? `${label('question-wrong-other')} ${mistake.message}` : say(result);
      const target = result.field && fields.querySelector(`[data-field="${result.field}"]`);
      for (let owner = target?.closest('details'); owner; owner = owner.parentElement.closest('details')) owner.open = true;
      target?.setAttribute('aria-invalid', 'true');
      target?.focus();
      target?.scrollIntoView({ block: 'center' });
      return;
    }
    const callback = done;
    close();
    callback(result.content);
  }
  use.addEventListener('click', confirm);
  dialog.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); confirm(); } });

  const kind = get('question-kind');
  kind.addEventListener('change', () => {
    // The statement, the solution and the hints stay. What the other type had is still there when it comes back.
    form.type = kind.value;
    bar.querySelector('[data-action="gap"]').hidden = form.type !== 'cloze';
    draw();
    changed();
  });

  return {
    /** `content` is the question to change, or null for a new one. `use(content)` receives the result. */
    open(content, callback) {
      form = content ? lectureFormOf(content, { comma: comma() }) : emptyLectureForm();
      original = JSON.stringify(form);
      done = callback;
      editing = !!content;
      get('question-title').textContent = label(content ? 'question-edit' : 'add-question');
      use.textContent = label(content ? 'question-use' : 'question-insert');
      kind.replaceChildren(...LECTURE_QUESTION_TYPES.map(type => new Option(label(`question-${type}`), type)));
      kind.value = form.type;
      const names = { strong: 'format-strong', em: 'format-em', equation: 'format-math', list: 'add-list', image: 'add-image' };
      for (const [name, key] of Object.entries(names)) { const tool = bar.querySelector(`[data-action="${name}"]`); tool.title = label(key); tool.setAttribute('aria-label', label(key)); }
      const gap = bar.querySelector('[data-action="gap"]');
      gap.textContent = label('question-add-gap');
      gap.hidden = form.type !== 'cloze';
      wrong.textContent = note.textContent = '';
      preview.lang = lessonLanguage();
      paint(preview.parentElement);
      draw();
      dialog.showModal();
      fit();
      dialog.scrollTop = 0;
      show();
      fields.querySelector('[data-field="statement"]').focus({ preventScroll: true });
    },
  };
}
