import assert from 'node:assert/strict';
import http from 'node:http';
import {after, before, test} from 'node:test';
import {fetchBytes} from '../scripts/lib/fetch-retry.mjs';

let server, base, plan = [], asked = 0;
before(async () => {
  server = http.createServer((request, response) => {
    asked++;
    const next = plan.shift() ?? 200;
    if (next === 'drop') { request.socket.destroy(); return; }
    // Headers and part of the body, and then nothing.
    if (next === 'stall') { response.writeHead(200, {'content-length': 10}); response.write('ab'); return; }
    response.writeHead(next).end(next === 200 ? Buffer.from([0, 255, 10]) : 'no');
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}/f`;
});
after(() => { server.closeAllConnections(); server.close(); });
const get = (answers, options) => { plan = [...answers]; asked = 0; return fetchBytes(base, {wait: 1, log() {}, ...options}); };

test('fetchBytes: a server out of reach for a moment is asked again', async () => {
  assert.deepEqual([...await get([])], [0, 255, 10]);
  assert.equal(asked, 1);
  assert.deepEqual([...await get([503, 'drop', 429])], [0, 255, 10]);
  assert.equal(asked, 4);
  assert.deepEqual([...await get(['stall'], {timeout: 200})], [0, 255, 10]);
  assert.equal(asked, 2);
});

test('fetchBytes: gives up after the last attempt, and at once when the answer is final', async () => {
  await assert.rejects(get([503, 503, 503, 200], {attempts: 3}), /HTTP 503 \(3 attempts\)$/);
  assert.equal(asked, 3);
  await assert.rejects(get([404]), /\/f: HTTP 404$/);
  assert.equal(asked, 1);
});

test('fetchBytes: says each new attempt', async () => {
  const lines = [];
  await get([500, 502], {log: line => lines.push(line)});
  assert.deepEqual(lines, [`${base}: HTTP 500. Trying again (2/5).`, `${base}: HTTP 502. Trying again (3/5).`]);
});
