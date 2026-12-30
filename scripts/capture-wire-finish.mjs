// Captures of the finishing candidate in the real FastSim editor (development only): the same small drawing before and after, for a pair of labels with an
// automatic name (both labels go) and with a name chosen by the user (one stays). Usage: EEVL_CHROME_NO_SANDBOX=1 node scripts/capture-wire-finish.mjs <dir>
import {launchPage} from './lib/browser-page.mjs';
import {finishCandidate} from '../assets/js/editor-tools/wire-cleanup.js';
import {settleDiagram} from '../assets/js/fastsim/netlist-diagram.js';
import {reg, bodyOf, comp, label, wire, doc} from '../tests/helpers/editor-finish-fixtures.mjs';

const dir = process.argv[2] ?? '/tmp/wire-finish-shots';
const pair = (name) => doc([comp('R1', 'resistor', 160, 100), comp('R2', 'resistor', 360, 100), label('L1', name, 230, 50), label('L2', name, 370, 50)],
  [wire('W1', 'R1.n', 'L1.p', [{x: 220, y: 60}]), wire('W2', 'R2.p', 'L2.p', [{x: 360, y: 60}])]);
const cases = [['automatic-name', pair('n1')], ['user-name', pair('Vsense')]];
const page = await launchPage({shots: dir}), {ev, wait} = page;
try {
  await page.size(1100, 760);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  for (const [name, before] of cases) {
    const after = finishCandidate({registry: reg, document: before, bodyOf, settle: (a) => settleDiagram(a)});
    for (const [tag, d] of [['antes', before], ['depois', after.document]]) {
      await ev(`window.__fastSimTest.loadModel({format: 'eevl-fastsim-model', version: 1, diagram: ${JSON.stringify(d)}, netlist: {components: []}}, 'captura'); true`);
      await new Promise((r) => setTimeout(r, 800));
      await ev('window.__fastSimTest.view.fit?.(); true'); await new Promise((r) => setTimeout(r, 400));
      await page.shot(`${name}-${tag}`);
    }
    console.log(name, JSON.stringify(after.applied.map((x) => x.op)), JSON.stringify(after.measures));
  }
} finally { await page.close(); }
