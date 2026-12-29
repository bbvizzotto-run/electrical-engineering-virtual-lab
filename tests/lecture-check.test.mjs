import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EEVL_SITE } from '../assets/js/lecture/app.js';
import { checkLectureContents, LECTURE_CHECK_NOTICES, lectureExcerpt } from '../assets/js/lecture/check.js';
import { LECTURE_STAND_INS, lectureStandIn } from '../assets/js/lecture/stand-in.js';
import { messages } from '../experiments/lecture-l2/messages.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children });
const text = (...children) => node('div', [node('p', children)], { 'data-role': 'text' });
const slide = (id, objects, extra = {}) => ({ id, title: 'T', objects, ...extra });
const codes = issues => issues.map(({ slide: index, id, code, detail }) => [index, id, code, ...(detail ? [detail] : [])]);

test('Conferir aula: uma aula sem problemas não tem avisos', () => {
  assert.deepEqual(checkLectureContents({ slides: [
    slide('capa', [], { layout: 'cover' }),
    slide('um', [{ id: 'a', content: text('Texto'), show: 'slides' }, { id: 'b', content: text('Leitura'), show: 'reading' }]),
    slide('dois', [{ id: 'c', content: text('Vale nos dois modos') }]),
    slide('tres', [{ id: 'd', content: node('img', [], { alt: 'onda', src: 'data:image/png;base64,AA==' }) }]),
  ] }), []);
});

test('Conferir aula: slide vazio, com áreas por preencher, e slide que some na leitura', () => {
  const slides = [
    slide('vazio', []),
    slide('areas', [{ id: 'a', area: 'content', content: text() }]),
    slide('nota', [{ id: 'b', content: node('aside', [node('p', ['x'])], { 'data-role': 'speaker-note' }) }]),
    slide('topicos', [{ id: 'c', content: text('Só na fala'), show: 'slides' }]),
  ];
  // Without any reading text, the lesson does not use the reading mode: nobody misses it.
  assert.deepEqual(codes(checkLectureContents({ slides })), [[0, null, 'empty'], [1, null, 'empty'], [2, null, 'empty']]);
  slides.push(slide('leitura', [{ id: 'd', content: text('x') }, { id: 'e', content: text('y'), show: 'reading' }]));
  assert.deepEqual(codes(checkLectureContents({ slides })).at(-1), [3, null, 'unread']);
  // A hidden slide is not in the reading, and that is not a mistake.
  slides[3].skip = true;
  assert.deepEqual(codes(checkLectureContents({ slides })).at(-1), [2, null, 'empty']);
});

test('Conferir aula: imagens, figuras por inserir, equações, referências e aplicativos', () => {
  const apps = [{ id: 'a', path: 'simulators/a/index.html' }, { id: 'b', path: 'simulators/b/index.html' }];
  const app = (id, path) => node('div', [node('a', ['App'], { href: `${EEVL_SITE}simulators/${path}/index.html` })], { 'data-app': id });
  const slides = [slide('um', [
    { id: 'i1', content: node('figure', [node('img', [], { alt: ' ', src: 'data:image/png;base64,AA==' }), node('figcaption', ['Legenda'])]) },
    { id: 'i2', content: node('img', [], { alt: 'onda', src: 'figuras/onda.png' }) },
    { id: 'f1', content: text('[Figura: ', node('strong', ['diagrama']), ' de blocos]') },
    { id: 'f2', content: text('Veja [Figura: o diagrama] ao lado') },
    { id: 'f3', content: text('[12, 13]') },
    { id: 'm1', content: text(node('code', ['\\frac{'], { 'data-math': 'inline' }), node('code', ['x'], { 'data-math': 'inline' })) },
    { id: 'r1', content: text(node('a', [], { 'data-ref': 'nada' })) },
    { id: 'a1', content: app('a', 'a') }, { id: 'a2', content: app('a', 'b') },
  ])];
  const options = { broken: [{ id: 'nada', slideId: 'um', objectId: 'r1' }, { id: 'nada', slideId: 'outro', objectId: 'r1' }], mathError: latex => latex === 'x' ? null : 'faltou\n}' };
  const expected = [[0, 'i1', 'alt'], [0, 'i2', 'linked', 'figuras/onda.png'], [0, 'f1', 'figure', 'Figura: diagrama de blocos'], [0, 'm1', 'math', 'faltou }'], [0, 'r1', 'broken', 'nada'], [0, 'a2', 'app']];
  assert.deepEqual(codes(checkLectureContents({ slides }, { ...options, apps })), expected);
  // Without the catalog, nothing is said about the applications.
  assert.deepEqual(codes(checkLectureContents({ slides }, options)), expected.slice(0, -1));
});

test('Conferir aula: só conta como figura por inserir o que tem o nome de um conteúdo', () => {
  for (const names of Object.values(LECTURE_STAND_INS)) for (const name of Object.values(names)) {
    assert.equal(lectureStandIn(`[${name}]`), name);
    assert.equal(lectureStandIn(` [${name}: o que mostra] `), `${name}: o que mostra`);
  }
  assert.equal(lectureStandIn('[Figura 3: diagrama\n de blocos]'), 'Figura 3: diagrama de blocos');
  for (const text of ['[Pausa para o café]', '[Resposta no quadro]', '[12, 13]', '[Imagens do dia]', '[Figurante]', 'Veja [Figura: x]', '[Figura: x] e [Figura: y]', '']) assert.equal(lectureStandIn(text), null, text);
});

test('Conferir aula: o começo do texto identifica o objeto, sem juntar blocos', () => {
  assert.equal(lectureExcerpt(node('div', [node('p', ['Um ', node('strong', ['dois'])]), node('ul', [node('li', ['três']), node('li', ['quatro'])])])), 'Um dois três quatro');
  assert.equal(lectureExcerpt(node('div', [node('strong', ['Filtro']), node('br'), 'atenua'], { 'data-shape': 'box' })), 'Filtro atenua');
  assert.equal(lectureExcerpt(text('palavra '.repeat(20)), 20), 'palavra palavra pal…');
  assert.equal(lectureExcerpt(node('img', [], { alt: '', src: 'x.png' })), '');
});

test('Conferir aula: todo aviso tem texto nas três línguas', () => {
  for (const code of ['title', 'tall', 'height', 'width', 'shape', 'outside', 'overlap', 'math', 'broken', 'empty', 'unread', 'app', 'alt', 'linked', 'figure']) assert.equal(messages[`check-${code}`]?.filter(Boolean).length, 3, code);
});

test('L11d: Conferir aula olha as questões, sem pedir correção', () => {
  const content = node('div', [node('div', [node('p', ['2 + 2?'])], { 'data-part': 'statement' }), node('ul', [node('li', [], { 'data-value': '4' })], { 'data-part': 'answers' })], { 'data-role': 'question', 'data-question': 'numeric' });
  const issues = checkLectureContents({ slides: [{ id: 's', title: 'S', objects: [{ id: 'q', content }] }] });
  assert.deepEqual(issues.map(({ id, code, detail }) => [id, code, detail]), [['q', 'question-exact', '4'], ['q', 'question-bare', '']]);
  assert.ok(issues.every(({ code }) => LECTURE_CHECK_NOTICES.includes(code)));
});

test('Conferir aula: na aula narrada, avisa do áudio sem texto e do slide sem fala', () => {
  const object = id => ({ id, content: text('Texto') });
  const audio = 'data:audio/mpeg;base64,SUQz';
  const slides = [slide('um', [object('a')], { narration: { text: 'Fala', audio } }), slide('dois', [object('b')], { narration: { audio } }),
    slide('tres', [object('c')]), slide('quatro', [object('d')], { skip: true }), slide('cinco', [object('e')], { narration: { text: 'Fala' } })];
  const issues = checkLectureContents({ slides });
  assert.deepEqual(codes(issues), [[1, null, 'uncaptioned'], [2, null, 'unspoken']]);
  assert.ok(issues.every(({ code }) => LECTURE_CHECK_NOTICES.includes(code)));
  // Three times for one item: something was added to the slide, or taken from it, after they were marked.
  const paced = cues => checkLectureContents({ slides: [slide('um', [{ ...object('a'), appear: 'object' }], { narration: { text: 'Fala', audio, cues } })] });
  assert.deepEqual(codes(paced([1])), []);
  assert.deepEqual(codes(paced([1, 2, 3])), [[0, null, 'cues', '3 / 1']]);
  // Without any audio, nobody misses the speech of a slide.
  assert.deepEqual(checkLectureContents({ slides: [slides[2], slides[4]] }), []);
});
