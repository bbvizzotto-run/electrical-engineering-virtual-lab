import test from 'node:test';
import assert from 'node:assert/strict';
import {convertLtspiceAscToNetlist} from '../assets/js/editor/domains/ltspice-asc.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {asyOf, op} from './helpers/ltspice-asc.mjs';

// Split from ltspice-asc.test.mjs so that its slowest transient runs can go to different CI groups.

// ---------- Analog Devices parts through EEVL's own simplified models (generic-ic-models.js) ----------
// The .asy texts below are written for these tests (pin names from the datasheets, positions invented); the importer
// reads the real ones from the user's LTspice installation.
const LT8610_PINS = ['SYNC', 'TR/SS', 'RT', 'EN/UV', 'VIN', 'PGND', 'SW', 'BST', 'INTVCC', 'BIAS', 'PG', 'FB', 'GND'].map((name, k) => [0, 16 * k, name]);

test('LT8610 demo-style buck: the user .asy gives the pins and the generic power converter controller (buck) regulates FB to 0.970 V', () => {
  const flags = ['NSYNC', 'ss', 'rt', 'vin', 'vin', '0', 'sw', 'bst', 'intvcc', 'out', 'pg', 'fb', '0'];
  const asc = ['Version 4', 'SHEET 1 880 680', 'SYMBOL PowerProducts\\\\LT8610 0 0 R0', 'SYMATTR InstName U1', 'SYMATTR Value LT8610',
    ...flags.map((f, k) => `FLAG 0 ${16 * k} ${f}`),
    'FLAG 200 0 vin', 'FLAG 200 80 0', 'SYMBOL voltage 200 -16 R0', 'SYMATTR InstName V1', 'SYMATTR Value 12',
    'TEXT 0 400 Left 2 !L1 sw out 4.7u\\nC1 out 0 47u\\nRload out 0 2\\nR1 out fb 1Meg\\nR2 fb 0 412k\\nCss ss 0 10n\\nRrt rt 0 18.2k\\nCb bst sw 0.1u\\nCi intvcc 0 1u',
    'TEXT 0 500 Left 2 !.lib LT8610.sub', 'TEXT 0 530 Left 2 !.tran 1m startup', ''].join('\n');
  assert.throws(() => convertLtspiceAscToNetlist(asc), /simplified model for LT8610.*LT8610\.asy/);
  const converted = convertLtspiceAscToNetlist(asc, {symbols: {'lt8610.asy': asyOf(LT8610_PINS)}});
  assert.match(converted.netlist, /^\* @block XU1 power_controller Vref=0\.97 Ilim=4\.8$/m);
  assert.match(converted.netlist, /^XU1 vin sw fb 0 EEVL_PWRCTRL_BUCK_[0-9A-F]{8}$/m);
  assert.match(converted.netlist, /^\.subckt EEVL_PWRCTRL_BUCK_[0-9A-F]{8} vin sw fb gnd$/m);
  assert.match(converted.netlist, /^RXU1_BST bst 0 1G$/m);
  assert.doesNotMatch(converted.netlist, /LT8610\.sub/);
  assert.ok(converted.warnings.some((w) => /not the manufacturer's model/.test(w)));
  const parsed = parseNetlistText(converted.netlist, {keepNodeNames: true});
  assert.ok(parsed.ok, JSON.stringify(parsed.diagnostics));
  assert.deepEqual(parsed.state.components.filter((c) => c.type === 'power_controller').map((c) => [c.id, c.params.kind, c.params.Vref]), [['XU1', 'buck', 0.97]]);
  const v = op(converted.netlist), target = 0.97 * (1 + 1e6 / 412e3);
  assert.ok(Math.abs(v.out - target) / target < 2e-3, `v(out) = ${v.out}, divider target ${target}`);
  assert.ok(Math.abs(v.fb - 0.97) < 2e-3);
});
