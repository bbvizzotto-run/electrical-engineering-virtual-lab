// Study of the visual editor of equations (docs/EEVL-LECTURE-RESEARCH.md, 7.2.2). Development only.
//   see the commands in the document
//   node scripts/benchmarks/equation-editors/run.mjs <mathlive package>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { launchPage, sleep } from '../../lib/browser-page.mjs';
import { HOSTILE, REWRITES, siteEquations, TOPICS } from './corpus.mjs';
import { editorPolicy, serve } from './server.mjs';

const library = process.argv[2];
assert.ok(library, 'Diga a pasta do pacote mathlive.');
const source = await readFile(join(library, 'mathlive.min.mjs'));
const about = JSON.parse(await readFile(join(library, 'package.json'), 'utf8'));
console.log(`mathlive ${about.version}: ${source.length} bytes, gzip ${gzipSync(source, { level: 9 }).length}, sha256 ${createHash('sha256').update(source).digest('hex')}`);

const site = await siteEquations(), topics = Object.values(TOPICS).flat(), all = [...new Set([...site, ...topics])];
const server = await serve(library, await editorPolicy());
const page = await launchPage({ shots: process.env.SHOTS ?? null });
const { cdp, ev, wait, shot, size } = page;
const open = async query => {
  await cdp('Page.navigate', { url: server.url + query });
  await wait(() => ev('!!window.study'), 'Página');
  await ev('study.ready');
};
const count = list => Object.entries(list.reduce((found, item) => ({ ...found, [item]: (found[item] ?? 0) + 1 }), {}));
const percentile = (values, at) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * at))];
const key = async (text, name = text, code = 0, modifiers = 0) => {
  const params = { key: name, code: name.length > 1 ? name : /[a-z]/i.test(name) ? `Key${name.toUpperCase()}` : '', windowsVirtualKeyCode: code, modifiers };
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...params, ...(text ? { text } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
};
const hash = data => createHash('sha256').update(data).digest('hex');

try {
  await size(1000, 700);
  const { product } = await cdp('Browser.getVersion');
  console.log(product);

  // 1. The policy and the drawings, each equation alone. ?attributes=1 allows the attributes: it is the reference.
  const drawings = {};
  for (const [name, query] of [['published', '?adapter=0'], ['reference', '?adapter=0&attributes=1'], ['adapted', '']]) {
    await open(query);
    const list = drawings[name] = [];
    for (const latex of all) {
      await ev(`(() => { document.querySelector('#fields').replaceChildren(); study.field(${JSON.stringify(latex)}); })()`);
      await ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
      if (name !== 'published') list.push(hash((await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 40, width: 1000, height: 400, scale: 1 } })).data));
    }
    console.log(`${name}: ${all.length} equations,`, (await ev('study.violations')).length, 'violations');
  }
  const different = all.filter((_latex, at) => drawings.reference[at] !== drawings.adapted[at]);
  console.log('Drawings that differ from the reference:', different.length, different);

  // 2. LaTeX: opened and read, and then with an edit that is undone.
  await ev(`(async () => { globalThis.katex = (await import('/katex/katex.mjs')).default; })()`);
  const texts = await ev(`(() => ${JSON.stringify([...all, ...REWRITES])}.map((latex, at) => {
    document.querySelector('#fields').replaceChildren();
    const draw = text => { try { return katex.renderToString(text, { displayMode: true, output: 'html', trust: false }); } catch (error) { return 'error'; } };
    const field = study.field(latex), read = field.value, errors = field.errors.map(error => error.code + ' ' + (error.arg ?? ''));
    field.executeCommand('moveToMathfieldEnd'); field.executeCommand(['insert', 'x']);
    const inserted = field.value; field.executeCommand('deleteBackward'); const edited = field.value;
    document.querySelector('#fields').replaceChildren(); const visual = study.visualEditable(study.field(), latex);
    return { latex, listed: at < ${all.length}, visual, same: read === latex, read, errors, changed: inserted !== read, edited, before: draw(latex), after: draw(edited) };
  }))()`);
  const known = texts.filter(item => item.before !== 'error');
  // E_b and E_{b} are other elements and the same drawing: what counts is the picture.
  await ev(`(() => { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/katex/katex.min.css'; document.head.append(link); document.querySelector('#fields').replaceChildren(); return new Promise(done => { link.onload = () => done(1); }); })()`);
  for (const item of known.filter(item => item.after !== item.before && item.after !== 'error')) {
    const pictures = [];
    for (const latex of [item.latex, item.edited]) {
      await ev(`(async () => { katex.render(${JSON.stringify(latex)}, document.querySelector('#final'), { displayMode: true, output: 'html', trust: false }); document.body.offsetWidth; await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); })()`);
      pictures.push(hash((await cdp('Page.captureScreenshot', { format: 'png' })).data));
    }
    if (pictures[0] === pictures[1]) item.after = item.before;
  }
  for (const [name, listed] of [['of the site and by topic', true], ['that a rewriting could lose', false]]) {
    const group = texts.filter(item => item.listed === listed), drawn = known.filter(item => item.listed === listed);
    console.log(`Equations ${name}: ${group.filter(item => item.same).length} of ${group.length} read back equal; KaTeX draws ${drawn.length}, and after an edit ${drawn.filter(item => item.after === item.before).length} of those keep the drawing; the visual field may change ${group.filter(item => item.visual).length}`);
    for (const item of drawn.filter(item => item.after !== item.before)) console.log('  the drawing changes:', item.latex, '→', item.edited, item.visual ? 'ALLOWED' : '(only in LaTeX)');
    for (const item of group.filter(item => !item.visual && (item.after === item.before))) console.log('  only in LaTeX, by caution:', item.latex, '→', item.edited);
  }
  assert.deepEqual(known.filter(item => item.visual && item.after !== item.before).map(item => item.latex), [], 'The visual field never opens an equation that an edit would spoil');

  // 3. Text that a page can receive. What it asks from the network counts too, also when the policy refuses it.
  const asked = [];
  await open('');
  page.hold(asked);
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  const hostile = await ev(`(() => { globalThis.alert = () => { globalThis.ran = true; }; return ${JSON.stringify(HOSTILE)}.map(latex => {
    document.querySelector('#fields').replaceChildren();
    let read; try { read = study.field(latex).value; } catch (error) { return [latex.slice(0, 60), 'threw ' + error.message]; }
    const root = document.querySelector('math-field').shadowRoot;
    return [latex.slice(0, 60), read === latex, root.querySelectorAll('img,script,style,a,[onclick],[onerror],[style*=url]').length];
  }); })()`);
  await sleep(300);
  console.log('Hostile:', JSON.stringify(hostile), 'ran:', await ev('globalThis.ran === true'), 'violations:', count(await ev('study.violations')), 'asked from the network:', asked);
  const rules = await ev('study.adapter.text');
  assert.ok(!/url|src\(|image|expression|@|display: none/i.test(rules), rules);
  assert.ok(rules.split('\n').every(rule => /^\[data-csp="\d+"\]:not\(#_#_\) \{[^{}]*\}$/.test(rule)));
  assert.deepEqual([asked, await ev('study.violations')], [[], []], 'Neither a request nor one that the policy refused');
  await cdp('Fetch.disable');
  console.log('Rules made by the hostile text and its pages:', rules.split('\n').length, ', all of one element, without an address');

  // 4. Typing, with the keys of the browser, and what opens around the field.
  await open('');
  await ev("(() => { const field = study.field(''); field.focus(); })()");
  await sleep(500);
  const type = async text => { for (const letter of text) await key(letter, letter, letter.toUpperCase().charCodeAt(0)); };
  await type('V=1/2'); await key('', 'ArrowRight', 39); await type('+x^2'); await key('', 'ArrowRight', 39); await type('+alpha');
  await sleep(400);
  const FIELD = "document.querySelector('math-field')";
  await key('', 'ArrowRight', 39);
  console.log('Typed:', await ev(`${FIELD}.value`));
  await key('', 'z', 90, 2); console.log('Undo:', await ev(`${FIELD}.value`));
  await key('', 'ArrowLeft', 37, 8); await key('', 'ArrowLeft', 37, 8);
  console.log('Selection:', await ev(`${FIELD}.getValue(${FIELD}.selection)`), 'marked:', await ev(`${FIELD}.shadowRoot.querySelectorAll('.ML__selection').length`));
  await key('', 'End', 35); await type('\\fra'); await sleep(500); await shot('comando');
  console.log('Suggestions:', await ev("document.querySelector('#mathlive-suggestion-popover')?.textContent.slice(0, 80)"));
  await key('', 'Escape', 27);
  await ev(`${FIELD}.value = String.raw\`\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}\`; ${FIELD}.executeCommand('moveToMathfieldStart'); ${FIELD}.executeCommand('moveToNextChar'); 0`);
  await sleep(400); await shot('matriz');
  const step = async name => { console.log(`  violations after ${name}:`, JSON.stringify(count(await ev('study.violations.splice(0)')))); };
  await step('typing, suggestions and matrix');
  await ev("mathVirtualKeyboard.show()"); await sleep(1200);
  const keys = await ev("document.querySelectorAll('.MLK__keycap').length"); await shot('teclado'); await step('virtual keyboard');
  await ev('mathVirtualKeyboard.hide()'); await sleep(500);
  const place = await ev(`(() => { const box = ${FIELD}.shadowRoot.querySelector('[part=menu-toggle]').getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`);
  const press = async (x, y, button = 'left') => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button, clickCount: 1 }); };
  await press(...place); await sleep(600); await shot('menu'); await step('the menu of MathLive');
  await key('', 'Escape', 27);
  await ev(`${FIELD}.menuItems = []; 0`); await press(...place); await press(100, 80, 'right'); await sleep(500); await step('the same, with menuItems empty');
  console.log('Virtual keyboard:', keys, 'keys. Left out:', await ev('[...study.adapter.unknown]'), 'rules:', await ev('study.adapter.rules'));

  // 5. In a scaled stage, a click puts the caret where it was made.
  await open('');
  await ev("(() => { const stage = document.createElement('div'); stage.className = 'scaled'; document.querySelector('#fields').append(stage); study.field('a+b+c+d+e+f', stage); })()");
  await sleep(200);
  const spots = await ev(`[...${FIELD}.shadowRoot.querySelectorAll('.ML__mathit')].map(letter => { const box = letter.getBoundingClientRect(); return [letter.textContent, box.right - 1, box.y + box.height / 2]; })`);
  const hits = [];
  for (const [letter, x, y] of spots) {
    for (const step of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type: step, x, y, button: 'left', clickCount: 1 });
    hits.push(await ev(`${FIELD}.getValue(0, ${FIELD}.position)`).then(text => text.endsWith(letter)));
    await sleep(350);
  }
  console.log('Stage at half size, clicks at the right letter:', hits.filter(Boolean).length, 'of', hits.length);

  // 6. Time of each key, until the drawing has its layout, in a short and in a long equation. And memory.
  for (const [name, query] of [['reference', '?adapter=0&attributes=1'], ['adapted', '']]) for (const [label, latex] of [['short', 'V='], ['long', site.reduce((a, b) => b.length > a.length ? b : a)]]) {
    await open(query);
    await ev(`(() => { const field = study.field(${JSON.stringify(latex)}); field.focus(); field.executeCommand('moveToMathfieldEnd'); globalThis.spent = [];
      globalThis.edits = 0; field.addEventListener('input', () => { edits++; });
      const draw = study.MathfieldElement.createHTML; globalThis.adapting = []; study.MathfieldElement.createHTML = text => { const at = performance.now(), result = draw(text); adapting.push(performance.now() - at); return result; };
      addEventListener('keydown', () => { const at = performance.now(); queueMicrotask(() => setTimeout(() => { field.shadowRoot.querySelector('[part=content]').getBoundingClientRect(); }, 0)); requestAnimationFrame(() => { const from = performance.now(); setTimeout(() => { field.getBoundingClientRect(); spent.push([performance.now() - at, performance.now() - from]); }, 0); }); }, true); })()`);
    await sleep(500);
    for (let n = 0; n < 200; n++) { await key(n % 2 ? '' : 'b', n % 2 ? 'Backspace' : 'b', n % 2 ? 8 : 66); await sleep(12); }
    await sleep(200);
    const spent = await ev('spent.map(item => item[0])'), adapting = await ev('adapting');
    await cdp('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp('Runtime.getHeapUsage');
    console.log(`${name}, ${label} (${latex.length} letters, ${await ev('edits')} edits, ${await ev('study.adapter?.rules ?? 0')} rules): key p50 ${percentile(spent, .5).toFixed(1)} ms, p95 ${percentile(spent, .95).toFixed(1)} ms; hook p50 ${percentile(adapting, .5).toFixed(2)} ms, p95 ${percentile(adapting, .95).toFixed(2)} ms; heap ${(usedSize / 1e6).toFixed(1)} MB; import ${await ev('study.times.import.toFixed(0)')} ms, first field ${await ev('study.times.first.toFixed(0)')} ms`);
  }
  // 7. A long session: every equation, in several sizes, opened and closed again and again.
  await open('');
  for (let round = 1; round <= 5; round++) {
    await ev(`(async () => { for (const latex of ${JSON.stringify(all)}) { const field = study.field(latex); field.style.fontSize = '${14 + round * 6}px'; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); field.executeCommand('moveToMathfieldEnd'); field.executeCommand(['insert', '\\\\frac{${round}}{x}']); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); field.remove(); } })()`);
    await cdp('HeapProfiler.collectGarbage');
    console.log(`Session, ${round * all.length} equations opened and changed: ${await ev('study.adapter.rules')} rules, heap ${((await cdp('Runtime.getHeapUsage')).usedSize / 1e6).toFixed(1)} MB`);
  }

  const errors = page.runtimeErrors.filter(text => !/favicon|Applying inline style/.test(text));
  console.log('Errors in the page:', errors.length, errors.slice(0, 5).map(text => text.split('\n')[0].slice(0, 200)));
} finally { await page.close(); server.close(); }
