import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture } from '../assets/js/lecture/editor-state.js';
import { duplicateLectureObject, duplicateLectureSlide, LECTURE_TEMPLATES, lectureObjectOrder, lectureTemplateSlide, moveLectureObject } from '../assets/js/lecture/templates.js';

const p = (id, extra = {}, children = ['x']) => ({ id, content: { tag: 'p', attrs: {}, children }, ...extra });
const layer = value => ({ layout: { x: 0, y: 0, width: 10, height: 10, layer: value } });

test('Lecture modelos: todos valem nos três idiomas, juntos na mesma aula, dentro do slide', () => {
  const titles = new Set();
  for (const lang of ['pt-BR', 'en', 'es-MX']) {
    const lesson = blankLecture(lang, 'Aula', 'Início');
    for (const name of [...LECTURE_TEMPLATES, ...LECTURE_TEMPLATES]) lesson.slides.push(lectureTemplateSlide(name, lesson));
    validateLecture(lesson);
    titles.add(lesson.slides[1].title);
    for (const { objects } of lesson.slides) for (const { layout } of objects) {
      if (layout) assert.ok(layout.x >= 0 && layout.x + layout.width <= 874 && layout.y + layout.height <= 390);
    }
  }
  assert.equal(titles.size, 3);
});

test('Lecture cópias: identificadores novos, posição ao lado e links para a própria cópia', () => {
  const lesson = blankLecture('pt-BR', 'Aula', 'Início');
  lesson.slides[0].objects.push(p('texto-1', layer(0)), p('ref', {}, [{ tag: 'a', attrs: { href: '#texto-1' }, children: ['ver'] }]));
  const copy = duplicateLectureObject(lesson.slides[0].objects[0], lesson);
  assert.deepEqual([copy.id, copy.layout.x, copy.layout.y], ['texto-2', 24, 24]);
  const slide = duplicateLectureSlide(lesson.slides[0], lesson);
  lesson.slides.push(slide);
  validateLecture(lesson);
  assert.deepEqual([slide.id, ...slide.objects.map(({ id }) => id), slide.objects[1].content.children[0].attrs.href], ['slide-2', 'texto-2', 'ref-1', '#texto-2']);
});

test('Lecture ordem: camadas entre objetos posicionados e lugar no texto entre os demais', () => {
  const slide = { objects: [p('a', layer(0)), p('t1'), p('b', layer(0)), p('t2'), p('c', layer(4)), p('l', { show: 'reading' })] };
  assert.deepEqual([lectureObjectOrder(slide, 'a').back, lectureObjectOrder(slide, 'c').forward, lectureObjectOrder(slide, 'l').back], [false, false, false]);
  moveLectureObject(slide, 'a', 1);
  assert.deepEqual(slide.objects.filter(({ layout }) => layout).map(({ id, layout }) => id + layout.layer), ['a2', 'b0', 'c1']);
  moveLectureObject(slide, 't2', -1);
  assert.deepEqual(slide.objects.map(({ id }) => id), ['a', 't2', 't1', 'b', 'c', 'l']);
  moveLectureObject(slide, 't2', 1);
  assert.deepEqual(slide.objects.map(({ id }) => id), ['a', 't1', 't2', 'b', 'c', 'l']);
});
