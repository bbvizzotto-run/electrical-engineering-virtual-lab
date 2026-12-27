// Real-browser check of parfor with C Code Blocks that keep their program in a file (docs/SCRIPT-PARFOR.md): the model runs in the compute Workers with the C compiled once by the
// page, and Stop ends a block whose C never returns while the page keeps answering.
// Usage: CHROME=/usr/bin/google-chrome EEVL_CHROME_NO_SANDBOX=1 node scripts/check-parfor-programs-browser.mjs
import assert from 'node:assert/strict';
import {launchPage, sleep} from './lib/browser-page.mjs';

const page = await launchPage();
const {ev, wait} = page;
const run = async (...args) => {   // ev does not wait for a promise: start it and poll the answer
  await ev(`window.__r = null; window.__run(${args.join(',')}).then((r) => { window.__r = r; })`);
  await wait(() => ev('window.__r !== null'), `run ${args}`, 40000);
  return ev('window.__r');
};
try {
  await page.navigate('/tests/browser/parfor-programs.html');
  await wait(() => ev("document.body.dataset.ready==='1'"), 'fixture');
  const ok = await run(false);
  assert.match(ok.text, /4\s+8/, JSON.stringify(ok));
  console.log(`PASS  parfor runs the C block of a file in the compute Workers (${ok.ms} ms): ${ok.text.trim().split('\n').pop()}`);
  const stopped = await run(true, 3000);
  assert.equal(stopped.how, 'stopped', JSON.stringify(stopped));
  assert.ok(stopped.ms < 8000, `Stop ended the infinite C loop in ${stopped.ms} ms`);
  console.log(`PASS  Stop ends an infinite C loop inside parfor (${stopped.ms} ms after Run, Stop at 3000 ms)`);
  const again = await run(false);
  assert.match(again.text, /4\s+8/, JSON.stringify(again));
  console.log('PASS  the next run works after the Stop');
} finally { await page.close(); }
