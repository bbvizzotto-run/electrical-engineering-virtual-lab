// Símbolo de um submodelo, S2a (docs/COMPONENTES-PERSONALIZADOS.md, 3.3 e 4.2): cores por papel, desenho com `when=` e pino em lugar escrito.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { createDocument, emptyState } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry, deriveSubSpec, reconcileModel } from '../assets/js/fastsim/submodel.js';
import { sizedSubSpec } from '../assets/js/editor/domains/fastsim-display-areas.js';
import { flattenModel } from '../assets/js/fastsim/model.js';
import { externalFromState, movePin, symbolDocument } from '../assets/js/evlm/symbol-edit.js';

const EXT = `external\nsymbol = box(width=100, height=80, label='Conv')\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', y=50)\nL1 = line(points=[10 20; 30 20], color='muted')\nC1 = circle(points=[40 30; 60 50], color='accent', fill='fill')\nN1 = note(text='buck', x=40, y=60, when=tipo == 'buck')\nN2 = note(text='boost', x=40, y=60, color='muted', when=tipo == 'boost')\nend\n`;
const model = (ext = EXT, inst = "X = conv(vi=a, ref=gnd, vo=o)") => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\n${inst}\nR1 = resistor(p=o, n=gnd, R=1)\nend\nmodel conv\nports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nparameters\ntipo = param('buck', choices=['buck', 'boost'])\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n${ext}end\nend\n`;
const sub = (text = model()) => evlmView(text, { lang: 'pt-BR' }).model.submodels.conv;

test('papel da cor, preenchimento e condição chegam ao símbolo; o texto escrito de volta é o mesmo', () => {
  const v = evlmView(model(), { lang: 'pt-BR' }), s = v.model.submodels.conv.external;
  assert.deepEqual(v.problems.validation, []);
  const [L1, C1, N1, N2] = s.symbol.drawings;
  assert.deepEqual([L1.tone, 'color' in L1.params, C1.tone, C1.fillTone, C1.params.fill], ['muted', false, 'accent', true, 'none']);
  assert.deepEqual([N1.when, N1.tone, N2.when, N2.tone], ["tipo == 'buck'", undefined, "tipo == 'boost'", 'muted']);
  assert.deepEqual(s.ports.find((p) => p.id === 'vo'), { id: 'vo', side: 'r', at: 50 });
  const printed = printEvlmModel(v.model).text;
  for (const l of ["vo = pin(side=right, y=50)", "color='muted'", "color='accent', fill='fill'", "when=tipo == 'buck'", "when=tipo == 'boost'"]) assert.ok(printed.includes(l), `${l} in\n${printed}`);
  assert.deepEqual(evlmView(printed, { lang: 'pt-BR' }).model.submodels.conv.external, s);   // ida e volta
});

test('cada instância mostra os desenhos do seu tipo; o símbolo não muda a netlist', () => {
  const spec = deriveSubSpec('conv', sub()), ids = (p) => sizedSubSpec(spec, p).drawings.map((d) => d.id);
  assert.deepEqual(ids({}), ['L1', 'C1', 'N1']);
  assert.deepEqual(ids({ tipo: "'boost'" }), ['L1', 'C1', 'N2']);
  const flat = (t) => flattenModel(evlmView(t).model).components.map((c) => [c.type, c.id]);
  assert.deepEqual(flat(model()), flat(model(EXT.replace(/\n(L1|C1|N1|N2) = [^\n]+/g, ''))));
});

test('pino no lugar escrito: na grade, o bloco cresce até ele, os outros não esbarram; fora da grade, aviso W211', () => {
  const at = (p, id) => p.ports.find((q) => q.id === id).offset;
  assert.deepEqual(at(deriveSubSpec('conv', sub()), 'vo'), { x: 100, y: 50 });
  const low = deriveSubSpec('conv', sub(model(EXT.replace('symbol = box(width=100, height=80, ', 'symbol = box(').replace("vo = pin(side='right', y=50)", "vo = pin(side='right', y=110)"))));
  assert.deepEqual([at(low, 'vo').y, low.H], [110, 140]);
  const both = deriveSubSpec('conv', sub(model(EXT.replace("ref = pin(side='left', order=2)", "ref = pin(side='left', y=20)"))));
  assert.deepEqual([at(both, 'ref').y, at(both, 'vi').y], [20, 40]);
  const v = evlmView(model(EXT.replace('y=50', 'y=55')), { lang: 'pt-BR' });
  assert.equal(v.model.submodels.conv.external.ports.find((p) => p.id === 'vo').at, undefined);
  assert.match(JSON.stringify(v.problems.validation), /W211.*vo\.y|vo\.y.*W211/s);
  // dois pinos escritos no mesmo ponto, ou a menos de 20 px: o segundo volta à ordem, com W211, e cada pino tem o seu ponto
  for (const y of [20, 30]) {
    const two = evlmView(model(EXT.replace("vi = pin(side='left', order=1)", "vi = pin(side='left', y=20)").replace("ref = pin(side='left', order=2)", `ref = pin(side='left', y=${y})`)), { lang: 'pt-BR' });
    assert.match(JSON.stringify(two.problems.validation), /ref\.y/, `y=${y}`);
    const p = deriveSubSpec('conv', two.model.submodels.conv).ports, pts = p.map((q) => `${q.offset.x},${q.offset.y}`);
    assert.equal(new Set(pts).size, pts.length, `distinct points ${pts}`);
    assert.deepEqual([p.find((q) => q.id === 'vi').offset.y, p.find((q) => q.id === 'ref').offset.y], [20, 40]);
  }
  const apart = evlmView(model(EXT.replace("vi = pin(side='left', order=1)", "vi = pin(side='left', y=20)").replace("ref = pin(side='left', order=2)", "ref = pin(side='left', y=40)")), { lang: 'pt-BR' });
  assert.doesNotMatch(JSON.stringify(apart.problems.validation), /ref\.y/, '20 px apart is fine');
  const otherSide = evlmView(model(EXT.replace("vi = pin(side='left', order=1)", "vi = pin(side='left', y=50)")), { lang: 'pt-BR' });
  assert.doesNotMatch(JSON.stringify(otherSide.problems.validation), /W211/, 'the same place on another side is another point');
  const bad = evlmView(model(EXT.replace("when=tipo == 'buck'", "when=tpo == 'buck'")), { lang: 'pt-BR' });
  assert.ok(bad.problems.validation.some((p) => p.code === 'E106'), 'a condition names a parameter of the model');
});

test('no Canvas do símbolo, mover um desenho mantém a condição e o papel; mover outro pino mantém o lugar escrito', () => {
  const doc = createEvlmDocument(model(), { lang: 'pt-BR' }), edited = structuredClone(doc.view.model), s = edited.submodels.conv, registry = createFastSimRegistry();
  const canvas = createDocument({ domain: 'fastsim', registry }), stack = createCommandStack(canvas);
  stack.applyState(symbolDocument(s.external, emptyState('fastsim')), 'open');
  const moved = structuredClone(canvas.state);
  for (const c of moved.components) c.position = { x: c.position.x + 10, y: c.position.y };
  stack.applyState(moved, 'move');
  s.external = externalFromState(canvas.state, s.external, ['vi', 'ref', 'vo']);
  const d = Object.fromEntries(s.external.symbol.drawings.map((x) => [x.id, x]));
  assert.deepEqual([d.L1.tone, d.C1.tone, d.C1.fillTone, d.N1.when, d.N2.tone], ['muted', 'accent', true, "tipo == 'buck'", 'muted']);
  // outra cor escolhida no Canvas: o papel sai
  const recolor = structuredClone(canvas.state); recolor.components.find((c) => c.id === 'L1').params.color = '#ff0000';
  stack.applyState(recolor, 'color');
  assert.equal(externalFromState(canvas.state, s.external, ['vi', 'ref', 'vo']).symbol.drawings.find((x) => x.id === 'L1').tone, undefined);
  // um pino arrastado vai pela ordem; o pino com lugar escrito fica nele
  const placed = deriveSubSpec('conv', s).ports, ports = movePin(placed, 'ref', 'l', 20, s.external.ports);
  assert.deepEqual(ports.find((p) => p.id === 'vo'), { id: 'vo', side: 'r', order: 0, at: 50 });
  assert.equal(ports.find((p) => p.id === 'ref').at, undefined);
  s.external.ports = movePin(placed, 'vo', 'r', 20, s.external.ports);
  reconcileModel(edited); applyDiagram(doc, edited, doc.view.viewRevision);
  assert.match(doc.text, /vo = pin\(side='?right'?, order=1\)/);
  assert.match(doc.text, /L1 = line\([^\n]*color='muted'/);
});
