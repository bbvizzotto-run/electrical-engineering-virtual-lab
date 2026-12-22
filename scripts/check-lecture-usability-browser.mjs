import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
await mkdir(artifacts, { recursive: true });
const folder = await mkdtemp(join(artifacts, 'lecture-usability-'));
const single = process.env.EDITOR_FILE ? pathToFileURL(process.env.EDITOR_FILE).href : null;
let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: folder });
  const open = async (example = false) => {
    await page.cdp('Page.navigate', { url: 'about:blank' });
    const query = example ? '?example=sistemas-arquivos' : '';
    if (single) await page.cdp('Page.navigate', { url: single + query });
    else await page.navigate(`/experiments/lecture-l2/${query}`);
    await page.wait(() => ev(`document.querySelectorAll('#slide-list li').length === ${example ? 3 : 1}`), 'Editor');
    await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  };
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const rect = selector => ev(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
  const css = (selector, name) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(name)})`);
  const settle = () => ev('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
  const codes = { Escape: 27, Enter: 13, Tab: 9, ArrowRight: 39, ArrowLeft: 37, F5: 116 };
  const press = async (key, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: codes[key], modifiers, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) });
  };
  const type = text => page.cdp('Input.insertText', { text });
  const doubleClick = async selector => {
    const box = await rect(selector);
    const at = { x: box.x + Math.min(40, box.width / 2), y: box.y + box.height / 2, button: 'left' };
    for (const clickCount of [1, 2]) for (const kind of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type: kind, ...at, clickCount, buttons: kind === 'mousePressed' ? 1 : 0 });
  };
  const visible = selector => ev(`(() => { const x = document.querySelector(${JSON.stringify(selector)}), r = x.getBoundingClientRect(); return r.width > 0 && r.x >= 0 && r.right <= innerWidth + .5 && r.y >= 0 && r.bottom <= innerHeight + .5; })()`);

  // Desktop: one line, icons with an accessible name, whole slide.
  await page.size(1366, 768);
  await open();
  assert.equal(await ev("document.querySelector('#file-name').textContent + document.querySelector('#dirty-state').textContent"), 'aula.htmlSem alterações');
  const bar = await rect('.topbar');
  assert.ok(bar.height <= 60, `Barra com ${bar.height} px`);
  const palette = ['add-text', 'add-equation', 'add-image', 'add-shape', 'add-arrow', 'add-app', 'add-code', 'add-reading', 'theme'];
  const tools = ['file-menu', 'undo', 'redo', 'read', 'save-lesson', 'present', ...palette, 'add-slide', 'earlier', 'later', 'organize', 'delete-slide', 'toggle-rail', 'toggle-inspector'];
  for (const id of tools) assert.equal(await visible(`#${id}`), true, id);
  // The name of what goes on the slide is always written, inside the button.
  const named = id => ev(`(() => { const b = document.querySelector('#${id}').getBoundingClientRect(), n = document.querySelector('#${id} .tool-name'), r = n.getBoundingClientRect(); return n.textContent.trim() !== '' && r.width > 10 && r.left >= b.left && r.right <= b.right && r.bottom <= b.bottom && getComputedStyle(n).opacity === '1'; })()`);
  for (const language of ['en', 'es', 'pt-BR']) {
    await ev(`(() => { const x = document.querySelector('#language'); x.value = '${language}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const { nodes } = await page.cdp('Accessibility.getFullAXTree');
    const names = nodes.filter(node => node.role?.value === 'button' && !node.ignored).map(node => node.name.value);
    assert.ok(names.includes({ en: 'Equation', es: 'Ecuación', 'pt-BR': 'Equação' }[language]), names.join(', '));
    assert.ok(names.every(name => name.trim()), `Botão sem nome em ${language}`);
    for (const id of [...palette, 'file-menu', 'read', 'save-lesson', 'present']) assert.equal(await named(id), true, `${language}: ${id}`);
  }
  await click('#add-slide');
  await click('#undo');
  await ev("document.querySelector('#redo').focus()");
  await press('Tab');
  assert.notEqual(await ev('document.activeElement.id'), 'redo');
  await press('Tab', 8);
  assert.equal(await ev('document.activeElement.id'), 'redo');
  assert.equal(await css('#redo .tool-name', 'opacity'), '1');
  await press('Escape');
  assert.equal(await css('#redo .tool-name', 'opacity'), '0');
  await click('#file-menu');
  assert.equal(await ev('document.activeElement.id'), 'new-lesson');
  for (const id of ['new-lesson', 'open-lesson', 'reference']) assert.equal(await named(id), true, id);
  await press('Escape');
  assert.equal(await ev("document.querySelector('#file-menu').getAttribute('aria-expanded') + document.activeElement.id"), 'falsefile-menu');
  const inside = async () => {
    const [sheet, workspace] = [await rect('#sheet'), await rect('#workspace')];
    return sheet.x >= workspace.x && sheet.right <= workspace.right + .5 && sheet.y >= workspace.y && sheet.bottom <= workspace.bottom + .5
      && await ev('document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth');
  };
  assert.equal(await inside(), true);
  const narrow = (await rect('#sheet')).width;
  await click('#toggle-rail');
  await click('#toggle-inspector');
  await settle();
  assert.ok((await rect('#sheet')).width > narrow);
  assert.equal(await inside(), true);
  await click('#toggle-rail');
  await click('#toggle-inspector');
  console.log('OK: botões com ícone e nome em três idiomas, menu Arquivo, painéis recolhíveis e slide inteiro.');

  // Edit on the slide.
  await doubleClick('#current-title');
  await type('Circuito RC');
  await press('Enter');
  assert.equal(await ev("document.querySelector('#current-title').textContent + '|' + document.querySelector('#slide-title').value"), 'Circuito RC|Circuito RC');
  await click('#add-text');
  await doubleClick('[data-object="texto-1"]');
  assert.equal(await css('.inline-edit', 'display') !== 'none', true);
  await type('Carga do **capacitor**');
  await press('Escape');
  assert.equal(await ev("document.querySelector('[data-object=\"texto-1\"] p').innerHTML"), 'Carga do <strong>capacitor</strong>');
  assert.equal(await ev("document.activeElement.dataset.object + document.querySelector('[data-field=\"text-1\"]').value"), 'texto-1Carga do **capacitor**');
  // The panel shows what belongs to the selection. A click outside of it brings the titles back.
  const titles = () => ev("document.querySelector('#slide-title').getClientRects().length");
  assert.equal(await titles(), 0);
  await click('#workspace');
  assert.equal(await titles(), 1);
  await click('[data-object="texto-1"]');
  await click('#undo');
  assert.notEqual(await ev("document.querySelector('[data-object=\"texto-1\"] p').textContent"), 'Carga do capacitor');
  await click('#redo');
  await click('#add-equation');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"equacao-1\"] svg')"), 'Equação');
  await ev("document.querySelector('[data-object=\"equacao-1\"]').focus()");
  await press('Enter');
  assert.equal(await ev("document.querySelector('.inline-edit').value"), 'v(t) = V_0\\, e^{-t/\\tau}');
  assert.ok((await rect('.inline-edit')).y >= (await rect('[data-object="equacao-1"]')).bottom - 1);
  await type('\\tau = RC');
  await page.wait(() => ev("document.querySelector('[data-object=\"equacao-1\"] svg')?.getAttribute('aria-label') === '\\\\tau = RC'"), 'Equação editada no slide');
  const below = async () => {
    const [box, drawing] = [await rect('.inline-edit'), await rect('[data-object="equacao-1"] svg')];
    return box.y >= drawing.bottom - 1;
  };
  await page.wait(below, 'Campo abaixo da equação desenhada');
  await ev("document.querySelector('.inline-edit').select()");
  await type('\\sum_{k=1}^{n} \\frac{\\dfrac{a}{b}}{\\dfrac{c}{d}}');
  await page.wait(() => ev("document.querySelector('[data-object=\"equacao-1\"] svg')?.getAttribute('aria-label').startsWith('\\\\sum')"), 'Equação alta');
  await page.wait(below, 'Campo abaixo da equação alta');
  assert.match(await ev("document.querySelector('[data-field=\"text-1\"]').value"), /^\$\$\\sum/);
  await page.shot('us-equacao');
  await ev("document.querySelector('.inline-edit').select()");
  await type('\\tau = RC');
  await press('Escape');
  assert.equal(await ev("document.querySelector('[data-field=\"text-1\"]').value"), '$$\\tau = RC$$');
  console.log('OK: título, texto e equação editados no slide, por duplo clique e por teclado.');

  // Present the pending changes and return.
  await click('#add-slide');
  await click('#add-equation');
  await page.wait(() => ev("!!document.querySelector('[data-object=\"equacao-2\"] svg')"), 'Segunda equação');
  const inFrame = code => ev(`(page => ${code})(document.querySelector('#presentation iframe').contentDocument)`);
  await ev('document.activeElement.blur()');
  await press('F5');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Apresentação');
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden])').id + page.compatMode"), 'slide-2CSS1Compat');
  assert.equal(await inFrame("page.querySelectorAll('main > section:not([hidden]) code[data-drawn] svg').length"), 1);
  await press('ArrowLeft');
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden]) .sheet-title').textContent"), 'Circuito RC');
  assert.equal(await inFrame("page.querySelector('main > section:not([hidden]) svg').getAttribute('aria-label')"), '\\tau = RC');
  await page.shot('us-apresentar');
  await press('Escape');
  assert.equal(await ev("document.querySelector('#presentation').open"), false);
  assert.equal(await ev("document.querySelector('#current-title').textContent + '|' + document.querySelector('#dirty-state').textContent + '|' + document.activeElement.id"), 'Circuito RC|Alterações pendentes|present');
  assert.equal(await ev("document.querySelector('#undo').disabled"), false);

  await click('#save-lesson');
  const file = join(folder, 'aula.html');
  const saved = await page.wait(() => readFile(file, 'utf8'), 'Aula salva');
  assert.match(saved, /<h2>Circuito RC<\/h2>/);
  await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
  await page.wait(() => ev("!!document.querySelector('.lecture-bar')"), 'Aula no navegador');
  assert.equal(await ev("document.querySelector('main section svg').getAttribute('aria-label')"), '\\tau = RC');
  assert.equal(await ev("document.querySelector('[data-back]')"), null);
  await open();
  const { root } = await page.cdp('DOM.getDocument');
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#lesson-file' });
  await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await page.wait(() => ev("document.querySelector('#current-title').textContent === 'Circuito RC' && !!document.querySelector('[data-object=\"equacao-1\"] svg')"), 'Aula reaberta');
  console.log('OK: apresentação com alterações pendentes, retorno ao slide e equação no editor, na apresentação e no HTML reaberto.');

  // The presentation of the example: links stay inside, table with the colors of the theme.
  await open(true);
  await ev("(() => { document.querySelector('#theme').click(); const x = document.querySelector('#theme-base'); x.value = 'board'; x.dispatchEvent(new Event('change')); })()");
  await click('#present');
  await page.wait(() => ev("!!document.querySelector('#presentation iframe')?.contentDocument.querySelector('[data-back]')"), 'Exemplo apresentado');
  assert.equal(await inFrame("page.defaultView.getComputedStyle(page.querySelector('td')).color"), 'rgb(242, 245, 236)');
  assert.equal(await inFrame("page.defaultView.getComputedStyle(page.querySelector('#nota-professor')).display"), 'none');
  await inFrame("page.querySelector('[data-back]').click()");
  assert.equal(await ev("document.querySelector('#presentation iframe')"), null);

  // Leaving with changes asks for confirmation: undo the theme first.
  await click('#undo');
  assert.equal(await ev("document.querySelector('#dirty-state').textContent"), 'Sem alterações');

  // Phone: whole slide at the start, every command within reach.
  await page.size(390, 844, true);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await open(true);
  await settle();
  assert.equal(await inside(), true);
  const top = (await rect('#sheet')).y;
  assert.ok(top < 130, `Slide a ${top} px`);
  assert.equal(await ev("document.querySelector('#rail').hidden && document.querySelector('#inspector').hidden"), true);
  for (const id of ['file-menu', 'undo', 'redo', 'read', 'save-lesson', 'present', 'toggle-rail', 'toggle-inspector', 'add-text', 'add-equation', 'add-image', 'add-shape']) {
    assert.equal(await visible(`#${id}`), true, id);
    const box = await rect(`#${id}`);
    assert.ok(box.width >= 40 && box.height >= 44, `${id}: ${box.width} x ${box.height}`);
  }
  // The palette is at the bottom, with names, and scrolls to the last button.
  assert.ok((await rect('#palette')).bottom <= 844.5 && (await rect('#palette')).y > 700);
  await ev("document.querySelector('#theme').scrollIntoView({ inline: 'end' })");
  assert.equal(await visible('#theme') && await named('theme') && await inside(), true);
  await click('#file-menu');
  for (const id of ['new-lesson', 'open-lesson', 'reference']) assert.equal(await visible(`#${id}`) && await named(id), true, id);
  await page.shot('us-arquivo');
  await press('Escape');
  await click('#toggle-rail');
  assert.equal(await ev("!document.querySelector('#rail').hidden && document.querySelector('#inspector').hidden"), true);
  for (const id of ['add-slide', 'earlier', 'later', 'organize', 'delete-slide']) assert.equal(await visible(`#${id}`), true, id);
  await click('[data-object="mapa-nfs"]');
  assert.equal(await ev("document.querySelector('#rail').hidden && !document.querySelector('#inspector').hidden"), true);
  await settle();
  const [sheet, workspace] = [await rect('#sheet'), await rect('#workspace')];
  assert.ok(sheet.right <= workspace.right && sheet.y >= workspace.y && workspace.height > 200);
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await page.size(1366, 768);
  await page.wait(() => visible('#rail'), 'Janela larga');
  for (const id of tools) assert.equal(await visible(`#${id}`), true, id);
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
  console.log('OK: celular com slide inteiro, paleta com nomes ao alcance do polegar e painéis; volta à janela larga.');
} finally {
  await page?.close();
  await rm(folder, { recursive: true, force: true });
}
