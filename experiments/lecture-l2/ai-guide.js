import { downloadBlob } from '../../assets/js/util.js?v=1.1.183';
import { EEVL_SITE } from '../../assets/js/lecture/app.js';

const START = '<!-- início do texto para a IA -->';
const CATALOG = '<!-- catálogo -->';
const cell = text => (text ?? '').replace(/\s+/g, ' ').replaceAll('|', '\\|').trim();

/** The part of docs/EEVL-LECTURE-AI.md written for the AI, with the applications that the site has now. */
export function lectureAiGuide(markdown, apps) {
  const [, text, ...others] = markdown.replace(/\r\n?/g, '\n').split(START);
  if (!text || others.length || text.split(CATALOG).length !== 2) throw new Error('docs/EEVL-LECTURE-AI.md');
  const rows = apps.map(({ id, title, description, path, lessonView }) =>
    `| \`${id}\` | ${cell(title['pt-BR'] ?? title.en)} | ${cell(description?.['pt-BR'] ?? description?.en)} | ${lessonView ? 'sim' : 'não'} | \`${path}\` |`);
  // A function: the text of the catalog is not a replacement pattern.
  return `${text.trim().replace(CATALOG, () => [
    `Endereço: \`${EEVL_SITE}\` seguido do caminho.`, '',
    '| `data-app` | Título | O que ensina | Compacto | Caminho |', '| --- | --- | --- | --- | --- |', ...rows,
  ].join('\n'))}\n`;
}

/** Copies a text that can still be on its way. Returns false when the browser did not allow it, and then the text is downloaded. */
export async function copyOrSave(text, name) {
  const item = text.then(value => new Blob([value], { type: 'text/plain' }));
  // When the browser refuses first, nobody else waits for it.
  item.catch(() => {});
  try {
    // Safari only accepts a copy that starts in the click itself, and not after the text arrives.
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': item })]);
    return true;
  } catch {
    downloadBlob(new Blob([await text], { type: 'text/plain;charset=utf-8' }), name);
    return false;
  }
}

/** Copies the instructions, or downloads them. `load` returns a promise of the text. */
export async function copyAiGuide(load, say) {
  try { say(await copyOrSave(load(), 'instrucoes-ia-eevl-lecture.md') ? 'ai-guide-copied' : 'ai-guide-saved'); } catch (error) { say('error-ai-guide', error); }
}
