// State of an application in the address: the link of the compact view opens the ordinary page with the same values and results.
import assert from 'node:assert/strict';
import {launchPage} from './lib/browser-page.mjs';

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';
const set = (selector, value, type = 'input') => `(() => { const x = document.querySelector(${JSON.stringify(selector)}); if (${type === 'check'}) x.click(); else { x.value = ${JSON.stringify(value)}; x.dispatchEvent(new Event('${type}', {bubbles: true})); } })()`;
const press = selector => `document.querySelector(${JSON.stringify(selector)}).click()`;
const apps = [
  {
    path: 'simulators/digital-communications/entropy-coding/index.html',
    results: ['#metrics', '#code-rows', '#stream', '#comparison-content'],
    cases: {
      texto: [set('#message', 'teoria da informação: “ação” & <b>π</b>')],
      fonte: [press('[data-preset="skewed"]'), set('[data-row="0"][data-field="probability"]', '3'), set('[data-row="1"][data-field="symbol"]', '<é'), press('#add-symbol'), set('#length', '730'), press('#new-realization')],
    },
    invalid: [set('#message', ''), set('#seed', '-4')], error: '#error-box',
  },
  {
    path: 'simulators/digital-communications/adaptive-streaming/index.html',
    results: ['#metrics-rows', '#trace-note', '#timeline-content', '#qoe-content'],
    cases: {
      movel: [press('[data-preset="mobile"]'), set('#mean-slider', '4.2'), press('input[name="show"][value="bba"]'), set('#segment', '6', 'change'), press('input[name="ladder"][value="fine"]')],
    },
    invalid: [set('#duration', '7')], error: '#error-box',
  },
  {
    path: 'simulators/signal-processing/image-compression-dct/index.html',
    results: ['#metrics', '#inspector-title', '#grid-levels', '#symbols'],
    cases: {
      bordas: [press('[data-preset="ringing"]'), set('#quality-slider', '37'), press('input[name="table"][value="uniform"]')],
    },
    invalid: [set('#quality-number', '0')], error: '#error-box',
  },
];

const page = await launchPage({shots: process.env.SHOTS});
const {ev} = page;
const link = () => ev("document.querySelector('.lesson-parts a').href");
const note = () => ev("document.querySelector('#app-state-note')?.textContent ?? null");
const ready = () => page.wait(() => ev("document.querySelector('h1')?.textContent.length > 3 && !!document.querySelector('.experiments [aria-pressed]')"), 'Aplicativo');
/** Everything that the reader sees of the values and of the results. The compact view may show the controls in another order. */
const seen = ({results}) => ev(`({
  form: [...document.querySelectorAll('#parameters :is(input, select, textarea)')].filter(x => x.type !== 'file' && !x.closest('[hidden]')).map(x => [x.id || x.name + x.value, /radio|checkbox/.test(x.type) ? x.checked : x.value].join(' = ')).sort(),
  preset: document.querySelector('.experiments [aria-pressed="true"]')?.dataset.preset ?? '',
  results: ${JSON.stringify(results)}.map(x => document.querySelector(x).textContent),
})`);
const settle = async () => { await page.sleep(450); };

try {
  await page.size(1100, 700);
  await page.navigate('/locales/es.json');
  await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Endereço do site');
  await ev("localStorage.setItem('eevl-language', 'pt-BR')");
  for (const app of apps) {
    const name = app.path.split('/').at(-2);
    for (const [label, steps] of Object.entries(app.cases)) {
      await page.navigate(`/${app.path}?lesson=1&lang=pt-BR&theme=light`);
      await page.wait(() => ev("!!document.querySelector('.lesson-parts a')?.hash"), `${name} compacto`);
      assert.equal(await ev("document.querySelector('.lesson-parts a').textContent"), 'Simulador completo ↗');
      const first = await link();
      for (const step of steps) await ev(step);
      // The inspected block goes along.
      if (name === 'image-compression-dct') await ev("(() => { const c = document.querySelector('#canvas-original'), b = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('click', {bubbles: true, clientX: b.left + b.width * .7, clientY: b.top + b.height * .2})); })()");
      await settle();
      const [before, address] = [await seen(app), await link()];
      assert.notEqual(address, first);
      assert.equal(new URL(address).search, '', 'nada vai na parte do endereço que chega ao servidor');
      await page.shot(`estado-${name}-${label}-compacto`);

      // A value that is not accepted changes neither the results nor the link.
      for (const step of app.invalid) await ev(step);
      await settle();
      assert.equal(await ev(`document.querySelector('${app.error}').hidden`), false);
      assert.equal(await link(), address);

      await page.cdp('Page.navigate', {url: address});
      await ready();
      await page.wait(note, `${name}: aviso`);
      await settle();
      assert.equal(await note(), 'Aberto com os valores que estavam na aula.');
      assert.deepEqual(await seen(app), before, `${name} ${label}`);
      assert.equal(await ev("!!document.querySelector('.lesson-parts')"), false);
      await page.shot(`estado-${name}-${label}-completo`);

      // A reload opens the same values, and the note follows the language.
      await page.cdp('Page.reload');
      await page.sleep(300);
      await ready();
      await page.wait(note, `${name}: aviso`);
      await settle();
      assert.deepEqual(await seen(app), before, `${name} ${label}: recarga`);
      await ev("(() => { const x = document.querySelector('#language'); x.value = 'en'; x.dispatchEvent(new Event('change', {bubbles: true})); })()");
      await page.wait(() => note().then(value => value === 'Opened with the values that were in the lesson.'), 'Aviso em inglês');
      await ev("(() => { const x = document.querySelector('#language'); x.value = 'pt-BR'; x.dispatchEvent(new Event('change', {bubbles: true})); })()");
      await page.wait(() => note().then(value => value.startsWith('Aberto')), 'Aviso em português');
    }

    // Without a state there is no note. An address that is not accepted says so, and the page works with its first values.
    await page.navigate(`/${app.path}?x=1`);
    await ready();
    await settle();
    const initial = await seen(app);
    assert.equal(await note(), null);
    for (const [hash, text] of [['#lecture-state=1.AAAA', /não aceita/], ['#lecture-state=9.abc', /outra versão/]]) {
      await page.navigate(`/${app.path}?x=2${hash}`);
      await ready();
      await page.wait(note, `${name}: recusa`);
      await settle();
      assert.match(await note(), text);
      assert.deepEqual(await seen(app), initial);
    }
    console.log(`OK: ${name} abre a página completa com os valores, os resultados e o experimento do modo compacto; endereço inválido é recusado com aviso.`);
  }

  // An image that was sent stays in the lesson, and the page says so.
  const dct = apps[2];
  await page.navigate(`/${dct.path}?lesson=1&lang=pt-BR&theme=light`);
  await page.wait(() => ev("!!document.querySelector('.lesson-parts a')?.hash"), 'DCT compacto');
  await ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#357'; g.fillRect(9, 5, 30, 41);
    const data = new DataTransfer(); data.items.add(new File([await new Promise(r => c.toBlob(r))], 'foto.png', {type: 'image/png'}));
    const x = document.querySelector('#upload'); x.files = data.files; x.dispatchEvent(new Event('change', {bubbles: true})); })()`);
  await page.wait(() => ev("!document.querySelector('#custom-choice').hidden"), 'Imagem enviada');
  await ev(set('#quality-slider', '22'));
  await settle();
  await page.cdp('Page.navigate', {url: await link()});
  await ready();
  await page.wait(note, 'DCT completo');
  assert.deepEqual(await ev("[document.querySelector('#image-left').hidden, document.querySelector('#image-left').textContent, document.querySelector('#quality-number').value]"),
    [false, 'A imagem enviada na aula não vem junto. Para continuar com ela, envie-a de novo aqui.', '22']);
  await page.shot('estado-imagem-enviada');
  console.log('OK: a imagem enviada na aula não vai no endereço, e a página completa avisa.');

  // In a slide, a real click opens another tab, out of the sandbox, with the state.
  await page.navigate(`/locales/es.json`);
  await page.wait(() => ev("location.pathname === '/locales/es.json'"), 'Página da aula');
  await ev(`(() => { const f = document.createElement('iframe'); f.setAttribute('sandbox', '${SANDBOX}'); f.style.cssText = 'position:fixed;inset:0;width:874px;height:420px;background:#fff'; f.src = '/${apps[1].path}?lesson=1&lang=pt-BR&theme=light'; document.body.append(f); })()`);
  await page.wait(() => ev("!!document.querySelector('iframe').contentDocument.querySelector('.lesson-parts a')?.hash"), 'Quadro');
  const box = await ev("(() => { const b = document.querySelector('iframe').contentDocument.querySelector('.lesson-parts a').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()");
  await ev("(() => { const d = document.querySelector('iframe').contentDocument; d.querySelector('[data-preset=\"gapped\"]').click(); })()");
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x: box[0], y: box[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1});
  const target = await page.wait(async () => (await page.cdp('Target.getTargets')).targetInfos.find(item => item.type === 'page' && item.url.includes('#lecture-state=1.')), 'Outra aba');
  const {sessionId} = await page.cdp('Target.attachToTarget', {targetId: target.targetId, flatten: true});
  assert.ok(sessionId);
  assert.ok(target.url.includes(apps[1].path) && !target.url.includes('lesson=1'));
  assert.equal(await ev("document.querySelector('iframe').contentDocument.location.search.includes('lesson=1')"), true, 'o slide continua com o aplicativo');
  console.log('OK: no slide, um clique abre outra aba com o estado, e a aula continua como estava.');

  // The page of the DCT writes the refused quality in the console.
  assert.deepEqual(page.runtimeErrors.filter(message => !/favicon\.ico|^RangeError: QUALITY/.test(message)), []);
} finally { await page.close(); }
