#!/usr/bin/env node
// Real-browser measurement of text collisions on the canvas (docs/VISUAL-EDITOR.md, "Validação visual e desempenho").
// For each FastSim example it regenerates the layout (dev-mode tool, temporary copy), writes the published, conventional and hierarchical drawings as .evlm
// files, loads each one in the app (headless Chrome), waits until the canvas shows exactly that drawing (component ids and positions, wire ids) and counts,
// from the real boxes, DISTINCT pairs: text/text, text/body, text/wire. A text is every `text.eev-label` (each line of a component, net names, link labels,
// which carry `data-owners`) and every formula group (`g.eev-label-math`); a text never counts against the body of its own component(s).
// The wires are the SVG paths as drawn, sampled along their real length (arcs of crossing hops included, element transforms applied).
// A drawing that does not open (refused file, timeout) is an ERROR row and a non-zero exit code, never zero collisions.
// Needs a Chrome: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 (see scripts/lib/browser-page.mjs). Not part of the tests.
// Usage: node scripts/measure-canvas-text.mjs [--only name,name] [--out dir] [--json] [--selftest]   (--selftest: only the controls: hop arc, late load, refused file)
import { mkdirSync, mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchPage } from './lib/browser-page.mjs';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { regenerateLayout } from '../assets/js/fastsim/layout-regeneration.js';
import { exampleText, printEvlmModel } from '../tests/helpers/fastsim-examples.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const only = arg('only', '') ? arg('only').split(',') : null, out = arg('out', mkdtempSync(join(tmpdir(), 'eevl-text-')));
mkdirSync(out, { recursive: true });
const names = readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).filter((f) => /\.(evlm|json)$/.test(f) && (!only || only.some((o) => f.includes(o)))).sort();

const files = [];
// artwork (regions, drawings, annotations) is not drawn as a component body: the canvas has no `.eev-comps > g[data-id]` for it
const isArtwork = (registry, c) => { const t = registry.getType(c.type); return !!(t?.drawing || t?.annotation || t?.region); };
const expectedOf = (d, registry) => ({ comps: Object.fromEntries(d.components.filter((c) => !isArtwork(registry, c)).map((c) => [c.id, c.position])), wires: d.wires.map((w) => w.id).sort() });
const put = (dir, base, tag, model, diagram) => {
  const registry = createFastSimRegistry(model.submodels ?? {});
  if (!diagram) return;
  const m = { ...model, diagram }; delete m.netlist;
  const f = join(dir, `${base}-${tag}.evlm`); writeFileSync(f, printEvlmModel(m).text);
  files.push({ example: base, tag, file: f, expected: expectedOf(diagram, registry) });
};
if (!process.argv.includes('--selftest')) for (const n of names) {
  try {
    const model = evlmView(exampleText(n), { lang: 'en' }).model, r = regenerateLayout(model), base = n.replace(/\.(evlm|json)$/, '');
    put(out, base, 'published', model, model.diagram); put(out, base, 'conventional', model, r.profiles?.conventional?.diagram); put(out, base, 'hierarchical', model, r.profiles?.hierarchical?.diagram);
  } catch (e) { console.error(n, 'skipped:', String(e.message).slice(0, 80)); }
}

/** Page function: collisions among the texts, the bodies and the sampled wires of `svg`. */
const MEASURE = `((svg) => {
  const R = (e) => { const b = e.getBoundingClientRect(); return {x0: b.left, y0: b.top, x1: b.right, y1: b.bottom}; };
  const hit = (a, b, p = 0) => a.x0 + p < b.x1 && b.x0 + p < a.x1 && a.y0 + p < b.y1 && b.y0 + p < a.y1;
  const seen = new Map(), key = (e) => { const o = e.dataset.owner ?? e.dataset.owners ?? '?', k = (seen.get(o) ?? 0) + 1; seen.set(o, k); return o + '#' + k; };
  const kind = (e) => e.matches('.eev-label-math') ? 'formula' : e.matches('.eev-link-label') ? 'link' : 'text';
  const texts = [...svg.querySelectorAll('text.eev-label, g.eev-label-math')].filter((t) => (t.textContent ?? '').trim() || t.matches('.eev-label-math'))
    .map((t) => ({id: key(t), kind: kind(t), owners: (t.dataset.owners ?? t.dataset.owner ?? '').split(' ').filter(Boolean), r: R(t)})).filter((t) => t.r.x1 > t.r.x0 && t.r.y1 > t.r.y0);
  const bodies = [...svg.querySelectorAll('.eev-comps > g[data-id]')].map((g) => ({id: g.dataset.id, r: R(g)}));
  const pts = [], STEP = 2;   // wires as drawn: sampled by length, in screen coordinates (own transform included), so arcs of hops are real arcs
  for (const w of svg.querySelectorAll('path.eev-wire')) {
    const m = w.getScreenCTM(), L = w.getTotalLength(), line = [];
    for (let l = 0; l <= L + 1e-6; l += STEP) { const p = w.getPointAtLength(Math.min(l, L)); line.push({x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f}); }
    for (let i = 1; i < line.length; i++) pts.push({w: w.dataset.id, a: line[i - 1], b: line[i]});
  }
  const segHit = (s, r) => { const x0 = Math.min(s.a.x, s.b.x), x1 = Math.max(s.a.x, s.b.x), y0 = Math.min(s.a.y, s.b.y), y1 = Math.max(s.a.y, s.b.y); return x0 < r.x1 && r.x0 < x1 && y0 < r.y1 && r.y0 < y1; };
  const tt = new Set(), tb = new Set(), tw = new Set();
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) if (hit(texts[i].r, texts[j].r, 1)) tt.add([texts[i].id, texts[j].id].sort().join('/'));
    for (const b of bodies) if (!texts[i].owners.includes(b.id) && hit(texts[i].r, b.r, 1)) tb.add(texts[i].id + '>' + b.id);
    const inner = {x0: texts[i].r.x0 + 1, y0: texts[i].r.y0 + 1, x1: texts[i].r.x1 - 1, y1: texts[i].r.y1 - 1};
    for (const s of pts) if (segHit(s, inner)) tw.add(texts[i].id + '~' + s.w);
  }
  const by = (k) => texts.filter((t) => t.kind === k).length;
  return {texts: texts.length, plain: by('text'), links: by('link'), formulas: by('formula'), textText: [...tt], textBody: [...tb], textWire: [...tw]};
})`;
/** What the canvas shows now, to compare with the drawing that was asked for. */
const SHOWN = `(() => {
  const svg = document.querySelector('#canvas svg'); if (!svg) return null;
  return {comps: Object.fromEntries([...svg.querySelectorAll('.eev-comps > g[data-id]')].map((g) => [g.dataset.id, g.getAttribute('transform') ?? ''])),
    wires: [...svg.querySelectorAll('path.eev-wire')].map((w) => w.dataset.id).sort()};
})()`;
const sameDrawing = (shown, exp) => {
  if (!shown) return false;
  const ids = Object.keys(exp.comps).sort();
  if (JSON.stringify(Object.keys(shown.comps).sort()) !== JSON.stringify(ids)) return false;
  if (JSON.stringify(shown.wires) !== JSON.stringify(exp.wires)) return false;
  return ids.every((id) => { const t = shown.comps[id], {x, y} = exp.comps[id]; return t.includes(String(x)) && t.includes(String(y)); });
};

const page = await launchPage({ shots: out }), { ev, wait, cdp } = page, rows = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Opens `file` in a fresh page and returns when the canvas shows `expected`; throws (timeout) if it never does. `delay`: the file is handed to the app that many ms later. */
async function open(file, expected, { delay = 0, timeout = 30000 } = {}) {
  await page.navigate('/experiments/fast-sim/');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'ready', 60000);
  const { root } = await cdp('DOM.getDocument', { depth: 1 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#file-input' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  if (delay) await sleep(delay);
  await ev("document.getElementById('file-input').dispatchEvent(new Event('change', {bubbles: true}))");
  const t0 = Date.now();
  for (;;) {
    if (sameDrawing(await ev(SHOWN), expected)) return;
    if (Date.now() - t0 > timeout) throw new Error('the canvas never showed the requested drawing (refused file or timeout)');
    await sleep(100);
  }
}

/** Controls of the instrument itself (see the header). */
async function selfTest() {
  const bad = [];
  await page.navigate('/experiments/fast-sim/');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'ready', 60000);
  // a wire with a crossing hop (`A5,5 0 0 1 50,55`: the radius is not a point), texts over the arc, over the fake point (5,5), and far away
  const r = await ev(`(() => {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', 400); svg.setAttribute('height', 200); svg.style.cssText = 'position:fixed;left:0;top:0;background:#fff';
    const mk = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); return e; };
    const wires = mk('g', {class: 'eev-wires'}); const w = document.createElementNS(NS, 'path'); for (const [k, v] of Object.entries({class: 'eev-wire', 'data-id': 'W1', d: 'M0,100 L95,100 A5,5 0 0 1 105,100 L200,100', fill: 'none', stroke: '#000'})) w.setAttribute(k, v); wires.append(w); svg.append(wires);
    const place = (id, x, y) => mk('text', {class: 'eev-label', 'data-owner': id, x, y}, 'XX');
    place('onArc', 97, 95); place('fakePoint', 3, 12); place('far', 300, 150);
    document.body.append(svg);
    const out = ${MEASURE}(svg); svg.remove(); return out;
  })()`);
  const wireHit = (id) => r.textWire.some((k) => k.startsWith(id + '#'));
  if (!wireHit('onArc')) bad.push('positive control: a text over the arc of a hop must touch the wire');
  if (wireHit('fakePoint')) bad.push('negative control: the radius of an arc is not a wire point');
  if (wireHit('far')) bad.push('negative control: a text far from the wire must not touch it');
  // a late load must be waited for; a refused file must be an error, never a measurement
  const tmp = mkdtempSync(join(tmpdir(), 'eevl-text-self-'));
  const sample = readdirSync(new URL('../experiments/fast-sim/examples/', import.meta.url)).find((f) => f.startsWith('rl-pi') && /\.(evlm|json)$/.test(f));
  const model = evlmView(exampleText(sample), { lang: 'en' }).model;
  put(tmp, 'late', 'published', model, model.diagram);
  const late = files.pop();
  try { await open(late.file, late.expected, { delay: 3000 }); } catch (e) { bad.push(`late load not waited for: ${e.message}`); }
  const refused = join(tmp, 'garbage.evlm'); writeFileSync(refused, 'this is not a model\n');
  let refusedThrew = false;
  try { await open(refused, late.expected, { timeout: 4000 }); } catch { refusedThrew = true; }
  if (!refusedThrew) bad.push('a refused file was reported as opened');
  return bad;
}

let failed = false;
try {
  await page.size?.(1600, 1000);
  const bad = await selfTest();
  if (bad.length) { console.error('instrument controls FAILED:\n- ' + bad.join('\n- ')); failed = true; }
  else if (process.argv.includes('--selftest')) console.log('instrument controls passed: hop arc (positive/negative), late load, refused file');
  if (!failed) for (const { example, tag, file, expected } of files) {
    try {
      await open(file, expected);
      const m = await ev(`${MEASURE}(document.querySelector('#canvas svg'))`);
      rows.push({ example, drawing: tag, texts: m.texts, links: m.links, formulas: m.formulas, textText: m.textText.length, textBody: m.textBody.length, textWire: m.textWire.length });
    } catch (e) { failed = true; rows.push({ example, drawing: tag, error: e.message }); }
  }
} finally { await page.close(); }
if (process.argv.includes('--json')) console.log(JSON.stringify(rows)); else if (rows.length) console.table(rows);
if (failed) process.exitCode = 1;
