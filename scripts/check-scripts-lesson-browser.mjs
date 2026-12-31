// Real-browser check: EEVL Scripts in the slides of a lesson (assets/js/lesson-start.js, experiments/scripts/lesson-core.js). A host page
// stands for the lesson. In the editor of the lesson (setup=1) the whole application stays, and Save as the start of the slide gives
// the lesson the script, its figures and its workspace. In the slide each frame shows one part of the script (the code, one figure, the
// workspace with the rows that the teacher picked), opens with the results of the start without running, and the parts of one script
// share a group: an edit of the code, a run and Back to the start in one part reach the others, also a part opened later.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-scripts-lesson-browser.mjs
import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

const SCRIPT = "k = 2\nt = linspace(0, 1, 50);\ny = k * t.^2;\nfigure(1); plot(t, y); title('y');\nfigure(2); plot(t, sin(2*pi*k*t)); title('s');\nm = max(y)\n";

let page;
try {
  page = await launchPage();
  const { ev, wait } = page;
  await page.size(1440, 1500);
  await page.navigate('/tests/browser/lesson-host.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'host page');
  const app = '/experiments/scripts/?lesson=1&lang=pt-BR&theme=light';
  /** The expression reads the window of a frame as `w`, its document as `d` and the test handle of EEVL Scripts as `t`. */
  const inFrame = (id, expression) => ev(`((w) => ((d, t) => (${expression}))(w.document, w.__scriptsLesson))(__lesson.frame(${JSON.stringify(id)}).contentWindow)`);
  const ready = async (id) => {
    await wait(() => inFrame(id, "d.body?.dataset.ready === '1'"), `EEVL Scripts ready (${id})`, 60000);
    await wait(() => ev(`__lesson.said('${id}', 'eevl-lesson-ready').length === 1`), `${id} tells the lesson that it is ready`);
  };
  const box = (id, selector) => inFrame(id, `(e => e && e.getClientRects().length ? (r => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)])(e.getBoundingClientRect()) : null)(d.querySelector(${JSON.stringify(selector)}))`);
  const idle = (id, label) => wait(() => inFrame(id, '!t.running()'), label, 60000);

  // The editor of the lesson keeps the whole application, with Save as the start of the slide.
  await ev(`__lesson.open('setup', ${JSON.stringify(`${app}&setup=1`)}, 1300, 650)`);
  await ready('setup');
  for (const selector of ['.s-top', '#panel-editor', '#panel-console', '#run', '#lesson-save', '#lesson-restore']) assert.ok(await box('setup', selector), `${selector} in the editor of the lesson`);
  assert.equal(await inFrame('setup', "d.getElementById('lesson-save').textContent"), 'Salvar como início do slide');
  assert.equal(await inFrame('setup', "d.getElementById('lesson-restore').textContent"), '↺ Voltar ao início');
  assert.equal(await inFrame('setup', "d.getElementById('lesson-restore').disabled"), true, 'no start yet: nothing to go back to');
  assert.equal(await box('setup', '#lesson-bar'), null, 'no bar over the parts in the editor');
  assert.equal(await box('setup', '#panel-folder'), null, 'a slide reads no folder');
  // The language and the theme of the lesson, without storing them; no service worker that would reload the page during the class.
  assert.deepEqual(await inFrame('setup', '[d.documentElement.lang, d.documentElement.dataset.theme, w.localStorage.getItem(\'eevl-language\'), w.localStorage.getItem(\'eevl-theme\')]'), ['pt-BR', 'light', null, null]);
  assert.equal(await inFrame('setup', 'w.navigator.serviceWorker ? w.navigator.serviceWorker.getRegistrations().then(r => r.length) : 0'), 0, 'no service worker in a slide');

  // The teacher gets the script, runs it and saves it as the start of the slide.
  await ev(`__lesson.start('setup', { version: 1, app: 'scripts', model: ${JSON.stringify(SCRIPT)}, figures: null })`);
  await wait(() => inFrame('setup', "!d.getElementById('lesson-restore').disabled"), 'start taken by the editor of the lesson');
  assert.equal(await inFrame('setup', 't.code()'), SCRIPT, 'the script of the start in the editor');
  await inFrame('setup', "(d.getElementById('run').click(), true)");
  await wait(() => inFrame('setup', "!t.running() && t.figures.exportState().figures.length === 2 && t.wsVars.get('m')?.value === 2"), 'script run with two figures', 60000);
  await inFrame('setup', "(d.getElementById('lesson-save').click(), true)");
  const saved = (await wait(() => ev("__lesson.said('setup', 'eevl-lesson-save')[0] ?? null"), 'start saved')).state;
  assert.equal(saved.version, 1);
  assert.equal(saved.app, 'scripts');
  assert.equal(saved.model, SCRIPT);
  const traces = saved.figures.figures.flatMap(f => f.spec.axes.flatMap(ax => ax.traces));
  assert.equal(saved.figures.figures.length, 2, 'the figures on the screen');
  assert.ok(traces.length >= 2 && traces.every(t => Array.isArray(t.x) && t.x.length <= 4000 && t.x.length === t.y.length), 'curves as arrays of at most 4000 points');
  assert.deepEqual(saved.workspace.map(r => r.name).sort(), ['k', 'm'], 'the workspace: what the script shows');
  assert.equal(saved.workspace.find(r => r.name === 'm').value, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)), saved, 'plain JSON, as the lesson keeps it');
  console.log(`PASS  Save as the start of the slide: the script, ${saved.figures.figures.length} figures, ${traces.length} curves, ${saved.workspace.length} rows of the workspace, ${Math.round(JSON.stringify(saved).length / 1024)} KB`);

  // The slide: three parts of the same script, each in its frame.
  const parts = {
    code: ['part=code', 600, 340],
    figure: ['part=figure&figure=2', 420, 300],
    workspace: ['part=workspace&vars=m', 420, 240],
  };
  // One frame after another, as the lesson opens them: several applications loading at once run the browser out of requests.
  for (const [id, [query, width, height]] of Object.entries(parts)) {
    await ev(`__lesson.open('${id}', ${JSON.stringify(`${app}&${query}&group=slide1`)}, ${width}, ${height})`);
    await ready(id);
  }
  assert.deepEqual((await ev("__lesson.said('code', 'eevl-lesson-ready')[0]")).parts, ['code', 'figure', 'workspace'], 'EEVL Scripts tells the lesson its parts');
  const shows = { code: '#panel-editor', figure: '#panel-figures', workspace: '#panel-workspace' };
  for (const [id, selector] of Object.entries(shows)) {
    const [, width, height] = parts[id], b = await box(id, selector);
    console.log(`      ${id} (${width} × ${height}): ${selector} ${JSON.stringify(b)}`);
    assert.ok(b && b[2] >= width - 40 && b[3] >= height - 60, `${id}: ${selector} fills the frame`);
    for (const [other, hidden] of Object.entries(shows)) if (other !== id) assert.equal(await box(id, hidden), null, `${id}: no ${hidden}`);
    for (const hidden of ['.s-top', '#panel-console', '.s-nav', '.s-status', '#tabbar', '#lesson-save']) assert.equal(await box(id, hidden), null, `${id}: no ${hidden}`);
    assert.ok(await box(id, '#lesson-run') && await box(id, '#lesson-restore'), `${id}: ▶ and ↺ over the part`);
  }
  assert.ok(await box('code', '#panel-editor .s-editor-box'), 'the editor of the code');
  assert.equal(await box('figure', '.s-fig-tabbar'), null, 'one figure, without the tabs');
  // The bar stays out of the way until the pointer is over the part; a touch shows it for a while.
  const opacity = (id) => inFrame(id, "getComputedStyle(d.getElementById('lesson-bar')).opacity");
  assert.equal(await opacity('figure'), '0', 'the bar hidden while the pointer is elsewhere');
  await inFrame('figure', "(d.dispatchEvent(new w.PointerEvent('pointerdown', {pointerType: 'touch', bubbles: true})), true)");
  await wait(async () => (await opacity('figure')) === '1', 'a touch shows the bar');
  console.log('PASS  one part per frame: the code, one figure and the workspace, with ▶ and ↺ shown by the pointer or a touch');

  // The slide opens with the start: the figures and the workspace of the teacher, without a run.
  for (const id of Object.keys(parts)) await ev(`__lesson.start('${id}', ${JSON.stringify(saved)})`);
  const m = (id) => inFrame(id, "t.wsVars.get('m')?.value ?? null");
  const stale = (id) => inFrame(id, "d.documentElement.hasAttribute('data-lesson-stale')");
  for (const id of Object.keys(parts)) {
    await wait(() => inFrame(id, "!d.getElementById('lesson-restore').disabled"), `${id} took the start`);
    assert.equal(await inFrame(id, 't.figures.exportState().figures.length'), 2, `${id}: the figures of the start`);
    assert.equal(await m(id), 2, `${id}: the workspace of the start`);
    assert.equal(await inFrame(id, 't.code()'), SCRIPT, `${id}: the script of the start`);
    assert.equal(await inFrame(id, 't.runs()'), 0, `${id}: nothing ran`);
    assert.equal(await stale(id), false, `${id}: the results are the ones of the script`);
  }
  await wait(() => inFrame('figure', "t.figures.exportState().active === 2 && !d.documentElement.hasAttribute('data-lesson-nofig')"), 'the figure part shows the second figure');
  assert.deepEqual(await inFrame('workspace', "[...d.querySelectorAll('#ws-body tr[data-name]')].map(r => [r.dataset.name, r.querySelector('.s-ws-val').textContent])"), [['m', '2']], 'only the rows that the teacher picked');
  console.log('PASS  each part opens with the start: the script, the figures and the workspace without running, only the rows picked');

  // A student edits the code: the other parts take it, and say that their results are older than the edit.
  await inFrame('code', "(t.edit(t.code().replace('k = 2', 'k = 5')), true)");
  for (const id of ['figure', 'workspace']) {
    await wait(() => inFrame(id, "t.code().includes('k = 5')"), `${id} takes the edit of the code`);
    await wait(() => stale(id), `${id}: the results are older than the edit`);
  }
  assert.equal(await stale('code'), true, 'the part of the edit too');
  // A run in the figure part: every part shows its results, without running.
  await inFrame('figure', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('figure', 't.runs() === 1'), 'a run in the figure part');
  await idle('figure', 'the run of the figure part ends');
  assert.equal(await m('figure'), 5, 'the figure part shows its run');
  for (const id of ['code', 'workspace']) {
    await wait(async () => (await m(id)) === 5, `${id} shows the result of the run`);
    assert.equal(await stale(id), false, `${id}: the results are the ones of the code`);
    assert.equal(await inFrame(id, 't.runs()'), 0, `${id}: did not run`);
  }
  await wait(() => ev("[...__lesson.frame('workspace').contentWindow.document.querySelectorAll('#ws-body tr[data-name]')].map(r => r.querySelector('.s-ws-val').textContent).join() === '5'"), 'the workspace part shows the new m');
  assert.equal(await inFrame('figure', 't.figures.exportState().active'), 2, 'the figure part still shows the second figure');
  // A part on a later slide opens now: it shows what the others show (k = 5 and its run), not the start.
  await ev(`__lesson.open('later', ${JSON.stringify(`${app}&part=figure&figure=1&group=slide1`)}, 420, 300)`);
  await ready('later');
  await ev(`__lesson.start('later', ${JSON.stringify(saved)})`);
  await wait(async () => (await m('later')) === 5 && (await inFrame('later', "t.code().includes('k = 5')")), 'the part opened later shows what the others show');
  assert.equal(await inFrame('later', 't.runs()'), 0, 'the part opened later did not run');
  assert.equal(await inFrame('later', 't.figures.exportState().active'), 1, 'its figure is the first one');
  for (const id of Object.keys(parts)) assert.equal(await m(id), 5, `${id}: the question of the part opened later changed nothing`);
  console.log('PASS  an edit of the code in one part reaches the others; a run in one part shows its results in all, also in a part opened later');

  // Back to the start in the code part: all of them go back.
  await inFrame('code', "(d.getElementById('lesson-restore').click(), true)");
  for (const id of [...Object.keys(parts), 'later']) {
    await wait(async () => (await m(id)) === 2, `${id} back to the start`);
    assert.equal(await inFrame(id, 't.code()'), SCRIPT, `${id}: the script of the start`);
    assert.equal(await stale(id), false, `${id}: the results of the start`);
  }
  console.log('PASS  Back to the start in one part brings every part back');

  // Back to the start while a part runs: the late result of that run covers nothing.
  await inFrame('code', "(t.edit(t.code().replace('k = 2', 'k = 7')), true)");
  for (const id of ['figure', 'workspace']) await wait(() => inFrame(id, "t.code().includes('k = 7')"), `${id} takes k = 7`);
  await ev("(__lesson.frame('figure').contentWindow.document.getElementById('lesson-run').click(), __lesson.frame('code').contentWindow.document.getElementById('lesson-restore').click(), true)");
  for (const id of Object.keys(parts)) await wait(async () => (await m(id)) === 2 && (await inFrame(id, 't.code()')) === SCRIPT, `${id} back to the start during a run`);
  await ev('new Promise(r => setTimeout(r, 2500))');
  for (const id of Object.keys(parts)) {
    assert.equal(await m(id), 2, `${id}: still the start, after the run was stopped`);
    assert.equal(await inFrame(id, 't.code()'), SCRIPT, `${id}: still the script of the start`);
  }
  // What was done in the slide never went to the lesson.
  for (const id of [...Object.keys(parts), 'later']) assert.equal(await ev(`__lesson.said('${id}', 'eevl-lesson-save').length`), 0, `${id} saves nothing by itself`);
  assert.deepEqual(page.runtimeErrors, [], `no runtime errors:\n${page.runtimeErrors.join('\n')}`);
  console.log('PASS  Back to the start during a run in another part: no late result covers it; the slide saves nothing in the lesson');

  // An error of a run shows over the part, which has no Command Window.
  await inFrame('workspace', "(t.edit('m = undefined_name + 1\\n'), d.getElementById('lesson-run').click(), true)");
  await idle('workspace', 'the run with an error ends');
  await wait(() => inFrame('workspace', "!d.getElementById('lesson-note').hidden && d.getElementById('lesson-note').classList.contains('is-error')"), 'the error over the part');
  console.log('PASS  an error of a run shows over the part');

  // A student empties the code: the others take the empty script, and a part opened later shows it too, not the start.
  await inFrame('code', "(t.edit(''), true)");
  for (const id of ['figure', 'workspace']) await wait(() => inFrame(id, "t.code() === ''"), `${id} takes the empty script`);
  await ev(`__lesson.open('empty', ${JSON.stringify(`${app}&part=code&group=slide1`)}, 420, 300)`);
  await ready('empty');
  await ev(`__lesson.start('empty', ${JSON.stringify(saved)})`);
  await wait(() => inFrame('empty', "t.code() === ''"), 'the part opened later shows the empty script');
  assert.equal(await stale('empty'), true, 'and says that its results are older than the code');
  assert.equal(await inFrame('empty', 't.runs()'), 0, 'the part opened later did not run');
  console.log('PASS  an empty script reaches the other parts, also a part opened later');

  // A part opens later while the only other part of its group runs: the answer comes when the run is stopped, seconds later.
  await ev(`__lesson.open('busy', ${JSON.stringify(`${app}&part=code&group=slide2`)}, 420, 300)`);
  await ready('busy');
  await ev(`__lesson.start('busy', ${JSON.stringify(saved)})`);
  await wait(() => inFrame('busy', `t.code() === ${JSON.stringify(SCRIPT)}`), 'the busy part opens with the start');
  const LOOP = 'm = 9\nwhile true\n  q = 1;\nend\n';
  await inFrame('busy', `(t.edit(${JSON.stringify(LOOP)}), d.getElementById('lesson-run').click(), true)`);
  await wait(() => inFrame('busy', 't.running()'), 'the busy part runs');
  await ev(`__lesson.open('tardy', ${JSON.stringify(`${app}&part=workspace&group=slide2`)}, 420, 300)`);
  await ready('tardy');
  await ev(`__lesson.start('tardy', ${JSON.stringify(saved)})`);
  await ev('new Promise(r => setTimeout(r, 4000))');
  assert.equal(await inFrame('tardy', 't.code()'), SCRIPT, 'no answer while the other part runs');
  await inFrame('busy', "(d.getElementById('lesson-stop').click(), true)");
  await idle('busy', 'the run is stopped');
  await wait(() => inFrame('tardy', `t.code() === ${JSON.stringify(LOOP)}`), 'the part opened later takes the answer, after the stop');
  assert.equal(await inFrame('tardy', 't.runs()'), 0, 'the part opened later did not run');
  console.log('PASS  a part opened during a run of the other part takes its answer once the run is stopped, after more than 3 s');

  // The picture for the PDF (lesson-picture.js) waits for all the parts that the lesson counted. Two of them, played by the host: the first says that it has
  // nothing, and the state of the second comes much later than the time that a still page takes to be pictured.
  const waits = (id) => inFrame(id, "d.documentElement.dataset.picture === 'wait'");
  const pause = (time) => ev(`new Promise(r => setTimeout(r, ${time}))`);
  const asks = async (id, group) => {
    await ev(`__lesson.peers('${group}')`);
    await ev(`__lesson.open('${id}', ${JSON.stringify(`${app}&part=code&group=`)} + '${group}', 420, 300)`);
    await ready(id);
    await ev(`__lesson.start('${id}', ${JSON.stringify(saved)}, 2)`);
    return wait(() => ev(`__lesson.asked('${group}')`), `${id} asks`);
  };
  const two = await asks('two', 'slide8');
  await ev(`__lesson.say('slide8', { type: 'same', to: '${two}', from: 'a' })`);
  await pause(1200);
  assert.equal(await waits('two'), true, 'one that has nothing does not end the wait for the other');
  await ev(`__lesson.say('slide8', { type: 'state', to: '${two}', state: ${JSON.stringify({ ...saved, model: 'm = 77' })} })`);
  await wait(async () => !(await waits('two')) && (await inFrame('two', 't.code()')) === 'm = 77', 'the late state is shown, and the wait ends');
  const none = await asks('none', 'slide9');
  for (const from of ['a', 'a']) await ev(`__lesson.say('slide9', { type: 'same', to: '${none}', from: '${from}' })`);
  await pause(400);
  assert.equal(await waits('none'), true, 'the same part twice is one');
  await ev(`__lesson.say('slide9', { type: 'same', to: '${none}', from: 'b' })`);
  await wait(async () => !(await waits('none')), 'nobody has anything new');
  assert.equal(await inFrame('none', 't.code()'), SCRIPT, 'it shows the start');
  console.log('PASS  the picture of a part opened later waits for every other part, also when the first one has nothing to send');
} finally {
  await page?.close();
}
