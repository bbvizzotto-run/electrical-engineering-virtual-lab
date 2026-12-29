// The drawing of an instrument in a turned or mirrored component (upright-text.js, uprightBoxTransform): always in the box, never mirrored nor upside down.
import test from 'node:test';
import assert from 'node:assert/strict';
import {uprightBoxTransform} from '../assets/js/editor/upright-text.js';
import {transformPoint} from '../assets/js/editor/document.js';

test('the drawing stays in the box of the component and readable in the 8 placements', () => {
  const W = 140, H = 160, corners = [[0, 0], [W, 0], [0, H], [W, H]];
  for (const rotation of [0, 90, 180, 270]) for (const mirror of [false, true]) {
    const s = uprightBoxTransform({rotation, mirror}, W, H), m = s ? /matrix\(([^)]*)\)/.exec(s)[1].split(' ').map(Number) : [1, 0, 0, 1, 0, 0];
    const inner = ([x, y]) => { const u = x - W / 2, v = y - H / 2; return {x: m[0] * u + m[2] * v + W / 2, y: m[1] * u + m[3] * v + H / 2}; }, screen = (p) => transformPoint(inner(p), rotation, mirror, {x: 0, y: 0});
    for (const c of corners) { const q = inner(c); assert.ok([0, W].includes(q.x) && [0, H].includes(q.y), `${rotation} ${mirror}: a corner goes to a corner`); }
    const o = screen([0, 0]), a = screen([1, 0]), b = screen([0, 1]), right = [a.x - o.x, a.y - o.y], down = [b.x - o.x, b.y - o.y];
    assert.deepEqual([right, down], rotation % 180 ? [[0, -1], [1, 0]] : [[1, 0], [0, 1]], `${rotation} ${mirror}`);
  }
  assert.equal(uprightBoxTransform({rotation: 0, mirror: false}, W, H), null);
});
