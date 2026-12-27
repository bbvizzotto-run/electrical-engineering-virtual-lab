import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CODE_INDENT, codeKey } from '../experiments/lecture-l2/code-keys.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
/** The text after the key, with | at the caret or [ ] around the selection. */
function press(marked, event, language = 'python') {
  const start = marked.indexOf('['), end = marked.indexOf(']');
  const caret = marked.indexOf('|');
  const value = marked.replace(/[[\]|]/g, '');
  const [s, e] = caret >= 0 ? [caret, caret] : [start, end - 1];
  const change = codeKey({ value, start: s, end: e }, event, language);
  if (!change || change.keep) return change;
  const next = value.slice(0, change.from) + change.text + value.slice(change.to);
  return change.start === change.end ? next.slice(0, change.start) + '|' + next.slice(change.start)
    : `${next.slice(0, change.start)}[${next.slice(change.start, change.end)}]${next.slice(change.end)}`;
}

test('Tab indents in a block of code, and Shift+Tab takes the indentation back', () => {
  assert.equal(CODE_INDENT, '    ');
  assert.equal(press('def f():\n|return 1', { key: 'Tab' }), 'def f():\n    |return 1');
  assert.equal(press('x = [1]2', { key: 'Tab' }), '    x = [1]2', 'a part of a line chosen: the line is indented and the text stays chosen');
  assert.equal(press('[a\nb\n]c', { key: 'Tab' }), '[    a\n    b\n]c', 'whole lines chosen: each one, and the line after them stays');
  assert.equal(press('a\n\n[b]', { key: 'Tab' }, 'c'), 'a\n\n    [b]', 'in any language');
  assert.equal(press('    re|turn', { key: 'Tab', shiftKey: true }), 're|turn');
  assert.equal(press('  x|', { key: 'Tab', shiftKey: true }), 'x|');
  assert.equal(press('\tx|', { key: 'Tab', shiftKey: true }), 'x|');
  assert.equal(press('[    a\n        b]', { key: 'Tab', shiftKey: true }), '[a\n    b]');
  assert.deepEqual(press('x|', { key: 'Tab', shiftKey: true }), { keep: true }, 'nothing to take back: the key stays in the block');
  // Lines chosen from the start of the text, with an empty first line: they stay chosen, key after key, and no text is lost.
  let marked = '[\n    x]';
  for (const [shiftKey, after] of [[false, '[\n        x]'], [false, '[\n            x]'], [true, '[\n        x]'], [true, '[\n    x]'], [true, '[\nx]']]) {
    marked = press(marked, { key: 'Tab', shiftKey });
    assert.equal(marked, after, `${shiftKey ? 'Shift+Tab' : 'Tab'} -> ${JSON.stringify(after)}`);
  }
  assert.equal(press('[x]\ny', { key: 'Tab' }), '    [x]\ny', 'a line chosen from position 0');
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) assert.equal(press('x|', { key: 'Tab', [modifier]: true }), null, modifier);
});

test('Enter keeps the indentation of the line, one step more after a line that opens a block', () => {
  assert.equal(press('    x = 1|', { key: 'Enter' }), '    x = 1\n    |');
  assert.equal(press('def f():|', { key: 'Enter' }), 'def f():\n    |');
  assert.equal(press('if (a) {|', { key: 'Enter' }, 'c'), 'if (a) {\n    |');
  assert.equal(press('x = {|', { key: 'Enter' }, 'python'), 'x = {\n|', 'in Python, a block opens with ":"');
  assert.equal(press('* comentário {|', { key: 'Enter' }, 'spice'), '* comentário {\n|');
  assert.equal(press('if a:|', { key: 'Enter' }, ''), 'if a:\n|', 'plain text keeps the indentation only');
  assert.equal(press('a|', { key: 'Enter', shiftKey: true }), null);
  assert.equal(press('a|', { key: 'Enter', ctrlKey: true }), null, 'Ctrl+Enter still closes the field');
  assert.equal(press('a|', { key: 'a' }), null);
});

test('the block of code takes these keys on the slide and in the side panel, and shows its colours while it is typed', async () => {
  const inline = await read('experiments/lecture-l2/inline-edit.js'), panel = await read('experiments/lecture-l2/text-panel.js'), css = await read('experiments/lecture-l2/editor.css');
  assert.match(inline, /bindCodeKeys\(field, \(\) => \(target\?\.kind === 'code' && !target\.sign \? target\.language : null\)\);/);
  assert.match(inline, /paintLectureCode\(codeBack\);/);
  assert.match(inline, /codeBack\.hidden = !target\.language;/);
  assert.match(panel, /bindCodeKeys\(element, \(\) => content\.attrs\['data-language'\] \?\? ''\);/);
  assert.match(css, /\.inline-edit\.is-painted \{ background: transparent; color: transparent; caret-color: var\(--lecture-text\); \}/);
});
