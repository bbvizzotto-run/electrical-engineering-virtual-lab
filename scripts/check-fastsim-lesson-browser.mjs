// Real-browser check: EEVL FastSim in the slides of a lesson (assets/js/lesson-start.js). A host page stands for the lesson.
// In the editor of the lesson (setup=1) the whole application stays, and Save as the start of the slide gives the lesson the model,
// the figures and the workspace. In the slide each frame shows one part of the simulation (the circuit, one figure, the workspace with
// the rows that the teacher picked, the parameters), opens with the graph of the start without simulating, and the parts of one
// simulation share a group: an edit of a parameter, a run and Back to the start in one part reach the others.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-lesson-browser.mjs
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage();
  const { ev, wait } = page;
  await page.size(1440, 1500);
  await page.navigate('/tests/browser/lesson-host.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'host page');
  const app = '/experiments/fast-sim/?lesson=1&lang=pt-BR&theme=light&test=1';
  /** The expression reads the window of a frame as `w`, its document as `d` and the test handle of FastSim as `t`. */
  const inFrame = (id, expression) => ev(`((w) => ((d, t) => (${expression}))(w.document, w.__fastSimTest))(__lesson.frame(${JSON.stringify(id)}).contentWindow)`);
  const ready = async (id) => {
    await wait(() => inFrame(id, "d.documentElement.dataset.ready === '1'"), `FastSim ready (${id})`, 60000);
    await wait(() => ev(`__lesson.said('${id}', 'eevl-lesson-ready').length === 1`), `${id} tells the lesson that it is ready`);
  };
  const box = (id, selector) => inFrame(id, `(e => e && e.getClientRects().length ? (r => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)])(e.getBoundingClientRect()) : null)(d.querySelector(${JSON.stringify(selector)}))`);

  // The editor of the lesson keeps the whole application, with Save as the start of the slide.
  await ev(`__lesson.open('setup', ${JSON.stringify(`${app}&setup=1`)}, 1300, 650)`);
  await ready('setup');
  for (const selector of ['.ce-top', '#dock-left', '#run-sim', '#sim-config', '#lesson-save', '#lesson-restore']) assert.ok(await box('setup', selector), `${selector} in the editor of the lesson`);
  assert.equal(await inFrame('setup', "d.getElementById('lesson-save').textContent"), 'Salvar como início do slide');
  assert.equal(await inFrame('setup', "d.getElementById('lesson-restore').textContent"), '↺ Voltar ao início');
  assert.equal(await inFrame('setup', "d.getElementById('lesson-restore').disabled"), true, 'no start yet: nothing to go back to');
  assert.equal(await box('setup', '#lesson-bar'), null, 'no bar over the parts in the editor');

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
  assert.equal(saved.workspace.find(r => r.name === 'Kp')?.value, 2, 'the workspace, with the parameters');
  assert.ok(['x', 'y', 'w', 'h'].every(k => Number.isFinite(saved.view?.[k])), 'the part of the diagram on the screen');
  const signal = saved.workspace.find(r => r.kind === 'signal')?.name;
  assert.ok(signal, 'a recorded signal in the workspace');
  console.log(`PASS  Save as the start of the slide: model, ${saved.figures.figures.length} figure(s), ${traces.length} curve(s), ${saved.workspace.length} rows of the workspace, ${Math.round(JSON.stringify(saved).length / 1024)} KB`);

  // The slide: four parts of the same simulation, each in its frame.
  const vars = ['Kp', signal];
  const parts = {
    circuit: ['part=circuit', 600, 340],
    figure: ['part=figure&figure=1', 420, 300],
    workspace: [`part=workspace&vars=${encodeURIComponent(vars.join(','))}`, 420, 240],
    params: ['part=params', 420, 300],
  };
  // One frame after another, as the lesson opens them: every FastSim loads hundreds of modules, and several at once run the browser
  // out of requests (net::ERR_INSUFFICIENT_RESOURCES).
  for (const [id, [query, width, height]] of Object.entries(parts)) {
    await ev(`__lesson.open('${id}', ${JSON.stringify(`${app}&${query}&group=slide1`)}, ${width}, ${height})`);
    await ready(id);
  }
  assert.deepEqual((await ev("__lesson.said('circuit', 'eevl-lesson-ready')[0]")).parts, ['circuit', 'figure', 'workspace', 'params'], 'FastSim tells the lesson its parts');
  const shows = {circuit: '#canvas', figure: '#fig-host', workspace: '#panel-workspace', params: '#pane-model-text'};
  for (const [id, selector] of Object.entries(shows)) {
    const [, width, height] = parts[id], b = await box(id, selector);
    console.log(`      ${id} (${width} × ${height}): ${selector} ${JSON.stringify(b)}`);
    assert.ok(b && b[2] >= width - 40 && b[3] >= height - 60, `${id}: ${selector} fills the frame`);
    for (const [other, hidden] of Object.entries(shows)) if (other !== id && !(id === 'workspace' && other === 'figure')) assert.equal(await box(id, hidden), null, `${id}: no ${hidden}`);
    for (const hidden of ['.ce-top', '.ce-toolbar', '#panel-console', '.ce-nav', '#lesson-save']) assert.equal(await box(id, hidden), null, `${id}: no ${hidden}`);
    assert.ok(await box(id, '#lesson-run') && await box(id, '#lesson-restore'), `${id}: ▶ and ↺ over the part`);
  }
  assert.equal(await box('figure', '#fig-host .s-fig-tabbar'), null, 'one figure, without the tabs');
  assert.equal(await box('workspace', '#fig-host'), null, 'the workspace without the figures');
  assert.equal(await box('params', '#fs-sec-constants'), null, 'only the parameters');
  assert.ok(await box('params', '#fs-sec-parameters'), 'the parameters');
  // The bar stays out of the way until the pointer is over the part; a touch shows it for a while.
  const opacity = (id) => inFrame(id, "getComputedStyle(d.getElementById('lesson-bar')).opacity");
  assert.equal(await opacity('figure'), '0', 'the bar hidden while the pointer is elsewhere');
  await inFrame('figure', "(d.dispatchEvent(new w.PointerEvent('pointerdown', {pointerType: 'touch', bubbles: true})), true)");
  await wait(async () => (await opacity('figure')) === '1', 'a touch shows the bar');
  console.log('PASS  one part per frame: the circuit, one figure, the workspace and the parameters, with ▶ and ↺ shown by the pointer or a touch');

  // The slide opens with the start: the graph and the workspace of the teacher, without a run.
  for (const id of Object.keys(parts)) await ev(`__lesson.start('${id}', ${JSON.stringify(saved)})`);
  const figs = (id) => inFrame(id, 't.figures.exportState().figures');
  const kp = (id) => inFrame(id, "t.wsPanel.rows().find(r => r.name === 'Kp')?.value ?? null");
  for (const id of Object.keys(parts)) {
    await wait(() => inFrame(id, "!d.getElementById('lesson-restore').disabled"), `${id} took the start`);
    assert.equal((await figs(id)).length, saved.figures.figures.length, `${id}: the figures of the start`);
    assert.equal(await kp(id), 2, `${id}: the workspace of the start`);
    assert.equal(await inFrame(id, 'w.__fastSimLastResult'), null, `${id}: no simulation ran`);
  }
  await wait(() => inFrame('figure', "!!d.querySelector('#fig-host .has-figs') && !d.documentElement.hasAttribute('data-lesson-nofig')"), 'the figure on the screen');
  assert.deepEqual(await inFrame('workspace', "[...d.querySelectorAll('#ws-body tr')].map(r => r.dataset.name)").then(names => names.sort()), [...vars].sort(), 'only the rows that the teacher picked');
  const viewOf = (id) => inFrame(id, 't.view.getViewBox()');
  // The frame has its own shape: the view holds the whole of the teacher's part, around the same middle, and no more than it needs.
  const middle = (v) => [v.x + v.w / 2, v.y + v.h / 2];
  await wait(async () => {
    const v = await viewOf('circuit'), [cx, cy] = middle(v), [sx, sy] = middle(saved.view);
    return Math.abs(cx - sx) < 1 && Math.abs(cy - sy) < 1 && v.w >= saved.view.w - 1 && v.h >= saved.view.h - 1 && (Math.abs(v.w - saved.view.w) < 1 || Math.abs(v.h - saved.view.h) < 1);
  }, 'the circuit shows the part of the diagram of the teacher');
  console.log('PASS  each part opens with the start: figures and workspace without simulating, only the rows picked, the part of the diagram');

  // A student changes a parameter: the other parts take the model, and their graph says that it is older than the edit.
  await inFrame('params', "(i => { i.value = '5'; i.dispatchEvent(new w.Event('input', {bubbles: true})); return true; })([...d.querySelectorAll('#pane-model tr')].find(r => r.querySelector('input[data-col=name]')?.value === 'Kp').querySelector('input[data-col=value]'))");
  for (const id of ['circuit', 'figure', 'workspace']) {
    await wait(() => inFrame(id, "/Kp = param\\(5\\b/.test(t.modelEvlmText())"), `${id} takes the new parameter`);
    await wait(async () => (await figs(id)).every(f => String(f.spec.sgtitle).includes('Resultado anterior à edição')), `${id}: the graph is older than the edit`);
  }
  // A run in the figure part: every part shows its result, without running.
  await inFrame('figure', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('figure', '!!w.__fastSimLastResult'), 'simulation run in the figure part', 60000);
  for (const id of ['circuit', 'workspace', 'params']) {
    await wait(async () => (await kp(id)) === 5, `${id} shows the result of the run`);
    assert.ok((await figs(id)).every(f => !String(f.spec.sgtitle).includes('Resultado anterior à edição')), `${id}: the new graph`);
    assert.equal(await inFrame(id, 'w.__fastSimLastResult'), null, `${id}: did not run`);
  }
  // A part on a later slide opens now: it shows what the others show (Kp = 5 and its run), not the start.
  await ev(`__lesson.open('later', ${JSON.stringify(`${app}&part=figure&figure=1&group=slide1`)}, 420, 300)`);
  await ready('later');
  await ev(`__lesson.start('later', ${JSON.stringify(saved)})`);
  await wait(async () => (await kp('later')) === 5 && /Kp = param\(5\b/.test(await inFrame('later', 't.modelEvlmText()')), 'the part opened later shows what the others show');
  assert.equal(await inFrame('later', 'w.__fastSimLastResult'), null, 'the part opened later did not run');
  for (const id of ['circuit', 'figure', 'workspace', 'params']) assert.equal(await kp(id), 5, `${id}: the question of the part opened later changed nothing`);
  console.log('PASS  a parameter changed in one part reaches the others; a run in one part shows its result in all, also in a part opened later');

  // The picture for the PDF (lesson-picture.js) waits for all the parts that the lesson counted. Two of them, played by the host: the first says that it has
  // nothing, and the state of the second comes much later than the time that a still page takes to be pictured.
  const waits = (id) => inFrame(id, "d.documentElement.dataset.picture === 'wait'");
  const pause = (time) => ev(`new Promise(r => setTimeout(r, ${time}))`);
  const asks = async (id, group) => {
    await ev(`__lesson.peers('${group}')`);
    await ev(`__lesson.open('${id}', ${JSON.stringify(`${app}&part=params&group=`)} + '${group}', 420, 300)`);
    await ready(id);
    await ev(`__lesson.start('${id}', ${JSON.stringify(saved)}, 2)`);
    return wait(() => ev(`__lesson.asked('${group}')`), `${id} asks`);
  };
  const changed = {...saved, model: saved.model.replace(/Kp = param\([^)]*/, 'Kp = param(7')};
  assert.notEqual(changed.model, saved.model);
  const two = await asks('two', 'slide8');
  await ev(`__lesson.say('slide8', {type: 'same', to: '${two}', from: 'a'})`);
  await pause(1200);
  assert.equal(await waits('two'), true, 'one that has nothing does not end the wait for the other');
  await ev(`__lesson.say('slide8', {type: 'state', to: '${two}', state: ${JSON.stringify(changed)}})`);
  await wait(async () => !(await waits('two')) && /Kp = param\(7\b/.test(await inFrame('two', 't.modelEvlmText()')), 'the late state is shown, and the wait ends');
  const none = await asks('none', 'slide9');
  for (const from of ['a', 'a']) await ev(`__lesson.say('slide9', {type: 'same', to: '${none}', from: '${from}'})`);
  await pause(400);
  assert.equal(await waits('none'), true, 'the same part twice is one');
  await ev(`__lesson.say('slide9', {type: 'same', to: '${none}', from: 'b'})`);
  await wait(async () => !(await waits('none')), 'nobody has anything new');
  assert.match(await inFrame('none', 't.modelEvlmText()'), /Kp = param\(2\b/, 'it shows the start');
  console.log('PASS  the picture of a part opened later waits for every other part, also when the first one has nothing to send');

  // Back to the start in the circuit part: all of them go back.
  await inFrame('circuit', "(d.getElementById('lesson-restore').click(), true)");
  for (const id of Object.keys(parts)) {
    await wait(async () => (await kp(id)) === 2, `${id} back to the start`);
    assert.match(await inFrame(id, 't.modelEvlmText()'), /Kp = param\(2\b/, `${id}: the model of the start`);
  }
  await wait(() => inFrame('figure', 'w.__fastSimLastResult === null'), 'the figure part back to the graph of the teacher');
  console.log('PASS  Back to the start in one part brings every part back');

  // Back to the start while a part runs: the late result of that run covers nothing.
  const setKp = (value) => inFrame('params', `(i => { i.value = '${value}'; i.dispatchEvent(new w.Event('input', {bubbles: true})); return true; })([...d.querySelectorAll('#pane-model tr')].find(r => r.querySelector('input[data-col=name]')?.value === 'Kp').querySelector('input[data-col=value]'))`);
  await setKp(7);
  for (const id of ['circuit', 'figure', 'workspace']) await wait(() => inFrame(id, "/Kp = param\\(7\\b/.test(t.modelEvlmText())"), `${id} takes Kp = 7`);
  await ev("(__lesson.frame('figure').contentWindow.document.getElementById('lesson-run').click(), __lesson.frame('circuit').contentWindow.document.getElementById('lesson-restore').click(), true)");
  for (const id of Object.keys(parts)) await wait(async () => (await kp(id)) === 2 && /Kp = param\(2\b/.test(await inFrame(id, 't.modelEvlmText()')), `${id} back to the start during a run`);
  await ev('new Promise(r => setTimeout(r, 2500))');
  for (const id of Object.keys(parts)) {
    assert.equal(await kp(id), 2, `${id}: still the start, after the run was stopped`);
    assert.match(await inFrame(id, 't.modelEvlmText()'), /Kp = param\(2\b/, `${id}: still the model of the start`);
  }
  // What was done in the slide never went to the lesson.
  for (const id of Object.keys(parts)) assert.equal(await ev(`__lesson.said('${id}', 'eevl-lesson-save').length`), 0, `${id} saves nothing by itself`);
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log('PASS  Back to the start during a run in another part: no late result covers it; the slide saves nothing in the lesson');

  // A parameter typed in one part just as another part ends its run: the edit is not lost, and the result is older than it.
  await inFrame('figure', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('figure', '!!w.__fastSimLastResult'), 'a run in the figure part', 60000);
  await setKp(9);
  await ev('new Promise(r => setTimeout(r, 2500))');
  for (const id of Object.keys(parts)) assert.match(await inFrame(id, 't.modelEvlmText()'), /Kp = param\(9\b/, `${id}: the edit typed at the end of the run stays`);
  for (const id of ['circuit', 'figure', 'workspace']) assert.ok((await figs(id)).every(f => String(f.spec.sgtitle).includes('Resultado anterior à edição')), `${id}: the graph is older than the edit`);
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log('PASS  a parameter typed as another part ends its run is kept everywhere, and the graph says it is older');
} finally {
  await page?.close();
}
