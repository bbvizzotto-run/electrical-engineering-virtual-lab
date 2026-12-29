// The notes of the slide for the annotation screen of the teacher, with their headings, marks, lists, links and equations. They cross
// from one window to the other as plain data and are drawn there with elements of a closed list: nothing in them is read as HTML, and an
// equation is a picture. The projection never shows them (presenter-view.js).

export const LECTURE_NOTES_LIMIT = 20000;
/** Characters of all the drawings. Without room, an equation is shown as its LaTeX. */
const DRAWINGS_LIMIT = 1500000;
const TAGS = new Set(['p', 'h3', 'h4', 'h5', 'ul', 'ol', 'li', 'strong', 'em', 'u', 's', 'sub', 'sup', 'code', 'span', 'br']);
const isWeb = href => typeof href === 'string' && href.length <= 4000 && /^https?:\/\//i.test(href);

/**
 * The note of a slide, with its numbers written, as { tag, children } and texts, or an empty list. A link has `href`, and an equation is
 * { tag: 'math', latex, display, number, svg }. `drawing(latex, mode)` is the result of math.js, if it is ready.
 */
export function lectureNoteParts(content, drawing) {
  let [room, ink] = [LECTURE_NOTES_LIMIT, DRAWINGS_LIMIT];
  const part = node => {
    if (typeof node === 'string') { const text = node.slice(0, room); room -= text.length; return text ? [text] : []; }
    if (room <= 0) return [];
    const { tag, attrs, children } = node;
    if (attrs['data-math']) {
      const latex = children.join('').slice(0, room);
      const svg = drawing(latex, attrs['data-math'])?.svg ?? null;
      room -= latex.length;
      const fits = !!svg && svg.length <= ink;
      if (fits) ink -= svg.length;
      return [{ tag: 'math', latex, display: attrs['data-math'] === 'display', number: attrs['data-number'] ?? '', svg: fits ? svg : null }];
    }
    const inside = children.flatMap(part);
    if (tag === 'a' && !Object.hasOwn(attrs, 'data-ref') && isWeb(attrs.href)) return [{ tag, href: attrs.href, children: inside }];
    return [{ tag: TAGS.has(tag) ? tag : 'span', children: inside }];
  };
  const parts = content.children.flatMap(part);
  const written = nodes => nodes.some(node => typeof node === 'string' ? node.trim() : node.tag === 'math' || written(node.children));
  return written(parts) ? parts : [];
}

const exact = (value, keys) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
export function validLectureNotes(notes) {
  let [room, ink] = [LECTURE_NOTES_LIMIT, DRAWINGS_LIMIT];
  const valid = (node, depth) => {
    if (typeof node === 'string') { room -= node.length; return room >= 0; }
    if (depth > 40) return false;
    if (node?.tag === 'math') {
      if (!exact(node, ['tag', 'latex', 'display', 'number', 'svg']) || typeof node.latex !== 'string' || typeof node.display !== 'boolean'
        || typeof node.number !== 'string' || node.number.length > 40 || !(node.svg === null || (typeof node.svg === 'string' && node.svg.startsWith('<svg')))) return false;
      room -= node.latex.length;
      ink -= node.svg?.length ?? 0;
      return room >= 0 && ink >= 0;
    }
    const link = node?.tag === 'a';
    if (!exact(node, link ? ['tag', 'href', 'children'] : ['tag', 'children']) || !(link ? isWeb(node.href) : TAGS.has(node.tag))) return false;
    return Array.isArray(node.children) && node.children.every(child => valid(child, depth + 1));
  };
  return Array.isArray(notes) && notes.length <= LECTURE_NOTES_LIMIT && notes.every(node => valid(node, 0));
}

/** Draws the parts in `host`, in the color of its text. */
export function paintLectureNotes(host, notes) {
  const { ownerDocument: document } = host;
  const color = document.defaultView.getComputedStyle(host).color;
  const draw = node => {
    if (typeof node === 'string') return document.createTextNode(node);
    if (node.tag !== 'math') {
      const element = document.createElement(node.tag);
      if (node.tag === 'a') Object.assign(element, { href: node.href, target: '_blank', rel: 'noopener noreferrer' });
      element.append(...node.children.map(draw));
      return element;
    }
    const box = document.createElement(node.svg ? 'span' : 'code');
    box.className = `lecture-note-math${node.display ? ' is-display' : ''}`;
    if (node.number) box.dataset.number = node.number;
    if (!node.svg) { box.textContent = node.latex; return box; }
    const image = document.createElement('img');
    image.alt = node.latex;
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(node.svg.replaceAll('currentColor', color))}`;
    const size = name => new RegExp(`^<svg[^>]*\\s${name}="([\\d.]+em)"`).exec(node.svg)?.[1];
    for (const [name, value] of [['width', size('width')], ['height', size('height')], ['vertical-align', size('data-depth') && `-${size('data-depth')}`]]) if (value) image.style.setProperty(name, value);
    box.append(image);
    return box;
  };
  host.replaceChildren(...notes.map(draw));
}
