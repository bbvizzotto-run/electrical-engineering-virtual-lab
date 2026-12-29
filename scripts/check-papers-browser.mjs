// Real-browser check of the page of papers to simulate (papers.html): the card, the search, the filters, the languages, the phone width and the link that
// opens the model protected in FastSim. Usage: CHROME=... EEVL_CHROME_NO_SANDBOX=1 node scripts/check-papers-browser.mjs [--shots=<dir>]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {launchPage} from './lib/browser-page.mjs';

const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const page = await launchPage({shots});
const {ev, wait, size, shot, cdp, runtimeErrors} = page;
const cards = () => ev("document.querySelectorAll('.paper-card').length");
const type = (text) => ev(`(()=>{const s=document.querySelector('#search');s.value=${JSON.stringify(text)};s.dispatchEvent(new Event('input'));return true})()`);
const pick = (id, value) => ev(`(()=>{const s=document.querySelector('${id}');s.value='${value}';s.dispatchEvent(new Event('change'));return true})()`);
const fits = () => ev('document.documentElement.scrollWidth<=innerWidth');
try {
  await size(1200, 900);
  await page.navigate('/papers.html');
  await wait(cards, 'the list');
  await pick('#language', 'pt-BR'); await wait(() => ev("document.querySelector('h1').textContent==='Artigos para simular'"), 'Portuguese');
  const total = await cards(), text = await ev("document.querySelector('[data-paper=pv-boost-mrac]').textContent");
  for (const part of [/Direct Adaptive Control/, /Rodrigo V\. Tambara/, /vol\. 7, pp\. 547-562, 2026/, /Acesso aberto · CC BY 4\.0/, /Reproduz em parte/, /Fig\. 6/, /O que difere do artigo/]) assert.match(text, part);
  assert.equal(await ev("document.querySelector('nav .active').textContent"), 'Artigos'); assert.ok(await fits());
  await shot('artigos-computador');
  await type('tambara fotovoltáico'); assert.equal(await cards(), 1);
  await type('zzz'); assert.equal(await cards(), 0); assert.equal(await ev("document.querySelector('#empty').hidden"), false); assert.match(await ev("document.querySelector('#results-count').textContent"), new RegExp(`^Artigos: 0 de ${total}$`));
  await ev("(document.querySelector('#clear').click(),true)"); assert.equal(await cards(), total); assert.equal(await ev("document.querySelector('#empty').hidden"), true);
  await pick('#topic', 'renewable-energy'); assert.ok(await cards() >= 1);
  await pick('#language', 'es'); await wait(() => ev("document.querySelector('h1').textContent==='Artículos para simular'"), 'Spanish');
  assert.equal(await ev("document.querySelector('#topic').selectedOptions[0].textContent"), 'Energías Renovables y Almacenamiento', 'the choice stays when the language changes');
  const cite = () => ev("(()=>{document.querySelector('[data-cite]').click();return true})()"), said = () => ev("document.querySelector('.paper-actions [role=status]').textContent");
  await ev("(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(x)=>{window.copied=x}}});return true})()");
  await cite(); await wait(async () => await said() === 'Cita copiada.', 'copied'); assert.match(await ev('window.copied'), /Lima.*10\.1109\/OJIA\.2026\.3687471/);
  await ev("(()=>{navigator.clipboard.writeText=async()=>{throw Error('no permission')};return true})()");
  await cite(); await wait(async () => /10\.1109\/OJIA/.test(await said()), 'without permission, the citation is shown');
  // author and venue buttons: exact filters, in the address, removable, kept by a reload
  await pick('#language', 'pt-BR'); await ev("(document.querySelector('#clear').click(),true)");
  const chips = () => ev("[...document.querySelectorAll('#active-filters .chip')].map((c) => c.textContent.trim())"), search = () => ev('location.search');
  await ev("(document.querySelector('[data-paper=pv-boost-mrac] [data-author]').click(),true)");
  assert.equal(await cards(), 1); assert.match((await chips())[0], /^Autor: Andrei C\. Lima/); assert.match(await search(), /author=Andrei/); await shot('artigos-autor-filtrado');
  await ev("(document.querySelector('[data-paper=pv-boost-mrac] [data-venue]').click(),true)"); assert.equal((await chips()).length, 2); assert.match(await search(), /venue=IEEE/);
  await type('zzz'); assert.match(await search(), /q=zzz/); assert.equal(await cards(), 0); await type(''); assert.doesNotMatch(await search(), /q=/, 'the address follows the search box');
  await page.navigate(`/papers.html${await search()}`); await wait(cards, 'the filters in the address'); assert.equal((await chips()).length, 2); assert.equal(await cards(), 1);
  await ev("(document.querySelector('[data-remove=author]').click(),true)"); assert.equal((await chips()).length, 1); assert.doesNotMatch(await search(), /author=/);
  await ev("(document.querySelector('#clear').click(),true)"); assert.equal((await chips()).length, 0); assert.equal(await search(), '', 'clearing clears the address'); assert.equal(await cards(), total);
  await type('Lima, A. C.'); assert.equal(await cards(), 1, 'an author with initials, inverted'); await type('Lima, M.'); assert.equal(await cards(), 0); await ev("(document.querySelector('#clear').click(),true)");
  console.log('PASS  card, search, filters, languages and citation');
  // the section for the AI: the prompts, copied, and the guides to download
  await pick('#language', 'pt-BR'); await wait(() => ev("document.querySelector('#prompt-fastsim').textContent.startsWith('Siga o guia anexo')"), 'prompt in Portuguese');
  await ev("(()=>{window.copiedPrompt=null;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(x)=>{window.copiedPrompt=x}}});return true})()");
  await ev("(document.querySelector('[data-copy-prompt=prompt-scripts]').click(),true)"); await wait(() => ev("window.copiedPrompt!==null"), 'prompt copied');
  assert.match(await ev('window.copiedPrompt'), /script do EEVL Scripts \(\.m\)/); assert.equal(await ev("document.querySelector('[data-copy-prompt=prompt-scripts]').parentElement.querySelector('[role=status]').textContent"), 'Prompt copiado.');
  for (const name of ['evlm-fastsim-para-ia.md', 'scripts-para-ia.md']) {
    const href = await ev(`document.querySelector('a[download][href$="${name}"]').getAttribute('href')`); assert.ok(href, name);
    assert.ok(await ev(`fetch(${JSON.stringify(href)}).then((r) => r.ok && r.headers.get('content-type') !== null)`), `${name} downloads`);
  }
  await ev("(document.querySelector('.ai-help').scrollIntoView({behavior:'instant'}),true)"); await shot('artigos-ia');
  console.log('PASS  prompts to copy and guides to download for the AI');
  // a paper reproduced in EEVL Scripts (the data are given here: the site has none yet): its card opens the script by link, pinned to its content
  const TEXT = '% @title Sintonia de PI\n% @shows Fig. 2\nx = 1:3;\n', SHA = createHash('sha256').update(TEXT).digest('hex'), PATH = 'data/paper-scripts/pi-cba.m';
  const entry = {id: 'pi-cba', app: 'scripts', script: 'data/paper-scripts/pi-cba.m', topics: ['control-systems'], access: 'open', license: 'CC BY 4.0', added: '2027-01-01', reproduces: 'full', keywords: {}, summary: {en: 'PI tuning', 'pt-BR': 'Sintonia de PI', es: 'Sintonía de PI'}, differences: {},
    model: {title: 'PI tuning of a thermal plant', authors: ['Ana Souza', 'Bia Lima'], venue: 'Congresso Brasileiro de Automatica', pages: '1-8', year: '2027', doi: '10.1234/cba.1', citation: 'A. Souza and B. Lima, PI tuning', shows: ['Fig. 2'], sha256: SHA}};
  const stub = await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch;window.fetch=async(u,o)=>{if(/data\\/papers\\.json/.test(String(u)))return new Response(JSON.stringify({format:1,papers:[${JSON.stringify(entry)}]}));return real(u,o)}})()`});
  await page.navigate('/papers.html'); await wait(cards, 'the script paper');
  assert.equal(await cards(), 1); const card = await ev("document.querySelector('.paper-card').textContent");
  for (const part of [/PI tuning of a thermal plant/, /Congresso Brasileiro de Automatica, pp\. 1-8, 2027/, /EEVL Scripts/, /Reproduz:|Reproduces:|Reproduce:/, /Fig\. 2/]) assert.match(card, part);
  const open = await ev("document.querySelector('.paper-card .button.primary').getAttribute('href')"), url = new URL(open), link = new URL(url.searchParams.get('script'));
  assert.equal(url.pathname, '/experiments/scripts/index.html'); assert.equal(link.origin, 'https://raw.githubusercontent.com'); assert.match(link.pathname, /\/main\/data\/paper-scripts\/pi-cba\.m$/); assert.equal(link.hash, `#sha256=${SHA}`);
  await ev("(document.querySelector('.paper-card [data-venue]').click(),true)"); assert.equal(await cards(), 1);
  // the link really opens it: the answer of raw.githubusercontent.com is given here, with the bytes of the script; the script opens protected and does not run, and another content is refused
  await cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier: stub.identifier});
  const raw = `${link.origin}${link.pathname}`, served = await cdp('Page.addScriptToEvaluateOnNewDocument', {source: `(()=>{const real=window.fetch,F=${JSON.stringify({[raw]: TEXT})};window.__asked=[];window.fetch=async(u,o)=>{if(!/^https:\\/\\/raw\\./.test(String(u)))return real(u,o);window.__asked.push(String(u));const t=F[String(u)];return new Response(t??'',{status:t===undefined?404:200})}})()`});
  await page.navigate(url.pathname + url.search); await wait(() => ev("document.body?.dataset.ready==='1'"), 'EEVL Scripts');
  await wait(() => ev("/pi-cba\\.m/.test(document.querySelector('#announce').textContent)"), 'the script opened'); assert.deepEqual(await ev('window.__asked'), [raw]);
  assert.ok(await ev("!document.querySelector('#research-bar').hidden"), 'protected'); assert.equal(await ev("document.querySelector('#console').textContent.trim()"), '', 'nothing runs by itself');
  const wrong = new URL(open); wrong.searchParams.set('script', `${raw}#sha256=${'0'.repeat(64)}`);
  await page.navigate(wrong.pathname + wrong.search); await wait(() => ev("!!document.querySelector('.fs-link-win[open]')"), 'refused'); assert.match(await ev("document.querySelector('#open-link-status').textContent"), /sha256 diferente/);
  await cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier: served.identifier});
  console.log('PASS  a paper reproduced in EEVL Scripts opens the script by link, protected, and another content is refused');
  await page.navigate('/papers.html'); await wait(cards, 'reload');
  await size(390, 800, true); await page.navigate('/papers.html?q=mrac'); await wait(cards, 'the search in the address');
  await pick('#language', 'pt-BR'); await wait(() => ev("document.querySelector('h1').textContent==='Artigos para simular'"), 'Portuguese');
  assert.equal(await ev("document.querySelector('#search').value"), 'mrac'); assert.ok(await fits(), 'no sideways scroll on a phone'); await shot('artigos-celular');
  await ev("(document.querySelector('.paper-card').scrollIntoView({behavior:'instant'}),true)"); await shot('artigos-celular-cartao');
  const href = await ev("document.querySelector('[data-paper=pv-boost-mrac] .button.primary').getAttribute('href')");
  await page.navigate(new URL(href).pathname + new URL(href).search);
  await wait(() => ev("document.documentElement.dataset.ready==='1' && /MRAC/.test(document.body.textContent)"), 'the model in FastSim', 40000);
  await wait(() => ev("/[Pp]rotegido/.test(document.body.innerText)"), 'protected');
  await shot('artigos-fastsim');
  console.log('PASS  phone width, search in the address, and the model opens protected in FastSim');
  assert.deepEqual(runtimeErrors, []); console.log('PASS  no console errors');
} catch (e) { console.error('FAIL ', e); process.exitCode = 1; } finally { await page.close(); }
