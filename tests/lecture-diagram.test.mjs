import test from 'node:test';
import assert from 'node:assert/strict';
import { drawLectureDiagrams, lectureArrowOf, lectureDiagramLine, splitLectureArrow } from '../assets/js/lecture/diagram.js';
import { serializeLecture } from '../assets/js/lecture/document.js';
import { lectureDrawings } from '../assets/js/lecture/reading.js';
import { lectureLineEnds } from '../assets/js/lecture/shape.js';
import { lectureTextBox } from '../assets/js/lecture/text.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const textOf = content => typeof content === 'string' ? content : content.tag === 'br' ? '\n' : content.children.map(textOf).join('');
const RIGHT = { text: '→', label: '', start: false, end: true };
const DOWN = { text: '↓', label: '', start: false, end: true };
const box = (text, small = null) => ({ children: small ? [text, node('br'), small] : [text], small: !!small, kind: 'box' });
const sequence = (texts, link = RIGHT, axis = 'x') => ({ nodes: texts.map(text => box(text)), links: texts.slice(1).map(() => link && { ...link }), axis });
const paragraph = (id, text) => ({ id, content: lectureTextBox([node('p', [text])]) });

/** A slide where each character is half as wide as the font size and each line has 1.3 of it. */
function ruler({ base = 21, room = 396 } = {}) {
  const measure = async (contents, width) => contents.map(content => {
    const size = Number(content.attrs['data-size'] ?? base);
    const lines = textOf(content).split('\n');
    const words = lines.flatMap(line => line.split(' '));
    const wide = list => Math.max(0, ...list.map(item => item.length)) * size / 2 + 24;
    if (typeof width !== 'number') return { width: wide(width === 'min-content' ? words : lines), height: size * 1.3 * lines.length + 12 };
    const across = Math.max(1, Math.floor((width - 24) / (size / 2)));
    return { width, height: size * 1.3 * lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / across)), 0) + 12 };
  });
  return () => ({ base, spacing: 10, room, measure });
}
function page(objects, diagrams) {
  const lesson = { version: 1, lang: 'pt-BR', title: 'Aula', slides: [{ id: 'slide-1', title: 'Um', objects: objects.map(object => typeof object === 'string'
    ? { id: object, content: lectureTextBox([node('p', lectureDiagramLine(diagrams[object]))]) } : object) }] };
  return { lesson, diagrams: new Map(Object.entries(diagrams)), report: Object.keys(diagrams).map(detail => ({ code: 'diagram-line', slide: 0, detail, count: 1, lost: false })) };
}
const isArrow = ({ content }) => content.attrs['data-shape'] === 'arrow';
const draw = (texts, options, link, axis) => drawLectureDiagrams(page(['d'], { d: sequence(texts, link, axis) }), ruler(options)).then(({ lesson }) => lesson.slides[0].objects);

/** Each arrow goes from the side of a box to the side of the next one, and nothing covers anything. */
function assertJoined(objects) {
  const boxes = objects.filter(object => !isArrow(object));
  const arrows = objects.filter(isArrow);
  for (const { layout } of objects) assert.ok(layout.x >= 0 && layout.x + layout.width <= 874 && layout.y >= 0, JSON.stringify(layout));
  boxes.forEach((a, index) => boxes.slice(index + 1).forEach(({ layout: b }) => assert.ok(
    a.layout.x + a.layout.width <= b.x || b.x + b.width <= a.layout.x || a.layout.y + a.layout.height <= b.y || b.y + b.height <= a.layout.y, 'Caixas sobrepostas')));
  const near = ({ x, y }, { layout }) => Math.hypot(Math.max(layout.x - x, 0, x - layout.x - layout.width), Math.max(layout.y - y, 0, y - layout.y - layout.height));
  arrows.forEach((arrow, index) => {
    const [start, end] = lectureLineEnds(arrow.layout, arrow.content.attrs['data-direction']);
    assert.deepEqual([near(start, boxes[index]), near(end, boxes[index + 1])].map(value => Math.round(value)), [6, 6], `Seta ${index + 1}`);
    assert.ok(Math.hypot(end.x - start.x, end.y - start.y) >= 24);
  });
}

test('arrows are read by their sign, and words with an arrow are not one', () => {
  const read = text => { const found = lectureArrowOf(text); return found && `${found.axis}${found.start ? '<' : ''}${found.end ? '>' : ''}`; };
  for (const [text, wanted] of [['→', 'x>'], [' ➡️ ', 'x>'], ['——→', 'x>'], ['-->', 'x>'], ['=>', 'x>'], ['←', 'x<'], ['<-', 'x<'], ['⇄', 'x<>'], ['<->', 'x<>'], ['↓', 'y>'], ['⬇️', 'y>'], ['↑', 'y<'], ['↕', 'y<>'],
    ['', null], ['-', null], ['—', null], ['A →', null], ['>', null], ['→←', null], ['1/3', null], ['<', null]]) assert.equal(read(text), wanted, text);
  assert.deepEqual(splitLectureArrow('HTTP  → 2'), { signs: '→', label: 'HTTP 2' });
});

test('a diagram as one line keeps every word', () => {
  const diagram = { nodes: [box('Alice', 'texto claro'), { ...box('chave'), kind: 'label' }, box(node('strong', ['AES'])), box('João')],
    links: [null, { ...RIGHT, label: 'usa' }, RIGHT], axis: 'x' };
  assert.deepEqual(lectureDiagramLine(diagram), ['Alice (texto claro) · chave usa → ', node('strong', ['AES']), ' → João']);
});

test('boxes and arrows take the place of the line, and the slide goes on below them', async () => {
  const source = page([paragraph('antes', 'Um'), 'd', paragraph('depois', 'Dois'), { id: 'nota', content: node('aside', [node('p', ['x'])], { 'data-role': 'speaker-note' }) }],
    { d: { nodes: [box('Computador A', 'mensagem'), box('Rede'), box('Computador B')], links: [RIGHT, { ...RIGHT, start: true }], axis: 'x' } });
  const copy = structuredClone(source.lesson);
  const { lesson, report } = await drawLectureDiagrams(source, ruler());
  assert.deepEqual(source.lesson, copy);
  assert.deepEqual(report.map(({ code }) => code), ['diagram']);
  const { objects } = lesson.slides[0];
  assert.deepEqual(objects.map(({ id, group }) => [id, group]), [['antes', undefined], ['d', 'grupo-1'], ['seta-1', 'grupo-1'], ['forma-1', 'grupo-1'], ['seta-2', 'grupo-1'], ['forma-2', 'grupo-1'], ['depois', undefined], ['nota', undefined]]);
  const drawing = objects.filter(({ group }) => group);
  assertJoined(drawing);
  // In the middle of the slide, with boxes of the same size.
  const [first, , , , last] = drawing;
  assert.equal(first.layout.x, 874 - last.layout.x - last.layout.width);
  assert.deepEqual([first.layout.width, first.layout.height], [last.layout.width, last.layout.height]);
  assert.deepEqual([drawing[1].content.attrs['aria-label'], drawing[3].content.attrs['data-arrow-start']], ['→', 'open']);
  assert.deepEqual(first.content.children, ['Computador A', node('br'), node('span', ['mensagem'], { 'data-size': '16' })]);
  const [before, after] = [objects[0], objects[6]];
  assert.ok(before.layout.y + before.layout.height + 20 <= first.layout.y && first.layout.y + first.layout.height + 20 <= after.layout.y);
  assert.equal(objects[7].layout, undefined);
  // The reading takes the drawing as one, without the texts around it.
  const facts = objects.slice(0, 7).map(({ layout, content, group }) => ({ ...layout, shape: !!content.attrs['data-shape'], group }));
  assert.deepEqual(lectureDrawings(facts), [[1, 2, 3, 4, 5]]);
  assert.match(serializeLecture(lesson), /data-group="grupo-1"/);
});

test('a sequence of any length joins neighbors, and turns at the end of each line', async () => {
  for (let count = 2; count <= 16; count++) for (const word of ['ab', 'Quantização', 'Codificação de canal']) {
    const objects = await draw(Array.from({ length: count }, (_, index) => `${word} ${index}`), {});
    assert.equal(objects.filter(object => !isArrow(object)).length, count);
    assertJoined(objects);
  }
  const directions = (await draw(Array.from({ length: 9 }, () => 'Quantização 1'), {})).filter(isArrow).map(({ content }) => content.attrs['data-direction'] ?? 'right');
  const turn = directions.indexOf('down');
  assert.ok(turn > 0 && directions.slice(0, turn).every(name => name === 'right') && directions[turn + 1] === 'left', directions.join());
});

test('a vertical diagram stays vertical while it fits in the slide', async () => {
  const across = objects => new Set(objects.map(({ layout }) => layout.y + layout.height / 2)).size === 1;
  const short = await draw(['A', 'B', 'C'], {}, DOWN, 'y');
  assertJoined(short);
  assert.equal(across(short), false);
  assert.deepEqual(short.filter(isArrow).map(({ content }) => content.attrs['data-direction']), ['down', 'down']);
  const long = await draw(['A', 'B', 'C', 'D', 'E'], { room: 300 }, DOWN, 'y');
  assertJoined(long);
  assert.equal(across(long), true);
  // Words on a vertical arrow are beside it.
  const named = await draw(['A', 'B'], {}, { ...DOWN, label: 'pede' }, 'y');
  assert.deepEqual(named.map(({ content }) => textOf(content)), ['A', '', 'pede', 'B']);
});

test('two diagrams with the same number of boxes are in line', async () => {
  const { lesson } = await drawLectureDiagrams(page(['d', 'e'], { d: sequence(['A', 'B', 'C']), e: sequence(['Segredo de sessão', 'B', 'C']) }), ruler());
  const { objects } = lesson.slides[0];
  assert.deepEqual(objects.slice(0, 5).map(({ layout }) => [layout.x, layout.width]), objects.slice(5).map(({ layout }) => [layout.x, layout.width]));
  assert.deepEqual([...new Set(objects.map(({ group }) => group))], ['grupo-1', 'grupo-2']);
});

test('without a known size or without room for a word, the line of text stays', async () => {
  const picture = { id: 'foto', content: node('img', [], { alt: '', src: 'fig/a.png' }) };
  for (const source of [page([picture, 'd'], { d: sequence(['A', 'B']) }), page(['d'], { d: sequence(['x'.repeat(80), 'B', 'C']) })]) {
    const { lesson, report } = await drawLectureDiagrams(source, ruler());
    assert.deepEqual(lesson, source.lesson);
    assert.equal(report[0].code, 'diagram-line');
  }
});
