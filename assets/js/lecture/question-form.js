// A question as the fields of a form, and back. No DOM here. The window with the fields is experiments/lecture-l2/question-dialog.js.
//
// The texts are written as in a text box (text-box.js). Besides, a line with ![description](imagem-1) is a block that the form keeps as it is, as an
// image, a code goes between two lines with ```, and in a question with blanks [[name]] is one of them.
import { lectureAnswers } from './question-answers.js';
import { readLectureUnits } from './question.js';
import { LECTURE_FONT_ATTRIBUTES } from './font.js';
import { boxToMarkdown, setBoxMarkdown } from './text-box.js';
import { LECTURE_TEXT_BLOCKS, lectureTextBox } from './text.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const KEPT = /^!\[([^\]\n]*)\]\(([a-z]+-\d+)\)$/;
const GAP = /(?<!\\)\[\[([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\]\]/g;
// Characters that no text has mark a blank while its line is converted.
const [OPEN, CLOSE, TEXT] = ['\uE000', '\uE001', '\uE002'];
const MARKED = new RegExp(`${OPEN}([^${CLOSE}]*)${CLOSE}`, 'g');

const mapStrings = (list, change, inCode = false) => list.flatMap(child => typeof child === 'string' ? change(child, inCode)
  : [{ ...child, children: mapStrings(child.children, change, inCode || child.tag === 'code') }]);
// The same signs in the text of the teacher are written with bars, and are not a blank.
const hideGaps = (list, inCode = false) => list.map(child => typeof child === 'string' ? inCode ? child : child.replace(GAP, `${TEXT}$1${TEXT}`)
  : child.tag === 'span' && Object.hasOwn(child.attrs, 'data-gap') ? `${OPEN}${child.attrs['data-gap']}${CLOSE}` : { ...child, children: hideGaps(child.children, child.tag === 'code') });
const showGaps = list => mapStrings(list, (text, inCode) => inCode ? [text.replace(MARKED, '[[$1]]')]
  : text.split(MARKED).map((part, index) => index % 2 ? node('span', [], { 'data-gap': part }) : part).filter(part => part !== ''));
/** Strings side by side are one. */
const joined = list => list.reduce((result, child) => {
  if (typeof child === 'string' && typeof result.at(-1) === 'string') result.push(result.pop() + child);
  else result.push(typeof child === 'string' ? child : { ...child, children: joined(child.children) });
  return result;
}, []);

/** Keeps a block that has no text of its own in the field, and returns its line. */
export function keepLectureBlock(kept, block) {
  const image = block.tag === 'img' ? block : block.children.find(child => child.tag === 'img');
  const prefix = image ? 'imagem' : 'bloco';
  let number = 1;
  while (Object.hasOwn(kept, `${prefix}-${number}`)) number++;
  kept[`${prefix}-${number}`] = block;
  return `![${(image?.attrs.alt ?? '').replace(/[\][\n]/g, ' ')}](${prefix}-${number})`;
}

function writeText(blocks, kept, gaps = false) {
  const lines = [];
  let texts = [];
  const write = list => boxToMarkdown(lectureTextBox(gaps ? joined(hideGaps(list)) : list))?.replace(MARKED, '[[$1]]').replace(new RegExp(`${TEXT}(.*?)${TEXT}`, 'g'), '\\[\\[$1\\]\\]') ?? null;
  const flush = () => {
    if (!texts.length) return;
    const whole = write(texts);
    // What cannot be written without loss stays as it is.
    lines.push(...(whole === null ? texts.map(block => write([block]) ?? keepLectureBlock(kept, block)) : [whole]));
    texts = [];
  };
  for (const block of blocks) {
    if (LECTURE_TEXT_BLOCKS.includes(block.tag)) { texts.push(block); continue; }
    flush();
    const code = block.tag === 'pre' ? block.children[0].children.join('') : null;
    lines.push(code === null || /^```/m.test(code) ? keepLectureBlock(kept, block) : `\`\`\`${block.attrs['data-language'] ?? ''}\n${code}\n\`\`\``);
  }
  flush();
  return lines.join('\n');
}

function readText(source, kept, gaps = false) {
  const blocks = [];
  let texts = [];
  const flush = () => {
    const text = texts.join('\n').replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '');
    texts = [];
    if (!text.trim()) return;
    const box = lectureTextBox([]);
    setBoxMarkdown(box, gaps ? text.replace(GAP, `${OPEN}$1${CLOSE}`) : text);
    blocks.push(...(gaps ? showGaps(box.children) : box.children));
  };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  for (let at = 0; at < lines.length; at++) {
    const fence = /^```([a-z]*)\s*$/.exec(lines[at]);
    const end = fence ? lines.findIndex((line, index) => index > at && /^```\s*$/.test(line)) : -1;
    if (end > at) {
      flush();
      blocks.push(node('pre', [node('code', [lines.slice(at + 1, end).join('\n')])], fence[1] ? { 'data-language': fence[1] } : {}));
      at = end;
      continue;
    }
    const [, alt, name] = KEPT.exec(lines[at].trim()) ?? [];
    if (name && Object.hasOwn(kept, name)) {
      flush();
      const block = structuredClone(kept[name]);
      const image = block.tag === 'img' ? block : block.children.find(child => child.tag === 'img');
      if (image && image.attrs.alt.replace(/[\][\n]/g, ' ') !== alt) image.attrs.alt = alt;
      blocks.push(block);
    } else texts.push(lines[at]);
  }
  flush();
  return blocks;
}

const gapsIn = nodes => nodes.flatMap(child => typeof child === 'string' ? [] : Object.hasOwn(child.attrs, 'data-gap') ? [child.attrs['data-gap']] : gapsIn(child.children));
/** The names of the blanks of a statement, in order, each one once. In an equation or a code the same signs are only text. */
export const lectureGapNames = source => [...new Set(gapsIn(readText(source, {}, true)))];

const tidy = value => String(Number(Number(value).toPrecision(12)));
/** 1 / value without the noise of the division: 1 / 0.0166666666666667 is 60, and 1 / 3 keeps all of its digits. */
const inverse = value => {
  const exact = 1 / value;
  const short = Number(exact.toPrecision(12));
  return Math.abs(short - exact) <= 1e-14 * exact ? short : Number(exact.toPrecision(15));
};
/** A number of the file as the teacher writes it. */
const shown = (value, comma) => value === undefined ? '' : comma ? String(value).replace('.', ',') : String(value);
/** What the teacher wrote as a number of the file, or null. An empty field is ''. */
function written(text) {
  if (!text.trim()) return '';
  const { value } = lectureAnswers.readNumber(text);
  return value === undefined ? null : String(value);
}

const emptyOption = (right = false) => ({ text: '', right, grade: '', feedback: '' });
const emptyAnswer = () => ({ value: '', tolerance: '', percent: '', grade: '100', feedback: '' });
const emptyPair = () => ({ left: '', right: '' });
const emptyUnits = () => ({ main: '', others: [] });
export const LECTURE_FORM_ROWS = Object.freeze({ options: emptyOption, answers: emptyAnswer, pairs: emptyPair, others: () => ({ name: '', value: '' }), hints: () => '' });
const emptyChoice = () => ({ multiple: false, graded: false, shuffle: true, options: [emptyOption(true), emptyOption(), emptyOption()] });
export const emptyLectureGap = (type = 'short') => ({ type, weight: '1', ...emptyChoice(), matchCase: false, units: emptyUnits(), answers: [emptyAnswer()] });

/** The fields of a new question. `gaps` has no prototype: a blank can be called constructor. */
export const emptyLectureForm = (type = 'choice') => ({
  type, title: '', statement: '', ...emptyChoice(), answer: '', matchCase: false, units: emptyUnits(), answers: [emptyAnswer()],
  pairs: [emptyPair(), emptyPair(), emptyPair()], lines: '5', gaps: Object.create(null), hints: [], feedback: { correct: '', partial: '', incorrect: '' }, solution: '',
  attempts: '', reveal: 'done', kept: {}, attrs: {},
});

const partOf = (owner, name) => owner.children.find(({ attrs }) => attrs['data-part'] === name);

/** The fields of a question that is valid. `comma`: the numbers are shown with a decimal comma. */
export function lectureFormOf(content, { comma = false } = {}) {
  const form = emptyLectureForm(content.attrs['data-question']);
  const { attrs } = content;
  const { kept } = form;
  const text = (blocks, gaps) => writeText(blocks, kept, gaps);
  const split = ({ children }) => {
    const last = children.at(-1);
    return last?.attrs['data-part'] === 'feedback' ? [children.slice(0, -1), text(last.children)] : [children, ''];
  };
  const readChoice = (owner, target) => {
    target.multiple = owner.attrs['data-multiple'] === 'true';
    target.shuffle = owner.attrs['data-shuffle'] === 'true';
    target.options = partOf(owner, 'options').children.map(item => {
      const [blocks, feedback] = split(item);
      const grade = Number(item.attrs['data-grade'] ?? 0);
      return { text: text(blocks), right: target.multiple ? grade > 0 : grade === 100, grade: shown(grade, comma), feedback };
    });
    const grades = partOf(owner, 'options').children.map(item => Number(item.attrs['data-grade'] ?? 0));
    const good = grades.filter(grade => grade > 0);
    target.graded = grades.some(grade => grade < 0) || (target.multiple ? new Set(good).size > 1 : good.length > 1 || good[0] !== 100);
  };
  const readAnswers = (owner, target, numeric) => {
    if (numeric) {
      const [main, ...others] = owner.attrs['data-units'] === undefined ? [] : readLectureUnits(owner.attrs['data-units']);
      // "1 kHz = 1000 Hz" says more than the 0.001 of the file.
      target.units = { main: main?.name ?? '', others: others.map(({ name, factor }) => ({ name, value: shown(inverse(factor), comma) })) };
    } else target.matchCase = owner.attrs['data-case'] === 'true';
    target.answers = partOf(owner, 'answers').children.map(item => {
      const relative = item.attrs['data-relative-tolerance'];
      return { value: numeric ? shown(item.attrs['data-value'], comma) : item.attrs['data-value'], tolerance: shown(item.attrs['data-tolerance'], comma),
        percent: relative === undefined ? '' : shown(tidy(Number(relative) * 100), comma), grade: shown(item.attrs['data-grade'] ?? '100', comma), feedback: split(item)[1] };
    });
  };
  form.title = attrs['data-title'] ?? '';
  form.attempts = attrs['data-attempts'] ?? '';
  form.reveal = attrs['data-reveal'] ?? 'done';
  form.answer = attrs['data-answer'] ?? '';
  form.lines = attrs['data-lines'] ?? '5';
  form.attrs = Object.fromEntries(Object.entries(attrs).filter(([name]) => LECTURE_FONT_ATTRIBUTES.includes(name)));
  for (const part of content.children) {
    const name = part.attrs['data-part'];
    if (name === 'statement') form.statement = text(part.children, form.type === 'cloze');
    else if (name === 'hint') form.hints.push(text(part.children));
    else if (name === 'feedback') form.feedback[part.attrs['data-when']] = text(part.children);
    else if (name === 'solution') form.solution = text(part.children);
    else if (name === 'options') readChoice(content, form);
    else if (name === 'answers') readAnswers(content, form, form.type === 'numeric');
    else if (name === 'pairs') {
      form.shuffle = attrs['data-shuffle'] === 'true';
      form.pairs = Array.from({ length: part.children.length / 2 }, (_, at) => ({ left: text(part.children[at * 2].children), right: text(part.children[at * 2 + 1].children) }));
    } else {
      const type = part.attrs['data-gap-type'];
      const gap = { ...emptyLectureGap(type), weight: part.attrs['data-weight'] ?? '1' };
      if (type === 'choice') readChoice(part, gap);
      else readAnswers(part, gap, type === 'numeric');
      form.gaps[part.attrs['data-name']] = gap;
    }
  }
  return form;
}

const blank = (...texts) => texts.every(text => !text.trim());

/**
 * The question of the fields: { content }, or { field, code, detail? } for the first thing to correct. `field` is a path in the form, as
 * options.0.text, and `code` says what is wrong. Lines that were left empty are not part of the question.
 */
export function lectureQuestionOf(form) {
  let problem = null;
  const wrong = (field, code, detail) => { problem ??= { field, code, ...(detail === undefined ? {} : { detail }) }; };
  const { type, kept } = form;
  const read = (text, gaps) => readText(text, kept, gaps);
  const part = (name, children, attrs = {}, tag = 'div') => node(tag, children, { 'data-part': name, ...attrs });
  const comment = text => (blank(text) ? [] : [part('feedback', read(text))]);
  /** A number of a field, within these limits, or undefined when it is empty. */
  const number = (text, field, code, accepts = () => true) => {
    const value = written(text);
    if (value === '') return undefined;
    if (value === null || !accepts(Number(value))) { wrong(field, code); return undefined; }
    return value;
  };
  const percentage = (text, field, low) => {
    const value = number(text, field, 'grade', amount => amount >= low && amount <= 100);
    return value === undefined ? undefined : Number(Number(value).toFixed(5));
  };

  const optionsOf = (owner, at) => {
    const rows = owner.options.map((option, index) => ({ ...option, field: `${at}options.${index}` })).filter(option => !blank(option.text, option.feedback) || (option.right && !owner.graded));
    if (rows.length < 2) wrong(`${at}options.${Math.min(rows.length, owner.options.length - 1)}.text`, 'options');
    const good = rows.filter(({ right }) => right).length;
    const grades = rows.map(({ text, right, grade, field }) => {
      if (blank(text)) wrong(`${field}.text`, 'option');
      if (owner.graded) return percentage(grade, `${field}.grade`, -100) ?? 0;
      return right ? owner.multiple ? Math.floor(1e7 / good) / 1e5 : 100 : 0;
    });
    const total = grades.reduce((sum, grade) => sum + Math.max(0, grade), 0);
    if (!owner.graded && !good) wrong(`${at}options.0.right`, 'right');
    else if (owner.graded && owner.multiple && Math.abs(total - 100) > .01) wrong(`${at}options.0.grade`, 'sum', tidy(total));
    else if (owner.graded && !owner.multiple && !grades.includes(100)) wrong(`${at}options.0.grade`, 'hundred');
    return part('options', rows.map(({ text, feedback }, index) => node('li', [...read(text), ...comment(feedback)], grades[index] ? { 'data-grade': String(grades[index]) } : {})), {}, 'ol');
  };

  const answersOf = (owner, at, numeric) => {
    const all = owner.answers.map((answer, index) => ({ ...answer, field: `${at}answers.${index}` }));
    const rows = all.filter(({ value, feedback, tolerance, percent }) => !blank(value, feedback, tolerance, percent));
    if (!rows.length) wrong(`${at}answers.0.value`, 'answers');
    const grades = [];
    const items = rows.map(({ value, tolerance, percent, grade, feedback, field }) => {
      const attrs = {};
      if (blank(value)) wrong(`${field}.value`, 'answer');
      attrs['data-value'] = numeric ? number(value, `${field}.value`, 'number') ?? '0' : value.trim();
      if (numeric) {
        const absolute = number(tolerance, `${field}.tolerance`, 'tolerance', amount => amount >= 0);
        const relative = number(percent, `${field}.percent`, 'tolerance', amount => amount >= 0);
        if (absolute !== undefined) attrs['data-tolerance'] = absolute;
        if (relative !== undefined) attrs['data-relative-tolerance'] = tidy(Number(relative) / 100);
      } else if (value.trim().length > 200) wrong(`${field}.value`, 'long');
      const worth = percentage(grade, `${field}.grade`, 0) ?? 100;
      grades.push(worth);
      if (worth !== 100) attrs['data-grade'] = String(worth);
      return node('li', comment(feedback), attrs);
    });
    if (rows.length && !grades.includes(100)) wrong(`${rows[0].field}.grade`, 'hundred');
    return part('answers', items, {}, 'ul');
  };

  const unitsOf = ({ units }, at) => {
    const others = units.others.map((unit, index) => ({ ...unit, field: `${at}units.others.${index}` })).filter(({ name, value }) => !blank(name, value));
    if (blank(units.main)) {
      if (others.length) wrong(`${at}units.main`, 'unit');
      return {};
    }
    const names = [units.main, ...others.map(({ name }) => name)].map(name => name.trim());
    const fields = [`${at}units.main`, ...others.map(({ field }) => `${field}.name`)];
    names.forEach((name, index) => { if (!name || /[\s=]/.test(name) || names.indexOf(name) !== index) wrong(fields[index], name ? 'unit-name' : 'unit'); });
    const factors = others.map(({ value, field }) => {
      if (blank(value)) wrong(`${field}.value`, 'unit-value');
      return inverse(Number(number(value, `${field}.value`, 'unit-value', amount => amount > 0) ?? 1));
    });
    return { 'data-units': [names[0], ...factors.map((factor, index) => `${names[index + 1]}=${factor}`)].join(' ') };
  };

  const settingsOf = (owner, kind, at) => ({
    ...(kind === 'choice' && owner.shuffle ? { 'data-shuffle': 'true' } : {}),
    ...(kind === 'short' && owner.matchCase ? { 'data-case': 'true' } : {}),
    ...(kind === 'numeric' ? unitsOf(owner, at) : {}),
  });

  const statement = read(form.statement, type === 'cloze');
  if (!statement.length) wrong('statement', 'statement');
  const parts = [part('statement', statement)];
  const attrs = { 'data-role': 'question', 'data-question': type, ...form.attrs };
  if (!blank(form.title)) attrs['data-title'] = form.title.trim().slice(0, 200);

  if (type === 'choice') {
    parts.push(optionsOf(form, ''));
    if (form.multiple) attrs['data-multiple'] = 'true';
  } else if (type === 'numeric' || type === 'short') parts.push(answersOf(form, '', type === 'numeric'));
  else if (type === 'truefalse') {
    if (form.answer) attrs['data-answer'] = form.answer;
    else wrong('answer', 'truth');
  } else if (type === 'matching') {
    const rows = form.pairs.map((pair, index) => ({ ...pair, field: `pairs.${index}` })).filter(({ left, right }) => !blank(left, right));
    for (const { right, field } of rows) if (blank(right)) wrong(`${field}.right`, 'pair');
    if (rows.filter(({ left }) => !blank(left)).length < 2) wrong(`pairs.${Math.min(rows.length, form.pairs.length - 1)}.left`, 'pairs');
    if (rows.length && new Set(rows.map(({ right }) => right.trim())).size < 2) wrong('pairs.1.right', 'same');
    parts.push(part('pairs', rows.flatMap(({ left, right }) => [node('dt', read(left)), node('dd', read(right))]), {}, 'dl'));
    if (form.shuffle) attrs['data-shuffle'] = 'true';
  } else if (type === 'cloze') {
    const used = gapsIn(statement);
    const names = [...new Set(used)];
    if (!names.length) wrong('statement', 'gaps');
    const twice = used.find((name, index) => used.indexOf(name) !== index);
    if (twice) wrong('statement', 'gap-twice', twice);
    for (const name of names) {
      const gap = Object.hasOwn(form.gaps, name) ? form.gaps[name] : emptyLectureGap();
      const at = `gaps.${name}.`;
      const weight = number(gap.weight, `${at}weight`, 'weight', amount => Number.isInteger(amount) && amount >= 1 && amount <= 100) ?? '1';
      parts.push(part('gap', [gap.type === 'choice' ? optionsOf({ ...gap, multiple: false }, at) : answersOf(gap, at, gap.type === 'numeric')],
        { 'data-name': name, 'data-gap-type': gap.type, ...(weight === '1' ? {} : { 'data-weight': weight }), ...settingsOf(gap, gap.type, at) }));
    }
  } else {
    const lines = number(form.lines, 'lines', 'lines', amount => Number.isInteger(amount) && amount >= 2 && amount <= 40) ?? '5';
    if (lines !== '5') attrs['data-lines'] = lines;
    if (blank(form.solution)) wrong('solution', 'solution');
  }
  Object.assign(attrs, settingsOf(form, type, ''));
  if (type !== 'essay') {
    const attempts = number(form.attempts, 'attempts', 'attempts', amount => Number.isInteger(amount) && amount >= 1 && amount <= 20);
    if (attempts !== undefined) attrs['data-attempts'] = attempts;
    if (form.reveal !== 'done') attrs['data-reveal'] = form.reveal;
    for (const [when, text] of Object.entries(form.feedback)) if (!blank(text) && !(type === 'truefalse' && when === 'partial')) parts.push(part('feedback', read(text), { 'data-when': when }));
    for (const hint of form.hints) if (!blank(hint)) parts.push(part('hint', read(hint)));
  }
  if (!blank(form.solution)) parts.push(part('solution', read(form.solution)));
  return problem ?? { content: node('div', parts, attrs) };
}

/**
 * What asks for a look in a valid question: { code, detail }. 'exact': a number that has to be exact; 'unreached': an answer that another
 * one, before it, already takes; 'bare': nothing explains a mistake.
 */
export function lectureQuestionNotices(content) {
  const data = lectureAnswers.read(content);
  const found = [];
  const add = (code, detail = '') => { if (!found.some(item => item.code === code && item.detail === detail)) found.push({ code, detail }); };
  if (data.type === 'calculated') for (const { name, absolute, relative } of data.gaps) if (!absolute && !relative) add('exact', name);
  for (const owner of data.type === 'cloze' ? data.gaps : [data]) {
    const { type, answers } = owner;
    if (type !== 'numeric' && type !== 'short') continue;
    const width = ({ value, absolute, relative }) => Math.max(absolute, relative * Math.abs(value));
    answers.forEach((answer, index) => {
      if (type === 'numeric' && answer.grade > 0 && !width(answer)) add('exact', String(answer.value));
      const covered = answers.slice(0, index).some(other => type === 'numeric'
        ? [-1, 1].every(side => lectureAnswers.acceptsNumber(answer.value + side * width(answer), other))
        // A pattern can have more answers than the ones of the other: only the same one is sure.
        : other.value === answer.value || (!/(?<!\\)\*/.test(answer.value) && lectureAnswers.acceptsText(answer.value.replaceAll('\\*', '*'), other.value, owner.matchCase)));
      if (covered) add('unreached', String(answer.value));
    });
  }
  const comments = [...Object.values(data.feedback), ...[data, ...(data.gaps ?? [])].flatMap(({ options = [], answers = [] }) => [...options, ...answers].map(({ feedback }) => feedback))];
  if (!data.solution && !comments.some(Boolean)) add('bare');
  return found;
}
