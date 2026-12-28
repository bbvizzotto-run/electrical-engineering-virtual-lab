// Cor por nível de tensão nas Regiões SEP (assets/js/editor/voltage-levels.js): níveis distintos, índice por rede, cinza sem base e legenda em kV.
import test from 'node:test';
import assert from 'node:assert/strict';
import {voltageLevels, levelIndex, levelAttr, regionVoltageColors, LEVEL_COLORS} from '../assets/js/editor/voltage-levels.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';

test('níveis: tensões distintas, da maior para a menor, e tolerância de 0,5 %', () => {
  const levels = voltageLevels([13800, 230000, 230500, 138000, 0, NaN, -1]);
  assert.deepEqual(levels.map((l) => l.Vb), [230500, 138000, 13800]);
  assert.deepEqual(levels.map((l) => l.index), [0, 1, 2]);
  assert.equal(levelIndex(levels, 230000), 0); assert.equal(levelIndex(levels, 13800), 2); assert.equal(levelIndex(levels, 69000), null); assert.equal(levelIndex(levels, undefined), null);
});

test('atributo do tema: índice, repetição acima do número de cores e cinza sem tensão', () => {
  assert.equal(levelAttr(0), '0'); assert.equal(levelAttr(LEVEL_COLORS), '0'); assert.equal(levelAttr(LEVEL_COLORS + 3), '3'); assert.equal(levelAttr(null), 'none');
});

test('região: cada rede ganha o nível da sua tensão, cada lado do transformador a sua cor, e a rede sem base fica cinza', () => {
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, members: ['G1', 'T1', 'L1', 'X1'], units: {voltage: 'kV'}}).region;
  const nets = [{id: 'n1', ports: [{componentId: 'G1', portId: 'S'}, {componentId: 'T1', portId: 'H'}]},
    {id: 'n2', ports: [{componentId: 'T1', portId: 'X'}, {componentId: 'L1', portId: 'P'}]},
    {id: 'n3', ports: [{componentId: 'L1', portId: 'Q'}, {componentId: 'X1', portId: 'P'}]},
    {id: 'fora', ports: [{componentId: 'Z', portId: 'P'}]}];
  const volts = {'G1.S': 230000, 'T1.H': 230000, 'T1.X': 13800, 'L1.P': 13800};
  const plan = regionVoltageColors(region, nets, (c, p) => volts[`${c}.${p}`] ?? null);
  assert.deepEqual([...plan.nets], [['n1', 0], ['n2', 1], ['n3', null]]);   // a rede de fora da região não entra
  assert.deepEqual(plan.legend.map((l) => [l.index, l.text]), [[0, '230 kV'], [1, '13.8 kV']]);
  assert.equal(plan.hasNone, true);
  assert.equal(regionVoltageColors({...region, units: {...region.units, voltage: 'V'}}, nets, (c, p) => volts[`${c}.${p}`] ?? null).legend[0].text, '230000 V');
});

test('sem nenhuma tensão conhecida não há nível: o desenho fica como estava', () => {
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, members: ['G1']}).region;
  const plan = regionVoltageColors(region, [{id: 'n1', ports: [{componentId: 'G1', portId: 'S'}]}], () => null);
  assert.deepEqual(plan.levels, []); assert.equal(plan.legend.length, 0);
});

test('o padrão da região liga a cor, e `voltageColors: false` a desliga', () => {
  assert.equal(normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}}).region.voltageColors, true);
  assert.equal(normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, voltageColors: false}).region.voltageColors, false);
});
