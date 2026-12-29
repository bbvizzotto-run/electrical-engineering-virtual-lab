// Real-browser check of the widgets of the FastSim where a class sees them: a slide of EEVL Lecture (a frame with part=circuit) and the
// Presenter Mode. In a slide the commands work as soon as ▶ starts a live run, whatever the reader chose in FastSim, and before it a touch
// says so; in the presentation the audience sees the values move while the teacher operates the controls.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-widgets-lecture-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const J = JSON.stringify;
const model = (tStop, commands = true) => `evlm 1
model lecture_demo
  netlist
    ${commands ? "S1 = cmd_slider(y=x, caption='gain', min=0, max=10, step=1, initial=1)" : 'S1 = constant(y=x, value=1)'}
    G = gain(u=x, y=y, K=2)
    D1 = display(u=y, caption='y = 2x', decimals=0)
    P1 = probe(u=y, name='y')
  end
  simulation = transient(tStop=${tStop}, dt=1e-5, decimation=100)
  layout
    S1 = place(x=40, y=60)
    G = place(x=260, y=60)
    D1 = place(x=420, y=60)
    P1 = place(x=420, y=180)
  end
  wires
    W1 = wire(S1.y, G.u)
    W2 = wire(G.y, D1.u)
    W3 = wire(G.y, P1.u)
  end
end
`;
const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
const click = async (x, y) => { await mouse('mouseMoved', x, y, {buttons: 0}); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); };
const number = (texts) => Number((texts.find((t) => /^-?\d/.test(t)) ?? 'NaN').replace(/[^\d.-]/g, ''));

try {
  // The reader of the site keeps FastSim without the live plot: a slide does not depend on it.
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.setItem('eevl-fast-sim-live','0')}catch{}`});
  await size(1200, 1300);
  await page.navigate('/tests/browser/lesson-host.html');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'host page');
  const app = '/experiments/fast-sim/?lesson=1&lang=en&theme=light&test=1';
  const inFrame = (id, expression) => ev(`((w) => ((d, t) => (${expression}))(w.document, w.__fastSimTest))(__lesson.frame(${J(id)}).contentWindow)`);
  const open = async (id, query, width, height) => {
    await ev(`__lesson.open('${id}', ${J(`${app}&${query}`)}, ${width}, ${height})`);
    await wait(() => ev(`__lesson.said('${id}', 'eevl-lesson-ready').length === 1`), `${id} ready`, 60000);
  };
  const texts = (id, w) => inFrame(id, `[...d.querySelector('#canvas [data-widget-face="${w}"]').querySelectorAll('text')].map(t => t.textContent)`);
  /** A point of a widget inside a frame, in the page. */
  const at = async (id, w, fx, fy) => {
    await ev(`__lesson.frame('${id}').scrollIntoView({block: 'center'})`);
    const [fl, ft] = await ev(`(r => [r.left + 1, r.top + 1])(__lesson.frame('${id}').getBoundingClientRect())`);
    const r = await inFrame(id, `(r => [r.left, r.top, r.width, r.height])(d.querySelector('#canvas [data-widget-face="${w}"]').getBoundingClientRect())`);
    return [fl + r[0] + r[2] * fx, ft + r[1] + r[3] * fy];
  };

  await open('slide', 'part=circuit&group=a', 700, 380);
  await ev(`__lesson.start('slide', {version: 1, app: 'fast-sim', model: ${J(model(300))}})`);
  await wait(() => inFrame('slide', "d.querySelectorAll('#canvas [data-widget-face]').length === 2"), 'the widgets in the slide');
  assert.equal(await inFrame('slide', "d.querySelector('#canvas').dataset.canvasMode"), 'interact', 'a slide is for operating the widgets');
  assert.equal(await inFrame('slide', "d.querySelector('#canvas-mode').getClientRects().length"), 0, 'no Edit/Interact button in the slide');

  // Before ▶ a touch on a control changes nothing, says what to do and shows the bar.
  await sleep(300);   // the view settles on the size of the frame
  await click(...await at('slide', 'S1', 0.8, 0.65));
  assert.equal(number(await texts('slide', 'S1')), 1, 'no command without a run');
  await wait(() => inFrame('slide', "d.documentElement.classList.contains('fs-part-shown')"), 'the bar with ▶ shown');
  assert.equal(await inFrame('slide', "d.querySelector('#run-status').textContent"), 'The commands work while the simulation runs. Press ▶ to start.');
  assert.ok(await inFrame('slide', "(() => { const range = d.createRange(); range.selectNodeContents(d.querySelector('#run-status')); return range.getBoundingClientRect().left >= d.querySelector('#lesson-bar').getBoundingClientRect().right; })()"), 'the bar does not cover the hint');
  await sleep(300);
  await shot('01-slide-stopped');

  // ▶ runs live, although the reader keeps the live plot off, and the control moves the display.
  await inFrame('slide', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('slide', 't.commandsOn'), 'a live run in the slide', 60000);
  assert.deepEqual(await inFrame('slide', "['lesson-run', 'lesson-stop'].map(id => d.getElementById(id).getClientRects().length)"), [0, 1], '■ in the place of ▶ during the run');
  await click(...await at('slide', 'S1', 0.8, 0.65));
  await wait(async () => number(await texts('slide', 'S1')) >= 5, 'the slider takes the command');
  const shown = number(await texts('slide', 'S1'));
  await wait(async () => number(await texts('slide', 'D1')) === 2 * shown, `the display follows: ${2 * shown}`);
  await shot('02-slide-live');
  assert.equal(await inFrame('slide', "w.localStorage.getItem('eevl-fast-sim-live')"), '0', 'the choice of the reader untouched');
  // Back to the start: the initial value again.
  await inFrame('slide', "(d.getElementById('lesson-restore').click(), true)");
  await wait(async () => !(await inFrame('slide', 't.commandsOn')) && number(await texts('slide', 'S1')) === 1, 'Back to the start: the initial value');
  console.log('PASS  a slide with commands: Interact, a hint before ▶, a live run after it, and Back to the start');

  // Without commands nothing changes: the slide runs at once, without the live plot.
  await open('plain', 'part=circuit&group=b', 700, 380);
  await ev(`__lesson.start('plain', {version: 1, app: 'fast-sim', model: ${J(model(0.01, false))}})`);
  await wait(() => inFrame('plain', "d.querySelectorAll('#canvas [data-widget-face]').length === 1"), 'the model without commands');
  await inFrame('plain', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('plain', '!!w.__fastSimLastResult'), 'the run without commands', 60000);
  await wait(async () => number(await texts('plain', 'D1')) === 2, 'the display shows the last value');

  // The editor of the lesson saves how the simulation runs, and a start brings it back.
  await open('setup', 'setup=1', 1150, 600);
  const run = {live: true, continuous: true, window: 2.5, realtime: true};
  await ev(`__lesson.start('setup', {version: 1, app: 'fast-sim', model: ${J(model(1))}, run: ${J(run)}})`);
  await wait(() => inFrame('setup', "!d.getElementById('lesson-restore').disabled"), 'the start in the editor of the lesson');
  await inFrame('setup', "(d.getElementById('lesson-save').click(), true)");
  const saved = (await wait(() => ev("__lesson.said('setup', 'eevl-lesson-save')[0] ?? null"), 'start saved')).state;
  assert.deepEqual(saved.run, run, 'how the simulation runs is part of the start');
  assert.equal(await inFrame('setup', "d.querySelector('#canvas-mode').dataset.mode"), 'edit', 'the editor of the lesson opens for editing');
  // The setup window shows these choices, although the browser keeps the opposite ones: when it opens, opened again and after Back to the start.
  const fields = () => inFrame('setup', `(f => ({live: f('sim-live').checked, continuous: f('sim-continuous').checked, realtime: f('sim-realtime').checked, window: f('sim-window').value,
    off: ['sim-window', 'sim-realtime', 'sim-tStop'].filter((id) => f(id).disabled)}))((id) => d.getElementById(id))`);
  const asSaved = {live: true, continuous: true, realtime: true, window: '2.5', off: ['sim-tStop']};
  assert.deepEqual(await fields(), asSaved, 'the fields of the start');
  for (let i = 0; i < 2; i++) { await inFrame('setup', "(d.getElementById('sim-config').click(), true)"); assert.deepEqual(await fields(), asSaved, 'the window of the settings'); await inFrame('setup', "(d.getElementById('sim-dialog').close(), true)"); }
  await inFrame('setup', "(d.getElementById('sim-continuous').click(), true)");
  assert.deepEqual((await fields()).off, ['sim-window', 'sim-realtime'], 'changed by the teacher');
  await inFrame('setup', "(d.getElementById('lesson-restore').click(), true)");
  await wait(async () => (await fields()).continuous, 'Back to the start');
  assert.deepEqual(await fields(), asSaved, 'the fields after Back to the start');
  console.log('PASS  a slide without commands runs as before; the start keeps how the simulation runs');

  // Linked parts, continuous run: while the circuit runs, the figure of another frame follows; Stop leaves both, and the workspace, with the last values.
  await ev("(['slide', 'plain', 'setup'].forEach((id) => __lesson.frame(id).remove()), true)");
  for (const [id, part] of [['circuit', 'part=circuit'], ['figure', 'part=figure'], ['rows', 'part=workspace&vars=y']]) await open(id, `${part}&group=c`, 700, id === 'circuit' ? 380 : 260);
  for (const id of ['circuit', 'figure', 'rows']) await ev(`__lesson.start('${id}', {version: 1, app: 'fast-sim', model: ${J(model(1))}, run: {live: true, continuous: true, window: 0.5, realtime: true}})`);
  await wait(() => inFrame('circuit', "d.querySelectorAll('#canvas [data-widget-face]').length === 2"), 'the widgets of the circuit');
  await sleep(300);
  const last = () => inFrame('figure', "(f => f ? f.spec.axes[0].traces[0].y.at(-1) : null)(t.figures.exportState().figures[0])");
  await inFrame('circuit', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('circuit', 't.commandsOn'), 'a continuous run', 60000);
  await wait(async () => (await last()) === 2, 'the figure of the other frame follows the run');
  await click(...await at('circuit', 'S1', 0.8, 0.65));
  await wait(async () => number(await texts('circuit', 'S1')) >= 5, 'the slider takes the command');
  const now = 2 * number(await texts('circuit', 'S1'));
  await wait(async () => (await last()) === now, 'the figure shows the command while the run goes on');
  assert.equal(await inFrame('circuit', 't.commandsOn'), true, 'the updates do not stop the run'); assert.equal(await inFrame('figure', 't.liveOn'), false, 'only the circuit runs');
  await shot('02b-linked-live');
  await inFrame('circuit', "(d.getElementById('lesson-stop').click(), true)");
  const row = (id) => inFrame(id, "(r => r ? [r.kind, r.max, r.last ?? null] : null)(t.wsPanel.rows().find((r) => r.name === 'y'))");
  await wait(async () => (await row('rows'))?.[1] === now, 'the workspace of the other frame');
  for (const id of ['circuit', 'figure']) assert.deepEqual(await row(id), await row('rows'), `${id}: the same summary`);
  assert.equal(await last(), now, 'the figure after Stop');
  await inFrame('rows', "(d.getElementById('lesson-restore').click(), true)");
  await wait(async () => (await last()) === null && (await row('circuit')) === null && number(await texts('circuit', 'S1')) === 1, 'Back to the start in every part');
  console.log('PASS  linked parts follow a continuous run and keep its last values when it stops');

  // Digital control: the only signal of the plot is discrete, with more common instants than the plot draws. Stop leaves its own samples in the workspace of every part.
  const sampled = `evlm 1
model lecture_sampled
  netlist
    R = sine(y=x, amp=1, f=3)
    Z = delay(u=x, y=y, Ts=0.01)
    P1 = probe(u=y, name='y')
  end
  simulation = transient(tStop=1, dt=1e-5, decimation=1)
end
`;
  for (const id of ['circuit', 'figure', 'rows']) await ev(`__lesson.start('${id}', {version: 1, app: 'fast-sim', model: ${J(sampled)}, run: {live: true, continuous: true, window: 0.5, realtime: true}})`);
  await wait(() => inFrame('circuit', "d.querySelectorAll('#canvas [data-widget-face]').length === 0"), 'the sampled model');
  await inFrame('circuit', "(d.getElementById('lesson-run').click(), true)");
  await wait(() => inFrame('figure', "(f => (f?.spec.axes[0].traces[0].y.length ?? 0) >= 50)(t.figures.exportState().figures[0])"), 'the samples of a whole window in the other frame', 60000);
  await inFrame('circuit', "(d.getElementById('lesson-stop').click(), true)");
  const samples = (id) => inFrame(id, "(r => r ? [r.rows, r.min, r.max, r.last] : null)(t.wsPanel.rows().find((r) => r.name === 'y'))");
  await wait(() => samples('rows'), 'the workspace of a discrete signal');
  const [count, min, max, end] = await samples('rows');
  assert.ok(count >= 50 && count <= 51, `${count} samples in 0.5 s with Ts = 0.01 s`);
  assert.ok(min < -0.98 && max > 0.98, `${min} ${max}`);
  assert.ok(Math.abs((await last()) - end) < 1e-5, 'the last sample in the figure (rounded in the exported state) and in the workspace');
  for (const id of ['circuit', 'figure']) assert.deepEqual(await samples(id), [count, min, max, end], `${id}: the same samples`);
  console.log('PASS  linked parts: Stop keeps the samples of a discrete signal, counted at its own instants');

  // Presenter Mode: the audience window shows the same Canvas while the teacher operates it.
  await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-fast-sim-live','1')}catch{}`});
  await size(1366, 850);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready === '1'"), 'FastSim ready', 60000);
  await ev(`window.__fastSimTest.openModelText(${J(model(300))}, 'c.evlm')`);
  const face = (w) => `document.querySelector('#canvas [data-widget-face="${w}"]')`;
  const faceTexts = (w) => ev(`[...${face(w)}.querySelectorAll('text')].map(t => t.textContent)`);
  await wait(() => ev(`!!${face('S1')}`), 'widgets drawn');
  await ev("document.querySelector('#canvas-mode').click()");
  await ev('(window.__presenterHost.open(), true)');
  const target = await wait(async () => (await cdp('Target.getTargets')).targetInfos.find((x) => x.type === 'page' && x.url.includes('/presenter/view.html')), 'the presentation window');
  const {sessionId} = await cdp('Target.attachToTarget', {targetId: target.targetId, flatten: true});
  await cdp('Runtime.enable', {}, sessionId);
  await wait(() => ev("window.__presenterHost.snapshot().status === 'connected'"), 'the presentation connected');
  await ev('window.__fastSimTest.runSimulation()');
  await wait(() => ev('window.__fastSimTest.commandsOn'), 'a live run while presenting', 60000);
  // The mirror keeps no data attributes: a value is the text drawn after the caption of its widget.
  const audienceTexts = () => ev(`(() => { const all = (root) => [root, ...[...root.querySelectorAll('*')].map((e) => e.shadowRoot ?? e.contentDocument).filter(Boolean).flatMap(all)];
    return all(document).flatMap((root) => [...root.querySelectorAll('text')].map((t) => t.textContent)); })()`, {sessionId});
  const audience = async (caption) => { const t = await audienceTexts(); return t.includes(caption) ? Number(t[t.indexOf(caption) + 1]) : NaN; };
  for (const fraction of [0.8, 0.35]) {
    const r = await ev(`(r => [r.left, r.top, r.width, r.height])(${face('S1')}.getBoundingClientRect())`);
    const before = number(await faceTexts('S1'));
    await click(r[0] + r[2] * fraction, r[1] + r[3] * 0.65);
    await wait(async () => number(await faceTexts('S1')) !== before, 'the teacher operates the slider while presenting');
    const value = number(await faceTexts('S1'));
    await wait(async () => (await audience('gain')) === value && (await audience('y = 2x')) === 2 * value, `the audience sees ${value} and ${2 * value}`);
  }
  await shot('03-presenting');
  await ev('(window.__presenterHost.close(), true)');
  console.log('PASS  Presenter Mode: the controls work and the audience sees each value');
  assert.deepEqual(runtimeErrors, [], runtimeErrors.join('\n'));
} finally {
  await page.close();
}
