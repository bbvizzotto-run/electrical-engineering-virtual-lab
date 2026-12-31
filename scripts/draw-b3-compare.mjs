// B3 evidence (docs/BARRAMENTOS-PLANO.md): the stored hand-made drawing of inverter-motor, the regenerated one (effective result) side by side as SVG.
// Usage: node scripts/draw-b3-compare.mjs <outDir>
import {readFileSync, writeFileSync} from 'node:fs';
import {fromJSON} from '../assets/js/editor/document.js';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {regenerateLayout} from '../assets/js/fastsim/layout-regeneration.js';
import {drawStateSvg} from './draw-diagram-svg.mjs';

const out = process.argv[2] ?? '.';
const model = JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/inverter-motor.json', import.meta.url), 'utf8'));
const reg = createFastSimRegistry(model.submodels ?? {}), regen = regenerateLayout(model, {}).profiles.conventional;
const power = (st) => { const ids = st.components.filter((c) => /^(Q|D|HS|TSN|VM|AM|L|C|V)\d*$/.test(c.id) || c.id.startsWith('Q')); return ids; };
for (const [name, diagram, title] of [['handmade', model.diagram, 'inverter-motor: stored (hand-made)'], ['regenerated', regen.diagram, 'inverter-motor: regenerated (conventional, effective)']]) {
  const {state} = fromJSON(diagram, reg);
  writeFileSync(`${out}/b3-inverter-motor-${name}.svg`, drawStateSvg(state, reg, {title}));
}
console.log(JSON.stringify({regenerated: {crossings: regen.metrics.crossings, bends: regen.metrics.bends, wires: regen.metrics.wires, labels: regen.metrics.byClass.labels}, topologyTrial: regen.topologyTrial}));
