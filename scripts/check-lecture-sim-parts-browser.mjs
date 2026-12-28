// Real-browser check: parts of one FastSim simulation in the slides of the Lecture (assets/js/lecture/sim.js, docs/LESSON-START.md).
// The lesson keeps the simulation once; its circuit is on one slide, its figure and its workspace on another. In the editor the
// teacher prepares the start in FastSim (setup=1) and saves it; a new part comes from the properties, with the rows of the workspace
// chosen there. The saved file reads back the same. In the presentation each part opens in its frame, one after another, with the
// start of the lesson and the graph on the screen, without simulating, and all the parts share one group. The circuit part can become its
// static drawing, a vector image that keeps the simulation, and go back.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-lecture-sim-parts-browser.mjs
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeLecture } from '../assets/js/lecture/document.js';
import { lectureSimPartContent, lectureSimulationStart } from '../assets/js/lecture/sim.js';
import { launchPage } from './lib/browser-page.mjs';

const repository = new URL('../', import.meta.url);
const artifacts = fileURLToPath(new URL('artifacts/', repository));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-sim-parts-'));
const model = await readFile(new URL('experiments/fast-sim/examples/anti-windup.evlm', repository), 'utf8');
const box = (x, y, width, height) => ({ x, y, width, height, layer: 0 });
// As the Files tab leaves it: the simulation with only its model, its circuit on the first slide, and a figure on the second.
const lesson = serializeLecture({
  version: 1, lang: 'pt-BR', title: 'Anti-windup', slides: [
    { id: 'slide-1', title: 'O circuito', objects: [{ id: 'parte-1', content: lectureSimPartContent('simulacao-1', 'circuit'), layout: box(40, 90, 600, 400) }] },
    { id: 'slide-2', title: 'A resposta', objects: [{ id: 'parte-2', content: lectureSimPartContent('simulacao-1', 'figure', { figure: 1 }), layout: box(30, 90, 480, 400) }] },
  ],
  simulations: [{ id: 'simulacao-1', app: 'fast-sim', state: lectureSimulationStart(model) }],
});
const file = join(folder, 'anti-windup.html');
await writeFile(file, lesson);

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev, cdp, wait } = page;
  await page.size(1440, 940);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "try{localStorage.setItem('eevl-language','pt-BR')}catch{}" });
  await page.navigate('/experiments/lecture-l2/');
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 1"), 'editor');
  // The file is taken from the editor itself: another check covers the download.
  await ev(`(() => { window.confirm = () => true; delete window.showSaveFilePicker; const make = URL.createObjectURL;
    URL.createObjectURL = blob => { if (blob.type.startsWith('text/html')) blob.text().then(text => { window.saved = text; }); return make.call(URL, blob); }; return true; })()`);
  const click = selector => ev(`(document.querySelector(${JSON.stringify(selector)}).click(), true)`);
  const save = async () => {
    await ev('window.saved = null');
    await click('#save-lesson');
    return wait(() => ev('window.saved'), 'lesson saved');
  };
  /** A click of the mouse in the middle of an object of the slide, as the teacher selects it. */
  const select = async id => {
    const at = await ev(`(b => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 }))(document.querySelector('[data-object="${id}"]').getBoundingClientRect())`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
    await wait(() => ev("!!document.querySelector('[data-sim-setup]')?.getClientRects().length"), `${id} selected`);
  };

  // The lesson opens in the editor: each part says on the slide what it is.
  const { root } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await wait(() => ev("document.querySelectorAll('#slide-list li').length === 2 && !!document.querySelector('#blocks [data-sim]')"), 'lesson with the parts');
  assert.match(await ev("document.querySelector('[data-object=\"parte-1\"] [data-sim]').dataset.hint"), /^Circuito · simulacao-1 · abre na apresentação/);
  await select('parte-1');
  assert.equal(await ev("document.querySelector('[data-sim-part]').value"), 'circuit');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /Ainda sem gráfico/);

  // The teacher prepares the start: FastSim, whole, takes the model of the lesson; a run and Save as the start of the slide.
  await click('[data-sim-setup]');
  const DIALOG = "document.querySelector('#sim-setup-place iframe')";
  const inDialog = expression => ev(`((w) => ((d) => (${expression}))(w.document))(${DIALOG}.contentWindow)`);
  await wait(() => ev("document.getElementById('sim-setup').open"), 'dialog of the start');
  await wait(() => inDialog("d.documentElement.dataset.ready === '1' && !d.getElementById('lesson-restore').disabled"), 'FastSim took the start of the lesson', 90000);
  assert.ok(new URL(await ev(`${DIALOG}.src`)).searchParams.get('setup') === '1', 'the whole application');
  assert.equal(await inDialog("d.documentElement.hasAttribute('data-lesson-setup') && !!d.getElementById('lesson-save')"), true, 'with Save as the start of the slide');
  await inDialog("(d.getElementById('run-sim').click(), true)");
  await wait(() => inDialog("!!w.__fastSimLastResult && !!d.querySelector('#fig-host .has-figs')"), 'simulation run with figures', 90000);
  await inDialog("(d.getElementById('lesson-save').click(), true)");
  await wait(() => ev("/Início salvo na aula: vale para 2 parte/.test(document.getElementById('sim-setup-status').textContent)"), 'start saved in the lesson');
  await click('#sim-setup-close');
  await wait(() => ev("!document.getElementById('sim-setup').open && !document.querySelector('#sim-setup-place').childElementCount"), 'FastSim does not go on running');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /Simulação simulacao-1: 2 parte\(s\)/);
  console.log('PASS  the start of the simulation, prepared and saved in FastSim inside the editor');

  // Only the drawing: the circuit becomes a vector image in its place, which keeps the simulation, and comes back.
  const PICTURE = "document.querySelector('[data-object=\"parte-1\"] img')";
  await click('[data-sim-to-drawing]');
  await wait(() => ev(`!!${PICTURE}?.src.startsWith('data:image/svg+xml;base64,') && !!document.querySelector('[data-sim-from-drawing]')?.getClientRects().length`), 'the drawing of the circuit', 30000);
  assert.equal(await ev("!!document.querySelector('#blocks [data-object=\"parte-1\"] [data-sim]')"), false, 'no part on the slide any more');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /Desenho do circuito da simulação simulacao-1/);
  const drawn = await save();
  assert.match(drawn, /<img alt="EEVL FastSim" data-layout-height="400" data-layout-layer="0" data-layout-width="600" data-layout-x="40" data-layout-y="90" data-sim-drawing="simulacao-1" id="parte-1" src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+">/);
  assert.equal((drawn.match(/data-role="simulation"/g) ?? []).length, 1, 'the drawing keeps the simulation in the lesson');
  // One step of the history: undo brings the part back, redo the drawing.
  await click('#undo');
  await wait(() => ev("!!document.querySelector('#blocks [data-object=\"parte-1\"] [data-sim]')"), 'undo: the part again');
  await click('#redo');
  await wait(() => ev(`!!${PICTURE}`), 'redo: the drawing again');
  // The image stays selected; a click selects it otherwise.
  if (!(await ev("!!document.querySelector('[data-sim-from-drawing]')?.getClientRects().length"))) {
    const at = await ev(`(b => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 }))(${PICTURE}.getBoundingClientRect())`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1, buttons: type === 'mousePressed' ? 1 : 0 });
  }
  await wait(() => ev("!!document.querySelector('[data-sim-from-drawing]')?.getClientRects().length"), 'the drawing selected');
  await click('[data-sim-from-drawing]');
  await wait(() => ev("!!document.querySelector('#blocks [data-object=\"parte-1\"] [data-sim]') && document.querySelector('[data-sim-part]')?.value === 'circuit'"), 'back to the part of the circuit');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /Simulação simulacao-1: 2 parte\(s\)/);
  console.log('PASS  the circuit part becomes its static vector drawing, in one step, and goes back to the simulation');

  // On the second slide, a new part from the properties of the figure: the workspace, with two of its rows.
  await click('#slide-list [data-slide="slide-2"]');
  await wait(() => ev("!!document.querySelector('[data-object=\"parte-2\"]')"), 'second slide');
  await select('parte-2');
  assert.match(await ev("document.querySelector('.inspector').textContent"), /O início tem \d+ figura/);
  await click('[data-sim-add]');
  await wait(() => ev("!!document.querySelector('.ce-ctx-item[data-id=\"sim-add-workspace\"]')"), 'the parts to add');
  await click('.ce-ctx-item[data-id="sim-add-workspace"]');
  await wait(() => ev("document.querySelector('[data-sim-part]')?.value === 'workspace' && document.querySelectorAll('[data-sim-var]').length > 2"), 'the workspace part with its rows');
  const rows = await ev("[...document.querySelectorAll('[data-sim-var]')].map(x => x.value)");
  assert.ok(rows.includes('Kp'), `the rows of the start: ${rows.join(', ')}`);
  // Two rows, in the order of the workspace, as the file keeps them.
  const chosen = rows.filter(name => name === 'Kp' || name === rows.find(other => other !== 'Kp'));
  for (const name of rows.filter(row => !chosen.includes(row))) {
    await ev(`(document.querySelector('[data-sim-var="${name}"]').click(), true)`);
    await wait(() => ev(`!!document.querySelector('[data-sim-var="${name}"]') && !document.querySelector('[data-sim-var="${name}"]').checked`), `${name} left out`);
  }
  const html = await save();
  const read = await ev(`(async () => {
    const [{ parseLectureHtml }, { serializeLecture }] = await Promise.all([import('/assets/js/lecture/html.js'), import('/assets/js/lecture/document.js')]);
    const model = parseLectureHtml(window.saved);
    const main = text => /<main[\\s\\S]*<\\/main>/.exec(text)[0];
    return { same: main(serializeLecture(model)) === main(window.saved), simulations: model.simulations.map(({ id, app, state }) => ({ id, app, figures: state.figures?.figures?.length ?? 0, model: state.model.length })),
      parts: model.slides.map(slide => slide.objects.map(({ content: { attrs } }) => [attrs['data-sim'], attrs['data-sim-part'], attrs['data-sim-figure'] ?? '', attrs['data-sim-vars'] ?? ''])) };
  })()`);
  assert.equal(read.same, true, 'the saved file reads back the same');
  assert.equal(read.simulations.length, 1, 'the simulation once');
  assert.ok(read.simulations[0].figures >= 1 && read.simulations[0].model > 100, 'with the model and the figures of the start');
  assert.deepEqual(read.parts, [[['simulacao-1', 'circuit', '', '']], [['simulacao-1', 'figure', '1', ''], ['simulacao-1', 'workspace', '', chosen.join(' ')]]]);
  assert.equal((html.match(/data-role="simulation"/g) ?? []).length, 1);
  console.log(`PASS  a new part with ${chosen.length} rows of the workspace; the saved lesson keeps the simulation once and reads back the same`);

  // The presentation: the circuit on the first slide, then the figure and the workspace on the second.
  await click('#slide-list [data-slide="slide-1"]');
  await click('#present');
  const shown = "document.querySelector('#presentation iframe')?.contentDocument";
  const part = name => `${shown}?.querySelector(':not(.object-ghost) > .object-content > [data-sim-part="${name}"]')`;
  const inPart = (name, expression) => ev(`((f) => f && ((w, d) => (${expression}))(f.contentWindow, f.contentDocument))(${part(name)}?.querySelector('iframe'))`);
  const opened = async name => {
    await wait(() => inPart(name, "d.documentElement.dataset.ready === '1' && !d.getElementById('lesson-restore').disabled"), `${name}: open with the start of the lesson`, 90000);
    assert.equal(await ev(`${part(name)}.dataset.appState`), 'open');
    assert.equal(await inPart(name, 'd.documentElement.dataset.lessonPart'), name);
    assert.equal(await inPart(name, 'w.__fastSimLastResult'), null, `${name}: nothing simulated`);
    return new URL(await inPart(name, 'w.location.href')).searchParams;
  };
  const circuit = await opened('circuit');
  assert.equal(circuit.get('part'), 'circuit');
  assert.equal(await ev(`${shown}.querySelectorAll('.app-frame').length`), 1, 'only the part on the screen opens');
  await page.shot('sim-parts-slide-1');
  await ev(`(${shown}.querySelector('.lecture-bar [data-next]').click(), true)`);
  const figure = await opened('figure');
  await wait(() => inPart('figure', "!!d.querySelector('#fig-host .has-figs') && !d.documentElement.hasAttribute('data-lesson-nofig')"), 'the graph of the start on the screen');
  const workspace = await opened('workspace');
  assert.equal(figure.get('figure'), '1');
  assert.equal(workspace.get('vars'), chosen.join(','));
  assert.deepEqual((await inPart('workspace', "[...d.querySelectorAll('#ws-body tr')].map(r => r.dataset.name)")).sort(), [...chosen].sort(), 'only the rows that the teacher chose');
  assert.ok(circuit.get('group') && circuit.get('group') === figure.get('group') && figure.get('group') === workspace.get('group'), 'one group for the parts of the simulation');
  assert.equal(await ev(`${shown}.querySelectorAll('.app-frame').length`), 3, 'the circuit keeps running on its slide');
  await page.shot('sim-parts-slide-2');
  console.log('PASS  each part opens in its frame with the start and the graph, without simulating, all in one group');
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
} finally {
  await page?.close();
}
