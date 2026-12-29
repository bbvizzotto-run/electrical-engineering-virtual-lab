// Development only: the text of a PDF that Chrome made, as a reader finds and copies it, without another program. It follows what Chrome
// writes and is not a general reader: each font is named after its object, and its ToUnicode table says the letters of each code.
import { inflateSync } from 'node:zlib';

const hex = text => { const units = []; for (let at = 0; at < text.length; at += 4) units.push(parseInt(text.slice(at, at + 4), 16)); return String.fromCharCode(...units); };

/** Texts of the pages and of the drawings in them, one string for each content, in the order of the file. */
export function pdfTexts(file) {
  const source = Buffer.from(file).toString('latin1'), objects = new Map();
  for (const found of source.matchAll(/(?:^|\n)(\d+) 0 obj\s([\s\S]*?)\nendobj/g)) {
    const [, id, body] = found, at = body.indexOf('stream\n') < 0 ? body.indexOf('stream\r\n') : body.indexOf('stream\n');
    const head = at < 0 ? body : body.slice(0, at);
    let content = null;
    if (at >= 0) {
      const raw = Buffer.from(body.slice(body.indexOf('\n', at) + 1, body.lastIndexOf('endstream')), 'latin1');
      try { content = /\/FlateDecode/.test(head) ? inflateSync(raw).toString('latin1') : raw.toString('latin1'); } catch { /* An image. */ }
    }
    objects.set(Number(id), { head, content });
  }
  const fonts = new Map();
  for (const [id, { head }] of objects) {
    const table = objects.get(Number(/\/ToUnicode (\d+) 0 R/.exec(head)?.[1]))?.content;
    if (!table) continue;
    const letters = new Map(), digits = /begincodespacerange\s*<([0-9A-Fa-f]+)>/.exec(table)[1].length;
    for (const [, block] of table.matchAll(/beginbfchar\s([\s\S]*?)endbfchar/g)) for (const [, code, text] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) letters.set(parseInt(code, 16), hex(text));
    for (const [, block] of table.matchAll(/beginbfrange\s([\s\S]*?)endbfrange/g)) for (const [, first, last, text] of block.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      for (let code = parseInt(first, 16); code <= parseInt(last, 16); code++) letters.set(code, String.fromCharCode(parseInt(text, 16) + code - parseInt(first, 16)));
    }
    fonts.set(id, { letters, digits });
  }
  const ESCAPED = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
  /** The bytes of (text) or <hexadecimal>, as hexadecimal. */
  const bytesOf = string => string[0] === '<' ? string.slice(1, -1).replace(/\s/g, '')
    : Buffer.from(string.slice(1, -1).replace(/\\([0-7]{1,3}|[\s\S])/g, (_all, sign) => /^[0-7]/.test(sign) ? String.fromCharCode(parseInt(sign, 8)) : ESCAPED[sign] ?? sign), 'latin1').toString('hex');
  const texts = [];
  for (const { head, content } of objects.values()) {
    if (!content || !/\bT[jJ]\b/.test(content) || /\/(?:FontFile|CMapName|Length1)\b/.test(head)) continue;
    let font = null, text = '';
    for (const [part, name] of content.matchAll(/\/F(\d+) [\d.-]+ Tf|\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]+>|\b(?:Tm|Td|T\*|ET)\b/g)) {
      if (name) font = fonts.get(Number(name)) ?? null;
      else if (part[0] !== '(' && part[0] !== '<') text += ' ';
      else if (font) for (let at = 0, bytes = bytesOf(part); at < bytes.length; at += font.digits) text += font.letters.get(parseInt(bytes.slice(at, at + font.digits), 16)) ?? '';
    }
    if (text.trim()) texts.push(text.replace(/\s+/g, ' ').trim());
  }
  return texts;
}
