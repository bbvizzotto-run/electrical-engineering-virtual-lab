// Text copied from a page or from a word processor, as lines of rich-text.js. Only the structure and the marks that a text of the lesson
// has are read, from a document that never runs nor loads anything: no style, class, image or script comes along.
import { lectureUnits } from './rich-text.js';
import { LECTURE_LIST_LEVELS } from './text.js';

const MARKS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'u', ins: 'u', s: 's', strike: 's', del: 's', sub: 'sub', sup: 'sup' };
const HEADINGS = { h1: 'h3', h2: 'h4', h3: 'h5', h4: 'h5', h5: 'h5', h6: 'h5' };
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'form', 'header', 'hr', 'main', 'nav', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'tfoot', 'thead', 'tr']);
const SKIPPED = 'script, style, title, template, noscript, svg, img, picture, video, audio, canvas, iframe, object, button, input, select, textarea';
const EQUATION = '.katex-display, .katex, math';
const styleOf = (element, name) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i').exec(element.getAttribute('style') ?? '')?.[1].trim().toLowerCase() ?? '';

/** Marks of the text inside of `element`. The word processors write them as styles, also to take one away. */
function marksIn(element, marks) {
  let next = MARKS[element.localName] ? [...marks, MARKS[element.localName]] : marks;
  const put = (mark, on) => { next = next.filter(item => item !== mark); if (on) next.push(mark); };
  const weight = styleOf(element, 'font-weight');
  if (weight) put('strong', /^bold/.test(weight) || Number(weight) >= 600);
  const slant = styleOf(element, 'font-style');
  if (slant) put('em', /^(?:italic|oblique)/.test(slant));
  const line = styleOf(element, 'text-decoration') || styleOf(element, 'text-decoration-line');
  if (line.includes('underline') && !element.closest('a')) put('u', true);
  if (line.includes('line-through')) put('s', true);
  const place = styleOf(element, 'vertical-align');
  if (place === 'sub') put('sub', true);
  if (place === 'super') put('sup', true);
  const href = element.localName === 'a' ? element.getAttribute('href') ?? '' : '';
  if (/^https?:\/\//i.test(href) && !/\s/.test(href) && URL.canParse(href)) next = [`a:${href}`, ...next.filter(mark => !mark.startsWith('a:'))];
  return [...new Set(next)];
}

/** An item of a list of Word, which is a paragraph with a drawn marker: { type, depth }, or null. The marker is taken away. */
function wordItem(element) {
  const level = /level(\d)/.exec(styleOf(element, 'mso-list'));
  if (!level) return null;
  const marker = [...element.querySelectorAll('[style]')].find(part => styleOf(part, 'mso-list') === 'ignore');
  const type = /^\s*\(?\w{1,5}[.)]/.test(marker?.textContent ?? '') && !/^\s*o\s/.test(marker.textContent) ? 'ol' : 'ul';
  marker?.remove();
  return { type, depth: Number(level[1]) - 1 };
}

const isBlank = unit => !unit.node ? /\s/.test(unit.text) : unit.node.tag === 'br';

/** Lines of the elements inside of `root`, or an empty list. */
export function linesOfHtml(root) {
  for (const element of [...root.querySelectorAll(SKIPPED)]) element.remove();
  const lines = [];
  let line = null;
  const end = () => { line = null; };
  const add = (units, block) => {
    if (!line) lines.push(line = { depth: 0, type: 'p', ...block, units: [] });
    line.units.push(...units);
  };
  function visit(node, marks, block, plain) {
    if (node.nodeType === 3) {
      const text = plain ? node.data.replace(/\r\n?/g, '\n') : node.data.replace(/[ \t\r\n\f]+/g, ' ');
      (plain ? text.split('\n') : [text]).forEach((part, index) => {
        if (index) add([{ node: { tag: 'br', attrs: {}, children: [] }, marks: [] }], block);
        const clean = part.replaceAll('\u00a0', ' ');
        // The space between two blocks is only of the source.
        if (clean && (line || clean.trim())) add(lectureUnits(clean, marks, plain ? { kept: true } : {}), block);
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (tag === 'br') { if (line) add([{ node: { tag: 'br', attrs: {}, children: [] }, marks: [] }], block); return; }
    if (node.matches(EQUATION)) {
      const latex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent.trim();
      const mode = node.matches('.katex-display, [display="block"]') ? 'display' : 'inline';
      if (latex) add([{ node: { tag: 'code', attrs: { 'data-math': mode }, children: [latex] }, marks: [] }], block);
      else if (node.textContent.trim()) add(lectureUnits(node.textContent.replace(/\s+/g, ' ').trim(), marks), block);
      return;
    }
    const inside = marksIn(node, marks);
    const each = (own, next, raw = plain) => { for (const child of [...node.childNodes]) visit(child, own, next, raw); };
    if (tag === 'ul' || tag === 'ol') {
      end();
      each(inside, { type: tag, depth: block.list ? Math.min(block.depth + 1, LECTURE_LIST_LEVELS - 1) : 0, list: true });
      end();
      return;
    }
    if (tag === 'li') { end(); each(inside, block.list ? block : { type: 'ul', depth: 0, list: true }); end(); return; }
    if (HEADINGS[tag]) {
      end();
      // A heading is already bold.
      each(inside.filter(mark => mark !== 'strong'), { type: HEADINGS[tag], depth: 0 });
      for (const unit of line?.units ?? []) unit.marks = unit.marks.filter(mark => mark !== 'strong');
      end();
      return;
    }
    if (BLOCKS.has(tag)) {
      const word = tag === 'p' ? wordItem(node) : null;
      // The paragraph of an item is the item. The second one is another line of it.
      if (!block.list || word) end();
      else if (line?.units.length) add([{ node: { tag: 'br', attrs: {}, children: [] }, marks: [] }], block);
      each(inside, word ? { ...word, list: true } : block, plain || tag === 'pre');
      if (!block.list || word) end();
      return;
    }
    // The cells of a row are parts of a line.
    if ((tag === 'td' || tag === 'th') && line) add(lectureUnits(' '), block);
    each(inside, block);
  }
  visit(root, [], { type: 'p', depth: 0 }, false);
  return lines.map(({ list: _, ...item }) => {
    const units = item.units.filter((unit, index, all) => !(unit.text === ' ' && !unit.kept && (all[index - 1]?.text === ' ' || all[index - 1]?.node?.tag === 'br')));
    while (units.length && isBlank(units.at(-1))) units.pop();
    while (units.length && isBlank(units[0])) units.shift();
    return { ...item, units: units.map(({ kept: _, ...unit }) => unit) };
  }).filter(({ units }) => units.length);
}
