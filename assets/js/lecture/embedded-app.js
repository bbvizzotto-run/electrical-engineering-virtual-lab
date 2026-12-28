// Applications that go inside the file of the lesson and work without the site. The build (scripts/build-lecture-apps.mjs) puts the code of
// each one in data/lecture-apps/<id>.json. When the lesson is saved, this module adds what depends on it: language, equations and style.
import { resolveLanguage } from '../i18n.js';

export const lectureAppPackage = id => `data/lecture-apps/${id}.json`;

/** Language of the application in a lesson, and the files of the site that it needs besides the package. */
export function lectureAppFiles({ styles, locales }, lang) {
  const language = resolveLanguage(null, lang);
  return { language, styles, locales, messages: `locales/${language}.json` };
}

/** Equations of the application in this language, with the names of lectureEquations. */
export function lectureAppEquations({ equations }, texts) {
  const inline = Object.values(texts).flatMap(text => String(text).split('$').filter((_part, index) => index % 2));
  return [...new Set(inline)].map(latex => ({ latex, mode: 'inline' })).concat(equations.map(latex => ({ latex, mode: 'display' })));
}

// The styles of the site have no comment inside a string, and no address.
const compact = css => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '\n').trim();
/** What katex.min.css gives to an equation: its letters are larger than the text around, and one on its own is centered. */
const SCALE = 1.21;
const EQUATION_RULES = `.lesson-equation { display: inline-block !important; min-width: 0 !important; max-width: none !important; margin: 0 !important; color: inherit !important; fill: currentColor !important; }
.lesson-equation-display { display: block !important; margin: 1.21em auto !important; }`;
/** Text for a place that is read as HTML: no character of it has a meaning there. */
const asData = value => JSON.stringify(value).replace(/[<&]/g, character => character === '<' ? '\\u003c' : '\\u0026');

/**
 * The page of the application, as text for a frame, with its data apart, and the code and the style for the hashes of the CSP.
 * `styles` are the texts of the style files, `texts` the ones of the application in the language, `messages` the ones of the site, and
 * `drawings` the drawn equations. An equation without a drawing is shown as LaTeX.
 */
export function buildLectureApp(source, { language, styles, texts, messages, drawings }) {
  // The same few letters come back in every equation: each outline goes once, and the drawings have its number.
  const outlines = new Map();
  const outline = (_all, path) => ` d="${outlines.get(path) ?? outlines.set(path, outlines.size).get(path)}"`;
  const equations = {}, places = [];
  for (const { latex, mode, svg } of drawings.filter(drawing => drawing.svg)) {
    const [, open, content] = /^<svg([^>]*)>(?:<title>[^<]*<\/title>)?([\s\S]*)$/.exec(svg);
    const value = name => new RegExp(` ${name}="([^"]*)"`).exec(open)[1];
    const [width, height, depth] = ['width', 'height', 'data-depth'].map(name => Number((SCALE * /^(-?[\d.]+)em$/.exec(value(name))[1]).toFixed(4)));
    // The application has rules for its own drawings, and a style attribute would be refused by the CSP.
    const name = `lesson-equation-${places.length}`;
    places.push(`.${name} { width: ${width}em !important; height: ${height}em !important; vertical-align: ${-depth || 0}em !important; }`);
    equations[`${mode} ${latex}`] = `<svg class="lesson-equation ${name}${mode === 'display' ? ' lesson-equation-display' : ''}" viewBox="${value('viewBox')}" role="img" aria-label="${value('aria-label')}">${content.replace(/ d="([^"]*)"/g, outline).replace(/<g fill="currentColor">(<path [^>]*\/>)<\/g>/g, '$1')}`;
  }
  const style = [...styles.map(compact), EQUATION_RULES, ...places].join('\n');
  const data = {
    language, files: { 'locales.json': { [language]: texts } }, messages: Object.fromEntries(source.messages.map(key => [key, messages[key]])),
    equations, outlines: [...outlines.keys()],
  };
  if (/<\/style/i.test(style) || /<\/script|<!--/i.test(source.script)) throw new Error(`O aplicativo ${source.id} contém um delimitador de HTML.`);
  const html = `<!doctype html>\n<html lang="${language}" data-lesson-page="">\n<head>\n<meta charset="utf-8">\n<title>EEVL</title>\n<style>${style}</style>\n</head>\n<body>\n${source.main
  }\n<script type="application/json" id="lesson-app-data"></script>\n<script>${source.script}</script>\n</body>\n</html>\n`;
  return { id: source.id, page: source.page, html, data, style, script: source.script };
}

/** The application in the file of the lesson: text that the presentation puts in a frame. The data apart are not escaped twice. */
export const lectureAppElement = ({ id, html, data }) => `<template data-eevl-lecture-app="${id}">${asData({ html, data })}</template>\n`;
/** Bytes that it takes in the file. */
export const lectureAppSize = app => new TextEncoder().encode(lectureAppElement(app)).length;
