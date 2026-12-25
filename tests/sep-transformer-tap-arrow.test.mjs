// Seta de relação variável no símbolo do transformador trifásico: `tap` diferente de 1 ou comutador (OLTC) da região. E todo item da paleta da SEP tem rótulo nos três idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {SEP_COMPAT} from '../assets/js/editor/regions.js';

const reg = createFastSimRegistry(), defaults = (type) => Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default]));
const dom = {createElementNS: (ns, tag) => { const a = {}; return {tag, a, children: [], setAttribute(k, v) { a[k] = v; }, appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); }, set textContent(v) { this.text = v; }}; }};
const arrows = (params, region = null) => fastsimSymbolRenderer({id: 'T1', type: 'transformer3ph', params: {...defaults('transformer3ph'), ...params}, rotation: 0, mirror: false}, {document: dom, region}).node.children.filter((q) => q.a.class === 'fs-tap-arrow').length;
const STYLES = [[{view: 'uni'}, 1], [{view: 'uni', windings: '3'}, 1], [{windings: '3'}, 1], [{symbolStyle: 'circles'}, 1], [{}, 3], [{phases: 'AB'}, 2], [{phases: 'B'}, 1]];

test('a seta aparece em todas as variantes do símbolo só com tap variável', () => {
  for (const [style, n] of STYLES) {
    for (const tap of ['1', '1.0', '', undefined]) assert.equal(arrows({...style, tap}), 0, JSON.stringify([style, tap]));
    for (const tap of ['1.05', '0.95', 'k_tap']) assert.equal(arrows({...style, tap}), n, JSON.stringify([style, tap]));
  }
});

test('um OLTC da região põe a seta só no transformador que ele cita', () => {
  const region = (rms_oltcs) => regionsOfState({components: [{id: 'S', type: 'sep_region', position: {x: 0, y: 0}, params: {...defaults('sep_region'), analysis: 'rms-dynamics', rms_oltcs}}]}).regions[0];
  // dentro da região o perfil por fase é desenhado com os dois círculos do catálogo: uma seta em qualquer variante
  for (const [style] of STYLES) { assert.equal(arrows(style, region('OLTC1: transformer=T1 vref=1.0')), 1); assert.equal(arrows({...style, tap: '1.05'}, region('')), 1); assert.equal(arrows(style, region('OLTC1: transformer=T2 vref=1.0')), 0); assert.equal(arrows(style, region('')), 0); }
});

test('todo item da paleta da SEP tem rótulo em português, inglês e espanhol', () => {
  const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const it of SEP_COMPAT) assert.ok(locales[lang][`sep.item.${it.id}`], `${lang} ${it.id}`);
});
