#!/usr/bin/env node
// Real-browser measurement of text collisions on the canvas (docs/VISUAL-EDITOR.md, "Validação visual e desempenho").
// For each FastSim example it regenerates the layout (dev-mode tool, temporary copy), writes the published, conventional and hierarchical drawings as .evlm
// files, loads each one in the app (headless Chrome) and counts, from the real text boxes, DISTINCT pairs: label/label, label/body, label/wire.
// Needs a Chrome: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 (see scripts/lib/browser-page.mjs). Not part of the tests.
// Usage: node scripts/measure-canvas-text.mjs [--only name,name] [--out dir] [--json]
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchPage } from './lib/browser-page.mjs';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { regenerateLayout } from '../assets/js/fastsim/layout-regeneration.js';
import { exampleText, printEvlmModel } from '../tests/helpers/fastsim-examples.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const only = arg('only', '') ? arg('only').split(',') : null, out = arg('out', mkdtempSync(join(tmpdir(), 'eevl-text-')));
mkdirSync(out, { recursive: true });
const names = readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).filter((f) => /\.(evlm|json)$/.test(f) && (!only || only.some((o) => f.includes(o)))).sort();

const files = [];
for (const n of names) {
  try {
    const model = evlmView(exampleText(n), { lang: 'en' }).model, r = regenerateLayout(model), base = n.replace(/\.(evlm|json)$/, '');
    const put = (tag, diagram) => { if (!diagram) return; const m = { ...model, diagram }; delete m.netlist; const f = join(out, `${base}-${tag}.evlm`); writeFileSync(f, printEvlmModel(m).text); files.push({ example: base, tag, file: f }); };
    put('published', model.diagram); put('conventional', r.profiles?.conventional?.diagram); put('hierarchical', r.profiles?.hierarchical?.diagram);
  } catch (e) { console.error(n, 'skipped:', String(e.message).slice(0, 80)); }
}

const MEASURE = `(() => {
  const svg = document.querySelector('#canvas svg'), R = (e) => { const b = e.getBoundingClientRect(); return {x0: b.left, y0: b.top, x1: b.right, y1: b.bottom}; };
  const hit = (a, b, p = 0) => a.x0 + p < b.x1 && b.x0 + p < a.x1 && a.y0 + p < b.y1 && b.y0 + p < a.y1;
  const labels = [...svg.querySelectorAll('text.eev-label')].filter((t) => t.textContent.trim()).map((t) => ({id: t.dataset.owner, r: R(t)}));
  const bodies = [...svg.querySelectorAll('.eev-comps > g[data-id]')].map((g) => ({id: g.dataset.id, r: R(g)}));
  const ctm = svg.getScreenCTM(), segs = [];
  for (const w of svg.querySelectorAll('path.eev-wire')) { const pts = (w.getAttribute('d').match(/-?[0-9.]+,-?[0-9.]+/g) || []).map((s) => { const [x, y] = s.split(',').map(Number); return {x: x * ctm.a + ctm.e, y: y * ctm.d + ctm.f}; }); for (let i = 1; i < pts.length; i++) segs.push({w: w.dataset.id, a: pts[i - 1], b: pts[i]}); }
  const segHit = (s, r) => { const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y); return x0 < r.x1 && r.x0 < x1 && y0 < r.y1 && r.y0 < y1; };
  const ll = new Set(), lb = new Set(), lw = new Set();
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) if (hit(labels[i].r, labels[j].r, 1)) ll.add([labels[i].id, labels[j].id].sort().join('/'));
    for (const b of bodies) if (b.id !== labels[i].id && hit(labels[i].r, b.r, 1)) lb.add(labels[i].id + '>' + b.id);
    const inner = {x0: labels[i].r.x0 + 1, y0: labels[i].r.y0 + 1, x1: labels[i].r.x1 - 1, y1: labels[i].r.y1 - 1};
    for (const s of segs) if (segHit(s, inner)) lw.add(labels[i].id + '~' + s.w);
  }
  return {labels: labels.length, labelLabel: [...ll], labelBody: [...lb], labelWire: [...lw]};
})()`;

const page = await launchPage({ shots: out }), { ev, wait, cdp } = page, rows = [];
try {
  await page.size?.(1600, 1000);
  for (const { example, tag, file } of files) {
    await page.navigate('/experiments/fast-sim/');
    await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'ready', 60000);
    const { root } = await cdp('DOM.getDocument', { depth: 1 });
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
    await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
    await ev("document.getElementById('file-input').dispatchEvent(new Event('change', {bubbles: true}))");
    await new Promise((r) => setTimeout(r, 2500));
    const m = await ev(MEASURE);
    rows.push({ example, drawing: tag, labels: m.labels, labelLabel: m.labelLabel.length, labelBody: m.labelBody.length, labelWire: m.labelWire.length });
  }
} finally { await page.close(); }
if (process.argv.includes('--json')) console.log(JSON.stringify(rows)); else console.table(rows);
