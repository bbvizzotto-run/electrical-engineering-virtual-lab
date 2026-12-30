// Page of the study. ?adapter=0 leaves MathLive as published.
import { createCspMarkup } from './csp-markup.js';
import { visualEditable } from './visual-source.js';

const violations = [];
document.addEventListener('securitypolicyviolation', event => violations.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile?.split('/').pop() ?? ''}:${event.lineNumber}`));
const adapted = new URLSearchParams(location.search).get('adapter') !== '0';
const started = performance.now();
const { MathfieldElement } = await import('/lib/mathlive.min.mjs');
const imported = performance.now();
MathfieldElement.fontsDirectory = '/fonts';
MathfieldElement.soundsDirectory = null;
MathfieldElement.locale = 'pt-BR';
const adapter = adapted ? createCspMarkup(document) : null;
if (adapter) MathfieldElement.createHTML = adapter.markup;

/** A field in the page, with the sheet of the adapter where its equation is drawn. */
function field(latex = '', host = document.querySelector('#fields')) {
  const element = new MathfieldElement();
  adapter?.prepare(element);
  element.value = latex;
  host.append(element);
  return element;
}
adapter?.adopt(document);
const first = field('x');
const ready = performance.now();
first.remove();
globalThis.study = { visualEditable, MathfieldElement, adapter, field, violations, times: { import: imported - started, first: ready - imported }, ready: document.fonts.ready.then(() => true) };
