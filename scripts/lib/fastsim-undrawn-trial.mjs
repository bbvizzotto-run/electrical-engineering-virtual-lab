// Browser trial of the text applied without a drawing, and of the domain rules in the edits made on the Canvas (docs/VISUAL-EDITOR.md): each open project has its own applied text,
// scenarios and RMS regions follow the text that runs, saving does not touch the document of the drawing, and a dragged part has its wires routed again or goes back.
// Used by scripts/check-fastsim-acceptance-browser.mjs, in a page of the FastSim opened with ?test=1.
import assert from 'node:assert/strict';
import {enclosedShaft, shaftAndWire} from '../../tests/helpers/enclosed-shaft.mjs';

const T = 'window.__fastSimTest', J = JSON.stringify;
export async function undrawnTrial({ev, wait, cdp, sleep, only = null}) {
  const status = () => ev(`document.querySelector('#run-status').textContent`), warnings = () => ev(`document.querySelector('#console-warn').textContent`);
  const said = () => ev(`document.querySelector('#canvas .eev-status, .eev-status').textContent`);   // the status line of the Canvas
  const drawing = () => ev(`JSON.stringify([${T}.doc.state.components.map(c=>[c.id,c.position]),${T}.doc.state.wires])`);
  const open = async (text, name) => { const r = await ev(`${T}.openModelText(${J(text)}, ${J(name)})`); assert.ok(r.ok, J(r)); await sleep(50); };
  const apply = async (text) => { await ev(`${T}.textEditor.setText(${J(text)}),${T}.applyText(),0`); };
  const type = async (text) => {   // as the person does: only then the page knows that the text changed
    await ev(`document.querySelector('#tab-model').click(),${T}.textEditor.focus()`); await sleep(150);
    for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', {type, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2});
    await cdp('Input.insertText', {text}); await wait(async () => (await ev(`${T}.textEditor.getText()`)) === text, 'typed');
  };
  const tab = async (n) => { await ev(`document.querySelectorAll('#doc-tabs .eev-tab')[${n}].click()`); await sleep(100); };
  const start = () => ev(`window.__fastSimLastResult=null;${T}.runSimulation(),0`);
  const current = async () => { await start(); await wait(() => ev(`!!window.__fastSimLastResult`), 'result', 60000); await wait(() => ev(`!document.querySelector('#run-sim').disabled`), 'ended'); return Math.round(1e3 * await ev(`Array.from(window.__fastSimLastResult.signals.i).at(-1)`)) / 1e3; };
  const refused = async (pattern) => { await start(); await sleep(600); assert.equal(await ev(`!!window.__fastSimLastResult`), false, 'nothing ran'); assert.equal(await ev(`document.querySelector('#run-sim').disabled`), false); assert.match(await status(), pattern); };
  const step = async (name, fn) => { if (only && !only.includes(name)) return; try { await fn(); } catch (e) { if (!only) throw e; console.log(`FAIL ${name}: ${e.message.split('\n').slice(0, 6).join(' | ')}`); return; } if (only) console.log(`ok ${name}`); };
  const count = () => ev(`document.querySelectorAll('#doc-tabs .eev-tab').length`);

  await step('projects', async () => {   // two projects, each with its own text applied and refused
    const base = await count();
    await open(enclosedShaft({inside: true}), 'projeto-a.evlm'); await apply(enclosedShaft({load: true, volts: 20}));
    await open(enclosedShaft({inside: true, volts: 40}), 'projeto-b.evlm'); await apply(enclosedShaft({load: true, volts: 50}));
    const [a, b] = await count() === base + 2 ? [base, base + 1] : [base - 1, base];
    assert.equal(await current(), 5, 'B runs its own text');
    await tab(a); assert.equal(await current(), 2, 'A still runs the text applied in A');
    await tab(b); assert.equal(await current(), 5);
    // a duplicate has the text applied in its original, and the original keeps it
    assert.ok((await ev(`${T}.projectTabs.duplicate()`)).ok); assert.equal(await current(), 5);
    await tab(b); assert.equal(await current(), 5); await tab(a); assert.equal(await current(), 2);
    // the same text as the one applied in A, only pasted in another project: it was not applied there
    await open(enclosedShaft({inside: true, volts: 30}), 'projeto-c.evlm'); await type(enclosedShaft({load: true, volts: 20}));
    await refused(/not applied/i);
    // a new edit forgets the applied text, even when the text comes back
    await tab(a); await type(`${enclosedShaft({load: true, volts: 20})}% x\n`); await type(enclosedShaft({load: true, volts: 20}));
    await refused(/not applied/i);
  });
  await step('scenarios', async () => {
    await open(enclosedShaft({inside: true, scenarios: true}), 'cenarios.evlm'); await apply(enclosedShaft({load: true, volts: 20, scenarios: true}));
    await ev(`${T}.scenarioActions.runSelected(['base','dobro']).then(()=>0)`);
    assert.equal(await ev(`${T}.scnResults.size`), 0, 'no result of the earlier text in the name of the applied one'); assert.match(await status(), /scenarios belong to the previous model/);
    assert.equal(await current(), 2); assert.equal(await ev(`${T}.scnResults.size`), 0, 'nor is this run the result of a scenario on the screen');
  });
  await step('scenarios-first-load', async () => {   // opened without a drawing, the document is the text: its scenarios run
    await open(enclosedShaft({volts: 20, scenarios: true}), 'cenarios-sem-desenho.evlm'); assert.equal(await ev(`${T}.doc.state.components.length`), 0);
    await ev(`${T}.scenarioActions.runSelected(['base','dobro']).then(()=>0)`);
    assert.deepEqual(await ev(`['base','dobro'].map(n=>{const m=${T}.scnResults.get(n)?.msg;return m?Math.round(1e6*Array.from(m.signals.i).at(-1))/1e6:${T}.scnResults.get(n)?.failed?'failed':null})`), [2, 1]);
    assert.doesNotMatch(await warnings(), /TypeError|Cannot read/);
  });
  await step('rms-first-load', async () => { await open(enclosedShaft({region: true}), 'rms-sem-desenho.evlm'); await refused(/uses the regions of the diagram/); });
  await step('rms-applied', async () => { await open(enclosedShaft({inside: true}), 'emt-rms.evlm'); await apply(enclosedShaft({load: true, region: true})); await refused(/uses the regions of the diagram/); });
  await step('rms-earlier', async () => {   // the earlier drawing has the RMS region, the text applied does not: it is a time simulation
    await open(enclosedShaft({inside: true, region: true}), 'rms-emt.evlm'); await apply(enclosedShaft({load: true, volts: 20})); assert.equal(await current(), 2);
  });
  await step('save', async () => {
    const wires = `  wires\n    W1 = wire(J1.p, J2.p)\n    W2 = wire(J3.p, J4.p)\n    W3 = wire(V1.p, AM.p, via=[780 -100; 870 -100; 870 60])\n  end\n`;
    const good = enclosedShaft({inside: true, wires}), bad = enclosedShaft({load: true, wires});
    await open(good, 'salvar.evlm'); await apply(bad);
    const hand = () => ev(`JSON.stringify(${T}.doc.state.wires.find(w=>w.vertices.some(p=>p.y===-100))?.vertices??null)`), route = await hand(); assert.match(route, /-100/);
    const before = await drawing(), text = () => ev(`${T}.evlmDoc.text`), same = async () => { assert.equal(await text(), good); assert.equal(await drawing(), before); assert.equal(await ev(`${T}.evlmDoc.canUndo`), false); };
    await ev(`(()=>{window.__saved=[];window.__cancel=true;window.showSaveFilePicker=async()=>{if(window.__cancel)throw new DOMException('no','AbortError');return {name:'salvar.evlm',createWritable:async()=>({write:async(x)=>{window.__saved.push(typeof x==='string'?x:await new Blob([x]).text())},close:async()=>{}})}}})()`);
    await ev(`document.querySelector('#act-save-file').click()`); await sleep(300); await same(); assert.deepEqual(await ev(`window.__saved`), [], 'cancelled');
    await ev(`window.__cancel=false;document.querySelector('#act-save-file').click()`); await wait(() => ev(`window.__saved.length>0`), 'saved'); await same();
    assert.equal(await ev(`window.__saved[0]`), bad, 'the bytes of the Text tab');
    assert.equal(await current(), 1, 'and Simulate still runs the text applied');
    await open(enclosedShaft({inside: true}), 'outra.evlm'); await tab(await count() - 2); await same();   // another project and back
    await apply(enclosedShaft({inside: true, load: true, wires}));
    assert.equal(await hand(), route, 'corrected: the wire drawn by hand is still there'); assert.equal(await ev(`${T}.doc.state.components.some(c=>c.id==='R2')`), true);
  });
  await step('drag', async () => {
    await open(shaftAndWire(), 'arrastar.evlm'); await ev(`${T}.view.fit?.(),0`); await sleep(100);
    const client = (x, y) => ev(`(()=>{const s=${T}.view.svg,p=new DOMPoint(${x},${y}).matrixTransform(s.getScreenCTM());return {x:p.x,y:p.y}})()`);
    const drag = async (id, dx, dy) => {
      const c = await ev(`(()=>{const r=document.querySelector('#canvas .eev-comp[data-id=${id}]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`), a = await client(0, 0), b = await client(dx, dy), to = {x: c.x + b.x - a.x, y: c.y + b.y - a.y};
      const send = (type, p, buttons) => cdp('Input.dispatchMouseEvent', {type, ...p, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1});
      await send('mouseMoved', c, 0); await send('mousePressed', c, 1); await sleep(80); for (let k = 1; k <= 8; k++) await send('mouseMoved', {x: c.x + (to.x - c.x) * k / 8, y: c.y + (to.y - c.y) * k / 8}, 1); await send('mouseReleased', to, 0); await sleep(150);
    };
    const at = (id) => ev(`${T}.doc.getComponent('${id}').position.y`), broken = () => ev(`document.querySelectorAll('#canvas [data-bent]').length`), start = await drawing();
    await drag('J2', 0, 60);
    assert.equal(await drawing(), start, 'the shaft would not be straight: the edit is taken back'); assert.match(await said(), /Edit undone.*straight/); assert.equal(await broken(), 0);
    assert.deepEqual(await ev(`[${T}.stack.canUndo,${T}.stack.canRedo]`), [false, false]);
    await drag('R', 0, 400);
    assert.equal(await at('R'), 400); assert.match(await said(), /routed again/i);
    assert.equal(await ev(`${T}.stack.undoDepth`), 1); await ev(`${T}.stack.undo(),0`); assert.equal(await drawing(), start);
  });
  await step('reshape', async () => {   // a shaft dragged by its segment or by a junction goes back; the one of a gearbox may turn
    const client = (x, y) => ev(`(()=>{const s=${T}.view.svg,p=new DOMPoint(${x},${y}).matrixTransform(s.getScreenCTM());return {x:p.x,y:p.y}})()`);
    const drag = async (from, to) => {
      const a = await client(...from), b = await client(...to), send = (type, p, buttons) => cdp('Input.dispatchMouseEvent', {type, ...p, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: 1});
      await send('mouseMoved', a, 0); await send('mousePressed', a, 1); await sleep(80); for (let k = 1; k <= 8; k++) await send('mouseMoved', {x: a.x + (b.x - a.x) * k / 8, y: a.y + (b.y - a.y) * k / 8}, 1); await send('mouseReleased', b, 0); await sleep(150);
    };
    const steps = () => ev(`[${T}.stack.canUndo,${T}.stack.canRedo]`), full = () => ev(`JSON.stringify([${T}.doc.state.wires,${T}.doc.state.junctions])`), bent = () => ev(`document.querySelectorAll('#canvas [data-bent]').length`);
    await open(shaftAndWire(), 'eixo.evlm'); let start = await full();
    for (const y of [170, 270]) { await drag([350, 220], [350, y]); assert.match(await said(), /Edit undone.*straight/); assert.equal(await full(), start); assert.deepEqual(await steps(), [false, false]); }
    await open(shaftAndWire().replace('W1 = wire(J1.p, J2.p)', 'N1 = junction(x=300, y=220)\n    W1 = wire(J1.p, N1)\n    W6 = wire(N1, J2.p)'), 'juncao.evlm'); start = await full(); assert.match(start, /"N1"/);
    await drag([300, 220], [300, 260]); assert.match(await said(), /Edit undone.*straight/); assert.equal(await full(), start); assert.deepEqual(await steps(), [false, false]);
    await drag([300, 220], [380, 220]); assert.equal(await ev(`${T}.doc.state.junctions[0].position.x`), 380, 'along the shaft'); assert.equal(await bent(), 0);
    await open(shaftAndWire({gear: true}), 'engrenagem.evlm'); start = await full();
    await drag([350, 220], [350, 270]); assert.notEqual(await full(), start, 'the shaft of a gearbox takes corners'); assert.equal(await bent(), 0);
    await ev(`${T}.stack.undo(),0`); assert.equal(await full(), start);
  });
}
