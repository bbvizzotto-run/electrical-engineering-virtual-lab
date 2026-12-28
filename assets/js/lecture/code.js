// Code of a lesson: <pre data-language="python"><code>…</code></pre>. The colors are only shown: the file keeps the plain text.
export const LECTURE_CODE_LANGUAGES = Object.freeze({
  python: 'Python', matlab: 'MATLAB / Octave', c: 'C / C++', javascript: 'JavaScript', shell: 'Shell', vhdl: 'VHDL', spice: 'SPICE',
});

/**
 * Colors the comments, strings, numbers and keywords of a <pre data-language>. Can be called again after a change of language.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function paintLectureCode(element) {
  const code = element.querySelector(':scope > code');
  if (!code) return;
  const source = code.textContent;
  // The check of the embedded engine takes the bare word for a module reference, so the keyword is written in two parts.
  const load = 'im' + 'port';
  const words = list => new Set(list.split(' '));
  const c = 'break case char class const continue default do double else enum extern float for goto if include define inline int long namespace private public return short signed sizeof static struct switch template this typedef union unsigned using virtual void volatile while bool true false';
  const language = {
    python: { comment: '#.*', string: '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'', words: words('False None True and as assert async await break class continue def del elif else except finally for from global if in is lambda nonlocal not or pass raise return try while with yield ' + load) },
    // In MATLAB a quote after a name is the transpose, and not a string.
    // %{ and %}, each alone in its line, open and close a comment of several lines.
    matlab: { comment: '(?<![^\\n])[ \\t]*%\\{[ \\t\\r]*\\n[\\s\\S]*?\\n[ \\t]*%\\}(?![^\\s])|%.*', string: '(?<![\\w)\\]}\'.])\'(?:\'\'|[^\'\\n])*\'', words: words('break case catch classdef continue else elseif end for function global if otherwise parfor persistent return switch try while') },
    c: { comment: '//.*|/\\*[\\s\\S]*?\\*/', words: words(c) },
    javascript: { comment: '//.*|/\\*[\\s\\S]*?\\*/', string: '`(?:\\\\.|[^`\\\\])*`', words: words('async await break case catch class const continue default delete do else export extends false finally for from function if in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield ' + load) },
    shell: { comment: '(?<![^\\s;])#.*', words: words('case do done elif else esac export fi for function if in local return then until while cd echo sudo') },
    vhdl: { comment: '--.*', string: '\'[01XZUWLH-]\'', fold: true, words: words('abs after alias all and architecture array assert begin block body buffer bus case component configuration constant downto else elsif end entity exit file for function generate generic if impure in inout is library linkage loop map mod nand new next nor not null of on open or others out package port process pure range record register rem report return rol ror select severity signal shared sla sll sra srl subtype then to transport type unaffected units until use variable wait when while with xnor xor') },
    spice: { comment: '(?<![^\\n])\\*.*|;.*', fold: true, words: words('.ac .dc .end .ends .ic .include .lib .model .op .options .param .print .probe .step .subckt .temp .tran') },
  }[element.getAttribute('data-language')];
  if (!language) { code.textContent = source; return; }
  const strings = [language.string, '"(?:\\\\.|[^"\\\\\\n])*"', language.string || element.getAttribute('data-language') === 'spice' ? null : '\'(?:\\\\.|[^\'\\\\\\n])*\''].filter(Boolean).join('|');
  const pattern = new RegExp(`(${language.comment})|(${strings})|(\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Z]{0,3}\\b)|(\\.?\\b[A-Za-z_]\\w*)`, 'g');
  const parts = [];
  let done = 0;
  for (const match of source.matchAll(pattern)) {
    const [text, comment, string, number, word] = match;
    const kind = comment ? 'comment' : string ? 'string' : number ? 'number'
      : word && language.words.has(language.fold ? word.toLowerCase() : word) ? 'keyword' : null;
    if (!kind) continue;
    const token = element.ownerDocument.createElement('span');
    token.className = `tok-${kind}`;
    token.textContent = text;
    parts.push(source.slice(done, match.index), token);
    done = match.index + text.length;
  }
  code.replaceChildren(...parts, source.slice(done));
}

export const lectureCodeSource = () => `${paintLectureCode}`;

export const LECTURE_CODE_STYLE = `.tok-comment { color: var(--lecture-muted); font-style: italic; }
.tok-keyword { color: var(--lecture-accent); font-weight: 700; }
.tok-string { color: color-mix(in srgb, #2f8f4e 75%, var(--lecture-text)); }
.tok-number { color: color-mix(in srgb, #b3541e 75%, var(--lecture-text)); }`;
