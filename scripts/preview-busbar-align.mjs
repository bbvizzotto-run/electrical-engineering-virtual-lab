// Geometry preview of the busbar alignment plan (stage B4.2 of docs/BARRAMENTOS-PLANO.md): draws the document before and after the plan as SVG (bars thick, parts as
// their body boxes, wires as polylines; the bars that move and their leaves in orange), one page with both. It is NOT the editor's own rendering: it shows geometry only.
// Usage: node scripts/preview-busbar-align.mjs <example.evlm> <out.svg> [x0 y0 w h]   (the window defaults to the moved bars and 600 px around them)
import {writeFileSync} from 'node:fs';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {exampleText} from '../tests/helpers/fastsim-examples.mjs';
import {fromJSON} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {planBusbarAlign} from '../assets/js/editor/busbar-align.js';
import {barAxes} from '../assets/js/editor/bar-clearance.js';
import {wirePaths} from '../assets/js/editor/wire-quality.js';
import {bodyOf} from '../tests/helpers/editor-finish-fixtures.mjs';
import {domainViolations} from '../assets/js/editor/auto-layout.js';

const [file, out, ...win] = process.argv.slice(2);
const model = evlmView(exampleText(file), {lang: 'en'}).model, reg = createFastSimRegistry(model.submodels ?? {}), {state} = fromJSON(model.diagram, reg);
const plan = planBusbarAlign(state, reg, {bodyOf, domainViolations});
const moved = new Set(plan.moves.map((m) => m.id));
const axesBefore = barAxes(state, reg);
const target = axesBefore.filter((a) => moved.has(a.id));
const [x0, y0, w, h] = win.length === 4 ? win.map(Number) : target.length ? [Math.min(...target.map((a) => a.a.x)) - 450, Math.min(...target.map((a) => a.a.y)) - 200, 900, 600] : [0, 0, 1200, 800];
const panel = (st, title, dx) => {
  const axes = barAxes(st, reg), parts = [];
  const hot = new Set([...moved]);
  for (const c of st.components) if (c.type !== 'busbar') {
    const b = (() => { try { return bodyOf(c); } catch { return null; } })();
    if (b && b.x + b.w > x0 && b.x < x0 + w && b.y + b.h > y0 && b.y < y0 + h) parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#eef3fb" stroke="#7a8aa8"/><text x="${b.x + 2}" y="${b.y + 12}" font-size="11" fill="#345">${c.id}</text>`);
  }
  const wires = wirePaths(st, reg).map((p) => `<polyline points="${p.pts.map((q) => `${q.x},${q.y}`).join(' ')}" fill="none" stroke="#1d4f91" stroke-width="2"/>`);
  const bars = axes.map((a) => `<line x1="${a.a.x}" y1="${a.a.y}" x2="${a.b.x}" y2="${a.b.y}" stroke="${hot.has(a.id) ? '#e07a10' : '#222'}" stroke-width="7"/><text x="${a.a.x + 8}" y="${a.a.y - 4}" font-size="12" font-weight="bold" fill="${hot.has(a.id) ? '#e07a10' : '#222'}">${a.id}</text>`);
  return `<g transform="translate(${dx - x0},${40 - y0})"><clipPath id="c${dx}"><rect x="${x0}" y="${y0}" width="${w}" height="${h}"/></clipPath><g clip-path="url(#c${dx})">${parts.join('')}${wires.join('')}${bars.join('')}</g><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#999"/><text x="${x0}" y="${y0 - 12}" font-size="16" font-weight="bold">${title}</text></g>`;
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * w + 60}" height="${h + 80}" viewBox="0 0 ${2 * w + 60} ${h + 80}" font-family="sans-serif"><rect width="100%" height="100%" fill="white"/>${panel(state, `${file}: before`, 10)}${panel(plan.state, `after the plan (${plan.moves.map((m) => `${m.id} ${m.dx >= 0 ? '+' : ''}${m.dx}`).join(', ') || 'no move'})`, w + 40)}</svg>`;
writeFileSync(out, svg);
console.log(JSON.stringify({file, moves: plan.moves, rejected: plan.rejected, score: [Math.round(plan.before), Math.round(plan.after)], window: [x0, y0, w, h]}));
