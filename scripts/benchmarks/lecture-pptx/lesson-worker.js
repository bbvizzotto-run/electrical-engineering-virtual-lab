// The conversion apart from the page, as the editor would do it: the bytes go in, the markup and the report come out.
import { convert } from '/libs/lesson.js';

const letters = list => list.flatMap(item => [...(item.text?.paragraphs ?? []), ...(item.table?.rows ?? []).flatMap(row => row.cells.filter(cell => !cell.hMerge && !cell.vMerge).flatMap(cell => cell.text?.paragraphs ?? [])), ...(item.children ? [{ runs: [{ text: letters(item.children) }] }] : [])]).map(({ runs }) => runs.map(({ kind, text }) => (kind === 'math' ? '' : text ?? '')).join('')).join('');
onmessage = ({ data: { bytes, title } }) => {
  const start = performance.now();
  try {
    const { deck, html, report } = convert(bytes, title);
    postMessage({ ms: performance.now() - start, html, report, slides: deck.slides.length, text: deck.slides.map(slide => letters(slide.elements.filter(({ hidden }) => !hidden))).join('') });
  } catch (error) { postMessage({ ms: performance.now() - start, error: String(error).slice(0, 200) }); }
};
