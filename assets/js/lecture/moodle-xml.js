// The questions of a lesson as Moodle XML, for the question bank. No DOM here. See docs/EEVL-LECTURE-MOODLE-XML.md.
// Each rule below comes from the code of Moodle 4.5: question/format/xml, and question.php of each type. What is graded in another way there is said.
import { LECTURE_HIGHLIGHTS, LECTURE_TEXT_COLORS } from './font.js';
import { lectureNumbers, resolveLectureObject } from './numbering.js';
import { isLectureQuestion } from './question.js';
import { lectureAnswers } from './question-answers.js';

/** The grades that Moodle takes in a question of its own (question_bank::fraction_options_full), positive. */
const FRACTIONS = [0, 1, .9, .8333333, .8, .75, .7, .6666667, .6, .5, .4, .3333333, .3, .25, .2, .1666667, .1428571, .125, .1111111, .1, .05];
const BLOCKS = ['p', 'li', 'h3', 'h4', 'h5', 'pre'];
const ESSAY_LINES = [2, 3, 5, 10, 15, 20, 25, 30, 35, 40];
const ANSWER_IN = { pt: 'Responda em', en: 'Answer in', es: 'Responda en' };

// A character that XML 1.0 refuses would make the whole file unreadable.
// eslint-disable-next-line no-control-regex
const escaped = text => String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** The text only. The blocks stay apart, and tidy() takes out the space that is too much. */
const plain = nodes => nodes.map(node => (typeof node === 'string' ? node : node.tag === 'br' ? ' ' : node.attrs['data-gap'] || node.attrs['data-parameter'] ? '[…]' : `${plain(node.children)}${BLOCKS.includes(node.tag) ? ' ' : ''}`)).join('');
const every = nodes => nodes.flatMap(node => (typeof node === 'string' ? [] : [node, ...every(node.children)]));
const tidy = text => text.replace(/\s+/g, ' ').trim();

/**
 * The texts of one question. `note(code, values)` says what does not go as it is. Each `field` has its own files, as in Moodle.
 */
function writer(note) {
  /** The colors of the theme are of the lesson, and white would not be seen on the page of Moodle. */
  const colorOf = name => (name !== 'white' && LECTURE_TEXT_COLORS[name].startsWith('#') ? LECTURE_TEXT_COLORS[name] : null);

  function html(nodes, files) {
    return nodes.map(node => {
      // MathJax of Moodle would take these as the start of an equation.
      if (typeof node === 'string') return escaped(node).replace(/\\(?=[([])/g, '\\<span></span>').replace(/\$(?=\$)/g, '$<span></span>');
      const { tag, attrs, children } = node;
      if (attrs['data-math']) {
        const display = attrs['data-math'] === 'display', number = attrs['data-number'];
        return `${display ? '\\[' : '\\('}${escaped(plain(children))}${display && number ? `\\tag{${escaped(number.replace(/^\((.*)\)$/, '$1'))}}` : ''}${display ? '\\]' : '\\)'}`;
      }
      if (tag === 'br') return '<br>';
      if (tag === 'img') return image(attrs, files);
      // A place inside the lesson does not exist there.
      if (tag === 'a' && !/^https?:/i.test(attrs.href ?? '')) { if (attrs['data-ref'] === undefined) note('links'); return html(children, files); }
      const style = [];
      if (attrs['data-color']) { const color = colorOf(attrs['data-color']); if (color) style.push(`color: ${color}`); else note('style'); }
      if (attrs['data-highlight']) style.push(`background-color: ${LECTURE_HIGHLIGHTS[attrs['data-highlight']]}`);
      if (attrs['data-align']) style.push(`text-align: ${attrs['data-align']}`);
      if (attrs['data-font'] || attrs['data-size']) note('style');
      if (tag === 'span' && !style.length) return html(children, files);
      const own = `${tag === 'a' ? ` href="${escaped(attrs.href)}"` : ''}${style.length ? ` style="${style.join('; ')}"` : ''}`;
      return `<${tag}${own}>${html(children, files)}</${tag}>`;
    }).join('');
  }

  function image(attrs, files) {
    const [, type, data] = /^data:image\/([a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(attrs.src ?? '') ?? [];
    if (attrs['data-crop']) note('crop');
    // The bytes of any other are not in the lesson.
    if (!data || !files) { note(files ? 'image-path' : 'gap-image'); return ''; }
    const name = `imagem-${files.length + 1}.${{ jpeg: 'jpg', 'svg+xml': 'svg' }[type.toLowerCase()] ?? type.toLowerCase()}`;
    files.push({ name, data: data.replace(/\s/g, '') });
    return `<img src="@@PLUGINFILE@@/${name}" alt="${escaped(attrs.alt ?? '')}" style="max-width: 100%">`;
  }

  /** The inside of an element with a text in HTML. `after` is HTML that comes at the end. */
  const body = (nodes, after = '') => {
    const files = [], text = html(nodes ?? [], files) + after;
    return `<text>${escaped(text)}</text>${files.map(({ name, data }) => `<file name="${name}" path="/" encoding="base64">${data}</file>`).join('')}`;
  };
  const field = (tag, nodes, after, attrs = '') => `<${tag}${attrs} format="html">${body(nodes, after)}</${tag}>`;
  return { html, body, field };
}

/** A curved apostrophe is the same as a straight one here, and not in Moodle: both are written. */
function spellings(value) {
  const straight = tidy(value).replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  if (!/['"]/.test(straight)) return [straight];
  let open = false;
  return [straight, straight.replace(/'/g, '’').replace(/"/g, () => ((open = !open) ? '“' : '”'))];
}

const toleranceOf = ({ value, absolute, relative }) => Math.max(absolute, relative * Math.abs(value));
/**
 * Moodle also compares the number without the conversion of its unit, and stops at the first answer that takes any of the two: with the wrong unit it is
 * then worth zero. It only matters when a later answer would take the converted one.
 */
function unitsMix({ answers, units }) {
  const around = answer => [answer.value - toleranceOf(answer), answer.value + toleranceOf(answer)];
  return units.some(({ factor }) => factor !== 1 && answers.some((first, index) => answers.slice(index + 1).some(later => {
    const [low, high] = around(first), [from, to] = around(later).map(limit => limit * factor);
    return later.grade > 0 && from <= high && to >= low;
  })));
}

/** What goes inside {1:TYPE:…}: the signs of Cloze become entities, that Moodle undoes once. It then takes the bar out of `\}` and `\#`. */
const inCloze = html => html.replace(/\\(?=[}#])/g, '\\\\').replace(/[&{}~#=%\\"'<>]/g, sign => `&#${sign.charCodeAt(0)};`);

/** One question: { type, title, level, notes, mark, xml }. `mark`: the highest grade that it has in Moodle. `level`: 'same' for the same grade and the same weight, 'near' for one that Moodle grades or weighs in another way, or 'none'. */
function convert(object, lang) {
  const { content } = object, question = lectureAnswers.read(content), { type } = question;
  const notes = [];
  let mark = null;
  const LEVELS = { algorithm: 'none', calculated: 'none', grades: 'none', 'image-path': 'none', 'gap-image': 'none', 'gap-units': 'none', 'units-scale': 'none', 'pairs-rich': 'none', 'pairs-long': 'none', 'pairs-same': 'none',
    all: 'near', negative: 'near', units: 'near', crop: 'near', spaces: 'near', 'gap-number': 'near', essay: 'near',
    // The same grade, of another total.
    practice: 'near', 'cloze-weight': 'near' };
  const note = (code, values = {}) => { if (!notes.some(item => item.code === code)) notes.push({ code, level: LEVELS[code] ?? 'info', values }); };
  const title = tidy(content.attrs['data-title'] ?? '') || tidy(plain(question.statement)).slice(0, 80) || object.id;
  const done = xml => {
    const level = ['none', 'near'].find(name => notes.some(item => item.level === name)) ?? 'same';
    return { id: object.id, type, title, level, notes, mark, xml: level === 'none' ? null : xml };
  };
  if (type === 'algorithm') { note('algorithm'); return done(); }
  if (type === 'calculated' || type === 'calculated-choice') { note('calculated'); return done(); }

  const inside = every(content.children);
  if (['data-font', 'data-size', 'data-color'].some(name => content.attrs[name])) note('style');
  if (inside.some(({ attrs }) => attrs['data-ref'] !== undefined && !inside.some(node => node.attrs.id === attrs['data-ref']))) note('refs');
  const { html, field } = writer(note);
  const inUnit = unit => (unit ? `<p>${ANSWER_IN[lang.split('-')[0]] ?? ANSWER_IN.en} ${escaped(unit)}.</p>` : '');
  const grades = list => {
    const strange = list.filter(({ grade }) => !FRACTIONS.some(value => Math.abs(value - Math.abs(grade) / 100) < .00001));
    if (strange.length) note('grades', { grades: strange.map(({ grade }) => `${grade}%`).join(', ') });
  };
  const answer = (grade, inner) => `<answer fraction="${grade}" format="html">${inner}</answer>`;
  /** As the text of an answer that is not HTML. */
  const raw = text => `<text>${escaped(text)}</text>`;
  const comment = nodes => (nodes ? field('feedback', nodes) : '');

  const shown = question.solution && question.reveal !== 'never' ? question.solution : null;
  if (question.solution && !shown) note('never');
  // What the question is worth there. With gaps, it is the sum of their weights, that are whole numbers, whatever the question says: the weight of the question
  // goes in them when it can be divided in that way.
  const total = type === 'cloze' ? question.gaps.reduce((sum, { weight }) => sum + weight, 0) : 1;
  const split = type === 'cloze' ? question.gaps.map(({ weight }) => question.weight * weight / total) : [], fits = split.every(weight => weight > 0 && Number.isInteger(weight));
  mark = question.weight && fits ? question.weight : total;
  if (question.weight === 0) note('practice', { there: mark });
  else if (type !== 'essay' && mark !== question.weight) note('cloze-weight', { here: question.weight, there: mark });
  if (question.hints.length) note('hints');
  const hints = question.hints.map(nodes => field('hint', nodes)).join('');
  const combined = [['correct', 'correctfeedback'], ['partial', 'partiallycorrectfeedback'], ['incorrect', 'incorrectfeedback']].map(([when, tag]) => field(tag, question.feedback[when])).join('');
  // In a name, Moodle takes out what looks like an element.
  const wrap = (kind, statement, inner) => `<question type="${kind}"><name><text>${escaped(title.replace(/<(?=\S)/g, '< '))}</text></name><questiontext format="html">${statement}</questiontext>${field('generalfeedback', shown)}`
    + `<defaultgrade>${mark}</defaultgrade><penalty>${question.penalty / 100}</penalty><hidden>0</hidden>${object.id.length <= 100 ? `<idnumber>${escaped(object.id)}</idnumber>` : ''}${inner}${hints}</question>`;
  const statement = after => writer(note).body(question.statement, after);

  if (type === 'choice') {
    const { options, multiple, shuffle } = question;
    grades(options);
    if (multiple && options.some(({ grade }) => grade === 0)) note('all');
    if (!multiple && options.some(({ grade }) => grade < 0)) note('negative');
    return done(wrap('multichoice', statement(), `<single>${!multiple}</single><shuffleanswers>${shuffle}</shuffleanswers><answernumbering>none</answernumbering><showstandardinstruction>${multiple ? 1 : 0}</showstandardinstruction>${combined}`
      + options.map(item => answer(item.grade, writer(note).body(item.content) + comment(item.feedback))).join('')));
  }
  if (type === 'truefalse') {
    return done(wrap('truefalse', statement(), [true, false].map(value => answer(value === question.answer ? 100 : 0, raw(value) + comment(question.feedback[value === question.answer ? 'correct' : 'incorrect']))).join('')));
  }
  // These have no comment of the whole there.
  const alone = () => { if (Object.keys(question.feedback).length) note('comments'); };
  if (type === 'numeric') {
    const { answers, units } = question, several = units.length > 1;
    grades(answers);
    alone();
    if (units.length === 1) note('unit', { unit: units[0].name });
    // The table of Moodle keeps 19 decimal places.
    if (units.some(({ factor }) => Math.abs(Number(factor.toFixed(19)) - factor) > factor * 1e-9 || factor >= 1e19)) note('units-scale');
    else if (unitsMix(question)) note('units');
    return done(wrap('numerical', statement(several ? '' : inUnit(units[0]?.name)), answers.map(item => answer(item.grade, `${raw(item.value)}<tolerance>${toleranceOf(item)}</tolerance>${comment(item.feedback)}`)).join('')
      // Several: a list to choose from, and a wrong one takes the whole grade.
      + (several ? `<units>${units.map(({ name, factor }) => `<unit><multiplier>${factor}</multiplier><unit_name>${escaped(name)}</unit_name></unit>`).join('')}</units><unitgradingtype>1</unitgradingtype><unitpenalty>1</unitpenalty><showunits>2</showunits><unitsleft>0</unitsleft>`
        : '<unitgradingtype>0</unitgradingtype><unitpenalty>0</unitpenalty><showunits>3</showunits><unitsleft>0</unitsleft>')));
  }
  const spaced = answers => { if (answers.some(({ value }) => /\S\s+\S/.test(value))) note('spaces'); };
  if (type === 'short') {
    grades(question.answers);
    alone();
    spaced(question.answers);
    return done(wrap('shortanswer', statement(), `<usecase>${question.matchCase ? 1 : 0}</usecase>${question.answers.flatMap(item => spellings(item.value).map(value => answer(item.grade, raw(value) + comment(item.feedback)))).join('')}`));
  }
  if (type === 'matching') {
    // The second column is a list of the browser, that only shows text.
    const second = question.items.flatMap(every);
    if (second.some(({ tag, attrs }) => ['img', 'figure', 'sub', 'sup', 'pre'].includes(tag) || attrs['data-math'])) note('pairs-rich');
    else if (second.some(({ tag }) => !['p', 'br'].includes(tag))) note('pairs-plain');
    const texts = question.items.map(nodes => tidy(plain(nodes)));
    if (texts.some(text => text.length > 255)) note('pairs-long');
    const different = new Set(question.items.map(nodes => JSON.stringify(nodes))).size;
    if (new Set(texts).size !== different) note('pairs-same');
    if (different < 3) note('pairs-few');
    const pairs = question.pairs.map(({ content: nodes, item }) => [nodes, texts[item]]), used = new Set(question.pairs.map(({ item }) => item));
    return done(wrap('matching', statement(), `<shuffleanswers>${question.shuffle}</shuffleanswers>${combined}${[...pairs, ...texts.filter((_, index) => !used.has(index)).map(text => [[], text])]
      .map(([nodes, text]) => `<subquestion format="html">${writer(note).body(nodes)}<answer>${raw(text)}</answer></subquestion>`).join('')}`));
  }
  if (type === 'essay') {
    note('essay');
    const lines = ESSAY_LINES.find(count => count >= question.lines);
    return done(wrap('essay', statement(), `<responseformat>editor</responseformat><responserequired>1</responserequired><responsefieldlines>${lines}</responsefieldlines><attachments>0</attachments><attachmentsrequired>0</attachmentsrequired>${field('graderinfo', question.solution)}<responsetemplate format="html"><text></text></responsetemplate>`));
  }

  // Cloze: each gap is written in the statement.
  alone();
  // Here nothing is graded until the number can be read. There, that gap is worth nothing and the others count.
  if (question.gaps.length > 1 && question.gaps.some(gap => gap.type === 'numeric')) note('gap-number');
  const gaps = Object.fromEntries(question.gaps.map((gap, index) => {
    const part = nodes => inCloze(html(nodes, null)), item = (grade, text, feedback) => `%${grade}%${text}${feedback ? `#${part(feedback)}` : ''}`;
    let kind, list, after = '';
    if (gap.type === 'choice') {
      const simple = gap.options.every(({ content: nodes }) => every(nodes).every(({ tag }) => tag === 'p') && nodes.length === 1);
      if (gap.options.some(({ grade }) => grade < 0)) note('negative');
      kind = `MULTICHOICE${simple ? gap.shuffle ? '_S' : '' : gap.shuffle ? '_VS' : '_V'}`;
      // A list of the browser shows the text of a paragraph, and not the paragraph.
      list = gap.options.map(({ content: nodes, grade, feedback }) => item(grade, part(simple ? nodes[0].children : nodes), feedback));
    } else if (gap.type === 'numeric') {
      if (gap.units.length > 1) note('gap-units');
      after = gap.units.length === 1 ? ` ${escaped(gap.units[0].name)}` : '';
      kind = 'NUMERICAL';
      list = gap.answers.map(({ grade, feedback, ...rest }) => item(grade, `${rest.value}:${toleranceOf(rest)}`, feedback));
    } else {
      spaced(gap.answers);
      kind = gap.matchCase ? 'SHORTANSWER_C' : 'SHORTANSWER';
      list = gap.answers.flatMap(({ value, grade, feedback }) => spellings(value).map(text => item(grade, inCloze(text), feedback)));
    }
    return [gap.name, `{${fits ? split[index] : gap.weight}:${kind}:${list.join('~')}}${after}`];
  }));
  // The places are found after the text is ready: a text of the teacher that looks like a gap is not one.
  const marks = [];
  const place = nodes => nodes.map(node => {
    if (typeof node === 'string') return node;
    const name = node.attrs['data-gap'];
    if (name === undefined) return { ...node, children: place(node.children) };
    marks.push(gaps[name]);
    return `\ue000${marks.length - 1}\ue001`;
  });
  const files = [];
  const text = html(place(question.statement), files).replace(/\{(?=\d*:|#)/g, '&#123;').replace(/\ue000(\d+)\ue001/g, (_all, index) => marks[index]);
  return done(wrap('cloze', `<text>${escaped(text)}</text>${files.map(({ name, data }) => `<file name="${name}" path="/" encoding="base64">${data}</file>`).join('')}`, ''));
}

/** All the questions of a lesson, in its order: each one as convert() gives it, with `slide`, the place of its slide. */
export function lectureMoodleQuestions(lesson) {
  const numbers = lectureNumbers(lesson);
  return lesson.slides.flatMap(({ objects }, slide) => objects.filter(({ content }) => isLectureQuestion(content)).map(object => ({ slide, ...convert({ id: object.id, content: resolveLectureObject(object, numbers) }, lesson.lang) })));
}

/** The file, with the questions given, in a category with the name of the lesson. */
export function lectureMoodleXml({ title }, questions) {
  const ready = questions.filter(({ xml }) => xml);
  if (!ready.length) throw new Error('Nenhuma questão para exportar.');
  // Two bars are one in the name of a category.
  const category = `$course$/top/${tidy(title).replaceAll('/', '//').slice(0, 200)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<quiz>\n<question type="category"><category><text>${escaped(category)}</text></category></question>\n${ready.map(({ xml }) => xml).join('\n')}\n</quiz>\n`;
}
