// The questions of docs/EEVL-LECTURE-QUESTIONS.md, read by the browser from the file, checked and written again.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchPage } from './lib/browser-page.mjs';

const examples = [...readFileSync(new URL('../docs/EEVL-LECTURE-QUESTIONS.md', import.meta.url), 'utf8').matchAll(/```html\n(<div data-role="question"[^]*?)```/g)].map(([, html]) => html);
const local = examples.filter(html => !html.includes('data-question="calculated"'));
const lesson = objects => `<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<title>Questões</title>\n</head>\n<body>\n<main data-eevl-lecture-version="1" lang="pt-BR">\n  <h1>Questões</h1>\n  <section id="slide-1">\n    <h2>Exercícios</h2>\n${objects.join('\n')}\n  </section>\n</main>\n</body>\n</html>\n`;

const page = await launchPage();
try {
  await page.navigate('/experiments/lecture-l1/sistemas-arquivos.html');
  await page.wait(() => page.ev("!!document.querySelector('main[data-eevl-lecture-version]')"), 'Página de apoio');
  const result = await page.ev(`(async () => {
    const { parseLectureHtml } = await import('/assets/js/lecture/html.js');
    const { serializeLecture } = await import('/assets/js/lecture/document.js');
    const { buildLecturePage } = await import('/assets/js/lecture/page.js');
    const { lectureAnswers } = await import('/assets/js/lecture/question-answers.js');
    const source = ${JSON.stringify(lesson(local))};
    const read = html => parseLectureHtml(html, document, { questions: true });
    const code = html => { try { parseLectureHtml(html); return 'aceito'; } catch (error) { return error.code; } };
    const model = read(source);
    const saved = serializeLecture(model);
    const questions = model.slides[0].objects.map(({ content }) => lectureAnswers.read(content));
    const given = { choice: 0, truefalse: false, numeric: { text: '1,59', unit: 1 }, short: 'Capacitor', matching: [0, 1], essay: 'Resposta', cloze: { tipo: 0, ganho: { text: '20' } } };
    window.lessonPage = buildLecturePage(model);
    return {
      types: questions.map(({ type }) => type),
      states: questions.map(question => lectureAnswers.check(question, given[question.type]).state),
      // The order of the attributes is the one of the file.
      same: serializeLecture(read(saved)) === saved && JSON.stringify(questions) === JSON.stringify(read(saved).slides[0].objects.map(({ content }) => lectureAnswers.read(content))),
      open: serializeLecture(read(saved.replaceAll(' hidden>', '>'))) === saved,
      comments: serializeLecture(read(saved.replaceAll('<li', '<!-- gabarito --><li'))) === saved,
      editor: code(saved),
      wrong: [saved.replace('data-part="options"', 'data-part="options" hidden'), saved.replace('<p>Passa-altas</p>', 'Passa-altas'), saved.replace(/<div data-part="statement">/, '$& solto ')]
        .map(html => { try { read(html); return 'aceito'; } catch (error) { return error.code; } }),
      scripted: (() => { try { read(${JSON.stringify(lesson(examples.filter(html => !local.includes(html))))}); return 'aceito'; } catch (error) { return error.code; } })(),
    };
  })()`);
  assert.deepEqual(result.types, ['numeric', 'choice', 'truefalse', 'short', 'matching', 'essay', 'cloze']);
  assert.deepEqual(result.states, ['correct', 'correct', 'correct', 'correct', 'correct', 'open', 'correct']);
  for (const name of ['same', 'open', 'comments']) assert.equal(result[name], true, name);
  assert.equal(result.editor, 'unsupported-question');
  assert.deepEqual(result.wrong, ['invalid-question', 'invalid-question', 'invalid-question']);
  assert.equal(result.scripted, 'invalid-question');
  console.log('OK: exemplos do documento lidos, conferidos e gravados sem mudança; o editor ainda recusa a aula.');

  // What a student sees in the saved file, which does not ask the questions yet.
  const folder = mkdtempSync(join(tmpdir(), 'eevl-questions-'));
  try {
    const file = join(folder, 'aula.html');
    writeFileSync(file, await page.ev('window.lessonPage'));
    await page.cdp('Page.navigate', { url: pathToFileURL(file).href });
    await page.wait(() => page.ev("document.documentElement.hasAttribute('data-lecture-player')"), 'Aula salva');
    for (const mode of ['slides', 'leitura']) {
      if (mode === 'leitura') await page.ev("document.querySelector('.lecture-bar [data-mode]').click()");
      await page.wait(() => page.ev(`document.documentElement.hasAttribute('data-lecture-reading') === ${mode === 'leitura'}`), mode);
      const seen = await page.ev("document.querySelector('main').innerText");
      assert.match(seen, /Passa-altas/);
      for (const secret of ['Isso acontece com a saída no resistor', 'farad', 'rad/s', 'campo magnético', 'Depois da amostragem']) assert.ok(!seen.includes(secret), `${mode}: ${secret}`);
    }
  } finally { rmSync(folder, { recursive: true, force: true }); }
  console.log('OK: na aula salva, o gabarito, os comentários e a solução ficam ocultos nos slides e na leitura.');
  assert.deepEqual(page.runtimeErrors.filter(text => !text.includes('favicon.ico')), []);
} finally {
  await page.close();
}
