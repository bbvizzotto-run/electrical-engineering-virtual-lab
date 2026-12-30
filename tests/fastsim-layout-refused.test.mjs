// A drawing that breaks a hard rule of the domains (a wire over a shaft) is never installed: the netlist, which is valid, stays and can be simulated, what was
// drawn before is kept, and the error says why (docs/VISUAL-EDITOR.md, "Diagnósticos"). And the adapter only tries another way of drawing after a failure of the drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GridRouter, LayoutError } from '../assets/js/editor/auto-layout.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { runEvlm } from '../assets/js/evlm/run.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { parseExample } from './helpers/fastsim-examples.mjs';
import { makeLoader } from './helpers/harness.mjs';
import { enclosedShaft } from './helpers/enclosed-shaft.mjs';

const dir = mkdtempSync(join(tmpdir(), 'refused-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const parsed = (text) => { const v = evlmView(text, { merge: false }); assert.ok(v.ok, JSON.stringify(v.problems)); return v.model; };

test('first load: the netlist opens without a diagram, the error names the shafts and the parts, and it can be simulated', async () => {
  const v = evlmView(enclosedShaft());
  assert.deepEqual([v.ok, v.canSimulate, v.mode, v.layout.refused, v.model.diagram], [true, true, 'netlist', true, null]);
  assert.equal(v.model.netlist.components.length, 12);
  assert.deepEqual(v.layout.diagnostics.map((d) => [d.code, d.severity, d.where]), [['domain-impossible', 'error', 'model']]);
  const { params } = v.layout.diagnostics[0];
  assert.match(params.details, /\bs\b.*mechanical\/mechanical/); assert.match(params.components, /J1/); assert.match(params.components, /J2/);
  assert.ok(v.sources[v.root][params.components.split(', ')[0]].line > 0, 'the error has a line');
  const r = await runEvlm(enclosedShaft({ volts: 20 }), { run: (m, p) => runModel(m, p, { loader }) });
  assert.ok(r.ok, JSON.stringify(r.problems));
  assert.ok(Math.abs(Array.from(r.signals.i).at(-1) - 2) < 1e-9);
  assert.equal(evlmView(enclosedShaft({ inside: true })).mode, 'generated', 'with J2 in the square it is drawn');
  const free = evlmView(enclosedShaft({ positions: false }));   // a closed chain of shafts cannot be all straight: corners and a notice, no crossing
  assert.equal(free.mode, 'generated'); assert.ok(free.layout.diagnostics.some((d) => d.code === 'shaft-bent')); assert.equal(free.layout.refused, false);
});

test('over a drawing: nothing forbidden is installed, the earlier model is untouched, and a document can keep its text, view and history', () => {
  const doc = createEvlmDocument(enclosedShaft({ inside: true })), before = doc.view, model = JSON.stringify(before.model);
  assert.ok(before.model.diagram.wires.length > 0);
  const merged = mergeTextIntoModel(before.model, parsed(enclosedShaft({ load: true })));
  assert.deepEqual([merged.mode, merged.layout.refused, merged.model.diagram, merged.layout.netsRouted], ['netlist', true, null, 0]);
  assert.ok(merged.warnings.some((w) => /regras por domínio/.test(w)));
  assert.equal(JSON.stringify(before.model), model);

  const refused = doc.setText(enclosedShaft({ load: true }), { accept: (v) => !v.layout.refused });
  assert.equal(refused.layout.refused, true); assert.equal(refused.canSimulate, true);
  assert.equal(doc.view, before); assert.equal(doc.text, enclosedShaft({ inside: true })); assert.equal(doc.canUndo, false);
  // corrected: applied on the drawing that was kept
  const ok = doc.setText(enclosedShaft({ inside: true, volts: 30 }), { accept: (v) => !v.layout.refused });
  assert.equal(doc.view, ok); assert.equal(ok.layout.refused, false); assert.equal(doc.canUndo, true);
  assert.deepEqual(ok.model.diagram.wires, before.model.diagram.wires);
});

test('parts moved by the text take their wires along, as when dragged: kept as the user placed them, and reported', () => {
  const before = evlmView(enclosedShaft({ inside: true })).model, merged = mergeTextIntoModel(before, parsed(enclosedShaft()));
  assert.equal(merged.mode, 'patched');
  assert.deepEqual(merged.layout.diagnostics.map((d) => [d.code, d.severity]), [['moved-rules', 'warning']]);
  assert.match(merged.layout.diagnostics[0].params.components, /J2/);
  assert.deepEqual(mergeTextIntoModel(before, parsed(enclosedShaft({ inside: true, volts: 5 }))).layout.diagnostics, []);
});

test('a defect of the program is not hidden behind another way of drawing, and a failure of the drawing still is replaced', () => {
  const simple = { netlist: { components: [{ id: 'V1', type: 'vdc', params: {}, ports: { p: 'a', n: '0' } }, { id: 'R1', type: 'resistor', params: {}, ports: { p: 'a', n: '0' } }, { id: 'C1', type: 'capacitor', params: {}, ports: { p: 'a', n: '0' } }] } };
  const grouped = parseExample('maquina-rede-falta-rms.evlm').model;   // unifilar: drawn with bundles, and with conventional pins when that fails
  delete grouped.layout; delete grouped.wiring;
  const original = GridRouter.prototype.build;
  const failing = (model, error, times) => {
    let left = times;
    GridRouter.prototype.build = function (...a) { if (left-- > 0) throw error(); return original.apply(this, a); };
    try { return buildDiagram({ model }); } finally { GridRouter.prototype.build = original; }
  };
  for (const [name, model] of [['grid -> pair', simple], ['bundles -> conventional pins', grouped]]) {
    // only the first drawing fails: every later one would work, and would have hidden it
    assert.throws(() => failing(structuredClone(model), () => new TypeError('defect'), 1), { name: 'TypeError', message: 'defect' }, name);
    const r = failing(structuredClone(model), () => new LayoutError('routing', 'no route'), 1);
    assert.ok(r.diagram.wires.length > 0, name); assert.equal(r.diagnostics.some((d) => d.severity === 'error'), false, name);
  }
});

test('the measures of the search are the same on every way out: normal, without priorities, refused', () => {
  const keys = ['expansions', 'defects', 'quality', 'domainViolations', 'bentShafts', 'shaftsOpen', 'namesLost', 'crossings', 'bends', 'length', 'warnings'];
  const refused = buildDiagram({ model: parsed(enclosedShaft()) });
  assert.equal(refused.diagnostics.at(-1).code, 'domain-impossible');
  for (const [name, r] of [['normal', buildDiagram({ model: parsed(enclosedShaft({ inside: true })) })], ['legacy', buildDiagram({ model: parsed(enclosedShaft({ inside: true })), priority: false })], ['refused', refused]]) {
    for (const k of keys) assert.notEqual(r.stats[k], undefined, `${name}: ${k}`);
    assert.ok(Number.isInteger(r.stats.expansions) && r.stats.expansions > 0, `${name}: ${r.stats.expansions}`);
    if (name !== 'legacy') assert.equal(r.stats.domainViolations.length > 0, name === 'refused', name);
  }
});

test('the texts of the refusal exist in the three languages, with the same fields', () => {
  const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const [key, fields] of [['domain-impossible', ['components', 'count', 'details']], ['layout-failed', ['message']], ['moved-rules', ['components', 'count']], ['kept', []], ['undrawn', []], ['runsText', []], ['needsDrawing', []]]) {
    for (const lang of ['pt-BR', 'en', 'es']) assert.deepEqual([...locales[lang][`layout.${key}`].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), fields, `${lang} ${key}`);
  }
});
