// Símbolo de um submodelo, S2b (docs/COMPONENTES-PERSONALIZADOS.md, 3.3 e 4.2): `glyph` (símbolo de um componente do catálogo dentro do bloco) e texto com `{parâmetro}`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { createDocument, emptyState } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry, reconcileModel } from '../assets/js/fastsim/submodel.js';
import { flattenModel } from '../assets/js/fastsim/model.js';
import { externalFromState, symbolDocument, symbolRefusal } from '../assets/js/evlm/symbol-edit.js';

const EXT = `external\nsymbol = box(width=120, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nS = glyph('igbt', x=30, y=10)\nD = glyph('diode', x=60, y=30, rot=90, color='muted', when=tipo == 'boost')\nN1 = note(text='$f_{s}$ = {fsw}', x=30, y=60)\nend\n`;
const model = (ext = EXT) => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = conv(vi=a, ref=gnd, vo=o)\nR1 = resistor(p=o, n=gnd, R=1)\nend\nmodel conv\nports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nparameters\ntipo = param('buck', choices=['buck', 'boost'])\nfsw = param(20e3, unit='Hz')\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n${ext}end\nend\n`;

test('glyph chega ao símbolo e o texto escrito de volta é o mesmo; o símbolo não muda a netlist', () => {
  const v = evlmView(model(), { lang: 'pt-BR' }), d = v.model.submodels.conv.external.symbol.drawings;
  assert.deepEqual(v.problems.validation, []);
  assert.deepEqual(d.map((x) => [x.id, x.type, x.glyph ?? null]), [['S', 'glyph', 'igbt'], ['D', 'glyph', 'diode'], ['N1', 'note', null]]);
  assert.deepEqual([d[0].position, d[1].rotation, d[1].tone, d[1].when], [{ x: 30, y: 10 }, 90, 'muted', "tipo == 'boost'"]);
  const printed = printEvlmModel(v.model).text;
  assert.ok(printed.includes("S = glyph('igbt', x=30, y=10)"), printed);
  assert.ok(printed.includes("D = glyph('diode', x=60, y=30, rot=90, color='muted', when=tipo == 'boost')"), printed);
  assert.deepEqual(evlmView(printed, { lang: 'pt-BR' }).model.submodels.conv.external, v.model.submodels.conv.external);
  const flat = (t) => flattenModel(evlmView(t).model).components.map((c) => [c.type, c.id]);
  assert.deepEqual(flat(model()), flat(model(EXT.replace(/\n(S|D) = glyph[^\n]+/g, ''))));
});

test('glyph de tipo que não existe, que não é símbolo, girado fora de 90° ou fora do bloco: W211, e o resto fica', () => {
  for (const bad of ["glyph('nada', x=0)", "glyph('note')", "glyph('sep_region')", "glyph('igbt', rot=45)", "glyph('igbt', x=5000)", "glyph('igbt', color='roxo')", "glyph('igbt', x=500)", "glyph('igbt', x=-30)", "glyph('igbt', y=81)"]) {
    const v = evlmView(model(EXT.replace("glyph('igbt', x=30, y=10)", bad)), { lang: 'pt-BR' });
    assert.match(JSON.stringify(v.problems.validation), /W211[^]*\bS\b|\bS\b[^]*W211/, bad);
    assert.deepEqual(v.model.submodels.conv.external.symbol.drawings.map((x) => x.id), ['D', 'N1'], bad);
  }
});

test('o canto do glyph no limite do bloco vale (x=120, y=80 num bloco de 120 x 80)', () => {
  const v = evlmView(model(EXT.replace("glyph('igbt', x=30, y=10)", "glyph('igbt', x=120, y=80)")), { lang: 'pt-BR' });
  assert.doesNotMatch(JSON.stringify(v.problems.validation), /W211/);
});

test('o limite de 200 conta os glyphs: no Canvas do símbolo não se passa dele, e nada some na ida e volta', () => {
  const notes = (n) => Array.from({ length: n }, (_, i) => `T${i} = note(text='t', x=${i % 100}, y=40)`).join('\n');
  const ext = (n) => `external\nsymbol = box(width=120, height=80)\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nS = glyph('igbt', x=30, y=10)\n${notes(n)}\nend\n`;
  const doc = createEvlmDocument(model(ext(199)), { lang: 'pt-BR' }), s = structuredClone(doc.view.model).submodels.conv;
  assert.equal(s.external.symbol.drawings.length, 200);
  const state = symbolDocument(s.external, emptyState('fastsim'));
  assert.equal(symbolRefusal(state, state), null, 'at the limit');
  const more = { ...state, components: [...state.components, { ...state.components[0], id: 'T999' }] };
  assert.equal(symbolRefusal(more, state), 'sym.full', 'one more drawing is refused');
  const fewer = { ...state, components: state.components.slice(1) };
  assert.equal(symbolRefusal(fewer, state), null, 'one less is fine');
  const back = externalFromState(state, s.external, ['vi', 'ref', 'vo']);
  assert.equal(back.symbol.drawings.length, 200);
  assert.deepEqual(evlmView(model(ext(199)), { lang: 'pt-BR' }).problems.validation.filter((p) => p.code === 'W211'), []);
});

test('no Canvas do símbolo o glyph não é editado e fica como estava, embaixo dos desenhos', () => {
  const doc = createEvlmDocument(model(), { lang: 'pt-BR' }), edited = structuredClone(doc.view.model), s = edited.submodels.conv;
  const canvas = createDocument({ domain: 'fastsim', registry: createFastSimRegistry() }), stack = createCommandStack(canvas);
  stack.applyState(symbolDocument(s.external, emptyState('fastsim')), 'open');
  assert.deepEqual(canvas.state.components.map((c) => c.id), ['N1']);
  const moved = structuredClone(canvas.state); moved.components[0].position = { x: 40, y: 60 };
  stack.applyState(moved, 'move');
  s.external = externalFromState(canvas.state, s.external, ['vi', 'ref', 'vo']);
  assert.deepEqual(s.external.symbol.drawings.map((x) => [x.id, x.type]), [['S', 'glyph'], ['D', 'glyph'], ['N1', 'note']]);
  assert.equal(s.external.symbol.drawings[1].when, "tipo == 'boost'");
  reconcileModel(edited); applyDiagram(doc, edited, doc.view.viewRevision);
  assert.match(doc.text, /S = glyph\('igbt', x=30, y=10\)/);
  assert.match(doc.text, /N1 = note\([^\n]*x=40, y=60/);
});
