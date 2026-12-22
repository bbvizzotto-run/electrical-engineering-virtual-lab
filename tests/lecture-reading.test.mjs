import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

const lesson = object => {
  const data = blankLecture('pt-BR', 'Aula', 'Início');
  data.slides[0].objects.push({ id: 'texto', content: { tag: 'p', attrs: {}, children: ['Texto.'] }, ...object });
  return data;
};
const layout = { x: 0, y: 0, width: 10, height: 10, layer: 0 };

test('Lecture leitura: o arquivo guarda onde o objeto aparece', () => {
  assert.match(serializeLecture(lesson({ show: 'reading' })), /<p data-show="reading" id="texto">Texto\.<\/p>/);
  assert.match(serializeLecture(lesson({ show: 'slides', layout })), / data-show="slides" id="texto">/);
  assert.doesNotMatch(serializeLecture(lesson({})), /data-show/);
});

test('Lecture leitura: recusa modo desconhecido, posição em texto de leitura e nota do professor', () => {
  for (const object of [{ show: 'x' }, { show: 'reading', layout },
    { show: 'reading', content: { tag: 'aside', attrs: { 'data-role': 'speaker-note' }, children: [{ tag: 'p', attrs: {}, children: ['Nota'] }] } }]) {
    assert.throws(() => validateLecture(lesson(object)), { code: 'invalid-show' });
  }
});

test('Lecture leitura: toda aula salva traz os dois modos', () => {
  const page = buildLecturePage(lesson({}));
  assert.match(page, /setReading/);
  assert.match(page, /@page reading \{ size: A4/);
});
