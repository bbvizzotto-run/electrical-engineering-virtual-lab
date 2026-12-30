// The parts of the study that ran in Firefox, by WebDriver BiDi and without another program.
//   node scripts/benchmarks/equation-editors/firefox.mjs <mathlive package> <firefox>
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { siteEquations, TOPICS } from './corpus.mjs';
import { editorPolicy, serve } from './server.mjs';

const [library, program] = process.argv.slice(2);
assert.ok(library && program, 'Diga a pasta do pacote mathlive e o executável do Firefox.');
const sleep = time => new Promise(done => setTimeout(done, time));
const all = [...new Set([...await siteEquations(), ...Object.values(TOPICS).flat()])];
const server = await serve(library, await editorPolicy()), profile = await mkdtemp(join(tmpdir(), 'eevl-firefox-')), port = 9378;
await writeFile(join(profile, 'user.js'), 'user_pref("network.proxy.type", 0);\n');
const firefox = spawn(program, ['--headless', '--no-remote', '--remote-debugging-port', String(port), '--profile', profile, 'about:blank'], { stdio: 'ignore', env: { ...process.env, HOME: profile } });
try {
  let socket;
  for (let turn = 0; turn < 60 && !socket; turn++) {
    await sleep(500);
    const trial = new WebSocket(`ws://127.0.0.1:${port}/session`);
    socket = await new Promise(done => { trial.onopen = () => done(trial); trial.onerror = () => done(null); });
  }
  assert.ok(socket, 'O Firefox não respondeu.');
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const answer = JSON.parse(data), [done, fail] = waiting.get(answer.id) ?? [];
    waiting.delete(answer.id);
    if (answer.type === 'error') fail?.(new Error(answer.message)); else done?.(answer.result);
  };
  const send = (method, params = {}) => new Promise((done, fail) => { waiting.set(++last, [done, fail]); socket.send(JSON.stringify({ id: last, method, params })); });
  const { capabilities } = await send('session.new', { capabilities: {} });
  const [{ context }] = (await send('browsingContext.getTree')).contexts;
  await send('browsingContext.setViewport', { context, viewport: { width: 1000, height: 700 } });
  const ev = async expression => {
    const { type, result, exceptionDetails } = await send('script.evaluate', { expression: `(async () => JSON.stringify(await (${expression})))()`, target: { context }, awaitPromise: true });
    if (type === 'exception') throw new Error(exceptionDetails.text);
    return JSON.parse(result.value ?? 'null');
  };
  const open = async query => {
    await send('browsingContext.navigate', { context, url: server.url + query, wait: 'complete' });
    for (let turn = 0; turn < 50 && !await ev('!!window.study'); turn++) await sleep(100);
    await ev('study.ready');
  };
  console.log(`Firefox ${capabilities.browserVersion}`);
  const drawings = {};
  for (const [name, query] of [['published', '?adapter=0'], ['reference', '?adapter=0&attributes=1'], ['adapted', '']]) {
    await open(query);
    const list = drawings[name] = [];
    for (const latex of all) {
      await ev(`(document.querySelector('#fields').replaceChildren(), study.field(${JSON.stringify(latex)}), 1)`);
      await ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(1))))');
      if (name !== 'published') list.push((await send('browsingContext.captureScreenshot', { context })).data);
    }
    console.log(`${name}: ${all.length} equations,`, await ev('study.violations.length'), 'violations');
  }
  console.log('Drawings that differ from the reference:', all.filter((_latex, at) => drawings.reference[at] !== drawings.adapted[at]).length);
  await open('');
  console.log('Read back equal:', await ev(`${JSON.stringify(all)}.filter(latex => study.field(latex).value === latex).length`), 'of', all.length);
  // \uE014 is the right arrow. The window of this test does not have the focus of the system: see 7.2.2.
  for (const [name, query] of [['reference', '?adapter=0&attributes=1'], ['adapted', '']]) {
    await open(query);
    await ev("(study.field('').focus(), 1)");
    await sleep(500);
    for (const value of 'V=1/2\uE014+x^2\uE014+alpha') {
      await send('input.performActions', { context, actions: [{ type: 'key', id: 'keys', actions: [{ type: 'keyDown', value }, { type: 'keyUp', value }] }] });
      await sleep(40);
    }
    await sleep(400);
    console.log(`Typed, ${name}:`, await ev("document.querySelector('math-field').value"), '; the page has the focus:', await ev('document.hasFocus()'));
  }
  await ev('(mathVirtualKeyboard.show(), 1)');
  await sleep(1000);
  console.log('Virtual keyboard:', await ev("document.querySelectorAll('.MLK__keycap').length"), 'keys,', await ev('study.violations.length'), 'violations');
  socket.close();
} finally {
  const ended = new Promise(done => firefox.once('exit', done));
  firefox.kill(); await ended; server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
