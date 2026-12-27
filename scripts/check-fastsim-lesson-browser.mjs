// Real-browser check: EEVL FastSim in a slide of a lesson, in its lean view (assets/js/lesson-start.js). A host page stands for the slide.
// The lean view shows the diagram, the figures and Run side by side; in the editor of the lesson (setup=1) the whole application stays,
// and Save as the start of the slide gives the lesson the model and the figures. A start with figures opens with the graph on the
// screen, without simulating, and Back to the start comes back to it after a run.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-lesson-browser.mjs
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage();
  const { ev, wait } = page;
  await page.size(1440, 1100);
  await page.navigate('/tests/browser/lesson-host.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'host page');
  const app = '/experiments/fast-sim/?lesson=1&lang=pt-BR&theme=light';
  await ev(`__lesson.open('lean', ${JSON.stringify(app)})`);
  await ev(`__lesson.open('setup', ${JSON.stringify(`${app}&setup=1`)}, 1300, 650)`);
  /** The expression reads the window of a frame as `w` and its document as `d`. */
  const inFrame = (id, expression) => ev(`((w) => ((d) => (${expression}))(w.document))(__lesson.frame(${JSON.stringify(id)}).contentWindow)`);
  for (const id of ['lean', 'setup']) {
    await wait(() => inFrame(id, "d.documentElement.dataset.ready === '1'"), `FastSim ready (${id})`, 60000);
    await wait(() => ev(`__lesson.said('${id}', 'eevl-lesson-ready').length === 1`), `${id} tells the lesson that it is ready`);
  }

  // The lean view: no header, no panels of the model, no console; the diagram and the figures side by side, with Run and Back to the start.
  const box = (id, selector) => inFrame(id, `(e => e && e.getClientRects().length ? (r => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)])(e.getBoundingClientRect()) : null)(d.querySelector(${JSON.stringify(selector)}))`);
  for (const selector of ['.ce-top', '#dock-left', '#panel-console', '#panel-workspace', '.ce-nav', '#act-new', '#sim-config', '#lesson-save']) assert.equal(await box('lean', selector), null, `${selector} stays out of the lean view`);
  const [canvas, figs, run, restore] = await Promise.all(['#canvas', '#fig-host', '#run-sim', '#lesson-restore'].map(selector => box('lean', selector)));
  console.log(`      lean view (852 × 378): diagram ${JSON.stringify(canvas)}, figures ${JSON.stringify(figs)}, Run ${JSON.stringify(run)}, Back to the start ${JSON.stringify(restore)}`);
  assert.ok(canvas && canvas[2] > 300 && canvas[3] > 200, 'the diagram fills most of the left');
  assert.ok(figs && figs[2] > 250 && figs[3] > 250, 'the figures fill the right');
  assert.ok(figs[0] >= canvas[0] + canvas[2] - 2, 'the figures beside the diagram');
  assert.ok(run && restore && restore[0] > run[0], 'Back to the start by Run');
  assert.equal(await inFrame('lean', "d.getElementById('lesson-restore').disabled"), true, 'no start yet: nothing to go back to');
  assert.equal(await inFrame('lean', "d.getElementById('lesson-restore').textContent"), '↺ Voltar ao início');
  // The editor of the lesson keeps the whole application, with Save as the start of the slide.
  for (const selector of ['.ce-top', '#act-new', '#sim-config', '#lesson-save']) assert.ok(await box('setup', selector), `${selector} in the editor of the lesson`);
  assert.equal(await inFrame('setup', "d.getElementById('lesson-save').textContent"), 'Salvar como início do slide');
  console.log('PASS  lean view: diagram and figures side by side, Run and Back to the start; the editor of the lesson keeps the whole FastSim');

  // The teacher opens a model, runs it and saves it as the start of the slide.
  const model = await ev("fetch('/experiments/fast-sim/examples/anti-windup.evlm').then(r => r.text())");
  await ev(`__lesson.start('setup', { version: 1, app: 'fast-sim', model: ${JSON.stringify(model)}, figures: null })`);
  await wait(() => inFrame('setup', "!d.getElementById('lesson-restore').disabled"), 'start taken by the editor of the lesson');
  await inFrame('setup', "(d.getElementById('run-sim').click(), true)");
  await wait(() => inFrame('setup', "!!w.__fastSimLastResult && !!d.querySelector('#fig-host .has-figs')"), 'simulation run with figures', 60000);
  await inFrame('setup', "(d.getElementById('lesson-save').click(), true)");
  const saved = (await wait(() => ev("__lesson.said('setup', 'eevl-lesson-save')[0] ?? null"), 'start saved')).state;
  assert.equal(saved.version, 1);
  assert.equal(saved.app, 'fast-sim');
  assert.match(saved.model, /model anti_windup/);
  const traces = saved.figures.figures.flatMap(f => f.spec.axes.flatMap(ax => ax.traces));
  assert.ok(saved.figures.figures.length >= 1 && traces.length >= 1, 'the figures on the screen');
  assert.ok(traces.every(t => Array.isArray(t.x) && t.x.length <= 4000 && t.x.length === t.y.length), 'curves as arrays of at most 4000 points');
  const bytes = JSON.stringify(saved).length;
  console.log(`PASS  Save as the start of the slide: model and ${saved.figures.figures.length} figure(s), ${traces.length} curve(s), ${Math.round(bytes / 1024)} KB`);

  // The slide opens with that start: the graph is there without a run.
  await ev(`__lesson.start('lean', ${JSON.stringify(saved)})`);
  await wait(() => inFrame('lean', "!!d.querySelector('#fig-host .has-figs') && !d.getElementById('lesson-restore').disabled"), 'graph of the start in the slide');
  assert.equal(await inFrame('lean', 'w.__fastSimLastResult'), null, 'no simulation ran');
  // The student runs it; Back to the start brings the graph of the teacher back.
  await inFrame('lean', "(d.getElementById('run-sim').click(), true)");
  await wait(() => inFrame('lean', '!!w.__fastSimLastResult'), 'simulation run in the slide', 60000);
  await inFrame('lean', "(d.getElementById('lesson-restore').click(), true)");
  await wait(() => inFrame('lean', "w.__fastSimLastResult === null && !!d.querySelector('#fig-host .has-figs')"), 'back to the start of the slide');
  // What was done in the slide never went to the lesson.
  assert.equal(await ev("__lesson.said('lean', 'eevl-lesson-save').length"), 0, 'the slide saves nothing by itself');
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log('PASS  the slide opens with the graph of the start without simulating; after a run, Back to the start brings it back');
} finally {
  await page?.close();
}
