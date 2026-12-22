import { sha256Text } from '../evlm/sha256.js';
import { EEVL_SITE, isLectureApp, lectureAppSource } from './app.js';
import { cropLectureImage } from './crop.js';
import { serializeLecture } from './document.js';
import { lecturePlayer } from './player.js';
import { lectureShapeSource } from './shape.js';
import { LECTURE_STAGE_RULES } from './stage-style.js';
import { lectureThemeStylesheet } from './theme.js';

// Layout without the plane of the slide: narrow screen, and the reading.
const flowRules = place => `${place} .sheet { width: auto; min-height: 100%; padding: 20px 14px; }
${place} .stage-object[data-positioned] { position: relative; left: 0 !important; top: 0 !important; width: auto !important; height: auto !important; }
${place} .stage-object[data-positioned] > .object-content > img { height: auto; }
${place} .stage-object[data-positioned] > .object-content:has(> .crop-frame) { container-type: normal; display: block; }
${place} .stage-object[data-positioned] > .object-content > .crop-frame { width: min(100%, var(--crop-width, 100%), calc(440px * var(--crop-ratio, 1))); }
${place} .blocks { min-height: 0 !important; }
${place} .object-content > [data-app] { height: 70vh !important; }
${place} .object-ghost { display: none; }`;

const PLAYER_RULES = `[hidden] { display: none !important; }
[data-lecture-measure] [data-lecture-live] { display: none; }
${flowRules('section[data-lecture-flow]')}
[data-lecture-player]:not([data-lecture-reading]) :is([data-show="reading"], .reading-text), [data-lecture-reading] [data-show="slides"] { display: none !important; }
[data-lecture-reading] main { background: var(--lecture-background); }
[data-lecture-reading] main > h1 { box-sizing: border-box; max-width: 48rem; margin: 0 auto; padding: 2.2rem 1.25rem .4rem; font-size: 2.1rem; }
[data-lecture-reading] main > section { padding: 1.3rem max(1.25rem, calc((100% - 45.5rem) / 2)); border: 0; margin: 0; }
[data-lecture-reading] .sheet { font-size: 1.125rem; line-height: 1.65; }
[data-lecture-reading] section[data-lecture-flow] .sheet { width: auto; min-height: 0; padding: 0; background: none; }
[data-lecture-reading] main > section .sheet-title { color: var(--lecture-heading); font-size: 1.55rem; font-weight: 700; line-height: 1.2; margin: 0 0 .8rem; }
[data-lecture-reading] :is(section[data-lecture-flow], .reading-text) .object-content { padding-inline: 0; }
[data-lecture-reading] section:not([data-lecture-flow]) .sheet { font-size: var(--lecture-size); line-height: 1.4; min-height: 0; padding-block: 20px; }
[data-lecture-reading] section:not([data-lecture-flow]) .sheet-frame { overflow: hidden; border: 1px solid var(--lecture-line); border-radius: 6px; }
[data-lecture-reading] :is(.blocks, .reading-text) { display: grid; grid-template-columns: minmax(0, 1fr); gap: .9rem; }
.reading-text { font-size: 1.125rem; line-height: 1.65; padding-top: 1rem; }
[data-lecture-reading] .object-content > [data-app] { height: min(35rem, 80vh) !important; }
@media screen {
[data-lecture-player] body { margin: 0; height: 100vh; height: 100dvh; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr); background: #102a49; }
[data-lecture-player] main { min-height: 0; overflow: hidden; touch-action: pan-y pinch-zoom; }
[data-lecture-player][data-lecture-reading] main { overflow: hidden auto; touch-action: auto; outline: 0; scroll-padding-top: 0; }
[data-lecture-player]:not([data-lecture-reading]) main > h1, .lecture-announcement { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
[data-lecture-player]:not([data-lecture-reading]) main > section { box-sizing: border-box; height: 100%; padding: 0; border: 0; margin: 0; overflow: hidden auto; touch-action: pan-y pinch-zoom; display: grid; place-content: safe center; }
[data-lecture-player] .sheet-frame { margin: 0; }
[data-lecture-player]:not([data-lecture-measure]) [data-lecture-copy] { display: none; }
[data-lecture-flow] main > section { display: block; }
${flowRules(':root[data-lecture-flow]')}
}
main :focus-visible { outline: 3px solid var(--lecture-accent); outline-offset: 2px; }
.lecture-bar { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 12px; background: #102a49; color: #f3f8ff; font: 16px/1.4 system-ui, sans-serif; }
.lecture-bar :is(button, select) { font: inherit; min-width: 44px; min-height: 40px; color: #f3f8ff; background: #1d3f68; border: 1px solid #7494b6; border-radius: 6px; cursor: pointer; }
.lecture-bar select { min-width: 0; max-width: 45vw; padding: 0 8px; text-overflow: ellipsis; }
.lecture-bar button:hover { background: #2a5688; }
.lecture-bar [aria-disabled="true"] { opacity: .5; cursor: default; }
.lecture-bar :focus-visible { outline: 3px solid #9fdcff; outline-offset: 2px; }
.lecture-name { margin-inline-end: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lecture-bar [data-mode] { padding: 0 14px; font-weight: 600; }
@media (max-width: 480px) { .lecture-bar { gap: 5px; padding: 6px; } .lecture-bar .lecture-position { display: none; } .lecture-bar [data-mode] { padding: 0 9px; } }
.lecture-position { white-space: nowrap; font-variant-numeric: tabular-nums; }
@media (max-width: 800px) { .lecture-name { display: none; } }
:fullscreen .lecture-bar { position: fixed; inset: auto 0 0; opacity: 0; }
:fullscreen .lecture-bar:is(:hover, :focus-within) { opacity: 1; }
@page { size: 960px 540px; margin: 0; }
@page reading { size: A4; margin: 16mm 18mm; }
@media print {
* { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.lecture-bar, [data-lecture-player]:not([data-lecture-reading]) main > h1 { display: none !important; }
[data-lecture-player] main > section, [data-lecture-player] main > section[hidden] { display: block !important; padding: 0; border: 0; break-after: page; }
[data-lecture-player] main > section:last-of-type { break-after: auto; }
[data-lecture-live], .app-frame, .app-status { display: none !important; }
.object-content [data-app] > a::after { content: attr(href); display: block; font-size: .7em; font-weight: 400; overflow-wrap: anywhere; }
.sheet-frame { width: auto !important; height: auto !important; }
.sheet { transform: none !important; zoom: var(--lecture-print, 1); min-height: 539px; margin-inline: auto; }
[data-lecture-reading] main { page: reading; }
[data-lecture-reading] main > section { break-after: auto !important; padding: .6rem 0 !important; }
[data-lecture-reading] main > h1 { max-width: none; padding: 0 0 .6rem; }
[data-lecture-reading] .sheet { min-height: 0; }
[data-lecture-reading] .sheet-title { break-after: avoid; }
[data-lecture-reading] .object-content > [data-app] { height: auto !important; }
.object-content :is(pre, tr, img) { break-inside: avoid; }
}`;

const cspHash = text => {
  const bytes = sha256Text(text).match(/../g).map(pair => parseInt(pair, 16));
  return `'sha256-${btoa(String.fromCharCode(...bytes))}'`;
};

/**
 * Lesson file for the student: the canonical HTML plus the presentation engine, under its own CSP.
 * `equations` are the drawings of createLectureMath. An equation without one is shown as LaTeX.
 * `site` is where the applications open: the EEVL site, or a local copy in the checks.
 * `views` is the source of a project function (document) => views for the engine. Never pass user text.
 */
export function buildLecturePage(document, { views = '', equations = [], site = EEVL_SITE } = {}) {
  // Only a lesson with applications can reach the site, and only for them.
  const apps = document.slides.some(({ objects }) => objects.some(({ content }) => isLectureApp(content)));
  const lesson = serializeLecture(document);
  const theme = `\n${lectureThemeStylesheet(document, true)}\n`;
  const rules = `\n${LECTURE_STAGE_RULES}\n${PLAYER_RULES}\n`;
  const script = `(${lecturePlayer})(document, ${views ? `(${views})(document)` : '{}'}, ${lectureShapeSource()}, ${cropLectureImage}${apps ? `, ${lectureAppSource(site)}` : ''});`;
  if (/<\/script|<!-{2}/i.test(script)) throw new Error('O motor contém um delimitador de HTML.');
  const policy = ["default-src 'none'", "base-uri 'none'", "form-action 'none'", `img-src 'self' data:${apps ? ` ${site}logoEEVL.svg` : ''}`, ...(apps ? [`frame-src ${site}`] : []),
    `script-src ${cspHash(script)}`, `style-src ${cspHash(theme)} ${cspHash(rules)}`].join('; ');
  const styles = `<style data-eevl-lecture-theme>${theme}</style>\n<style data-eevl-lecture-player>${rules}</style>\n`;
  const [, start, end] = /^([\s\S]*?<title>[^<]*<\/title>\n)(?:<style[\s\S]*?<\/style>\n)?([\s\S]*)<\/body>\n<\/html>\n$/.exec(lesson);
  const drawings = equations.filter(({ svg }) => svg).map(({ svg }) => svg).join('\n');
  const math = drawings && `<template data-eevl-lecture-math>\n${drawings}\n</template>\n`;
  return `${start.replace('<meta charset="utf-8">\n', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n`)
  }${styles}${end}${math}<script data-eevl-lecture-player>${script}</script>\n</body>\n</html>\n`;
}
