import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LECTURE_CODE_LANGUAGES, paintLectureCode } from '../assets/js/lecture/code.js';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

/** Just enough of a <pre> for the painter. */
function paint(language, source) {
  let parts = [source];
  const code = { get textContent() { return parts.map(part => part.textContent ?? part).join(''); }, set textContent(value) { parts = [value]; }, replaceChildren: (...next) => { parts = next; } };
  const element = { querySelector: () => code, getAttribute: () => language, ownerDocument: { createElement: () => ({}) } };
  paintLectureCode(element);
  assert.equal(code.textContent, source, 'O texto do código não muda');
  return parts.filter(part => part.className).map(part => `${part.className.slice(4)}:${part.textContent}`);
}

test('Lecture: cores do código por linguagem, sem mudar o texto', () => {
  assert.deepEqual(paint('python', 'def f(x):  # soma\n    return "a#b" + 2.5'), ['keyword:def', 'comment:# soma', 'keyword:return', 'string:"a#b"', 'number:2.5']);
  assert.deepEqual(paint('python', 'import os'), ['keyword:import']);
  assert.deepEqual(paint('javascript', 'import x from "y"'), ['keyword:import', 'keyword:from', 'string:"y"']);
  assert.deepEqual(paint('matlab', "y = x'; z = 'a%b' % fim"), ["string:'a%b'", 'comment:% fim']);
  assert.deepEqual(paint('c', "char c = 'a'; /* int */ // x"), ['keyword:char', "string:'a'", 'comment:/* int */', 'comment:// x']);
  assert.deepEqual(paint('javascript', 'const s = `a // b`;'), ['keyword:const', 'string:`a // b`']);
  assert.deepEqual(paint('shell', 'echo $# # fim'), ['keyword:echo', 'comment:# fim']);
  assert.deepEqual(paint('vhdl', "SIGNAL a : bit := '1'; -- x"), ['keyword:SIGNAL', "string:'1'", 'comment:-- x']);
  assert.deepEqual(paint('spice', '* RC\nR1 a 0 10k\n.TRAN 1u 5m ; fim'), ['comment:* RC', 'number:0', 'number:10k', 'keyword:.TRAN', 'number:1u', 'number:5m', 'comment:; fim']);
  assert.deepEqual(paint('cobol', 'MOVE 1'), []);
  // Comments and strings of several lines are one piece.
  assert.deepEqual(paint('python', 'x = """a # b\nif c"""\ny = \'\'\'d\ne\'\'\''), ['string:"""a # b\nif c"""', "string:'''d\ne'''"]);
  assert.deepEqual(paint('matlab', 'a = 1\r\n  %{\r\n  if x\r\n  %}\r\nend'), ['number:1', 'comment:  %{\r\n  if x\r\n  %}', 'keyword:end']);
  assert.deepEqual(paint('matlab', 'x %{ not a block\nend'), ['comment:%{ not a block', 'keyword:end']);
  assert.deepEqual(paint('c', '/* a\n"b" */ int'), ['comment:/* a\n"b" */', 'keyword:int']);
});

test('Lecture: a linguagem do código é gravada, conferida e levada à apresentação', () => {
  const lesson = language => {
    const data = blankLecture('pt-BR', 'Aula', 'Início');
    data.slides[0].objects.push({ id: 'codigo', content: { tag: 'pre', attrs: language ? { 'data-language': language } : {}, children: [{ tag: 'code', attrs: {}, children: ['x = 1'] }] } });
    return data;
  };
  for (const language of Object.keys(LECTURE_CODE_LANGUAGES)) validateLecture(lesson(language));
  assert.throws(() => validateLecture(lesson('toString')), { code: 'invalid-code' });
  assert.match(serializeLecture(lesson('python')), /<pre [^>]*data-language="python"[^>]*><code>x = 1<\/code><\/pre>/);
  assert.match(buildLecturePage(lesson('python')), /paintLectureCode/);
});
