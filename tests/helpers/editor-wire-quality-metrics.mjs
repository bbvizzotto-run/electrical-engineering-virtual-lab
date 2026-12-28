// Shared measurements for the Spice wire-quality checks, including the expensive from-scratch layout.
import { createRegistry } from '../../assets/js/editor/document.js';
import { analogDomain } from '../../assets/js/editor/domains/analog.js';
import { parseNetlistText, symbolBodyBox } from '../../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../../experiments/circuit-editor/examples.js';
import { analyzeWires } from '../../assets/js/editor/wire-quality.js';

const reg = createRegistry([analogDomain]);
const spice = (id, text = EXAMPLES.find((e) => e.id === id).text) => parseNetlistText(text, { keepNodeNames: true }).state;
const spiceReport = (state) => analyzeWires(state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) });
const counts = (a) => ({ throughBody: a.throughBody.length, uTurns: a.uTurns.length, crossings: a.crossings.length, crossingsNearPin: a.crossingsNearPin.length, pinsOnWire: a.pinsOnWire.length, overlaps: a.overlaps.length, bends: a.bends, length: a.length });

// REQUIRED criteria: no ceilings, no tolerance. Every Spice example must have none of these (a hop next to a pin or a junction counts as a defect, it reads as a connection).
const REQUIRED = ['throughBody', 'pinsOnWire', 'overlaps', 'crossingsNearPin'];

export { spice, spiceReport, counts, REQUIRED };
