import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { raceDeadline } from '../scripts/lib/browser-deadline.mjs';

test('browser deadline preserves success, rejection and bounded cleanup', async () => {
  assert.equal(await raceDeadline(Promise.resolve(42), 60000), 42);
  const failure = Error('operation failed');
  await assert.rejects(raceDeadline(Promise.reject(failure), 60000), error => error === failure);
  const never = new Promise(() => {});
  assert.equal(await raceDeadline(never, 5), undefined);
  const timeout = Error('deadline expired');
  await assert.rejects(raceDeadline(never, 5, timeout), error => error === timeout);
});

test('a completed browser operation leaves no timer keeping Node alive', () => {
  const url = new URL('../scripts/lib/browser-deadline.mjs', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { raceDeadline } from ${JSON.stringify(url)};
    await raceDeadline(Promise.resolve(), 60000);
    try { await raceDeadline(Promise.reject(Error('test')), 60000); } catch {}
  `], {encoding: 'utf8', timeout: 10000});
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
});
