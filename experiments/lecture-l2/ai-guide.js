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

/** Copies the instructions, or downloads them where the browser does not allow copying. `load` returns the text. */
export async function copyAiGuide(load, say) {
  const text = load();
  const item = text.then(value => new Blob([value], { type: 'text/plain' }));
  // When the browser refuses first, nobody else waits for it.
  item.catch(() => {});
  try {
    try {
      // The text can still be on its way: Safari only accepts a copy that starts in the click itself.
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': item })]);
      say('ai-guide-copied');
    } catch {
      downloadBlob(new Blob([await text], { type: 'text/markdown;charset=utf-8' }), 'instrucoes-ia-eevl-lecture.md');
      say('ai-guide-saved');
    }
  } catch (error) { say('error-ai-guide', error); }
}
