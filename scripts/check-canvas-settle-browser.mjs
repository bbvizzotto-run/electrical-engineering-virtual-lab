// A refused edit of the FastSim Canvas in a real browser: 45° tilt and duplicate that the domain rules refuse leave the drawing, the history, the selection
// and the listeners (dirty flag, revision, results) as they were; an accepted one is one step of undo. Run: node scripts/check-canvas-settle-browser.mjs
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';
import {shaftAndWire} from '../tests/helpers/enclosed-shaft.mjs';
const page = await launchPage(), {ev, wait, runtimeErrors} = page;
const T = 'window.__fastSimTest';
try {
  await page.size(1440, 900);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');
  // R close to the shaft: its tilt of 45° leaves no valid path for the wires
  await ev(`${T}.openModelText(${JSON.stringify(shaftAndWire({ry: 180}))},'tilt.evlm')`);
  await wait(() => ev(`${T}.doc.state.components.some((c) => c.id === 'R')`), 'drawing');
  await ev(`window.__heard = []; ${T}.stack.subscribe((e) => window.__heard.push(e.type)); ${T}.stack.clearHistory(); window.__heard.length = 0`);
  const snap = () => ev(`(() => ({undo: ${T}.stack.undoDepth, redo: ${T}.stack.redoDepth, sel: ${T}.view.getSelection(), heard: window.__heard.length, tilt: ${T}.doc.getComponent('R').tilt === true, components: ${T}.doc.state.components.length}))()`);
  await ev(`${T}.view.selectComponents(['R'])`);
  const start = await snap();
  await ev(`${T}.view.rotate45()`);
  const after = await snap();
  assert.deepEqual(after, start, 'the refused tilt leaves drawing, history, selection and listeners as they were');
  assert.match(await ev('document.body.innerText'), /Edição desfeita|Edit undone|Edición deshecha/, 'the refusal was said');
  // duplicate of the shaft over the circuit: refused (no valid path), the selection stays
  await ev(`${T}.view.selectComponents(['J1', 'J2'])`);
  const before = await snap();
  await ev(`${T}.view.duplicate()`);
  const dup = await snap();
  // an accepted duplicate is one step of undo; a refused one leaves everything as it was
  if (dup.components === before.components) assert.deepEqual(dup, before);
  else { assert.equal(dup.undo, before.undo + 1); await ev(`${T}.view.undo()`); assert.equal((await snap()).components, before.components); }
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS Canvas: refused edits leave the drawing, history, selection and listeners as they were');
} finally { await page.close(); }
