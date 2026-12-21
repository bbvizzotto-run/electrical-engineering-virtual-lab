import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';
import { buildLectureL0 } from './build-lecture-l0.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const temporary = await mkdtemp(join(artifacts, 'lecture-l0-'));
const file = join(temporary, 'aula.html');
const local = pathToFileURL(file).href;
let page;
try {
  await writeFile(file, await buildLectureL0(), 'utf8');
  page = await launchPage();
  const active = () => page.ev("document.querySelector('.slide:not([hidden])')?.dataset.slideId");
  const key = async (key, keyCode) => {
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: keyCode });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: keyCode });
  };
  const online = offline => page.cdp('Network.emulateNetworkConditions', {
    offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
  });
  const ready = url => page.wait(() => page.ev(`location.href === ${JSON.stringify(url)} &&
    !!document.querySelector('nav:not([hidden])') && document.querySelector('output')?.value.includes('400 Mb/s')`),
  `Leitor e Worker em ${new URL(url).protocol}`);

  await page.cdp('Network.enable');
  await online(true);
  await page.size(1280, 820);
  await page.cdp('Page.navigate', { url: local });
  await ready(local);
  assert.equal(await active(), 'mapa-do-experimento');
  assert.equal(await page.ev("document.querySelectorAll('tbody tr').length"), 5);
  assert.equal(await page.ev("document.querySelector('[data-previous]').disabled"), true);

  await key('ArrowRight', 39);
  assert.equal(await active(), 'atualizacao-perdida');
  assert.equal(await page.ev("document.activeElement.tagName"), 'H2');
  await page.ev("document.querySelector('#published-limit').focus()");
  await key('ArrowLeft', 37);
  assert.equal(await active(), 'atualizacao-perdida');
  await page.ev("document.querySelector('#published-limit').value = '720'; document.querySelector('#simulate').click()");
  await page.wait(() => page.ev("document.querySelector('output').value.includes('720 Mb/s')"), 'Worker atualizado');
  await page.ev("document.querySelector('[data-next]').click()");
  assert.equal(await active(), 'referencias-e-alcance');
  assert.match(await page.ev("document.querySelector('[data-session-view] output').value"), /720 Mb\/s.*100 Mb\/s/);
  await page.ev("document.querySelector('[data-previous]').click()");
  assert.equal(await page.ev("document.querySelector('#published-limit').value"), '720');
  console.log('OK: file:// sem rede, teclado, foco e sessão compartilhada em Worker.');

  await page.size(390, 800, true);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.ev('window.scrollTo(0, 0)');
  const button = await page.ev(`(() => {
    const rect = document.querySelector('[data-next]').getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [button] });
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.wait(async () => await active() === 'referencias-e-alcance', 'Navegação por toque');
  assert.equal(await page.ev('document.documentElement.scrollWidth === innerWidth'), true);
  await page.cdp('Emulation.setEmulatedMedia', { media: 'print' });
  assert.equal(await page.ev("[...document.querySelectorAll('.slide')].filter(x => getComputedStyle(x).display !== 'none').length"), 3);
  assert.equal(await page.ev("getComputedStyle(document.querySelector('nav')).display"), 'none');
  await page.cdp('Emulation.setEmulatedMedia', { media: '' });
  console.log('OK: largura de 390 px, toque e visualização dos três slides na impressão.');

  const hosted = `/artifacts/${basename(temporary)}/aula.html`;
  await online(false);
  await page.navigate(hosted);
  await ready(`http://127.0.0.1:${page.port}${hosted}`);
  assert.equal(await active(), 'mapa-do-experimento');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: via HTTP, conteúdo e Worker sob CSP sem erros de execução.');

  await page.cdp('Emulation.setScriptExecutionDisabled', { value: true });
  const staticUrl = `${local}?leitura-estatica`;
  await page.cdp('Page.navigate', { url: staticUrl });
  await page.wait(async () => {
    const { root } = await page.cdp('DOM.getDocument');
    return root.documentURL === staticUrl;
  }, 'Página sem JavaScript');
  await page.cdp('Emulation.setScriptExecutionDisabled', { value: false });
  assert.equal(await page.ev("document.querySelectorAll('.slide:not([hidden])').length"), 3);
  assert.equal(await page.ev("document.querySelector('nav').hidden"), true);
  console.log('OK: os três slides continuam legíveis com JavaScript desativado.');
} finally {
  await page?.close();
  await rm(temporary, { recursive: true, force: true });
}
