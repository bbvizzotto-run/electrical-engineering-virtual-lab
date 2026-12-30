// Lets MathLive draw under style-src 'self', without a change in its code. MathLive passes the markup it makes through a public hook
// (MathfieldElement.createHTML) before innerHTML. Here each style attribute of that markup becomes a rule of a constructed sheet, written
// through the CSSOM, which the policy allows, and the element keeps only the number of its rule.
//
// This reads the markup that MathLive writes, not HTML in general: a tag or an attribute that is not in the lists leaves the markup.

const TAGS = new Set(['span', 'div', 'svg', 'path', 'line', 'rect', 'g', 'symbol', 'use', 'defs', 'circle', 'ellipse', 'polygon', 'polyline', 'ul', 'li', 'kbd', 'button', 'aside', 'small', 'sup', 'sub', 'br', 'i', 'b', 'em', 'strong']);
const HTML_VOID = new Set(['br']);
const ATTRIBUTE = /^(?:class|id|part|role|lang|dir|title|translate|tabindex|contenteditable|autocapitalize|autocomplete|autocorrect|spellcheck|inputmode|xmlns|viewbox|preserveaspectratio|vector-effect|width|height|focusable|[xyrd]|x1|x2|y1|y2|cx|cy|rx|ry|points|transform|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|stroke-opacity|fill-opacity|fill-rule|clip-rule|aria-[a-z]+|data-[a-z0-9_-]+)$/;
const LIMIT = 4000;

const escaped = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/gi, (all, hex, dec, name) => {
  const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : 0;
  return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : '') : ENTITIES[name] ?? all;
});

/** `root` is the document. Every shadow root that shows the markup adopts `sheet` too, after its own sheets. */
export function createCspMarkup(root) {
  const { CSSStyleSheet } = root.defaultView;
  const sheet = new CSSStyleSheet(), numbers = new Map(), unknown = new Set();
  const scratch = root.createElement('span');
  let made = 0;
  /** The number of the rule with these declarations, or null when none of them is valid CSS. */
  function rule(declarations) {
    if (numbers.has(declarations)) return numbers.get(declarations);
    // The browser reads the declarations as those of one element: they cannot close the rule nor open another.
    scratch.style.cssText = declarations;
    const text = scratch.style.cssText;
    let number = null;
    if (text && !/url\(|image-set\(|expression/i.test(text)) {
      number = ++made;
      // The two ids that no element has give the rule the weight that a style attribute has over the sheets of MathLive.
      const at = sheet.insertRule(`[data-csp="${number}"]:not(#_#_) {}`, sheet.cssRules.length);
      sheet.cssRules[at].style.cssText = text;
    }
    numbers.set(declarations, number);
    return number;
  }
  function tag(source, at) {
    const name = /^[a-z][a-z0-9]*/i.exec(source.slice(at, at + 24))[0];
    let next = at + name.length, out = `<${name}`, style = '', part = false;
    for (;;) {
      while (/[\s/]/.test(source[next] ?? '')) next++;
      if (next >= source.length) return { out: '', next };
      if (source[next] === '>') { next++; break; }
      const start = next;
      while (next < source.length && !/[\s=>/]/.test(source[next])) next++;
      const attribute = source.slice(start, next) || source[next++];
      while (/\s/.test(source[next] ?? '')) next++;
      let value = '';
      if (source[next] === '=') {
        next++;
        while (/\s/.test(source[next] ?? '')) next++;
        const quote = source[next];
        if (quote === '"' || quote === "'") {
          const end = source.indexOf(quote, next + 1);
          if (end < 0) return { out: '', next: source.length };
          value = source.slice(next + 1, end); next = end + 1;
        } else {
          const from = next;
          while (next < source.length && !/[\s>]/.test(source[next])) next++;
          value = source.slice(from, next);
        }
      }
      const key = attribute.toLowerCase();
      if (key === 'style') style = plain(value);
      if (key === 'part') part = true;
      if (key === 'style') continue;
      // fill="url(…)" could name another address.
      if (/^(?:fill|stroke)$/.test(key) && /[(\\]/.test(plain(value))) unknown.add(`${name.toLowerCase()} ${key}=url`);
      else if (ATTRIBUTE.test(key) && key !== 'data-csp') out += ` ${attribute}="${escaped(plain(value))}"`;
      else if ((key === 'href' || key === 'xlink:href') && /^#[\w-]+$/.test(value)) out += ` href="${value}"`;
      else unknown.add(`${name.toLowerCase()} ${key}`);
    }
    // MathLive itself shows and hides its parts, by element.style: what they start with (hidden) would stay as a rule.
    const number = !part && style.trim() && style.length <= LIMIT ? rule(style) : null;
    if (number) out += ` data-csp="${number}"`;
    const closed = source[next - 2] === '/' && !HTML_VOID.has(name.toLowerCase());
    return { out: `${out}${closed ? '/>' : '>'}`, next, name: name.toLowerCase() };
  }
  /** The markup without style attributes. */
  function markup(source) {
    let result = '', at = 0;
    while (at < source.length) {
      const open = source.indexOf('<', at);
      if (open < 0) { result += source.slice(at); break; }
      result += source.slice(at, open);
      const sign = source[open + 1] ?? '';
      if (/[a-z]/i.test(sign)) {
        const { out, next, name } = tag(source, open + 1);
        if (TAGS.has(name)) result += out; else unknown.add(name);
        at = next;
      } else if (sign === '/') {
        const end = source.indexOf('>', open), name = source.slice(open + 2, end).trim().toLowerCase();
        if (end < 0) break;
        if (TAGS.has(name)) result += `</${name}>`;
        at = end + 1;
      } else if (sign === '!') { // A comment.
        const end = source.indexOf('-->', open);
        at = end < 0 ? source.length : end + 3;
      } else { result += '&lt;'; at = open + 1; }
    }
    return result;
  }
  const adopt = scope => { scope.adoptedStyleSheets = [...scope.adoptedStyleSheets.filter(item => item !== sheet), sheet]; };
  return {
    markup, unknown, adopt,
    get rules() { return made; },
    /** The rules as the browser keeps them, for the tests. */
    get text() { return [...sheet.cssRules].map(rule => rule.cssText).join('\n'); },
    /** What each math-field needs, before it goes to the page. */
    prepare(field) {
      adopt(field.shadowRoot);
      // In a Firefox window without the focus of the system, the empty element that receives the keys has no caret, and letters are lost.
      field.shadowRoot.addEventListener('keydown', event => {
        const selection = root.getSelection();
        if (event.target.matches('[part=keyboard-sink]') && !selection.rangeCount) selection.collapse(event.target, 0);
      }, { capture: true });
      return field;
    },
  };
}
