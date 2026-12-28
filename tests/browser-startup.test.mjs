import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startChrome} from '../scripts/lib/browser-startup.mjs';

// A small stand-in for Chromium: records its arguments and profile, can crash,
// hang, or expose a DevTools page and accept the real WebSocket handshake.
const fake = `
import http from 'node:http';
import {createHash} from 'node:crypto';
import {appendFileSync, existsSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [mode, log, ...args] = process.argv.slice(2);
const profile = args.find(arg => arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
const first = !existsSync(log);
appendFileSync(log, JSON.stringify({profile, args}) + '\\n');
if (mode === 'crash' || (mode === 'once' && first)) {
  console.error('fake Chrome startup diagnostic');
  process.exit(17);
}
if (mode === 'hang') {
  setInterval(() => {}, 1000);
} else {
  const server = http.createServer((req, res) => {
    res.end(JSON.stringify([{type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:' + server.address().port + '/devtools/page/fake'}]));
  });
  server.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n');
  });
  server.listen(0, '127.0.0.1', () => writeFileSync(join(profile, 'DevToolsActivePort'), server.address().port + '\\n/devtools/browser/fake\\n'));
}
`;
async function fixture(t, mode) {
  const dir = await mkdtemp(join(tmpdir(), 'eevl-start-test-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const script = join(dir, 'fake.mjs'), log = join(dir, 'attempts.log');
  await writeFile(script, fake);
  const warnings = [];
  return {options: {executable: process.execPath, args: [script, mode, log], timeoutMs: 3000, warn: (message) => warnings.push(message)}, warnings,
    records: async () => (await readFile(log, 'utf8')).trim().split('\n').map(JSON.parse)};
}
const gone = (profile) => assert.rejects(access(profile), {code: 'ENOENT'});

test('Chrome startup retries an early exit, logs stderr and uses a fresh profile and dynamic port', async (t) => {
  const f = await fixture(t, 'once');
  const browser = await startChrome(f.options);
  try {
    assert.equal(browser.ws.readyState, WebSocket.OPEN);
    assert.equal(browser.failure(), null);
    const records = await f.records();
    assert.equal(records.length, 2);
    assert.notEqual(records[0].profile, records[1].profile);
    for (const entry of records) assert.ok(entry.args.includes('--remote-debugging-port=0'));
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /code=17.*fake Chrome startup diagnostic/s);
    await gone(records[0].profile);
  } finally { await browser.close(); }
  for (const entry of await f.records()) await gone(entry.profile);
});

test('Chrome startup reports all attempts and cleans up profiles when every attempt exits', async (t) => {
  const f = await fixture(t, 'crash');
  await assert.rejects(startChrome(f.options), error => {
    assert.match(error.message, /attempt 1\/3.*attempt 2\/3.*attempt 3\/3/s);
    assert.equal((error.message.match(/fake Chrome startup diagnostic/g) ?? []).length, 3);
    return true;
  });
  const records = await f.records();
  assert.equal(records.length, 3);
  assert.equal(new Set(records.map(x => x.profile)).size, 3);
  for (const entry of records) await gone(entry.profile);
});

test('Chrome startup timeout is bounded and kills the stuck attempt before returning', async (t) => {
  const f = await fixture(t, 'hang');
  await assert.rejects(startChrome({...f.options, timeoutMs: 1000, attempts: 1}), /Chrome page: startup timed out after 1000 ms/);
  const records = await f.records();
  assert.equal(records.length, 1);
  await gone(records[0].profile);
});

test('a missing Chrome executable fails immediately instead of repeating a permanent error', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'eevl-missing-chrome-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const warnings = [];
  await assert.rejects(startChrome({executable: join(dir, 'missing'), warn: message => warnings.push(message)}), error => {
    assert.match(error.message, /attempt 1\/3.*ENOENT/s);
    assert.doesNotMatch(error.message, /attempt 2/);
    return true;
  });
  assert.deepEqual(warnings, []);
});
