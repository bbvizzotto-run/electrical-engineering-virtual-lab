import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { clientToWorld, snapPoint, worldToClient } from '../assets/js/editor/view/geometry.js';
import { createFigureEditor } from '../assets/js/graphics/figure-editor.js';
import { buildLectureL0 } from '../scripts/build-lecture-l0.mjs';

test('aula L0: HTML único com conteúdo semântico e CSP para os recursos incorporados', async () => {
  const html = await buildLectureL0();
  assert.equal(await buildLectureL0(), html);
  assert.deepEqual([...html.matchAll(/data-slide-id="([^"]+)"/g)].map(match => match[1]), [
    'mapa-do-experimento', 'atualizacao-perdida', 'referencias-e-alcance',
  ]);
  assert.equal([...html.matchAll(/<pre><code>/g)].length, 4);
  assert.equal([...html.matchAll(/<a href=/g)].length, 3);
  for (const [tag, directive] of [['style', 'style-src'], ['script', 'script-src']]) {
    const [, body] = html.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
    const digest = createHash('sha256').update(body).digest('base64');
    assert.ok(html.includes(`${directive} 'sha256-${digest}'`));
  }
  assert.match(html, /worker-src blob:/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|<script\s+src=|<link\s/);
  assert.doesNotMatch(html, /<!-- STUDY_/);
});

test('reuso de geometria EEVL: transformar e encaixar um objeto em duas escalas', () => {
  const view = { x: 0, y: 0, w: 960, h: 540 };
  for (const scale of [0.4, 1.25]) {
    const client = { left: 40, top: 80, width: view.w * scale, height: view.h * scale };
    const cursor = worldToClient(view, client, 217, 123);
    assert.deepEqual(snapPoint(clientToWorld(view, client, cursor.x, cursor.y)), { x: 220, y: 120 });
  }
});

test('reuso do editor de figuras EEVL: selecionar, mover, desfazer e refazer um rótulo', () => {
  const e = createFigureEditor([
    { id: 'titulo', type: 'text', text: 'Mapa do experimento', space: 'pixel', points: [{ x: 30, y: 40 }] },
  ]);
  const frame = { figure: { x: 0, y: 0, width: 960, height: 540 } };
  assert.equal(e.select('titulo'), true);
  assert.equal(e.begin(frame), true);
  e.transform({ dx: 60, dy: 20 });
  e.finish();
  assert.deepEqual(e.get()[0].points, [{ x: 90, y: 60 }]);
  e.undo();
  assert.deepEqual(e.get()[0].points, [{ x: 30, y: 40 }]);
  e.redo();
  assert.deepEqual(e.get()[0].points, [{ x: 90, y: 60 }]);
});
