// Parts of one simulation of the EEVL site in the slides of a lesson. The lesson keeps each simulation once, after the slides, as the
// start that the teacher prepared (the model and the figures already simulated: see docs/LESSON-START.md):
//   <script data-role="simulation" data-sim-app="fast-sim" id="simulacao-1" type="application/json">{"version":1,…}</script>
// and each part is an object of its own, on any slide, that names the simulation and the part that it shows:
//   <div data-sim="simulacao-1" data-sim-part="figure" data-sim-figure="2"><a href="https://…/experiments/fast-sim/">FastSim</a></div>
// The parts of FastSim are the circuit, one figure (data-sim-figure, from 1), the workspace (data-sim-vars: the rows that it shows,
// separated by a space; all of them when it is missing) and the parameters; the parts of EEVL Scripts are the code, one figure and the
// workspace. The file keeps an ordinary link, for paper and for when the site does not answer. All the parts of one simulation open from the same start and stay linked in the presentation. See docs/EEVL-LECTURE-FORMAT.md.
// The circuit can also be only its drawing, a vector image that keeps its simulation, so that the teacher can go back to the part:
//   <img alt="rc" data-sim-drawing="simulacao-1" src="data:image/svg+xml;base64,…">
// It is an ordinary image in the presentation: nothing opens in it.
import { EEVL_SITE } from './app.js';

// Parts are one mechanism for any application of the site (assets/js/lesson-start.js): an application that hosts its parts in a lesson
// goes in these tables, with its folder, its name and the parts that it offers (the ones that its 'eevl-lesson-ready' tells). The parts
// named figure (with data-sim-figure) and workspace (with data-sim-vars) mean the same in every application that has them.
/** The applications whose parts go in a slide, and their folders in the site. */
export const LECTURE_SIM_APPS = Object.freeze({ 'fast-sim': 'experiments/fast-sim/', scripts: 'experiments/scripts/' });
/** The parts that each application offers, the first one first. */
export const LECTURE_SIM_APP_PARTS = Object.freeze({
  'fast-sim': Object.freeze(['circuit', 'figure', 'workspace', 'params']),
  scripts: Object.freeze(['code', 'figure', 'workspace']),
});
/** The name of each application, for the link that the file keeps. */
export const LECTURE_SIM_APP_TITLES = Object.freeze({ 'fast-sim': 'EEVL FastSim', scripts: 'EEVL Scripts' });
/** The applications whose model has a circuit that can be drawn in the place of the part (a vector image, without simulation). */
export const LECTURE_SIM_DRAWN_APPS = Object.freeze(['fast-sim']);
/** The parts of an application ([] for one that has none here). */
export const lectureSimAppParts = app => (Object.hasOwn(LECTURE_SIM_APP_PARTS, app) ? LECTURE_SIM_APP_PARTS[app] : []);
export const LECTURE_SIM_ATTRIBUTES = Object.freeze(['data-sim', 'data-sim-part', 'data-sim-figure', 'data-sim-vars']);
/** The attribute of an image that is the drawing of the circuit of a simulation. */
export const LECTURE_SIM_DRAWING = 'data-sim-drawing';
/** Version of the start (assets/js/lesson-start.js). */
export const LECTURE_SIM_VERSION = 1;

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const PART = /^[a-z]{1,20}$/;
const FIGURE = /^[1-9]\d?$/;
// The address of a part separates the rows with commas.
const VARS = /^[^\s,]{1,120}(?: [^\s,]{1,120})*$/;
const DEPTH = 64;

export const isLectureSimPart = node => !!node && typeof node === 'object' && !!node.attrs && Object.hasOwn(node.attrs, 'data-sim');
export const isLectureSimDrawing = node => !!node && typeof node === 'object' && node.tag === 'img' && !!node.attrs && Object.hasOwn(node.attrs, LECTURE_SIM_DRAWING);
/** The simulation that an object of a slide keeps in the lesson, as a part or as a drawing, or null. */
export const lectureSimulationIdOf = content => isLectureSimPart(content) ? content.attrs['data-sim'] : isLectureSimDrawing(content) ? content.attrs[LECTURE_SIM_DRAWING] : null;
/** The rows of the workspace that a part shows, or null for all of them. */
export const lectureSimVars = attrs => attrs['data-sim-vars'] === undefined ? null : attrs['data-sim-vars'].split(' ').filter(Boolean);
export const lectureSimLink = content => content.children.find(child => typeof child === 'object' && child.tag === 'a');
const pathOf = href => typeof href === 'string' && href.startsWith(EEVL_SITE) ? href.slice(EEVL_SITE.length).replace(/index\.html$/, '') : '';
/** The application that the link of a part opens, or null. */
export const lectureSimLinkApp = content => Object.keys(LECTURE_SIM_APPS).find(app => LECTURE_SIM_APPS[app] === pathOf(lectureSimLink(content)?.attrs.href)) ?? null;

/** Returns null or { name, message } for the first problem of a part. Whether its simulation exists is up to the lesson. */
export function lectureSimPartProblem({ attrs, children }) {
  const { 'data-sim': id, 'data-sim-part': part, 'data-sim-figure': figure, 'data-sim-vars': vars, ...others } = attrs;
  if (typeof id !== 'string' || !ID.test(id)) return { name: 'data-sim', message: 'Use o identificador de uma simulação da aula.' };
  // Which parts the application has is up to the lesson, which knows the application of the simulation.
  if (typeof part !== 'string' || !PART.test(part)) return { name: 'data-sim-part', message: 'A parte da simulação é um nome em minúsculas, como figure.' };
  if (figure !== undefined && (part !== 'figure' || !FIGURE.test(figure))) return { name: 'data-sim-figure', message: 'Só a parte figure tem data-sim-figure, um número de 1 a 99.' };
  if (vars !== undefined && (part !== 'workspace' || !VARS.test(vars) || new Set(vars.split(' ')).size !== vars.split(' ').length)) {
    return { name: 'data-sim-vars', message: 'Só a parte workspace tem data-sim-vars: nomes de variáveis diferentes, separados por um espaço.' };
  }
  if (Object.keys(others).length) return { name: 'data-sim', message: 'Uma parte de simulação não aceita outros atributos.' };
  const elements = children.filter(child => typeof child !== 'string' || child.trim());
  if (elements.length !== 1 || elements[0].tag !== 'a' || !Object.values(LECTURE_SIM_APPS).includes(pathOf(elements[0].attrs.href))) {
    return { name: 'href', message: `Uma parte de simulação contém um único link, para o aplicativo em ${EEVL_SITE}.` };
  }
  return null;
}

/** Returns null or { name, message } for the drawing of a simulation. Whether its simulation exists is up to the lesson. */
export function lectureSimDrawingProblem({ attrs }) {
  const id = attrs[LECTURE_SIM_DRAWING];
  return typeof id === 'string' && ID.test(id) ? null : { name: LECTURE_SIM_DRAWING, message: 'Use o identificador de uma simulação da aula.' };
}

/** Plain JSON: what goes in the file comes back the same. */
function isJson(value, depth = 0) {
  if (depth > DEPTH) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(item => isJson(item, depth + 1));
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every(item => isJson(item, depth + 1));
}

/** Returns null or { name, message } for the first problem of a simulation of the lesson, { id, app, state }. The id is checked with the others. */
export function lectureSimulationProblem({ app, state }) {
  if (!Object.hasOwn(LECTURE_SIM_APPS, app)) return { name: 'app', message: `O aplicativo da simulação é ${Object.keys(LECTURE_SIM_APPS).join(', ')}.` };
  if (!state || typeof state !== 'object' || Array.isArray(state) || state.version !== LECTURE_SIM_VERSION || state.app !== app) {
    return { name: 'state', message: `O início da simulação é um objeto com version ${LECTURE_SIM_VERSION} e o mesmo app.` };
  }
  if (typeof state.model !== 'string' || !state.model.trim() || state.model.includes('\0')) return { name: 'state.model', message: 'O início da simulação tem o texto do modelo.' };
  if (!isJson(state)) return { name: 'state', message: 'O início da simulação é JSON comum: números finitos, textos, listas e objetos.' };
  return null;
}

/** The text of a simulation in the file: JSON in which no character means anything to HTML (a "<" would end the element). */
export const lectureSimulationText = state => JSON.stringify(state).replace(/</g, '\\u003c');

/** A new part of the simulation `id`. */
export function lectureSimPartContent(id, part, { app = 'fast-sim', title = LECTURE_SIM_APP_TITLES[app], figure, vars } = {}) {
  const attrs = { 'data-sim': id, 'data-sim-part': part };
  if (part === 'figure' && figure !== undefined) attrs['data-sim-figure'] = String(figure);
  if (part === 'workspace' && vars?.length) attrs['data-sim-vars'] = vars.join(' ');
  return { tag: 'div', attrs, children: [{ tag: 'a', attrs: { href: EEVL_SITE + LECTURE_SIM_APPS[app] }, children: [title] }] };
}

// The link of a part names the model after the application ("EEVL FastSim · rc"); the drawing keeps the name as its text.
const titleOf = part => lectureSimLink(part)?.children.filter(child => typeof child === 'string').join('').trim() ?? '';

/** The drawing of the circuit of the part `part`, in its place: `src` is the image (an SVG of the model of its simulation). */
export function lectureSimDrawingContent(part, src, app = 'fast-sim') {
  const title = titleOf(part), prefix = `${LECTURE_SIM_APP_TITLES[app]} · `;
  return { tag: 'img', attrs: { src, alt: title.startsWith(prefix) ? title.slice(prefix.length) : title, [LECTURE_SIM_DRAWING]: part.attrs['data-sim'] }, children: [] };
}

/** The part of the circuit again, in the place of its drawing: the first part that the application offers. */
export function lectureSimPartOfDrawing(drawing, app = 'fast-sim') {
  const name = drawing.attrs.alt?.trim() ?? '', title = LECTURE_SIM_APP_TITLES[app];
  return lectureSimPartContent(drawing.attrs[LECTURE_SIM_DRAWING], lectureSimAppParts(app)[0], { app, title: name && name !== title ? `${title} · ${name}` : title });
}

/** The start of a simulation that only has its model: the teacher simulates it and saves the start in the editor. */
export const lectureSimulationStart = (model, app = 'fast-sim') => ({ version: LECTURE_SIM_VERSION, app, model, figures: null });

export const lectureSimulationOf = (lesson, id) => (lesson.simulations ?? []).find(simulation => simulation.id === id) ?? null;
/** The parts of the lesson, as { slide, object }. With `id`, only the ones of that simulation. */
export const lectureSimParts = (lesson, id = null) => lesson.slides.flatMap(slide => slide.objects
  .filter(({ content }) => isLectureSimPart(content) && (id === null || content.attrs['data-sim'] === id)).map(object => ({ slide, object })));

/** Removes the simulations that no part shows any more, and no drawing keeps. */
export function pruneLectureSimulations(lesson) {
  if (!lesson.simulations) return;
  const used = new Set(lesson.slides.flatMap(({ objects }) => objects.map(({ content }) => lectureSimulationIdOf(content))).filter(id => id !== null));
  lesson.simulations = lesson.simulations.filter(({ id }) => used.has(id));
  if (!lesson.simulations.length) delete lesson.simulations;
}

/**
 * The simulation of a copied part in the lesson, and its id there. In the same lesson the part keeps its simulation when it still
 * exists, whatever its start is now; it comes back with its id when it went away (the part was cut). From another lesson (`foreign`) it
 * takes one with the same start, or comes as a new one. `free(id)` says whether an id can be taken, and `take()` gives a free one.
 * The simulation is only data here: the lesson checks it after the change.
 */
export function adoptLectureSimulation(lesson, simulation, { foreign = false, free, take }) {
  if (!simulation || typeof simulation !== 'object' || typeof simulation.id !== 'string') return null;
  const known = lectureSimulationOf(lesson, simulation.id);
  if (!foreign && known) return known.id;
  // Only a part from another lesson joins a simulation with the same start: in the same lesson two simulations can start the same
  // and still be two, so a cut part comes back to its own.
  const equal = foreign && (lesson.simulations ?? []).find(({ app, state }) => app === simulation.app && JSON.stringify(state) === JSON.stringify(simulation.state));
  if (equal) return equal.id;
  const id = !foreign && free(simulation.id) ? simulation.id : take();
  lesson.simulations = [...(lesson.simulations ?? []), { id, app: simulation.app, state: structuredClone(simulation.state) }];
  return id;
}

/** The simulations that the parts and drawings among `objects` keep, to go with them when they are copied. */
export const lectureSimulationsOf = (lesson, objects) => [...new Set(objects.map(({ content }) => lectureSimulationIdOf(content)).filter(id => id !== null))]
  .map(id => lectureSimulationOf(lesson, id)).filter(Boolean).map(simulation => structuredClone(simulation));

/**
 * Opens a part of a simulation inside its element, in a frame of the site, with the start of the lesson: the frame says when it is
 * ready, and the lesson gives it the start (the frame only takes it from the page that holds it). The frames of a page open one after
 * another, each one when the one before said it was ready, or after a while: every one loads hundreds of modules, and several at once
 * run the browser out of requests. The parts of a simulation in one page share a group, so a run or an edit in one reaches the others;
 * another page of the same lesson, as another tab, has groups of its own. The link stays below the frame, for paper and for when the
 * site does not answer. `paths` is LECTURE_SIM_APPS. element.eevlCloseApp() takes the part away, also one that is still opening.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function mountLectureSimulation(element, site, paths) {
  if (['open', 'loading'].includes(element.dataset.appState)) return;
  const document = element.ownerDocument, window = document.defaultView;
  const lang = element.closest('[lang]')?.lang ?? '';
  const texts = {
    pt: ['Abrindo a simulação…', 'A simulação precisa de internet e o site do EEVL não respondeu.', 'Tentar de novo', 'A simulação desta parte não está na aula.'],
    en: ['Opening the simulation…', 'The simulation needs the internet and the EEVL site did not answer.', 'Try again', 'The simulation of this part is not in the lesson.'],
    es: ['Abriendo la simulación…', 'La simulación necesita internet y el sitio de EEVL no respondió.', 'Intentar de nuevo', 'La simulación de esta parte no está en la clase.'],
  };
  const [loading, failed, retry, missing] = texts[lang.split('-')[0]] ?? texts.en;
  element.querySelector(':scope > .app-status')?.remove();
  const status = document.createElement('div');
  status.className = 'app-status';
  status.setAttribute('role', 'status');
  element.append(status);
  // Each mount is an attempt of its own: what an older attempt of this element left running (Try again was pressed) changes nothing.
  const attempt = element.eevlSimAttempt = (element.eevlSimAttempt ?? 0) + 1;
  const current = () => element.eevlSimAttempt === attempt;
  let forget = () => {};
  element.eevlCloseApp = () => {
    if (!current()) return;
    element.eevlSimAttempt += 1;
    forget();
    for (const child of element.querySelectorAll(':scope > :is(.app-frame, .app-status)')) child.remove();
    delete element.dataset.appState;
  };
  const base = document.getElementById(element.dataset.sim);
  let start = null;
  try { start = base?.localName === 'script' && base.dataset.role === 'simulation' ? JSON.parse(base.textContent) : null; } catch { start = null; }
  const path = start && Object.hasOwn(paths, start.app) ? paths[start.app] : null;
  if (!path) {
    element.dataset.appState = 'failed';
    status.textContent = missing;
    return;
  }
  // The same page keeps its groups when the lesson is written again in it: a part that keeps running stays with the new ones.
  const shared = document.eevlLessonSimulations ??= { page: Math.random().toString(36).slice(2, 10), queue: Promise.resolve() };
  // A group for each simulation and start: a part of a start that changed does not mix with the parts of the old one.
  let hash = 5381;
  for (const character of `${element.dataset.sim}\n${base.textContent}`) hash = (hash * 33 + character.codePointAt(0)) >>> 0;
  const group = `s${hash.toString(36)}-${shared.page}`;
  const [red, green, blue] = window.getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
  const theme = red * .3 + green * .59 + blue * .11 < 128 ? 'dark' : 'light';
  const { simPart: part, simFigure: figure, simVars: vars } = element.dataset;
  const query = `?lesson=1&lang=${encodeURIComponent(lang)}&theme=${theme}&part=${encodeURIComponent(part ?? '')}${part === 'figure' ? `&figure=${encodeURIComponent(figure ?? '1')}` : ''
  }${part === 'workspace' && vars ? `&vars=${encodeURIComponent(vars.trim().split(/\s+/).join(','))}` : ''}&group=${group}`;
  const origin = new URL(site).origin;
  const link = element.querySelector('a');
  status.textContent = loading;
  element.dataset.appState = 'loading';
  const open = () => new Promise(done => {
    // A part that left the page before its turn (the lesson was written again), or that started again, opens no frame now.
    if (!element.isConnected || !current()) {
      if (current()) { delete element.dataset.appState; status.remove(); }
      done();
      return;
    }
    let settled = false, frame = null, listen = null, probed = false, alive = 0;
    /** Takes away the frame and its listener, unless the frame went to another place of the page (the stage keeps it there). */
    const stop = () => {
      if (frame && frame.isConnected && frame.parentElement !== element) return;
      if (listen) window.removeEventListener('message', listen);
      window.clearInterval(alive);
      listen = null;
      frame?.remove();
      frame = null;
    };
    const next = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(limit);
      window.clearTimeout(timer);
      window.clearInterval(watch);
      done();
    };
    // The next part does not wait for one that was taken away.
    forget = () => { stop(); next(); };
    // The part is open only once the application said it was ready and took the start: a page that loads but whose application does
    // not start (its modules failed) is a failure, with Try again.
    const fail = () => {
      if (settled) return;
      if (!current() || element.dataset.appState !== 'loading') { stop(); next(); return; }
      stop();
      element.dataset.appState = 'failed';
      const again = document.createElement('button');
      again.type = 'button';
      again.textContent = retry;
      again.addEventListener('click', () => mountLectureSimulation(element, site, paths));
      status.replaceChildren(failed, ' ', again);
      next();
    };
    // The application has a while to say that it is ready; the next part waits for it, or for this limit.
    const limit = window.setTimeout(fail, 30000);
    const watch = window.setInterval(() => { if (!element.isConnected || !current()) { stop(); next(); } }, 500);
    // A frame does not tell when its page is out of reach. An image of the same site does. Its answer counts once, for this attempt.
    const probe = document.createElement('img');
    const timer = window.setTimeout(fail, 15000);
    const answered = () => {
      if (probed) return false;
      probed = true;
      window.clearTimeout(timer);
      return !settled && current();
    };
    probe.addEventListener('error', () => { if (answered()) fail(); });
    probe.addEventListener('load', () => {
      if (!answered() || element.dataset.appState !== 'loading' || frame) return;
      frame = document.createElement('iframe');
      frame.className = 'app-frame';
      frame.title = link?.textContent ?? '';
      // The application cannot replace the lesson. It keeps its own storage, downloads and full screen.
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
      frame.allow = 'fullscreen';
      // Each time the page of the frame is ready (also after it loads again), it takes the start. Only the site gets it.
      const own = frame;
      listen = event => {
        if (!own.contentWindow || event.source !== own.contentWindow || event.data?.type !== 'eevl-lesson-ready') return;
        // With another part of the simulation open, this one waits for what it shows before a picture of it is taken.
        const others = Array.from(document.querySelectorAll('[data-sim]')).some(other => other !== element && other.dataset.sim === element.dataset.sim && other.dataset.appState === 'open');
        own.contentWindow.postMessage({ type: 'eevl-lesson-start', state: start, ...(others && { others }) }, origin);
        if (current() && element.dataset.appState === 'loading') { element.dataset.appState = 'open'; status.remove(); }
        // Open, the frame keeps its listener while it is in the page (the stage may move it, which keeps it connected); once the
        // stage drops it, the listener goes too, with the start that it holds.
        if (!alive) alive = window.setInterval(() => { if (!own.isConnected) { window.removeEventListener('message', listen); window.clearInterval(alive); } }, 5000);
        next();
      };
      window.addEventListener('message', listen);
      frame.src = site + path + query;
      element.append(frame);
    });
    probe.src = `${site}logoEEVL.svg?lecture=${Date.now()}`;
  });
  shared.queue = shared.queue.then(open, open);
}

/** Source of a function (element) for the presentation engine. */
export const lectureSimulationSource = site => `element => (${mountLectureSimulation})(element, ${JSON.stringify(site)}, ${JSON.stringify(LECTURE_SIM_APPS)})`;
