import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const guide = (await readFile(new URL('../docs/EEVL-LECTURE-AI.md', import.meta.url), 'utf8')).replace(/\r\n?/g, '\n');

test('Guia para IA: o catálogo acompanha data/simulators.json', () => {
  const { status, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/build-lecture-ai-guide.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
});

test('Guia para IA: o aplicativo do exemplo está no catálogo, com o mesmo endereço', async () => {
  const [, id, address] = /data-app="([^"]+)" data-app-view="compact"><a href="([^"]+)"/.exec(guide);
  const app = JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8')).find(item => item.id === id);
  assert.ok(app.lessonView && address.endsWith(`/${app.path}`));
});
