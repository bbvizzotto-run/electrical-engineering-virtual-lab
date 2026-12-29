// Real-browser check of the command widgets in the FastSim (slider, button): Interact mode of the shared Canvas, commands of a live run, pause, restart.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-fastsim-commands-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, runtimeErrors, cdp, sleep} = page;
const T = 'window.__fastSimTest', J = JSON.stringify;
const MODEL = `evlm 1
model commands_demo
  netlist
    S1 = cmd_slider(y=x, caption='gain', min=0, max=10, step=1, initial=1)
    B1 = cmd_button(y=b, caption='go')
    K1 = cmd_knob(y=k, caption='knob', min=0, max=10, step=1, initial=2)
    M1 = cmd_selector(y=m, caption='mode', options='Low=10, High=20', initial=1)
    XY1 = cmd_xy(x=px, y=py, caption='pad', xmin=0, xmax=10, x0=0, ymin=0, ymax=10, y0=0, step=1)
    D5 = display(u=px, decimals=0)
    D6 = display(u=py, decimals=0)
    D3 = display(u=k, decimals=0)
    D4 = display(u=m, decimals=0)
    G = gain(u=x, y=y, K=2)
    D1 = display(u=y, caption='y = 2x', decimals=0)
    D2 = display(u=b, caption='b', decimals=0)
  end
  simulation = transient(tStop=300, dt=1e-5, decimation=30000)
  layout
    S1 = place(x=40, y=60)
    B1 = place(x=40, y=160)
    G = place(x=260, y=60)
    K1 = place(x=40, y=220)
    M1 = place(x=40, y=330)
    XY1 = place(x=580, y=140)
    D5 = place(x=760, y=160)
    D6 = place(x=760, y=220)
    D3 = place(x=420, y=240)
    D4 = place(x=420, y=330)
    D1 = place(x=420, y=60)
    D2 = place(x=420, y=160)
  end
  wires
    W1 = wire(S1.y, G.u)
    W2 = wire(G.y, D1.u)
    W3 = wire(B1.y, D2.u)
    W4 = wire(K1.y, D3.u)
    W5 = wire(M1.y, D4.u)
    W6 = wire(XY1.x, D5.u)
    W7 = wire(XY1.y, D6.u)
  end
end
`;
const EXPR = `evlm 1
model commands_expr
  parameters
    N = param(2)
  end
  netlist
    M1 = cmd_selector(y=m, options='A=10, B=20, C=30', initial=N)
    S1 = cmd_slider(y=x, min=0, max=Top, step=1, initial=N+4)
    P1 = cmd_xy(x=px, y=py, xmin=0, xmax=Top, x0=N+1, ymin=0, ymax=Top, y0=N, step=1)
    D3 = display(u=px, decimals=0)
    D4 = display(u=py, decimals=0)
    D1 = display(u=m, decimals=0)
    D2 = display(u=x, decimals=0)
  end
  simulation = transient(tStop=3000, dt=1e-5, decimation=30000)
  layout
    M1 = place(x=40, y=60)
    S1 = place(x=40, y=180)
    P1 = place(x=40, y=280)
    D3 = place(x=420, y=300)
    D4 = place(x=420, y=360)
    D1 = place(x=420, y=60)
    D2 = place(x=420, y=180)
  end
  wires
    W1 = wire(M1.y, D1.u)
    W2 = wire(S1.y, D2.u)
    W3 = wire(P1.x, D3.u)
    W4 = wire(P1.y, D4.u)
  end
  \`\`\`evls init
  Top = 4*N;
  \`\`\`
end
`;
const face = (id) => `document.querySelector('#canvas [data-widget-face=${J(id)}]')`;
const texts = (id) => ev(`[...${face(id)}.querySelectorAll('text')].map(t=>t.textContent)`);
const rect = (id) => ev(`(()=>{const r=${face(id)}.getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);
const mouse = (type, x, y, extra = {}) => cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
const click = async (x, y, hold = 0) => { await mouse('mouseMoved', x, y, {buttons: 0}); await mouse('mousePressed', x, y); if (hold) await sleep(hold); await mouse('mouseReleased', x, y); };
const running = () => ev(`document.querySelector('#run-sim').disabled`);

try {
  await size(1366, 850);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source: `try{localStorage.setItem('eevl-language','en');localStorage.setItem('eevl-theme','light');localStorage.setItem('eevl-fast-sim-live','1')}catch{}`});
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev(`document.documentElement.dataset.ready==='1' || !!document.documentElement.dataset.error`), 'ready');
  assert.equal(await ev(`document.documentElement.dataset.error||''`), '');
  await ev(`${T}.openModelText(${J(MODEL)},'c.evlm')`);
  await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 11, 'eleven widgets drawn');
  const types = await ev(`${T}.doc.state.components.map(c=>c.type).join()`);
  assert.match(types, /cmd_slider,cmd_button/, types);

  // the palette offers the commands in the Widgets category
  assert.ok(await ev(`[...document.querySelectorAll('.fs-cat-name')].some(n=>n.textContent==='Widgets')`), 'category Widgets');

  // Interact mode: the toggle is in the toolbar; before a run the commands are disabled and say why
  assert.equal(await ev(`document.querySelector('#canvas-mode').dataset.mode`), 'edit');
  await ev(`document.querySelector('#canvas-mode').click()`);
  assert.equal(await ev(`document.querySelector('#canvas-mode').dataset.mode`), 'interact');
  let r = await rect('S1');
  await click(r.x + r.w * 0.8, r.y + r.h * 0.7);
  assert.ok((await texts('S1')).some((t) => t.startsWith('1')), `value untouched while stopped: ${await texts('S1')}`);
  assert.match(await ev(`document.querySelector('#run-status')?.textContent||''`), /Interact mode|live run/i);
  await shot('01-stopped-interact');

  // a live run (real time): the slider commands the gain
  await ev(`${T}.runSimulation()`);
  await wait(() => ev(`${T}.commandsOn`), 'commands enabled');   // the run told the values of the widgets
  r = await rect('S1');
  await click(r.x + r.w * 0.8, r.y + r.h * 0.65);
  await wait(async () => { const t = await texts('S1'); return t.some((x) => /^[5-9]/.test(x) && Number(x.replace(/[^\d.]/g, '')) >= 5); }, 'slider shows the new value');
  const shown = Number((await texts('S1')).find((x) => /^\d/.test(x)).replace(/[^\d.]/g, ''));
  await wait(async () => (await texts('D1')).some((x) => Number(x) === 2 * shown), `display follows: 2 x ${shown}`);
  // the knob by dragging, the selector by its arrow
  r = await rect('K1');
  { const x = r.x + r.w / 2, y = r.y + r.h / 2; await mouse('mouseMoved', x, y, {buttons: 0}); await mouse('mousePressed', x, y); await mouse('mouseMoved', x, y - 40); await mouse('mouseMoved', x, y - 400); await mouse('mouseReleased', x, y - 400); }
  await wait(async () => (await texts('D3')).includes('10'), 'the knob reaches its limit');
  r = await rect('M1'); await click(r.x + r.w * 0.9, r.y + r.h * 0.7); await wait(async () => (await texts('D4')).includes('20'), 'the selector sends the number of the option');
  assert.ok((await texts('M1')).includes('High'));
  // the XY control: a point far up and to the right commands both limits
  r = await rect('XY1');
  { const x = r.x + r.w * 0.4, y = r.y + r.h * 0.5; await mouse('mouseMoved', x, y, {buttons: 0}); await mouse('mousePressed', x, y); 
    await ev(`${face('XY1')}.first=true`); await ev(`${T}.view.refresh();true`); assert.equal(await ev(`${face('XY1')}.first===true`), false, 'the Canvas drew the component again in the middle of the drag');
    await mouse('mouseMoved', x + 300, y - 300); await mouse('mouseReleased', x + 300, y - 300); }
  await wait(async () => (await texts('D5')).includes('10') && (await texts('D6')).includes('10'), 'both axes reach their limits'); assert.ok((await texts('XY1')).includes('10, 10'));
  await shot('02-live-command');

  // a button: press and release are two events, the display sees the 1 while it is held
  const rb = await rect('B1');
  await mouse('mouseMoved', rb.x + rb.w / 2, rb.y + rb.h / 2, {buttons: 0});
  await mouse('mousePressed', rb.x + rb.w / 2, rb.y + rb.h / 2);
  await wait(async () => (await texts('D2')).includes('1'), 'display shows 1 while pressed');
  await mouse('mouseReleased', rb.x + rb.w / 2, rb.y + rb.h / 2);
  await wait(async () => (await texts('D2')).includes('0'), 'display back to 0 after release');

  // pause freezes the commands
  await ev(`document.querySelector('#pause-sim').click()`);
  await sleep(300);
  r = await rect('S1');
  const before = await texts('S1');
  await click(r.x + r.w * 0.2, r.y + r.h * 0.65);
  assert.deepEqual(await texts('S1'), before, 'a paused run does not take commands');
  await ev(`document.querySelector('#pause-sim').click()`);

  // end of the run: commands are logged with their effective step, and the widget returns to the initial value
  await wait(async () => !(await running()), 'run finished', 40000);
  const log = await ev(`JSON.stringify(window.__fastSimLastResult.inputLog||null)`);
  const entries = JSON.parse(log);
  assert.ok(entries && entries.length >= 3, `command log: ${log}`);
  assert.ok(entries.every((e) => Number.isInteger(e.step) && Number.isFinite(e.t) && e.id), 'step and instant recorded');
  const edges = entries.filter((e) => e.id === 'B1');
  assert.deepEqual(edges.map((e) => e.value), [1, 0]);
  assert.ok(edges[1].step > edges[0].step, 'press and release at different steps');
  assert.ok((await texts('S1')).some((t) => t.startsWith('1')), `initial value after the run: ${await texts('S1')}`);

  // a scenario keeps the commands only when asked, writes them in the .evlm, and repeats them only when it is chosen
  const act = (name, a) => ev(`(()=>{const b=document.querySelector('.fs-scn[data-name="${name}"] [data-act="${a}"]');if(!b||b.disabled)throw new Error('no ${a} of ${name}');b.click();return true})()`);
  const type = (sel, v) => ev(`(()=>{const i=document.querySelector(${J(sel)});i.value=${J(v)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const finished = () => wait(async () => !(await running()), 'run finished', 60000);
  const last = () => ev(`JSON.stringify((window.__fastSimLastResult?.inputLog??[]).map(e=>[e.step,e.t,e.id,e.value]))`).then(JSON.parse);
  const finalY = () => ev(`(()=>{const s=window.__fastSimLastResult.signals.D1;return s[s.length-1]})()`);
  const recordedRun = entries.map((e) => [e.step, e.t, e.id, e.value]), liveEnd = await finalY();
  await ev(`document.querySelector('#tab-scenarios').click()`);
  await wait(() => ev(`!!document.querySelector('#scn-commands')`), 'the form offers the recorded commands');
  assert.equal(await ev(`document.querySelector('#scn-commands').checked`), false, 'not kept unless asked');
  await ev(`document.querySelector('#scn-commands').click()`);
  await type('#scn-label', 'Class'); await ev(`document.querySelector('#scn-add').click()`);
  await wait(() => ev(`!!document.querySelector('.fs-scn[data-name="class"] [data-act=replay]')`), 'the scenario has commands');
  assert.deepEqual(await ev(`${T}.model.scenarios[0].commands`), recordedRun.map(([, t, id, v]) => [t, id, v]));
  assert.equal(await ev(`${T}.doc.getComponent('S1').params.initial`), '1', 'the Inspector keeps the initial value');
  await shot('03-scenario-with-commands');

  // with «save results», the CSV named after the scenario is only for a run that repeats its commands
  await ev(`(()=>{window.__csv=[];const c=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download)window.__csv.push(this.download);else c.call(this)};${T}.model.scenarios[0].save=true;return true})()`);
  const csv = () => ev(`window.__csv.splice(0)`);

  // Simulate, with the scenario not chosen by its name: a live run, no commands
  await ev(`${T}.runSimulation()`); await wait(() => ev(`${T}.commandsOn`), 'run started: the widgets command a run that repeats nothing');
  await finished(); assert.deepEqual(await last(), []); assert.equal(await finalY(), 2); assert.deepEqual(await csv(), [], 'no CSV for a run without the commands of the scenario');

  // its button repeats them, step by step, and takes no other commands
  await act('class', 'run'); await wait(running, 'replay started');
  await sleep(300); assert.equal(await ev(`${T}.commandsOn`), false, 'a replay takes no commands');
  await wait(async () => !(await running()) || (await texts('S1')).some((t) => t.startsWith(String(shown))), 'the slider shows the repeated command'); await shot('04-replay');
  await finished(); assert.deepEqual(await last(), recordedRun, 'the same commands in the same steps'); assert.equal(await finalY(), liveEnd); assert.deepEqual(await csv(), ['commands_demo-class.csv']);
  assert.ok((await texts('S1')).some((t) => t.startsWith('1')), 'initial value after the replay');

  // the box turns the replay off; the file keeps the commands
  await act('class', 'replay'); await act('class', 'run'); await wait(() => ev(`${T}.commandsOn`), 'live again');
  r = await rect('S1'); await click(r.x + r.w * 0.5, r.y + r.h * 0.65); await finished(); assert.equal((await last()).length, 1); assert.deepEqual(await csv(), [], 'no CSV for a run commanded by hand');
  const text = await ev(`${T}.modelEvlmText()`); assert.match(text, /commands=\[[\d.e-]+, 'S1', /);
  await ev(`${T}.openModelText(${J('TEXT')},'again.evlm')`.replace(J('TEXT'), J(text)));
  await wait(() => ev(`!!document.querySelector('.fs-scn[data-name="class"] [data-act=replay]:checked')`), 'the file opens with the commands');
  await ev(`${T}.runSimulation()`); await wait(() => ev(`${T}.commandsOn`), 'run of the opened file: opening a file chooses nothing'); await finished(); assert.deepEqual(await last(), []);

  await act('class', 'drop-commands'); assert.equal(await ev(`'commands' in ${T}.model.scenarios[0]`), false);

  // a continuous run, stopped by hand, records too: the scenario ends where it was stopped
  await ev(`localStorage.setItem('eevl-fast-sim-continuous','1')`); await page.navigate('/experiments/fast-sim/index.html?test=1&again');
  await wait(() => ev(`document.documentElement.dataset.ready==='1'`), 'ready again');
  await ev(`${T}.openModelText(${J(MODEL)},'c.evlm')`); await ev(`document.querySelector('#canvas-mode').click()`);
  await ev(`${T}.runSimulation()`); await wait(() => ev(`${T}.commandsOn`), 'continuous run'); await sleep(600);
  r = await rect('S1'); await click(r.x + r.w * 0.8, r.y + r.h * 0.65); await sleep(1200);
  await ev(`document.querySelector('#stop-sim').click()`); await wait(async () => !(await running()), 'stopped');
  await ev(`document.querySelector('#tab-scenarios').click()`); await wait(() => ev(`!!document.querySelector('#scn-commands')`), 'the stopped run left its commands');
  await ev(`document.querySelector('#scn-commands').click()`); await type('#scn-label', 'Cont'); await ev(`document.querySelector('#scn-add').click()`);
  const cont = JSON.parse(await ev(`JSON.stringify([${T}.model.scenarios[0].commands,${T}.model.simulation.tStop])`));
  assert.ok(cont[0].length >= 1 && cont[0][0][1] === 'S1', J(cont)); assert.ok(cont[1] >= cont[0].at(-1)[0] && cont[1] !== 300, `stop time: ${cont[1]}`);

  // past the limit the recording is refused, and says so: a part of it would pass for the whole
  await ev(`${T}.runSimulation()`); await wait(() => ev(`${T}.commandsOn`), 'long run');
  await ev(`(async()=>{for(let i=0;i<1300;i++){for(const t of ['keydown','keyup'])${face('B1')}.dispatchEvent(new KeyboardEvent(t,{key:' ',bubbles:true}));if(i%100===99)for(let k=0;k<200&&${T}.recorded.n<2*(i+1);k++)await new Promise(r=>setTimeout(r,25))}})()`);   // each batch waits for the engine to apply it: the queue has a limit
  await wait(() => ev(`${T}.recorded.n===2600`), 'every edge counted'); assert.equal(await ev(`${T}.recorded.rows.length`), 0);
  await ev(`document.querySelector('#stop-sim').click()`); await wait(async () => !(await running()), 'stopped');
  await wait(() => ev(`!!document.querySelector('[data-act=commands-full]')`), 'the form says why'); assert.equal(await ev(`!!document.querySelector('#scn-commands')`), false);

  // initial value and limits that are expressions of the model: the faces show what the engine uses, and the first command starts from it, not recorded as a command
  await ev(`${T}.openModelText(${J(EXPR)},'e.evlm')`); await wait(async () => (await ev(`document.querySelectorAll('#canvas [data-widget-face]').length`)) === 7, 'model with expressions');
  await ev(`${T}.runSimulation()`); await wait(() => ev(`${T}.commandsOn`), 'commands enabled');
  assert.ok((await texts('M1')).includes('B'), `face of the selector: ${await texts('M1')}`); assert.ok((await texts('S1')).some((t) => t.startsWith('6')), `face of the slider: ${await texts('S1')}`);
  await wait(async () => (await texts('D1')).includes('20') && (await texts('D2')).includes('6'), 'the engine uses the same values'); assert.equal(await ev(`${T}.recorded.n`), 0);
  r = await rect('M1'); await click(r.x + r.w * 0.9, r.y + r.h * 0.7);
  await wait(async () => (await texts('D1')).includes('30'), 'the first command is the next option'); assert.ok((await texts('M1')).includes('C'));
  r = await rect('S1'); await click(r.x + r.w - 4, r.y + r.h * 0.65); await wait(async () => (await texts('D2')).includes('8'), 'the limit is the one of the model');
  assert.ok((await texts('D3')).includes('3') && (await texts('D4')).includes('2'), 'the first point of the XY control');
  await ev(`${face('P1')}.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`); await wait(async () => (await texts('D3')).includes('4'), 'one step from the point of the model'); assert.ok((await texts('D4')).includes('2'), 'the other axis stays');
  await shot('05-expressions');
  assert.equal(await ev(`${T}.doc.getComponent('M1').params.initial`), 'N', 'the document keeps the expression');
  await ev(`document.querySelector('#stop-sim').click()`); await wait(async () => !(await running()), 'stopped');

  assert.deepEqual(runtimeErrors, [], `no console errors: ${runtimeErrors.join('\n')}`);
  console.log('Command widgets in the FastSim: passed.');
} finally { await page.close(); }
