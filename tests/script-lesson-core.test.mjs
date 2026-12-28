// EEVL Scripts in the slides of EEVL Lecture: the parts, the workspace that a lesson keeps and the figure of a figure part
// (experiments/scripts/lesson-core.js). The flow in the browser is scripts/check-scripts-lesson-browser.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readLessonStart } from '../assets/js/lesson-start.js';
import { lectureSimAppParts } from '../assets/js/lecture/sim.js';
import {
  fromLessonJson, lessonFigureAt, lessonNotation, lessonPartOf, lessonWorkspaceRows, SCRIPTS_LESSON_PARTS, toLessonJson, workspaceFromLesson, WORKSPACE_FULL,
} from '../experiments/scripts/lesson-core.js';

const matrix = (rows, cols, re, im = null, logical = false) => ({ type: 'matrix', rows, cols, dims: null, re: Float64Array.from(re), im: im && Float64Array.from(im), logical, owner: null });

test('Scripts no slide: as partes são o código, uma figura e a workspace, as mesmas que a aula conhece', () => {
  assert.deepEqual(SCRIPTS_LESSON_PARTS, ['code', 'figure', 'workspace']);
  assert.deepEqual(lectureSimAppParts('scripts'), SCRIPTS_LESSON_PARTS);
  const part = (query) => lessonPartOf(readLessonStart(query));
  assert.equal(part(''), '', 'the ordinary page');
  assert.equal(part('?lesson=1&setup=1&part=figure'), '', 'the editor of the lesson keeps the whole application');
  assert.equal(part('?lesson=1'), 'code', 'the first part when the address names none');
  assert.equal(part('?lesson=1&part=figure&figure=2'), 'figure');
  assert.equal(part('?lesson=1&part=workspace&vars=a,b'), 'workspace');
  assert.equal(part('?lesson=1&part=circuit'), 'code', 'a part of another application');
});

test('Scripts no slide: a workspace vai para a aula como JSON, os valores pequenos inteiros e os outros pelo resumo', () => {
  const struct = { type: 'struct', rows: 1, cols: 1, fields: ['a', 'b'], elems: [new Map([['a', 1], ['b', 'x']])] };
  const table = { type: 'table', rows: 3, cols: 2, names: ['t', 'ok'], columns: [matrix(3, 1, [1, 2, 3]), matrix(3, 1, [1, 0, 1], null, true)] };
  const entries = new Map([
    ['a', { value: 2.5 }], ['flag', { value: true }], ['name', { value: 'abc' }],
    ['v', { value: matrix(1, 3, [1, Infinity, NaN]) }], ['z', { value: matrix(1, 1, [1], [-2]) }],
    ['big', { value: matrix(1, 8, [3, 1, 4, 1, 5, 9, 2, 6]) }], ['huge', { value: null, summary: { size: [1, 2e6], class: 'double', complex: false, min: -1, max: 1, first: [0] } }],
    ['n', { value: 7, decl: 'int' }], ['s', { value: struct }], ['tab', { value: table }], ['c', { value: { type: 'cell', rows: 1, cols: 2, items: [1, 'x'] } }],
    ['h', { value: { type: 'function', text: '@(x) x.^2' } }], ['G', { value: { type: 'sys', num: [1], den: [1, 1] } }],
    ['long', { value: 'x'.repeat(5000) }], ['bad name', { value: 1 }],
  ]);
  const rows = lessonWorkspaceRows(entries);
  const json = JSON.parse(JSON.stringify(rows));
  assert.deepEqual(json, rows, 'plain JSON: what goes in the file comes back the same');
  const isFinite = (value) => (typeof value === 'number' ? Number.isFinite(value) : Array.isArray(value) ? value.every(isFinite) : value && typeof value === 'object' ? Object.values(value).every(isFinite) : true);
  assert.ok(isFinite(rows), 'only finite numbers: the lesson refuses the others');
  const byName = Object.fromEntries(rows.map((row) => [row.name, row]));
  assert.equal(byName['bad name'], undefined, 'a name that the address of a part could not carry');
  assert.deepEqual(byName.a, { name: 'a', value: 2.5 });
  assert.deepEqual(byName.v.value, { type: 'matrix', rows: 1, cols: 3, re: [1, { $num: 'Inf' }, { $num: 'NaN' }], im: null, logical: false });
  assert.deepEqual(byName.big.summary, { size: [1, 8], class: 'double', complex: false, min: 1, max: 9, first: [3, 1, 4, 1, 5, 9, 2, 6] });
  assert.ok(8 > WORKSPACE_FULL);
  assert.deepEqual(byName.huge.summary.size, [1, 2e6]);
  assert.equal(byName.n.decl, 'int');
  assert.deepEqual(byName.s.summary, { size: [1, 1], class: 'struct', fields: ['a', 'b'] });
  assert.deepEqual(byName.tab.summary, { size: [3, 2], class: 'table', names: ['t', 'ok'], types: ['double', 'logical'] });
  assert.deepEqual(byName.c.summary, { size: [1, 2], class: 'cell' });
  assert.deepEqual(byName.h.summary, { size: [1, 1], class: 'function', text: '@(x) x.^2' });
  assert.deepEqual(byName.G.summary, { size: [1, 1], class: 'sys' });
  assert.deepEqual(byName.long.summary, { size: [1, 5000], class: 'char', first: ['x'.repeat(50)] });

  // Back in the Workspace of the page: the same values, the matrices with their Float64Array.
  const back = new Map(workspaceFromLesson(json));
  assert.equal(back.size, rows.length);
  assert.equal(back.get('a').value, 2.5);
  assert.equal(back.get('flag').value, true);
  assert.equal(back.get('name').value, 'abc');
  const v = back.get('v').value;
  assert.ok(v.re instanceof Float64Array);
  assert.deepEqual([...v.re], [1, Infinity, NaN]);
  assert.deepEqual([...back.get('z').value.im], [-2]);
  assert.equal(back.get('big').value, null);
  assert.equal(back.get('big').summary.max, 9);
  assert.equal(back.get('n').decl, 'int');
  assert.equal(back.get('s').summary.class, 'struct');
});

test('Scripts no slide: linhas de uma aula fora do formato ficam de fora', () => {
  assert.deepEqual(workspaceFromLesson(null), []);
  assert.deepEqual(workspaceFromLesson('x'), []);
  const rows = [
    { name: 'ok', value: 1 }, { name: 'ok', value: 2 }, { name: 'a b', value: 1 }, { value: 1 }, { name: 'none' },
    { name: 'short', value: { type: 'matrix', rows: 2, cols: 2, re: [1, 2, 3], im: null } }, { name: 'obj', value: { type: 'struct' } },
    { name: 'sum', summary: { size: [1, 9], class: 'double', min: { $num: '-Inf' }, max: 3 } },
  ];
  const back = workspaceFromLesson(rows);
  assert.deepEqual(back.map(([name]) => name), ['ok', 'sum']);
  assert.equal(back[0][1].value, 1, 'the first of two rows of the same name');
  assert.equal(back[1][1].summary.min, -Infinity);
});

test('Scripts no slide: números que não são finitos vão e voltam, e o que não é dado vira null', () => {
  const value = { a: [1, -Infinity, NaN], b: new Float32Array([0.5]), c: new Map(), d: () => 1, e: undefined, f: 'Inf' };
  const json = toLessonJson(value);
  assert.deepEqual(json, { a: [1, { $num: '-Inf' }, { $num: 'NaN' }], b: [0.5], c: null, d: null, f: 'Inf' });
  const back = fromLessonJson(json);
  assert.deepEqual(back.a, [1, -Infinity, NaN]);
  assert.equal(back.f, 'Inf', 'a text stays a text');
  assert.deepEqual(fromLessonJson({ $num: 'Inf', other: 1 }), { $num: 'Inf', other: 1 }, 'only the tag alone is a number');
});

test('Scripts no slide: a parte de figura mostra a figura N na ordem das abas do painel', () => {
  const state = { active: 3, figures: [{ id: 3 }, { id: 1 }, { id: 10 }] };
  assert.equal(lessonFigureAt(state, 1).id, 1);
  assert.equal(lessonFigureAt(state, 2).id, 3);
  assert.equal(lessonFigureAt(state, 3).id, 10);
  assert.equal(lessonFigureAt(state, 4), null);
  assert.equal(lessonFigureAt(state, 0), null);
  assert.equal(lessonFigureAt(null, 1), null);
});

test('Scripts no slide: a notação dos nomes da workspace, ou a padrão', () => {
  assert.deepEqual(lessonNotation({ mode: 'latex', names: [['omega', '\\omega']] }), { mode: 'latex', names: [['omega', '\\omega']] });
  assert.deepEqual(lessonNotation({ mode: 'latex', names: [['omega', 3]] }), { mode: 'auto', names: [] });
  assert.deepEqual(lessonNotation(undefined), { mode: 'auto', names: [] });
});
