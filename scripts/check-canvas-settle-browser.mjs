// Edits of the FastSim Canvas that the domain rules refuse, in a real browser: the 45° tilt and a duplicate (the view's own paths) leave the whole drawing (the same
// state object), the history, the selection, the listeners and the revision / dirty flag of the project, and the results shown, as they were; accepted ones are one
// step of undo and redo. Run: node scripts/check-canvas-settle-browser.mjs
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';
import {shaftAndWire} from '../tests/helpers/enclosed-shaft.mjs';
const page = await launchPage(), {ev, wait, runtimeErrors} = page;
const T = 'window.__fastSimTest';
const STALE = /Resultados mantidos|Results kept|Resultados conservados/;
/** Everything the refusal must not touch. `same`: the state object is the very one kept at `mark`. */
const snap = () => ev(`(() => { const p = ${T}.projectTabs, a = p.list().find((x) => x.id === p.activeId);
  return {undo: ${T}.stack.undoDepth, redo: ${T}.stack.redoDepth, sel: ${T}.view.getSelection(), heard: window.__heard.length, revision: p.revision, dirty: !!a?.dirty,
    json: JSON.stringify(${T}.doc.state), same: window.__mark === ${T}.doc.state, stale: /${STALE.source}/.test(document.body.innerText)}; })()`);
async function open(text, name) {
  await ev(`${T}.openModelText(${JSON.stringify(text)}, ${JSON.stringify(name)})`);
  await wait(() => ev(`${T}.doc.state.components.some((c) => c.id === 'R')`), 'drawing');
  await ev(`${T}.stack.clearHistory(); ${T}.projectTabs.markClean(); true`);
  await ev(`${T}.runSimulation(); true`);
  await wait(() => ev("!document.querySelector('#run-sim').disabled"), 'simulation done', 60000);
  await ev(`window.__heard = []; ${T}.stack.subscribe((e) => window.__heard.push(e.type)); window.__mark = ${T}.doc.state; true`);
}
try {
  await page.size(1440, 900);
  await page.navigate('/experiments/fast-sim/index.html?test=1');
  await wait(() => ev("document.documentElement.dataset.ready==='1'"), 'ready');

  // 1. a tilt that leaves no valid path (R close to the shaft)
  await open(shaftAndWire({ry: 180}), 'tilt.evlm');
  await ev(`${T}.view.selectComponents(['R'])`);
  const t0 = await snap(); assert.equal(t0.stale, false, 'results are valid before the edit');
  await ev(`${T}.view.rotate45()`);
  const t1 = await snap();
  assert.deepEqual(t1, {...t0, same: true}, 'the refused tilt changed nothing: state, history, selection, listeners, revision, dirty flag, results');
  assert.match(await ev('document.body.innerText'), /Edição desfeita|Edit undone|Edición deshecha/, 'the refusal was said');

  // 2. the same view, an accepted tilt (R far from the shaft): one step of undo, and the results are marked as old (the check of the check)
  await open(shaftAndWire({ry: 100}), 'tilt-ok.evlm');
  await ev(`${T}.view.selectComponents(['R'])`);
  const a0 = await snap(); await ev(`${T}.view.rotate45()`);
  const a1 = await snap();
  assert.equal(a1.undo, a0.undo + 1); assert.equal(await ev(`${T}.doc.getComponent('R').tilt === true`), true); assert.ok(a1.heard > a0.heard); assert.ok(a1.revision > a0.revision); assert.equal(a1.dirty, true);
  assert.equal(a1.stale, true, 'an accepted edit does mark the results as old');
  const done = await ev(`JSON.stringify(${T}.doc.state)`);
  await ev(`${T}.view.undo()`); assert.equal(await ev(`JSON.stringify(${T}.doc.state)`), a0.json); await ev(`${T}.view.redo()`); assert.equal(await ev(`JSON.stringify(${T}.doc.state)`), done);

  // 3. duplicate: R copied two grid steps down puts its pins on the shaft (another domain): refused, and a second try is refused in the same place
  await open(shaftAndWire({ry: 180}), 'dup-refused.evlm');
  await ev(`${T}.view.selectComponents(['R'])`);
  const d0 = await snap(); await ev(`${T}.view.duplicate()`); await ev(`${T}.view.duplicate()`);
  assert.deepEqual(await snap(), {...d0, same: true}, 'a refused duplicate changes nothing, however many times it is tried');

  // 4. duplicate far from the shaft: accepted, one step of undo and redo, with the copy selected
  await open(shaftAndWire({ry: 100}), 'dup-ok.evlm');
  await ev(`${T}.view.selectComponents(['R'])`);
  const c0 = await snap(); await ev(`${T}.view.duplicate()`);
  const c1 = await snap();
  assert.equal(c1.undo, c0.undo + 1); assert.equal(await ev(`${T}.doc.state.components.length`), 7);
  const dup = await ev(`${T}.doc.state`).then(() => ev(`${T}.view.getSelection()`)); assert.equal(dup.length, 1); assert.notEqual(dup[0], 'c:R');
  const kept = c1.json; await ev(`${T}.view.undo()`); assert.equal(await ev(`JSON.stringify(${T}.doc.state)`), c0.json); await ev(`${T}.view.redo()`); assert.equal(await ev(`JSON.stringify(${T}.doc.state)`), kept);
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS Canvas: refused edits change nothing (state, history, selection, listeners, revision, results); accepted ones are one step of undo');
} finally { await page.close(); }
