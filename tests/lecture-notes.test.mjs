import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture, createLectureEditor } from '../assets/js/lecture/editor-state.js';
import { isEmptyLectureNote, lectureNote, readLectureNote, readLectureNoteLines, writeLectureNote, writeLectureNoteLines } from '../assets/js/lecture/notes.js';
import { lectureNumbers, resolveLectureNode } from '../assets/js/lecture/numbering.js';
import { plainHtml } from '../assets/js/lecture/paste-html.js';
import { inlineOfUnits, lectureUnits, richLinkAt, setRichLink, setRichLines, setRichType, unitsOfInline } from '../assets/js/lecture/rich-text.js';
import { boxToMarkdown, markdownToLines, setBoxMarkdown } from '../assets/js/lecture/text-box.js';
import { lectureHref, lectureTextBox } from '../assets/js/lecture/text.js';
import { lectureNoteParts, validLectureNotes } from '../experiments/lecture-l2/presenter-notes.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const lessonOf = objects => {
  const lesson = blankLecture('pt-BR', 'Aula', 'Slide');
  lesson.slides[0].objects = objects;
  return lesson;
};
const TEXT = '### Um\nCom **negrito**, *itálico*, ++sublinhado++ e [link](https://exemplo.org/).\n#### Dois\n- a\n  1. b\n- c\n##### Três\nEm $x^2$ e [@eq-1]:\n$$y = 1$$ {#eq-1}';

test('Lecture: três níveis de título, em HTML e em marcações', () => {
  const box = lectureTextBox([]);
  setBoxMarkdown(box, '# a\n## b\n### c\n#### d\n##### e\n###### f');
  assert.deepEqual(box.children.map(({ tag }) => tag), ['h3', 'h3', 'h3', 'h4', 'h5', 'h5'], 'Um ou dois sinais continuam o primeiro título');
  assert.equal(boxToMarkdown(box), '### a\n### b\n### c\n#### d\n##### e\n##### f');
  validateLecture(lessonOf([{ id: 't', content: box }]));
  for (const tag of ['h1', 'h2', 'h6']) assert.throws(() => validateLecture(lessonOf([{ id: 't', content: lectureTextBox([node(tag, ['x'])]) }])), { code: 'unsupported-element' });
  const [line] = markdownToLines('x');
  assert.equal(setRichType({ lines: [line], start: { line: 0, offset: 0 }, end: { line: 0, offset: 0 } }, 'h4').lines[0].type, 'h4');
});

test('Lecture: o texto de leitura e as notas vão às linhas do editor e voltam iguais', () => {
  for (const kind of ['notes', 'reading']) {
    const lesson = lessonOf([]);
    const { id } = lesson.slides[0];
    writeLectureNote(lesson, id, TEXT, kind);
    const written = structuredClone(lectureNote(lesson.slides[0], kind));
    writeLectureNoteLines(lesson, id, readLectureNoteLines(lesson.slides[0], kind), kind);
    assert.deepEqual(lectureNote(lesson.slides[0], kind), written);
    assert.deepEqual(readLectureNote(lesson.slides[0], kind), { text: TEXT, faithful: true });
    validateLecture(lesson);
    // Without letters the object goes away, and comes back with them.
    const blank = [{ depth: 0, type: 'p', units: lectureUnits('  ') }];
    assert.equal(isEmptyLectureNote(blank), true);
    writeLectureNoteLines(lesson, id, blank, kind);
    assert.equal(lectureNote(lesson.slides[0], kind), undefined);
    assert.deepEqual(readLectureNoteLines(lesson.slides[0], kind), [{ depth: 0, type: 'p', units: [] }]);
  }
});

test('Lecture: uma nota com estrutura que as linhas não têm não é convertida sozinha', () => {
  for (const children of [[node('ul', [node('li', [node('p', ['C']), node('p', ['D'])])])], [node('ol', [node('li', ['a'])]), node('ol', [node('li', ['b'])])]]) {
    const lesson = lessonOf([{ id: 'nota-1', content: node('aside', children, { 'data-role': 'speaker-note' }) }]);
    validateLecture(lesson);
    assert.equal(readLectureNoteLines(lesson.slides[0]), null);
    assert.equal(readLectureNote(lesson.slides[0]).faithful, false);
  }
});

test('Lecture: as notas não mudam a numeração pública, e o texto de leitura entra nela', () => {
  const lesson = lessonOf([{ id: 't', content: lectureTextBox([node('p', [node('code', ['a'], { 'data-math': 'display', id: 'eq-a', 'data-number': '' })])]) }]);
  const { id } = lesson.slides[0];
  const before = [...lectureNumbers(lesson).targets];
  writeLectureNoteLines(lesson, id, markdownToLines('### Roteiro\nCitar [@eq-a]\n$$z$$ {#eq-n}'), 'notes');
  const numbers = lectureNumbers(lesson);
  assert.deepEqual([...numbers.targets], before);
  assert.equal(numbers.targets.get('eq-a').text, '(1)');
  assert.deepEqual(numbers.broken, []);
  writeLectureNoteLines(lesson, id, markdownToLines('$$w$$ {#eq-w}'), 'reading');
  assert.equal(lectureNumbers(lesson).targets.get('eq-w').text, '(2)');
});

test('Lecture: link posto, lido e tirado de um texto', () => {
  const state = (start, end = start) => ({ lines: [{ depth: 0, type: 'p', units: unitsOfInline(['um ', node('a', ['dois'], { href: 'https://a.org/' }), ' três ', node('a', [], { 'data-ref': 'eq-1' })]) }], start: { line: 0, offset: start }, end: { line: 0, offset: end } });
  assert.deepEqual(richLinkAt(state(5)), { href: 'https://a.org/', start: { line: 0, offset: 3 }, end: { line: 0, offset: 7 } });
  assert.equal(richLinkAt(state(1)), null);
  assert.equal(richLinkAt(state(1, 5)), null, 'Só uma parte tem o link');
  const written = state => { const box = lectureTextBox([]); setRichLines(box, state.lines); return box.children[0].children; };
  assert.deepEqual(written(setRichLink(state(3, 7), null)), ['um dois três ', node('a', [], { 'data-ref': 'eq-1' })]);
  // A numbered reference keeps its own link.
  assert.deepEqual(written(setRichLink(state(0, 13), 'https://b.org/')), [node('a', ['um dois três '], { href: 'https://b.org/' }), node('a', [], { 'data-ref': 'eq-1' })]);
  assert.deepEqual(inlineOfUnits(setRichLink(state(0, 2), 'https://b.org/').lines[0].units).slice(0, 2), [node('a', ['um'], { href: 'https://b.org/' }), ' ']);
  for (const [text, href] of [['https://a.org/x?y=1', 'https://a.org/x?y=1'], [' eevl.org/aula ', 'https://eevl.org/aula'], ['www.a.org', 'https://www.a.org'], ['#slide-2', '#slide-2'],
    ['javascript:alert(1)', null], ['data:text/html,x', null], ['algo errado', null], ['texto', null], ['', null], ['#Não', null]]) assert.equal(lectureHref(text), href, text);
});

test('Lecture: o que se escreve no campo é um passo da história da aula', () => {
  const editor = createLectureEditor(lessonOf([]));
  const { id } = editor.model.slides[0];
  const write = text => editor.change(draft => writeLectureNoteLines(draft, id, markdownToLines(text), 'notes'), `notes:${id}`);
  assert.equal(write('  '), false, 'Só espaços não mudam a aula');
  write('a'); write('ab'); write('ab\n- c');
  editor.endGroup();
  write('ab\n- cd');
  editor.undo();
  assert.equal(readLectureNote(editor.model.slides[0]).text, 'ab\n- c');
  editor.undo();
  assert.equal(readLectureNote(editor.model.slides[0]).text, '');
  editor.redo();
  assert.equal(readLectureNote(editor.model.slides[0]).text, 'ab\n- c');
});

test('Lecture: as notas chegam à tela do professor com o formato, e só com elementos conhecidos', () => {
  const lesson = lessonOf([{ id: 't', content: lectureTextBox([node('p', [node('code', ['a'], { 'data-math': 'display', id: 'eq-1', 'data-number': '' })])]) }]);
  writeLectureNoteLines(lesson, lesson.slides[0].id, markdownToLines('### Um\n**b** [l](https://a.org/) [c](#t) [@eq-1] $x$ `y`'), 'notes');
  const { content } = lectureNote(lesson.slides[0]);
  const parts = lectureNoteParts(resolveLectureNode(content, lectureNumbers(lesson)), latex => ({ svg: `<svg data="${latex}"/>` }));
  assert.deepEqual(parts, [{ tag: 'h3', children: ['Um'] }, { tag: 'p', children: [
    { tag: 'strong', children: ['b'] }, ' ', { tag: 'a', href: 'https://a.org/', children: ['l'] }, ' ', { tag: 'span', children: ['c'] }, ' ', { tag: 'span', children: ['(1)'] }, ' ',
    { tag: 'math', latex: 'x', display: false, number: '', svg: '<svg data="x"/>' }, ' ', { tag: 'code', children: ['y'] }] }]);
  assert.equal(validLectureNotes(parts), true);
  assert.equal(validLectureNotes([]), true);
  // What is too long is cut, and a drawing without room is shown as LaTeX.
  const long = lectureNoteParts(node('aside', [node('p', ['x'.repeat(30000)])]), () => null);
  assert.equal(long[0].children[0].length, 20000);
  assert.equal(validLectureNotes(long), true);
  assert.equal(lectureNoteParts(node('aside', [node('p', [node('code', ['x'], { 'data-math': 'inline' })])]), () => ({ svg: `<svg${' '.repeat(1500000)}/>` }))[0].children[0].svg, null);
  assert.deepEqual(lectureNoteParts(node('aside', [node('p', ['  '])]), () => null), []);
  const math = extra => [{ tag: 'math', latex: 'x', display: false, number: '', svg: null, ...extra }];
  for (const wrong of ['x', null, [{ tag: 'script', children: [] }], [{ tag: 'p' }], [{ tag: 'p', children: [], onclick: 'x' }], [{ tag: 'a', href: 'javascript:x', children: [] }], [{ tag: 'p', href: 'https://a.org', children: [] }],
    math({ svg: '<img src=x>' }), math({ display: 'yes' }), ['x'.repeat(20001)], [3]]) assert.equal(validLectureNotes(wrong), false, JSON.stringify(wrong)?.slice(0, 60));
});

test('Lecture: o HTML colado é escrito de novo, sem nada que o navegador execute, carregue ou bloqueie', () => {
  for (const [source, wanted] of [
    ['<p class="x" onclick="bad()" style="color:red">a &lt; b</p>', '<p data-style="color:red">a &lt; b</p>'],
    ['<IMG SRC=x onerror=bad()>a<img x" onerror="bad()">b', 'ab'],
    ['<b/onmouseover=bad()/x>a</b >', '<b>a</b>'],
    ["<p title='>' onclick='<b onclick=bad()>'>a</p>", '<p>a</p>'],
    ['<a href="https://a.org/?x=1&amp;y=2" target=_blank>a</a><a href="javascript:bad()">b</a><a href=" HTTPS://a.org ">c</a>', '<a href="https://a.org/?x=1&amp;y=2">a</a><a>b</a><a href="HTTPS://a.org">c</a>'],
    ['<script>if (a<b) "</p>"</script>a<style>p{}</style><iframe src=x onload=y><p>z</p></iframe>b', 'ab'],
    ['<script>sem fim', ''],
    ['<!-- <img onerror=bad()> -->a<![if !supportLists]>b<![endif]><?xml x?>c</>', 'abc'],
    ['1 < 2 e 3<4 <3 <', '1 &lt; 2 e 3&lt;4 &lt;3 &lt;'],
    ['a<img onerror="bad()', 'a'],
    [`<p style='a:"b"'>x</p>`, '<p data-style="a:&quot;b&quot;">x</p>'],
    ['<o:p>&nbsp;</o:p><x"y onclick=bad()>a', '<o:p>&nbsp;</o:p>a'],
    ['<span class="katex x"><math display=block><annotation encoding="application/x-tex">x&lt;1</annotation></math></span>', '<span class="katex"><math display="block"><annotation encoding="application/x-tex">x&lt;1</annotation></math></span>'],
  ]) assert.equal(plainHtml(source), wanted);
  // A long and broken source takes no time.
  const start = performance.now();
  for (const piece of ['<', '<a "', "<a b='", '<script>', '</', '<!--', '<a =']) plainHtml(piece.repeat(50000));
  assert.ok(performance.now() - start < 4000);
});
