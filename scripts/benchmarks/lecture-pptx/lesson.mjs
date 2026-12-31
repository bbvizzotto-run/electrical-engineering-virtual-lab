// From files to lessons, in the real browser and in a Worker, under the policy of the Lecture editor: is the lesson accepted, and how much of it is edited there?
// node lesson.mjs <folder with lesson.js> <folder of files> <name of the result> [<truth.json>]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launchPage } from '../../lib/browser-page.mjs';
import { editorPolicy, here, serve } from './server.mjs';

const [libs, folder, name, truthFile] = process.argv.slice(2), LIMIT = 20000;
const truth = truthFile && JSON.parse(readFileSync(truthFile, 'utf8')), files = truth ? Object.keys(truth).filter(file => !truth[file].error) : readdirSync(folder).filter(file => file.endsWith('.pptx'));
const server = await serve([['/libs/', libs], ['/files/', folder]], await editorPolicy()), page = await launchPage(), out = [];
await page.cdp('Page.navigate', { url: server.url }); await page.wait(() => page.ev('window.ready'), 'page');
await page.ev(`(async () => {
  const [{ parseLectureHtml }, { serializeLecture, validateLecture }] = await Promise.all(['html', 'document'].map(file => import('/repo/assets/js/lecture/' + file + '.js')));
  window.lesson = async (path, title, keep) => {
    const bytes = await (await fetch(path)).arrayBuffer(), worker = new Worker('/lesson-worker.js', { type: 'module' });
    const got = await new Promise(done => { worker.onmessage = ({ data }) => done(data); worker.onerror = ({ message }) => done({ error: message || 'worker' }); setTimeout(done, ${LIMIT}, { error: 'tempo' }); worker.postMessage({ bytes, title }, [bytes]); });
    worker.terminate(); if (got.error) return got;
    const start = performance.now(); let refused = null, saved = '';
    try { const model = parseLectureHtml(got.html, document); validateLecture(model); saved = serializeLecture(model); if (serializeLecture(parseLectureHtml(saved, document)) !== saved) refused = 'não volta igual'; } catch (error) { refused = [error.code, error.path, error.message].join(' ').slice(0, 300); }
    const read = new DOMParser().parseFromString(saved || got.html, 'text/html'), count = selector => read.querySelectorAll(selector).length, drawings = count('main img[src^="data:image/svg"]');
    const words = [...read.querySelectorAll('main > section')].map(section => { const copy = section.cloneNode(true); for (const other of copy.querySelectorAll('aside, code')) other.remove(); return copy.textContent; }).join('');
    return { ms: got.ms, check: performance.now() - start, slides: got.slides, report: got.report, refused, size: (saved || got.html).length, letters: got.text.replace(/\\s+/g, '').length, kept: words.replace(/\\s+/g, '').length,
      counts: { textos: count('[data-role="text"]'), 'títulos': count('main h2:not([hidden])'), formas: count('[data-shape]:not([data-shape="line"], [data-shape="arrow"])'), linhas: count('[data-shape="line"], [data-shape="arrow"]'), tabelas: count('main table'), imagens: count('main img') - drawings, desenhos: drawings, 'equações': count('code[data-math]') }, ...(keep ? { saved } : {}) };
  };
})()`);
mkdirSync(`${here}work`, { recursive: true });
for (const file of files) {
  const got = await page.ev(`lesson(${JSON.stringify(`/files/${encodeURI(file)}`)}, 'Aula', ${!truth})`).catch(error => ({ error: String(error).slice(0, 200) }));
  if (got.saved) { writeFileSync(`${here}work/${file.replace(/\.pptx$/, '')}.html`, got.saved); delete got.saved; }
  out.push({ file, ...got });
}
const strange = server.asked.filter(path => !/^\/(libs|files|repo|lesson-worker\.js|page\.js|probes\.js|worker\.js|favicon\.ico|$)/.test(path));
await page.close(); server.close();
const good = out.filter(({ error }) => !error), times = good.map(({ ms, check }) => ms + check).sort((a, b) => a - b), at = part => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * part))] ?? 0), sum = read => good.reduce((total, item) => total + read(item), 0);
const codes = {}; for (const { report } of good) { const here$ = new Set(); for (const { code } of report) { codes[code] ??= { arquivos: 0, vezes: 0 }; codes[code].vezes += 1; if (!here$.has(code)) codes[code].arquivos += 1; here$.add(code); } }
const counts = {}; for (const item of good) for (const [key, value] of Object.entries(item.counts)) counts[key] = (counts[key] ?? 0) + value;
const summary = { arquivos: out.length, convertidos: good.length, recusados: good.filter(({ refused }) => refused).length, slides: sum(({ slides }) => slides), letras: sum(({ letters }) => letters), letrasNaAula: sum(({ kept }) => kept), objetos: counts, avisos: codes, ms: { metade: at(.5), 95: at(.95), pior: at(1) }, pedidosEstranhos: strange };
writeFileSync(`${here}work/lesson-${name}.json`, JSON.stringify({ summary, files: out }, null, 1));
console.log(JSON.stringify(summary, null, 1)); for (const { file, error, refused } of out) if (error || refused) console.log(file, '→', error ?? refused);
