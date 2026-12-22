import { LECTURE_LAYOUT_FIELDS, LECTURE_VERSION, LectureFormatError, lectureAcceptsText, validateLecture } from './document.js';
import { LECTURE_THEME_FIELDS, lectureThemeFromText } from './theme.js';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const ELEMENT = 1;
const TEXT = 3;
const COMMENT = 8;
const LAYOUT_ATTRIBUTES = LECTURE_LAYOUT_FIELDS.map(field => `data-layout-${field}`);
const THEME_ATTRIBUTES = LECTURE_THEME_FIELDS.map(field => `data-theme-${field}`);
const DERIVED = [['style', 'data-eevl-lecture-theme'], ['style', 'data-eevl-lecture-player'], ['script', 'data-eevl-lecture-player'],
  ['template', 'data-eevl-lecture-math']];
const DECIMAL = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;

function attributes(element, allowed, path) {
  for (const name of element.getAttributeNames()) {
    if (!allowed.includes(name)) {
      throw new LectureFormatError('unsupported-attribute', path, `Atributo não aceito: ${name}.`);
    }
  }
}

function structure(parent, path) {
  return Array.from(parent.childNodes).filter(node => {
    if (node.nodeType === COMMENT || (node.nodeType === TEXT && !node.data.trim())) return false;
    if (node.nodeType === ELEMENT && node.namespaceURI === HTML_NAMESPACE) return true;
    throw new LectureFormatError('unexpected-node', path, 'Esperado um elemento HTML do formato Lecture.');
  });
}

function heading(element, tag, path) {
  if (element?.localName !== tag || element.children.length) {
    throw new LectureFormatError('missing-title', path, `O primeiro elemento deve ser um título ${tag} em texto simples.`);
  }
  attributes(element, [], path);
  return element.textContent;
}

function readNode(element, path, objectRoot = false, depth = 0) {
  if (depth >= 40 || element.namespaceURI !== HTML_NAMESPACE) {
    throw new LectureFormatError('unsupported-element', path, 'Elemento de outra linguagem ou fora do limite de aninhamento.');
  }
  const tag = element.localName;
  const attrs = Object.fromEntries(element.getAttributeNames().filter(name =>
    !(objectRoot && (name === 'id' || name === 'data-show' || LAYOUT_ATTRIBUTES.includes(name))) && !(tag === 'aside' && name === 'hidden'))
    .map(name => [name, element.getAttribute(name)]));
  const children = [];
  for (const child of element.childNodes) {
    if (child.nodeType === COMMENT) continue;
    if (child.nodeType === TEXT) {
      if (lectureAcceptsText(tag) || child.data.trim()) {
        // Comments are not part of the model. Merge text split by a comment.
        const last = children.length - 1;
        if (typeof children[last] === 'string') children[last] += child.data;
        else children.push(child.data);
      }
      continue;
    }
    if (child.nodeType !== ELEMENT) throw new LectureFormatError('unexpected-node', path, 'Nó HTML não aceito.');
    children.push(readNode(child, `${path}/${child.localName}`, false, depth + 1));
  }
  return { tag, attrs, children };
}

function readObject(element, path) {
  const result = { id: element.getAttribute('id'), content: readNode(element, path, true) };
  if (LAYOUT_ATTRIBUTES.some(name => element.hasAttribute(name))) {
    const values = LAYOUT_ATTRIBUTES.map(name => element.getAttribute(name));
    if (values.some(value => value === null || !DECIMAL.test(value))) {
      throw new LectureFormatError('invalid-layout', path, 'Informe os cinco atributos decimais do layout.');
    }
    result.layout = Object.fromEntries(LECTURE_LAYOUT_FIELDS.map((field, index) => [field, Number(values[index])]));
  }
  if (element.hasAttribute('data-show')) result.show = element.getAttribute('data-show');
  return result;
}

function readTheme(element) {
  const entries = LECTURE_THEME_FIELDS.filter(field => element.hasAttribute(`data-theme-${field}`))
    .map(field => [field, element.getAttribute(`data-theme-${field}`)]);
  return entries.length ? { theme: lectureThemeFromText(Object.fromEntries(entries)) } : {};
}

function readSlide(element, index) {
  const path = `aula.slides[${index}]`;
  if (element.localName !== 'section') throw new LectureFormatError('invalid-slide', path, 'Esperado um elemento section.');
  attributes(element, ['id', ...THEME_ATTRIBUTES], path);
  const [title, ...objects] = structure(element, path);
  return {
    id: element.getAttribute('id'), title: heading(title, 'h2', path),
    objects: objects.map((element, at) => readObject(element, `${path}.objects[${at}]`)), ...readTheme(element),
  };
}

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes']);

/**
 * Attributes of the html, head and body tags, which a fragment drops. Returns an inert element for each one.
 * Only real tags count, not the ones written in comments, scripts, other raw text, attribute values or templates.
 */
export function readOuterTags(source, ownerDocument = globalThis.document) {
  const found = { html: [], head: [], body: [] };
  const NAME = /[a-z][^\s/>]*/iy;
  const COMMENT_END = /--!?>/g;
  let templates = 0;
  let begun = false;
  let last = 0;
  for (let at = source.indexOf('<'); at !== -1; at = source.indexOf('<', at)) {
    begun ||= source.slice(last, at).trim() !== '';
    const comment = source.startsWith('<!--', at);
    const closing = source[at + 1] === '/';
    NAME.lastIndex = at + (closing ? 2 : 1);
    const name = comment ? null : NAME.exec(source)?.[0].toLowerCase();
    if (!name) {
      // Comments, the doctype, and what the browser reads as a comment. Any other "<" is text.
      if (comment) COMMENT_END.lastIndex = at + 2;
      const other = comment ? COMMENT_END.exec(source) : /[!?/]/.test(source[at + 1] ?? '') ? { index: source.indexOf('>', at), 0: '>' } : { index: at, 0: '<' };
      if (!other || other.index === -1) break;
      if (other[0] === '<') begun = true;
      last = at = other.index + other[0].length;
      continue;
    }
    const start = NAME.lastIndex;
    let end = start;
    for (;;) {
      while (/[\s/]/.test(source[end] ?? '')) end++;
      if (end >= source.length || source[end] === '>') break;
      // An equals sign can be the first character of a name.
      do end++; while (end < source.length && !/[\s/>=]/.test(source[end]));
      let value = end;
      while (/\s/.test(source[value] ?? '')) value++;
      if (source[value] !== '=') continue;
      do value++; while (/\s/.test(source[value] ?? ''));
      const quote = source[value];
      if (quote === '"' || quote === "'") end = source.indexOf(quote, value + 1) + 1 || source.length;
      else for (end = value; end < source.length && !/[\s>]/.test(source[end]); end++);
    }
    if (end >= source.length) break;
    last = at = end + 1;
    if (name === 'template') templates = Math.max(0, templates + (closing ? -1 : 1));
    // The head only counts before any content.
    const late = name === 'head' && begun;
    if (closing ? /^(?:html|head|body|br)$/.test(name) : name !== 'html') begun = true;
    if (closing) continue;
    // A repeated tag adds the attributes that the first one does not have.
    if (!templates && !late && Object.hasOwn(found, name)) found[name].push(source.slice(start, end));
    if (!RAW_TEXT.has(name)) continue;
    const close = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
    close.lastIndex = at;
    const match = close.exec(source);
    if (!match) break;
    last = at = match.index;
  }
  const template = ownerDocument.createElement('template');
  return Object.fromEntries(Object.entries(found).map(([name, tags]) => {
    const element = ownerDocument.createElement('div');
    for (const attributes of tags) {
      template.innerHTML = `<div${attributes}>`;
      for (const attribute of template.content.firstElementChild?.attributes ?? []) {
        if (!element.hasAttribute(attribute.name)) element.setAttributeNode(attribute.cloneNode());
      }
    }
    return [name, element];
  }));
}

/** True when the file says it is a lesson, valid or not, wherever the mark is. */
export function declaresLecture(source, ownerDocument = globalThis.document) {
  const template = ownerDocument.createElement('template');
  template.innerHTML = source;
  return !!template.content.querySelector('[data-eevl-lecture-version]')
    || Object.values(readOuterTags(source, ownerDocument)).some(element => element.hasAttribute('data-eevl-lecture-version'));
}

export function parseLectureHtml(source, ownerDocument = globalThis.document) {
  if (typeof source !== 'string' || source.includes('\0')) {
    throw new LectureFormatError('invalid-source', 'aula', 'Forneça o conteúdo HTML como texto UTF-8.');
  }
  // Work with an inert fragment. No received element is mounted in the editor or returned to the caller.
  const template = ownerDocument.createElement('template');
  template.innerHTML = source;
  const roots = structure(template.content, 'html');
  const mains = roots.filter(node => node.localName === 'main');
  if (mains.length !== 1 || !mains[0].hasAttribute('data-eevl-lecture-version')) {
    throw new LectureFormatError('not-lecture', 'aula', 'Esperado um main com data-eevl-lecture-version.');
  }
  const [main] = mains;
  const version = main.getAttribute('data-eevl-lecture-version');
  if (version !== String(LECTURE_VERSION)) {
    throw new LectureFormatError('unsupported-version', 'aula', `Versão ${version} sem migração disponível.`);
  }

  attributes(main, ['data-eevl-lecture-version', 'lang', 'data-author', 'data-license', ...THEME_ATTRIBUTES], 'aula');
  for (const element of roots) {
    if (element === main) continue;
    if (element.localName === 'title') {
      heading(element, 'title', 'html');
    } else if (element.localName === 'meta' && element.hasAttribute('charset')) {
      attributes(element, ['charset'], 'html');
    } else if (element.localName === 'meta' && element.getAttribute('name') === 'viewport') {
      attributes(element, ['name', 'content'], 'html');
    } else if (element.localName === 'meta' && element.getAttribute('http-equiv') === 'Content-Security-Policy') {
      attributes(element, ['http-equiv', 'content'], 'html');
    } else if (DERIVED.some(([tag, name]) => element.localName === tag && element.hasAttribute(name))) {
      // Theme style, drawn equations and presentation engine: never read or executed here, and written again on save.
      if (element.getAttributeNames().length > 1) attributes(element, [], 'html');
    } else {
      throw new LectureFormatError('unsupported-element', 'html', `Elemento fora do documento de aula: ${element.localName}.`);
    }
  }
  const [title, ...slides] = structure(main, 'aula');
  const metadata = Object.fromEntries(['author', 'license'].filter(key => main.hasAttribute(`data-${key}`))
    .map(key => [key, main.getAttribute(`data-${key}`)]));
  return validateLecture({
    version: LECTURE_VERSION, lang: main.getAttribute('lang'), title: heading(title, 'h1', 'aula'),
    slides: slides.map(readSlide), ...metadata, ...readTheme(main),
  });
}
