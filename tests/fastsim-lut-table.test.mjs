// CSV import/export and preview spec of the 2-D table of the `lut` block (docs/FAST-SIM.md, plan C4b).
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLutCsv, lutCsvText, literalLutTable, literalMatrix, lutSurfaceAxes} from '../assets/js/fastsim/lut-table.js';
import {buildScene} from '../assets/js/ui/figures/figure-3d-core.js';
import {prepareGrid2, interp2Grid} from '../assets/js/core/numeric.js';

const ok = 'y\\x,0,0.5,1\n0,1,2,3\n1,4,5,6\n';
test('CSV: first row = X after a free corner cell, first column = Y, interior = Z (ny rows by nx columns)', () => {
  const t = parseLutCsv(ok);
  assert.deepEqual([t.x, t.y, t.z, t.nx, t.ny], [[0, 0.5, 1], [0, 1], [[1, 2, 3], [4, 5, 6]], 3, 2]);
  assert.deepEqual([t.xtab, t.ytab, t.ztab], ['[0 0.5 1]', '[0 1]', '[1 2 3; 4 5 6]']);
  assert.equal(parseLutCsv('\n' + ok.replace('y\\x', '')).nx, 3);                       // empty corner, leading blank line
  assert.equal(parseLutCsv(ok.replace(/\n/g, '\r\n')).ny, 2);
});
test('CSV: ";" and tab accept the decimal comma, "," only the decimal point; the mark is never guessed from the numbers', () => {
  const t = parseLutCsv('c;0;0,5;1\n0;1;2;3\n1;4;5,5;6\n');
  assert.deepEqual([t.x, t.z[1]], [[0, 0.5, 1], [4, 5.5, 6]]);
  assert.equal(parseLutCsv('c\t0\t1\n0\t1\t2\n1\t3\t4\n').nx, 2);
  assert.throws(() => parseLutCsv('c,0,0,5,1\n0,1,2,3\n1,4,5,6\n'), /cells/);       // decimal comma with "," delimiter is ambiguous: refused
  assert.throws(() => parseLutCsv('c 0 1\n0 1 2\n1 3 4\n'), /corner cell|delimiter/);   // whitespace is not a delimiter
});
test('CSV: invalid input is refused with the position: shape, axes, NaN/Infinity/text, size', () => {
  assert.throws(() => parseLutCsv('c,0,1\n0,1,2\n'), /at least 2 data rows/);
  assert.throws(() => parseLutCsv('c,0\n0,1\n1,2\n'), /at least 2 X values/);
  assert.throws(() => parseLutCsv('c,0,1\n0,1,2\n1,3\n'), /row 3 has 2 cells/);
  assert.throws(() => parseLutCsv('c,0,0\n0,1,2\n1,3,4\n'), /X axis must be strictly increasing \(fails at X\[2\]\)/);
  assert.throws(() => parseLutCsv('c,0,1\n1,1,2\n0,3,4\n'), /Y axis must be strictly increasing/);
  for (const bad of ['NaN', 'Infinity', 'abc', '1e999', '1 2', '0x10']) assert.throws(() => parseLutCsv(`c,0,1\n0,1,${bad}\n1,3,4\n`), /not a finite number/, bad);
  assert.throws(() => parseLutCsv('c,0,1\n0,1,\n1,3,4\n'), /not a finite number/);      // empty cell
  assert.throws(() => parseLutCsv('x'.repeat(2e6 + 1)), /too large/);
});
test('CSV: round trip through lutCsvText; the parsed table is accepted by the engine grid and interpolates the analytic surface', () => {
  const x = [0, 0.5, 1], y = [0, 1], f = (a, b) => 1 + 2 * a + 3 * b + 0.5 * a * b, z = y.map((b) => x.map((a) => f(a, b)));
  const t = parseLutCsv(lutCsvText(x, y, z));
  assert.deepEqual([t.x, t.y, t.z], [x, y, z]);
  const g = prepareGrid2(t.x, t.y, t.z);
  assert.ok(Math.abs(interp2Grid(g, 0.25, 0.5, 'linear', 'clamp') - f(0.25, 0.5)) < 1e-12);
});
test('literal table of the block: matrix, flat vector ny·nx, expressions -> null', () => {
  assert.deepEqual(literalMatrix('[1 2; 3 4]'), [[1, 2], [3, 4]]);
  assert.deepEqual(literalMatrix('[1, 2, 3]'), [[1, 2, 3]]);
  assert.equal(literalMatrix('linspace(0,1,5)'), null);
  assert.equal(literalMatrix('[a 2]'), null);
  assert.deepEqual(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2 3; 4 5 6]'}).z, [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2 3 4 5 6]'}).z, [[1, 2, 3], [4, 5, 6]]);
  assert.equal(literalLutTable({xtab: '[0 1 2]', ytab: '[0 1]', ztab: '[1 2; 3 4]'}), null);
  assert.equal(literalLutTable({xtab: 'X', ytab: '[0 1]', ztab: '[1 2; 3 4]'}), null);
});
test('surface spec renders in the 3-D core: ny·nx vertices, (ny-1)(nx-1) faces, z values kept', () => {
  const t = parseLutCsv(ok);
  const ax = lutSurfaceAxes(t.x, t.y, t.z);
  assert.equal(ax.traces[0].rows, 2); assert.equal(ax.traces[0].cols, 3);
  assert.deepEqual(ax.traces[0].z, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ax.traces[0].x, [0, 0.5, 1, 0, 0.5, 1]);
  const scene = buildScene(ax, {width: 400, height: 300});
  assert.equal(scene.info.faces, 2);
  assert.match(scene.markup, /<path/);
});
