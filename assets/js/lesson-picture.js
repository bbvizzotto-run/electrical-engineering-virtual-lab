// A still picture of what an application shows, for the PDF of a lesson (docs/EEVL-LECTURE-PDF.md): the page as a self-contained SVG, with
// its text and drawings still vectors, and only a canvas as pixels. It reads the page and changes nothing: no run starts or stops.
// The lesson shows it as an image, where the browser runs no script and loads nothing. See docs/LESSON-VIEW.md, "O retrato para o PDF".
//   lesson -> application  {type: 'eevl-lesson-picture', id}
//   application -> lesson  {type: 'eevl-lesson-picture', id}                       it can, and is working on it
//   application -> lesson  {type: 'eevl-lesson-picture', id, svg, width, height}   svg is null when it could not

import { PICTURE_MESSAGE } from './lesson-picture-message.js';

/** Characters of a picture. A larger one is refused: the browser prints the frame itself. */
export const PICTURE_LIMIT = 16000000;
const SVG = 'http://www.w3.org/2000/svg', XHTML = 'http://www.w3.org/1999/xhtml';
const SIDES = ['top', 'right', 'bottom', 'left'], CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];

// What a box takes from its parent. The rest starts again in each one.
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant', 'font-feature-settings', 'font-kerning', 'line-height', 'letter-spacing',
  'word-spacing', 'text-align', 'text-indent', 'text-transform', 'text-shadow', 'white-space', 'word-break', 'overflow-wrap', 'tab-size', 'direction', 'writing-mode', 'visibility',
  'list-style-type', 'list-style-position', 'border-collapse', 'border-spacing', 'caption-side', 'color-scheme'];
/** The other properties, with the value that needs no words. `null` is always written. */
const OWN = {
  display: null, position: 'static', float: 'none', clear: 'none', 'z-index': 'auto', 'box-sizing': 'content-box', width: null, height: null,
  ...Object.fromEntries(SIDES.flatMap(side => [[`margin-${side}`, '0px'], [`padding-${side}`, '0px'], [side, 'auto']])),
  ...Object.fromEntries(CORNERS.map(corner => [`border-${corner}-radius`, '0px'])),
  'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'box-shadow': 'none', opacity: '1', 'overflow-x': 'visible', 'overflow-y': 'visible',
  'clip-path': 'none', 'text-overflow': 'clip', 'vertical-align': 'baseline', 'text-decoration-line': 'none',
  'flex-direction': 'row', 'flex-wrap': 'nowrap', 'flex-grow': '0', 'flex-shrink': '1', 'flex-basis': 'auto', 'justify-content': 'normal', 'justify-items': 'normal', 'justify-self': 'auto',
  'align-items': 'normal', 'align-content': 'normal', 'align-self': 'auto', order: '0', 'row-gap': 'normal', 'column-gap': 'normal',
  'grid-template-columns': 'none', 'grid-template-rows': 'none', 'grid-auto-flow': 'row', 'grid-row-start': 'auto', 'grid-row-end': 'auto', 'grid-column-start': 'auto', 'grid-column-end': 'auto',
  'table-layout': 'auto', transform: 'none', 'transform-origin': '', translate: 'none', rotate: 'none', scale: 'none', 'object-fit': 'fill', 'object-position': '50% 50%',
  filter: 'none', 'mix-blend-mode': 'normal', 'accent-color': 'auto', appearance: '',
};
const DRAWN_INHERITED = ['color', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-opacity', 'marker-start', 'marker-mid', 'marker-end', 'paint-order', 'visibility', 'text-anchor', 'font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing',
  'word-spacing', 'white-space', 'clip-rule', 'shape-rendering', 'text-rendering'];
const DRAWN = { display: 'inline', opacity: '1', 'clip-path': 'none', mask: 'none', filter: 'none', transform: 'none', 'transform-origin': '', 'transform-box': 'view-box', 'vector-effect': 'none',
  'dominant-baseline': 'auto', 'baseline-shift': '0px', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'text-decoration-line': 'none' };
const DRAWN_TAGS = new Set(['svg', 'g', 'defs', 'marker', 'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'clipPath', 'linearGradient',
  'radialGradient', 'stop', 'mask', 'pattern', 'image', 'title', 'foreignObject', 'filter', 'feGaussianBlur', 'feOffset', 'feFlood', 'feComposite', 'feMerge', 'feMergeNode', 'feDropShadow', 'feColorMatrix']);
// The browser gives these a drawing or a layout of their own. Every other element becomes a plain box with the same looks.
const KEPT = new Set(['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'input', 'select', 'progress', 'meter']);
/** Buttons that only float over a graph, and what the application says that has no use on paper. */
const USELESS = '.modebar, [data-picture="none"]';
const LEFT_OUT = new Set(['script', 'style', 'template', 'noscript', 'link', 'meta', 'head', 'title', 'base', 'audio', 'object', 'embed', 'datalist', 'option', 'optgroup']);

// XML has no place for most control characters.
const text = value => String(value).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign]);
const quoted = value => text(value).replaceAll('"', '&quot;');
/** The looks of an element of the picture. The page itself gets no style attribute, that the policy of a lesson would refuse. */
const looks = (css, name = 'style') => ` ${name}="${quoted(css)}"`;
const inside = value => value.replace(/url\((["']?)[^)"']*#([^)"']+)\1\)/g, 'url(#$2)');
/** An address that brings its content. Any other would have to be loaded. */
const isData = address => /^data:image\//i.test(address);

/** The SVG of the page in `source`, at the size of its window: { svg, width, height }. */
export async function pictureOf(source = window) {
  const { document } = source;
  const width = source.innerWidth, height = source.innerHeight;
  const families = new Set(), marks = new Set(), wanted = new Set(), apart = [];
  const look = (element, pseudo = null) => source.getComputedStyle(element, pseudo);

  /** Style of a box. `above` is the one of the box around it in the picture, or null when the browser has a style for this element. */
  function boxStyle(style, above, change = {}) {
    let result = '';
    const write = (name, value) => { result += `${name}:${value};`; };
    for (const name of INHERITED) {
      const value = style.getPropertyValue(name);
      if (value && value !== above?.getPropertyValue(name)) write(name, value);
    }
    families.add(style.fontFamily);
    for (const [name, usual] of Object.entries(OWN)) {
      let value = change[name] ?? style.getPropertyValue(name);
      if (name === 'transform-origin' && style.transform === 'none' && style.rotate === 'none' && style.scale === 'none') continue;
      if (name === 'appearance' && above) continue;
      // The scroll bars are not of the picture.
      if (name.startsWith('overflow-') && ['auto', 'scroll'].includes(value)) value = 'hidden';
      if (name === 'background-image' && /url\((?!["']?data:image\/)/.test(value)) value = 'none';
      if (!value || (above && value === usual)) continue;
      write(name, value);
      if (name === 'background-image') for (const part of ['size', 'position', 'repeat', 'origin', 'clip']) write(`background-${part}`, style.getPropertyValue(`background-${part}`));
      if (name === 'text-decoration-line') for (const part of ['style', 'color', 'thickness']) write(`text-decoration-${part}`, style.getPropertyValue(`text-decoration-${part}`));
    }
    for (const side of SIDES) {
      const line = style.getPropertyValue(`border-${side}-style`);
      if (line !== 'none') write(`border-${side}`, `${style.getPropertyValue(`border-${side}-width`)} ${line} ${style.getPropertyValue(`border-${side}-color`)}`);
      else if (!above) write(`border-${side}`, '0');
    }
    return result;
  }
  function drawnStyle(style, above) {
    let result = '';
    for (const name of DRAWN_INHERITED) {
      const value = style.getPropertyValue(name);
      if (value && value !== above?.getPropertyValue(name)) result += `${name}:${inside(value)};`;
    }
    for (const [name, usual] of Object.entries(DRAWN)) {
      if (name === 'transform-origin' && style.transform === 'none') continue;
      const value = style.getPropertyValue(name);
      if (value && value !== usual) result += `${name}:${inside(value)};`;
    }
    for (const [, id] of result.matchAll(/url\(#([^)]+)\)/g)) wanted.add(id);
    families.add(style.fontFamily);
    return result;
  }
  const childrenOf = element => element.localName === 'slot' && element.assignedNodes().length ? element.assignedNodes() : (element.shadowRoot ?? element).childNodes;

  function drawn(element, above) {
    const tag = element.localName;
    if (!DRAWN_TAGS.has(tag)) return '';
    const style = look(element);
    // What is not shown stays only where something else can point at it.
    if (style.display === 'none' && !element.closest('defs, symbol, marker, clipPath, mask, pattern')) return '';
    let attributes = '';
    for (const { name, value } of element.attributes) {
      if (/^(?:on|data-|aria-|style$|class$|xmlns|tabindex$|role$|xml:)/.test(name)) continue;
      if (name === 'href' || name === 'xlink:href') {
        if (value.startsWith('#')) wanted.add(value.slice(1));
        else if (!isData(value)) continue;
        attributes += ` href="${quoted(value)}"`;
        continue;
      }
      if (name === 'id') marks.add(value);
      attributes += ` ${name}="${quoted(inside(value))}"`;
    }
    const outer = tag === 'svg' && element.parentNode?.namespaceURI !== SVG;
    // The drawing is also a box of the page: its size and place are the ones of the page.
    const css = outer ? boxStyle(style, null, { 'overflow-x': style.overflowX, 'overflow-y': style.overflowY }) + drawnStyle(style, null) : drawnStyle(style, above);
    let content = '';
    for (const child of element.childNodes) {
      if (child.nodeType === 3) content += text(child.nodeValue);
      else if (child.nodeType === 1) content += child.namespaceURI === SVG ? drawn(child, style) : box(child, null).replace(/^<[a-z]+/, `$& xmlns="${XHTML}"`);
    }
    return `<${tag}${outer ? ` xmlns="${SVG}"` : ''}${attributes}${looks(css)}>${content}</${tag}>`;
  }

  /** The text of ::before and ::after, and nothing for the ones that only have an image. */
  function pseudo(element, name, above) {
    const style = look(element, name), { content } = style;
    if (!content || ['none', 'normal'].includes(content) || style.display === 'none') return '';
    const words = [...content.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, part]) => part.replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_all, code, sign) => code ? String.fromCodePoint(parseInt(code, 16)) : sign)).join('');
    return `<${style.display === 'inline' ? 'span' : 'div'}${looks(boxStyle(style, above))}>${text(words)}</${style.display === 'inline' ? 'span' : 'div'}>`;
  }
  function pixels(canvas) {
    try { return canvas.width && canvas.height ? canvas.toDataURL('image/png') : ''; } catch { return ''; }
  }
  /** An image of the page as pixels, or as it is when the address has all of it. */
  function photo(image) {
    if (isData(image.currentSrc || image.src)) return image.currentSrc || image.src;
    if (!image.complete || !image.naturalWidth) return '';
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(image.naturalWidth, 2400);
    canvas.height = Math.max(1, Math.round(canvas.width * image.naturalHeight / image.naturalWidth));
    try { canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height); } catch { return ''; }
    return pixels(canvas);
  }

  function box(element, above, change = {}) {
    const tag = element.localName;
    if (LEFT_OUT.has(tag) || element.matches(USELESS)) return '';
    const style = look(element);
    if (style.display === 'none') return '';
    const place = element.getBoundingClientRect();
    if (style.position === 'fixed') {
      if (style.visibility === 'hidden' || !place.width || !place.height || Number(style.opacity) === 0) return '';
      // Its place is in the window, whatever is around it.
      apart.push([Number(style.zIndex) || 0, inner(element, style, { position: 'absolute', left: `${place.left}px`, top: `${place.top}px`, right: 'auto', bottom: 'auto', margin: '0' }, null)]);
      return '';
    }
    // It is already where it stuck: its scroll does not move it (see below).
    if (style.position === 'sticky') Object.assign(change, { position: 'relative', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto' });
    return inner(element, style, change, above);
  }
  function inner(element, style, change, above) {
    const tag = element.localName;
    if (tag === 'br') return '<br/>';
    const isInline = style.display === 'inline';
    const kept = KEPT.has(tag);
    if (tag === 'canvas' || tag === 'img' || tag === 'video') {
      const address = tag === 'canvas' ? pixels(element) : tag === 'img' ? photo(element) : '';
      const css = looks(boxStyle(style, null, change));
      return address ? `<img alt="" src="${quoted(address)}"${css}/>` : `<div${css}></div>`;
    }
    // The room of a scroll bar, which the picture does not have.
    const room = (whole, content, ...borders) => Math.round(whole - content - borders.reduce((sum, name) => sum + parseFloat(style.getPropertyValue(name)), 0));
    if (!isInline && ['auto', 'scroll'].some(value => style.overflowX === value || style.overflowY === value) && element !== document.documentElement && element !== document.body) {
      const [right, bottom] = [room(element.offsetWidth, element.clientWidth, 'border-left-width', 'border-right-width'), room(element.offsetHeight, element.clientHeight, 'border-top-width', 'border-bottom-width')];
      if (right > 0) change['padding-right'] = `${parseFloat(style.paddingRight) + right}px`;
      if (bottom > 0) change['padding-bottom'] = `${parseFloat(style.paddingBottom) + bottom}px`;
    }
    const css = looks(boxStyle(style, kept ? null : above, change));
    if (tag === 'input') {
      if (element.type === 'hidden') return '';
      const names = ['min', 'max', 'step', 'placeholder'].filter(name => element.hasAttribute(name)).map(name => ` ${name}="${quoted(element.getAttribute(name))}"`).join('');
      const type = element.type === 'password' ? 'text' : element.type === 'file' ? 'text' : element.type;
      return `<input type="${type}"${names} value="${quoted(element.type === 'file' ? '' : element.value)}"${element.checked ? ' checked="checked"' : ''}${element.disabled ? ' disabled="disabled"' : ''}${css}/>`;
    }
    if (tag === 'select') {
      const options = element.size > 1 || element.multiple ? [...element.options] : [...element.selectedOptions];
      return `<select${element.size > 1 ? ` size="${element.size}"` : ''}${element.disabled ? ' disabled="disabled"' : ''}${css}>${options.map(option => `<option${option.selected ? ' selected="selected"' : ''}>${text(option.label)}</option>`).join('')}</select>`;
    }
    if (tag === 'progress' || tag === 'meter') return `<${tag} ${element.hasAttribute('value') ? `value="${element.value}" ` : ''}max="${element.max}"${css}></${tag}>`;
    if (tag === 'iframe') return `<div${css}></div>`;
    const root = element === document.documentElement;
    const { scrollLeft: left, scrollTop: top } = root ? document.scrollingElement ?? element : element === document.body && element === document.scrollingElement ? { scrollLeft: 0, scrollTop: 0 } : element;
    const moved = left || top;
    let content = '', loose = false;
    if (tag === 'textarea') content = text(element.value || element.placeholder);
    else {
      content += pseudo(element, '::before', style);
      const closed = tag === 'details' && !element.open;
      for (const child of childrenOf(element)) {
        if (child.nodeType === 3) { if (!closed) { content += text(child.nodeValue); loose ||= !!child.nodeValue.trim(); } continue; }
        if (child.nodeType !== 1 || (closed && child.localName !== 'summary')) continue;
        if (child.namespaceURI === SVG) content += drawn(child, style);
        else if (moved && style.display !== 'block' && !loose && look(child).position !== 'sticky') content += box(child, style, { translate: `${-left}px ${-top}px` });
        else content += box(child, style);
      }
      content += pseudo(element, '::after', style);
    }
    if (moved && (style.display === 'block' || tag === 'textarea')) content = `<div${looks(`display:block;translate:${-left}px ${-top}px`)}>${content}</div>`;
    const name = kept ? tag : isInline ? 'span' : 'div';
    const spans = ['colspan', 'rowspan', 'span', 'start', 'value'].filter(attribute => kept && element.hasAttribute(attribute)).map(attribute => ` ${attribute}="${quoted(element.getAttribute(attribute))}"`).join('');
    return `<${name}${spans}${css}>${content}</${name}>`;
  }

  /** The letters that the page loaded, among the ones that it uses. */
  async function fonts() {
    const used = [...families].join(',').replace(/["']/g, '').toLowerCase().split(',').map(name => name.trim());
    const clean = name => name.replace(/["']/g, '').toLowerCase();
    const loaded = [...document.fonts ?? []].filter(face => face.status === 'loaded' && used.includes(clean(face.family)));
    if (!loaded.length) return '';
    const rules = [];
    const visit = (list, base) => { for (const rule of list) {
      if (rule.cssRules) visit(rule.cssRules, base);
      else if (rule.style?.src !== undefined || rule.style?.getPropertyValue?.('src')) rules.push({ style: rule.style, base });
      else if (rule.styleSheet) { try { visit(rule.styleSheet.cssRules, rule.styleSheet.href ?? base); } catch { /* another site */ } }
    } };
    for (const sheet of document.styleSheets) { try { visit(sheet.cssRules, sheet.href ?? document.baseURI); } catch { /* another site */ } }
    const weight = value => ({ normal: '400', bold: '700' })[value || 'normal'] ?? value;
    const parts = await Promise.all(loaded.map(async face => {
      const rule = rules.find(({ style }) => clean(style.getPropertyValue('font-family')) === clean(face.family) && weight(style.getPropertyValue('font-weight')) === weight(face.weight)
        && (style.getPropertyValue('font-style') || 'normal') === face.style && (style.getPropertyValue('unicode-range') || 'U+0-10FFFF').toUpperCase() === face.unicodeRange.toUpperCase());
      const address = rule && /url\((["']?)([^"')]+)\1\)/.exec(rule.style.getPropertyValue('src'))?.[2];
      if (!address) return '';
      try {
        const bytes = new Uint8Array(await (await fetch(new URL(address, rule.base))).arrayBuffer());
        let characters = '';
        for (let at = 0; at < bytes.length; at += 8192) characters += String.fromCharCode(...bytes.subarray(at, at + 8192));
        return `@font-face{font-family:"${clean(face.family) && face.family.replace(/["']/g, '')}";font-weight:${face.weight};font-style:${face.style};${face.unicodeRange && face.unicodeRange !== 'U+0-10FFFF' ? `unicode-range:${face.unicodeRange};` : ''}src:url(data:font/woff2;base64,${btoa(characters)})}`;
      } catch { return ''; }
    }));
    return parts.join('');
  }

  const page = box(document.documentElement, null);
  const [html, body] = [document.documentElement, document.body].map(element => look(element).backgroundColor);
  const background = [html, body].find(color => color !== 'rgba(0, 0, 0, 0)') ?? '#fff';
  // What a drawing points at in another drawing of the page, as the icons of a collection.
  let shared = '';
  for (const id of wanted) {
    if (marks.has(id)) continue;
    const element = document.getElementById(id);
    if (element?.namespaceURI === SVG) { marks.add(id); shared += drawn(element, null); }
  }
  apart.sort(([one], [other]) => one - other);
  const letters = await fonts();
  const svg = `<svg xmlns="${SVG}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${letters ? `<style>${text(letters)}</style>` : ''}${shared ? `<defs>${shared}</defs>` : ''
  }<foreignObject width="${width}" height="${height}"><div xmlns="${XHTML}"${looks(`position:relative;width:${width}px;height:${height}px;overflow:hidden;background:${background}`)}>${page}${apart.map(([, part]) => part).join('')}</div></foreignObject></svg>`;
  return { svg, width, height };
}

/** Waits until the page stops changing, for at most `limit` ms: a run in progress does not stop. A frame out of sight draws nothing, so no wait depends on it. */
export function settled(source = window, { quiet = 250, limit = 2000 } = {}) {
  const { document } = source;
  return new Promise(resolve => {
    let timer = 0;
    const done = () => { watch.disconnect(); clearTimeout(timer); clearTimeout(last); resolve(); };
    const again = () => { clearTimeout(timer); timer = setTimeout(done, quiet); };
    const watch = new source.MutationObserver(again);
    const last = setTimeout(done, limit);
    watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    again();
  });
}

/** Sends the picture that the lesson asked for in `id`. The lesson may be a file or a page of Moodle: its origin is not known here. */
export async function sendPicture(id, source = window) {
  let picture = null;
  try {
    await settled(source);
    await Promise.race([source.document.fonts?.ready, new Promise(resolve => { setTimeout(resolve, 1000); })]);
    picture = await pictureOf(source);
    if (picture.svg.length > PICTURE_LIMIT) picture = null;
  } catch { picture = null; }
  source.parent.postMessage({ type: PICTURE_MESSAGE, id, svg: null, width: 0, height: 0, ...picture }, '*');
}
