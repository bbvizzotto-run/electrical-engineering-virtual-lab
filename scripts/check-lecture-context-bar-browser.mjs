import assert from 'node:assert/strict';
import { launchPage } from './lib/browser-page.mjs';

let page;
try {
  page = await launchPage({ shots: process.env.SHOTS });
  const { ev } = page;
  await page.size(1440, 940);
  await page.navigate('/experiments/lecture-l2/?example=sistemas-arquivos');
  await page.wait(() => ev("document.querySelectorAll('#slide-list li').length === 3"), 'Editor');
  const offered = () => ev("[...document.querySelectorAll('#context-bar [data-context]')].map(x => x.dataset.context)");
  const click = selector => ev(`document.querySelector(${JSON.stringify(selector)}).click()`);
  // What is drawn on the slide for the selected shape.
  const drawn = expression => ev(`(() => { const svg = document.querySelector('.stage-object[data-selected] [data-shape] svg'); const first = svg.firstElementChild; return ${expression}; })()`);
  const fill = () => drawn('first.style.fill');
  const choose = (context, value) => { return click(`#context-bar [data-context="${context}"]`).then(() => click(`.context-menu [data-value="${value}"]`)); };
  const top = () => ev("Math.round(document.querySelector('#sheet').getBoundingClientRect().top)");
  const before = await top();

  await click('#add-shape');
  await click('.shape-gallery [data-choice="rectangle"]');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"fill\"]')"), 'Barra da forma');
  assert.equal(await top(), before, 'o slide não se move ao selecionar');
  assert.deepEqual(await offered(), ['stroke', 'fill', 'stroke-width', 'stroke-style', 'opacity', 'order-front', 'order-forward', 'order-backward', 'order-back']);
  await choose('fill', 'accent');
  assert.equal(await fill(), 'var(--lecture-accent)');
  assert.equal(await ev("document.activeElement.dataset.context"), 'fill');
  assert.equal(await ev("!!document.querySelector('.floating')"), false);
  await choose('stroke-width', '8');
  assert.equal(await drawn("first.getAttribute('stroke-width')"), '8');
  await choose('stroke-style', 'dashed');
  assert.ok(await drawn("first.getAttribute('stroke-dasharray') || first.style.strokeDasharray"));
  await choose('opacity', '0.5');
  assert.equal(await drawn('svg.style.opacity'), '0.5');
  await click('#context-bar [data-context="fill"]');
  if (page.shot && process.env.SHOTS) await page.shot('barra-forma');
  await click('#context-bar [data-context="fill"]');
  assert.equal(await ev("!!document.querySelector('.floating')"), false, 'o mesmo botão fecha');
  await click('#undo');
  assert.equal(await drawn('svg.style.opacity'), '1');
  console.log('OK: a forma oferece cor, preenchimento, traço e opacidade desenhados, um passo do histórico por escolha, sem mover o slide.');

  await click('#add-arrow');
  await click('.shape-gallery [data-choice="arrow"]');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"arrow-end\"]')"), 'Barra da seta');
  assert.equal((await offered()).includes('fill'), false);
  await choose('arrow-start', 'dot');
  assert.equal(await ev(`document.querySelector('#object-properties [data-choice="arrow-start"] [data-value="dot"]').getAttribute('aria-pressed')`), 'true');
  console.log('OK: a linha oferece as pontas e não o preenchimento.');

  await click('#add-code');
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"language\"]')"), 'Barra do código');
  await ev("(() => { const x = document.querySelector('#context-bar [data-context=\"language\"]'); x.value = 'python'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await ev("document.querySelector('.stage-object[data-selected] pre').dataset.language"), 'python');
  assert.equal(await ev("document.querySelector('[data-field=\"language\"]').value"), 'python');

  await click('#add-text');
  await page.wait(() => ev("!!document.querySelector('#context-bar')"), 'Caixa');
  if (await ev("['box', 'text'].includes(document.querySelector('#toolbar').dataset.writing)")) {
    await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  }
  await page.wait(() => ev("!!document.querySelector('#context-bar [data-context=\"align-right\"]')"), 'Barra do texto');
  await click('#context-bar [data-context="align-right"]');
  assert.equal(await ev("document.querySelector('#context-bar [data-context=\"align-right\"]').getAttribute('aria-pressed')"), 'true');
  await ev("(() => { const x = document.querySelector('#context-bar [data-context=\"size\"]'); x.value = '32'; x.dispatchEvent(new Event('change', { bubbles: true })); })()");
  assert.equal(await ev("document.querySelector('#context-bar [data-context=\"size\"]').value"), '32');
  if (process.env.SHOTS) await page.shot('barra-texto');
  console.log('OK: código e texto têm a sua barra, com os mesmos valores das propriedades.');

  await page.size(390, 800);
  assert.equal(await ev("getComputedStyle(document.querySelector('#context-bar')).display"), 'none');
  assert.deepEqual(page.runtimeErrors, []);
  console.log('OK: em tela estreita ficam as propriedades, sem erros.');
} finally {
  await page?.close();
}
