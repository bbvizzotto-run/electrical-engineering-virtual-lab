/**
 * 2-D lookup-table text tools (pure, no DOM): explicit CSV import, CSV export and the surface spec of the 3-D preview of the `lut` block (plan C4b).
 *
 * CSV layout: the first row holds a free corner cell (may be empty or a label) followed by the X axis (nx >= 2 values); every next row (ny >= 2) holds the
 * Y value followed by nx Z values, so Z[row][col] = f(x[col], y[row]) as `ztab` of the block. Delimiter and decimal mark are never guessed from the numbers:
 * a `;` or a tab as delimiter means decimal point or comma; a `,` as delimiter means decimal point only. Anything else is refused and nothing is changed.
 * @module fastsim/lut-table
 */
import {MAX_GRID2_CELLS} from '../core/numeric.js';

export const MAX_LUT_CSV_CHARS = 2e6;
const NUM = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

/** @returns {{x:number[], y:number[], z:number[][], nx:number, ny:number, xtab:string, ytab:string, ztab:string}} Throws Error with a message in English (keys of the page translate the prefix). */
export function parseLutCsv(text) {
  const src = String(text ?? '').replace(/^﻿/, '');
  if (src.length > MAX_LUT_CSV_CHARS) throw new Error('file too large (limit about 2 MB)');
  const lines = src.split(/\r\n?|\n/).map((l) => l.trim()).filter((l) => l !== '');
  if (lines.length < 3) throw new Error('needs a header row and at least 2 data rows');
  const semi = /[;\t]/.test(src), sep = semi ? /[;\t]/ : ',';
  const grid = lines.map((l) => l.split(sep).map((c) => c.trim()));
  const width = grid[0].length;
  if (width < 3) throw new Error('needs a corner cell and at least 2 X values (check the delimiter: ";", tab or ",")');
  grid.forEach((r, i) => { if (r.length !== width) throw new Error(`row ${i + 1} has ${r.length} cells and the first has ${width}`); });
  const num = (c, where) => {
    const s = semi ? c.replace(',', '.') : c;
    if (!NUM.test(s)) throw new Error(`${where} is not a finite number: "${c.slice(0, 20)}"`);
    const v = Number(s);
    if (!Number.isFinite(v)) throw new Error(`${where} is not a finite number: "${c.slice(0, 20)}"`);
    return v;
  };
  const nx = width - 1, ny = grid.length - 1;
  if (nx * ny > MAX_GRID2_CELLS) throw new Error(`table too large (${nx * ny} cells, limit ${MAX_GRID2_CELLS})`);
  const x = grid[0].slice(1).map((c, i) => num(c, `X[${i + 1}] (row 1)`));
  const y = [], z = [];
  for (let j = 1; j <= ny; j++) {
    y.push(num(grid[j][0], `Y[${j}] (row ${j + 1}, column 1)`));
    z.push(grid[j].slice(1).map((c, i) => num(c, `Z row ${j + 1}, column ${i + 2}`)));
  }
  for (const [v, name] of [[x, 'X'], [y, 'Y']]) for (let i = 1; i < v.length; i++) if (!(v[i] > v[i - 1])) throw new Error(`${name} axis must be strictly increasing (fails at ${name}[${i + 1}])`);
  return {x, y, z, nx, ny, xtab: vectorText(x), ytab: vectorText(y), ztab: matrixText(z)};
}
const vectorText = (v) => `[${v.join(' ')}]`;
const matrixText = (rows) => `[${rows.map((r) => r.join(' ')).join('; ')}]`;

/** Literal numeric vector/matrix of a parameter (`[1 2 3]`, `[1 2; 3 4]`); null when it is an expression (workspace names, functions) or malformed. */
export function literalMatrix(text) {
  const m = /^\s*\[([^\]]*)\]\s*$/.exec(String(text ?? ''));
  if (!m) return null;
  const rows = m[1].split(';').map((r) => r.trim().split(/[\s,]+/).filter(Boolean)).filter((r) => r.length);
  if (!rows.length || !rows.every((r) => r.every((c) => NUM.test(c)))) return null;
  return rows.map((r) => r.map(Number));
}

/** Axes, table and surface of the block as numbers, or null when any of xtab/ytab/ztab is not a literal of the right shape. */
export function literalLutTable({xtab, ytab, ztab}) {
  const xm = literalMatrix(xtab), ym = literalMatrix(ytab), zm = literalMatrix(ztab);
  if (!xm || !ym || !zm) return null;
  const x = xm.flat(), y = ym.flat();
  if (x.length < 2 || y.length < 2) return null;
  if (zm.length === y.length && zm.every((r) => r.length === x.length)) return {x, y, z: zm};
  const flat = zm.flat();
  if (zm.length === 1 && flat.length === x.length * y.length) return {x, y, z: y.map((_, j) => flat.slice(j * x.length, (j + 1) * x.length))};
  return null;
}

/** CSV text (delimiter `,`, decimal point) of a table; the corner cell holds the label. Round trip of parseLutCsv. */
export function lutCsvText(x, y, z, corner = 'y\\x') {
  return [[corner, ...x].join(','), ...y.map((v, j) => [v, ...z[j]].join(','))].join('\n') + '\n';
}

/** Axes spec for buildScene (ui/figures/figure-3d-core.js): one surface, rows = ny, cols = nx, coordinates row-major. */
export function lutSurfaceAxes(x, y, z, {xlabel = 'x', ylabel = 'y', zlabel = 'z'} = {}) {
  const X = [], Y = [], Z = [];
  for (let j = 0; j < y.length; j++) for (let i = 0; i < x.length; i++) { X.push(x[i]); Y.push(y[j]); Z.push(z[j][i]); }
  const surf = {kind: 'surf', x: X, y: Y, z: Z, rows: y.length, cols: x.length, cvals: null, name: '', color: null, colorIndex: null, lineStyle: '-', lineWidth: 0.5, marker: 'none', markerSize: 6,
    markerFace: null, markerEdge: null, filled: false, sizes: null, crgb: null, faceColor: 'flat', edgeColor: '#000000', faceAlpha: 1};
  return {cell: {m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0}, title: '', xlabel, ylabel, zlabel, xlim: null, ylim: null, zlim: null, tight: false, equal: false, grid: {x: true, y: true, minor: false},
    legend: {show: false, labels: null, location: 'best'}, traces: [surf], dim3: true, view: null, colormap: 'parula', colorbar: true};
}
