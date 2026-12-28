// Keys of a block of code, as in a code editor: Tab indents (several lines at once), Shift+Tab takes the indentation back, and Enter
// keeps the indentation of the line, one step more after a line that opens a block (":" in Python, "{" and the like elsewhere).
// Escape still closes the field, and then Tab leaves it as usual.

/** Its source is embedded in the lessons where the student writes code: it must not use anything outside its own body. */
export function createCodeKeys() {
  const CODE_INDENT = '    ';

  // lastIndexOf takes -1 as 0, so the start of the text is said apart: a first empty line is a line too.
  const lineStart = (value, at) => (at <= 0 ? 0 : value.lastIndexOf('\n', at - 1) + 1);
  const lineEnd = (value, at) => { const end = value.indexOf('\n', at); return end < 0 ? value.length : end; };

  /**
   * What a key does to the text of a block of code: `{from, to, text, start, end}` replaces value.slice(from, to) with `text` and selects
   * start..end in the new value; `{keep: true}` takes the key and changes nothing; null leaves the key to the field. `language` is the data-language of the block ('' for plain text).
   */
  function codeKey({ value, start, end }, { key, shiftKey = false, ctrlKey = false, metaKey = false, altKey = false }, language = '') {
    if (ctrlKey || metaKey || altKey) return null;
    if (key === 'Tab') {
      const several = value.slice(start, end).includes('\n');
      // Only a caret takes the spaces in its place; a selection, even in one line, indents its lines and never loses its text.
      if (!shiftKey && start === end) return { from: start, to: end, text: CODE_INDENT, start: start + CODE_INDENT.length, end: start + CODE_INDENT.length };
      // The whole lines of the selection: a selection that ends at the start of a line leaves that line alone.
      const from = lineStart(value, start), to = lineEnd(value, end > start && value[end - 1] === '\n' ? end - 1 : end);
      const lines = value.slice(from, to).split('\n');
      const changed = lines.map(line => {
        if (!shiftKey) return line ? CODE_INDENT + line : line;
        const lead = /^( {1,4}|\t)?/.exec(line)[0];
        return line.slice(lead.length);
      });
      const text = changed.join('\n');
      // Nothing to take back: the key still stays in the block, and nothing changes.
      if (text === value.slice(from, to)) return { keep: true };
      // The caret follows its line; a selection of several lines stays on the same lines.
      const first = changed[0].length - lines[0].length;
      if (!several) return { from, to, text, start: Math.max(from, start + first), end: Math.max(from, end + first) };
      const delta = text.length - (to - from);
      return { from, to, text, start: start === from ? from : Math.max(from, start + first), end: Math.max(end, to) + delta };
    }
    if (key === 'Enter' && !shiftKey) {
      const from = lineStart(value, start);
      const before = value.slice(from, start);
      const indent = /^[ \t]*/.exec(before)[0];
      const trimmed = before.trimEnd();
      const opens = language === 'python' ? trimmed.endsWith(':') : language && language !== 'spice' ? /[{([]$/.test(trimmed) : false;
      const text = `\n${indent}${opens ? CODE_INDENT : ''}`;
      return { from: start, to: end, text, start: start + text.length, end: start + text.length };
    }
    return null;
  }

  /**
   * Makes a textarea of code follow codeKey. The change goes through the editing of the browser when it can, so that Ctrl+Z of the field
   * undoes it, and the field always hears an input event. `language()` gives the language of the block at the moment of the key, or
   * null while the field holds something else.
   */
  function bindCodeKeys(field, language = () => '') {
    field.addEventListener('keydown', event => {
      // null: the field is not holding code now.
      const kind = language();
      if (kind === null || event.defaultPrevented || event.isComposing || field.readOnly) return;
      const change = codeKey({ value: field.value, start: field.selectionStart, end: field.selectionEnd }, event, kind);
      if (!change) return;
      event.preventDefault();
      if (!change.keep) applyCodeChange(field, change);
    });
  }

  function applyCodeChange(field, { from, to, text, start, end }) {
    field.setSelectionRange(from, to);
    const doc = field.ownerDocument;
    // execCommand keeps the step in the undo of the field; where it does nothing, the text is written directly.
    const typed = text ? doc.execCommand?.('insertText', false, text) : doc.execCommand?.('delete', false);
    if (!typed || field.value.slice(from, from + text.length) !== text) {
      field.setRangeText(text, from, to, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    field.setSelectionRange(start, end);
  }

  return { CODE_INDENT, codeKey, bindCodeKeys, applyCodeChange };
}

export const { CODE_INDENT, codeKey, bindCodeKeys, applyCodeChange } = createCodeKeys();
