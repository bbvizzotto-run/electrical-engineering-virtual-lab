import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paintLectureFormat, pickLectureFormat } from '../assets/js/lecture/format-paint.js';

const text = (attrs, ...children) => ({ tag: 'div', attrs: { 'data-role': 'text', ...attrs }, children: [{ tag: 'p', attrs: {}, children }] });
const shape = (kind, attrs = {}, ...children) => ({ tag: 'div', attrs: { 'data-shape': kind, ...attrs }, children });

test('Lecture: o pincel leva a aparência e não o texto nem a forma', () => {
  const source = shape('box', { 'data-fill': 'accent', 'data-stroke-width': '6', 'data-color': 'white', 'data-size': '28' }, 'origem');
  const format = pickLectureFormat(source);
  const target = shape('ellipse', { 'data-opacity': '0.5' }, 'destino');
  paintLectureFormat(target, format);
  assert.deepEqual(target, shape('ellipse', { 'data-fill': 'accent', 'data-stroke-width': '6', 'data-color': 'white', 'data-size': '28' }, 'destino'));
  const line = shape('line');
  paintLectureFormat(line, format);
  assert.equal(line.attrs['data-fill'], undefined, 'uma linha não tem preenchimento');
  assert.equal(line.attrs['data-stroke-width'], '6');
  const box = text({}, 'um ', { tag: 'span', attrs: { 'data-size': '10' }, children: ['dois'] });
  paintLectureFormat(box, format);
  assert.deepEqual(box, text({ 'data-size': '28', 'data-color': 'white' }, 'um dois'));
  assert.equal(pickLectureFormat({ tag: 'img', attrs: { src: 'x', alt: '' }, children: [] }), null);
});
