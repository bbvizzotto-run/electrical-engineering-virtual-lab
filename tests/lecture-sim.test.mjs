import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { EEVL_SITE } from '../assets/js/lecture/app.js';
import { LectureFormatError, serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { nextLectureId } from '../assets/js/lecture/editor-state.js';
import { addLectureCopies, addLectureSlides } from '../assets/js/lecture/objects.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';
import {
  isLectureSimDrawing, isLectureSimPart, LECTURE_SIM_APP_TITLES, LECTURE_SIM_APPS, LECTURE_SIM_DRAWN_APPS, lectureSimAppParts, lectureSimLinkApp, lectureSimDrawingContent, lectureSimPartContent, lectureSimPartOfDrawing, lectureSimParts,
  lectureSimulationIdOf, lectureSimulationOf, lectureSimulationsOf, lectureSimulationSource, lectureSimulationStart, lectureSimVars, pruneLectureSimulations,
} from '../assets/js/lecture/sim.js';

const FASTSIM = `${EEVL_SITE}experiments/fast-sim/`;
const box = (x, y) => ({ x, y, width: 400, height: 260, layer: 0 });
// A start as FastSim saves it: the model, the figures already simulated, the workspace, the part of the diagram on the screen.
const start = (model = 'model rc\n  R = param(1e3)\nend') => ({
  version: 1, app: 'fast-sim', model,
  figures: { active: 1, figures: [{ id: 1, spec: { axes: [{ traces: [{ x: [0, 1, 2], y: [0, .63, .86], name: 'vC' }] }] } }, { id: 2, spec: { axes: [] } }] },
  workspace: [{ name: 'R', kind: 'var', rows: 1, cols: 1, value: 1000 }, { name: 'vC', kind: 'signal', rows: 1, cols: 3, min: 0, max: .86, last: .86 }, { name: 'X1/C', kind: 'var', value: 1e-6 }],
  view: { x: -10, y: -20, w: 300, h: 200 }, flow: null,
});
const lesson = (state = start()) => ({
  version: 1, lang: 'pt-BR', title: 'Circuito RC', slides: [
    { id: 'slide-1', title: 'O circuito', objects: [{ id: 'parte-1', content: lectureSimPartContent('simulacao-1', 'circuit'), layout: box(40, 60) }] },
    { id: 'slide-2', title: 'A resposta', objects: [
      { id: 'parte-2', content: lectureSimPartContent('simulacao-1', 'figure', { figure: 2 }), layout: box(40, 60) },
      { id: 'parte-3', content: lectureSimPartContent('simulacao-1', 'workspace', { vars: ['R', 'vC'] }), layout: box(480, 60) },
    ] },
  ],
  simulations: [{ id: 'simulacao-1', app: 'fast-sim', state }],
});
const fails = (data, code, path) => assert.throws(() => validateLecture(data), error => error instanceof LectureFormatError && error.code === code && (!path || error.path.includes(path)), `${code} ${path ?? ''}`);
const dataOf = html => [...html.matchAll(/<script data-role="simulation" data-sim-app="([^"]+)" id="([^"]+)" type="application\/json">([\s\S]*?)<\/script>/g)];

test('Lecture simulações: a aula guarda cada simulação uma vez, depois dos slides, e as partes a citam', () => {
  const data = lesson();
  validateLecture(data);
  const html = serializeLecture(data);
  assert.match(html, /<div data-layout-height="260" data-layout-layer="0" data-layout-width="400" data-layout-x="40" data-layout-y="60" data-sim="simulacao-1" data-sim-part="circuit" id="parte-1"><a href="https:\/\/lucasbellinaso\.github\.io\/electrical-engineering-virtual-lab\/experiments\/fast-sim\/">EEVL FastSim<\/a><\/div>/);
  assert.match(html, /data-sim="simulacao-1" data-sim-figure="2" data-sim-part="figure" id="parte-2"/);
  assert.match(html, /data-sim="simulacao-1" data-sim-part="workspace" data-sim-vars="R vC" id="parte-3"/);
  const found = dataOf(html);
  assert.equal(found.length, 1, 'uma vez, por mais partes que tenha');
  assert.deepEqual(found[0].slice(1, 3), ['fast-sim', 'simulacao-1']);
  assert.deepEqual(JSON.parse(found[0][3]), data.simulations[0].state);
  assert.ok(html.indexOf('</section>\n  <script data-role="simulation"') > 0, 'depois dos slides');
  assert.equal(serializeLecture(structuredClone(data)), html, 'saída estável');
  assert.deepEqual(lectureSimVars(data.slides[1].objects[1].content.attrs), ['R', 'vC']);
  assert.equal(lectureSimVars(data.slides[1].objects[0].content.attrs), null);
});

test('Lecture simulações: nenhum texto do modelo encerra o elemento nem vira HTML', () => {
  const model = 'model x\n  // </script><script>alert(1)</script> <!-- <b>&amp; \u2028\nend';
  const data = lesson(start(model));
  const html = serializeLecture(data);
  const [[, , , text]] = dataOf(html);
  assert.doesNotMatch(text, /</, 'nenhum "<" no JSON da aula');
  assert.equal(JSON.parse(text).model, model, 'e o modelo volta igual');
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
});

test('Lecture simulações: aulas antigas, sem simulações, continuam iguais', () => {
  const data = lesson();
  data.slides = [{ id: 'slide-1', title: 'Só texto', objects: [{ id: 'texto', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: ['Olá'] }] } }] }];
  delete data.simulations;
  const html = serializeLecture(data);
  assert.doesNotMatch(html, /<script|data-sim/);
  assert.doesNotMatch(buildLecturePage(data), /data-role="simulation"|frame-src|mountLectureSimulation/);
});

test('Lecture simulações: recusa partes e simulações fora do formato', () => {
  const part = (attrs, at = 0) => { const data = lesson(); Object.assign(data.slides[1].objects[at].content.attrs, attrs); return data; };
  // Each application has parts of its own: a word that FastSim does not offer, and one that is not a word at all.
  for (const word of ['graph', 'Figure 2']) {
    const data = part({ 'data-sim-part': word });
    delete data.slides[1].objects[0].content.attrs['data-sim-figure'];
    fails(data, 'invalid-simulation', 'data-sim-part');
  }
  assert.deepEqual(lectureSimAppParts('fast-sim'), ['circuit', 'figure', 'workspace', 'params']);
  assert.deepEqual(lectureSimAppParts('outro'), []);
  for (const figure of ['0', '100', '01', '1.5', 'x']) fails(part({ 'data-sim-figure': figure }), 'invalid-simulation', 'data-sim-figure');
  fails(part({ 'data-sim-figure': '1' }, 1), 'invalid-simulation', 'data-sim-figure');
  for (const vars of ['', 'R,vC', 'R  vC', 'R R', ' R']) fails(part({ 'data-sim-vars': vars }, 1), 'invalid-simulation', 'data-sim-vars');
  fails(part({ 'data-sim-vars': 'R' }), 'invalid-simulation', 'data-sim-vars');
  fails(part({ 'data-sim': 'Simulação' }), 'invalid-simulation', 'data-sim');
  fails(part({ 'data-font': 'serif' }), 'invalid-simulation');
  fails(part({ 'data-sim': 'simulacao-9' }), 'broken-reference', 'data-sim');
  const link = lesson();
  link.slides[0].objects[0].content.children[0].attrs.href = 'https://example.com/fast-sim/';
  fails(link, 'invalid-simulation', 'href');
  const nested = lesson();
  nested.slides[0].objects.push({ id: 'texto', content: { tag: 'div', attrs: { 'data-role': 'text' }, children: [{ tag: 'p', attrs: {}, children: [lectureSimPartContent('simulacao-1', 'circuit')] }] } });
  assert.throws(() => validateLecture(nested), LectureFormatError, 'uma parte é um objeto do slide');
  const simulation = (change, path) => { const data = lesson(); change(data.simulations[0]); fails(data, 'invalid-simulation', path); };
  simulation(base => { base.app = 'outro'; }, 'app');
  simulation(base => { base.state.version = 2; }, 'state');
  simulation(base => { base.state.app = 'scripts'; }, 'state');
  simulation(base => { base.state.model = ' '; }, 'state.model');
  simulation(base => { base.state.figures.figures[0].spec.axes[0].traces[0].y[1] = Number.NaN; }, 'state');
  simulation(base => { base.state.when = new Date(); }, 'state');
  const twice = lesson();
  twice.simulations[0].id = 'parte-1';
  for (const { object } of lectureSimParts(twice)) object.content.attrs['data-sim'] = 'parte-1';
  fails(twice, 'duplicate-id');
  const empty = lesson();
  empty.simulations = [];
  fails(empty, 'invalid-model', 'simulations');
  // A simulation that no part shows any more is still valid: the editor drops it.
  const alone = lesson();
  alone.slides = [{ id: 'slide-1', title: 'Sem partes', objects: [] }];
  validateLecture(alone);
});

test('Lecture simulações: a simulação sem partes sai da aula', () => {
  const data = lesson();
  data.simulations.push({ id: 'simulacao-2', app: 'fast-sim', state: lectureSimulationStart('model b\nend') });
  pruneLectureSimulations(data);
  assert.deepEqual(data.simulations.map(({ id }) => id), ['simulacao-1']);
  data.slides.forEach(slide => { slide.objects = []; });
  pruneLectureSimulations(data);
  assert.equal(Object.hasOwn(data, 'simulations'), false);
  validateLecture(data);
  assert.equal(nextLectureId(lesson(), 'simulacao'), 'simulacao-2', 'o ID da simulação é da aula');
});

test('Lecture simulações: a parte copiada leva a sua simulação e continua ligada', () => {
  // Duplicated in the same lesson: the same simulation.
  const data = lesson();
  const [first] = data.slides[0].objects;
  const copy = { ...structuredClone(first), simulation: lectureSimulationOf(data, 'simulacao-1') };
  const [id] = addLectureCopies(data, 'slide-2', [copy]);
  assert.equal(data.slides[1].objects.find(object => object.id === id).content.attrs['data-sim'], 'simulacao-1');
  assert.equal(data.simulations.length, 1);
  validateLecture(data);

  // Cut and pasted: the part was the last one, its simulation went away, and comes back with the same id.
  const cut = lesson();
  const sources = cut.slides.flatMap(({ objects }) => objects).map(object => ({ ...structuredClone(object), simulation: structuredClone(cut.simulations[0]) }));
  cut.slides.forEach(slide => { slide.objects = []; });
  pruneLectureSimulations(cut);
  addLectureCopies(cut, 'slide-1', sources);
  assert.deepEqual(cut.simulations.map(({ id: own }) => own), ['simulacao-1']);
  assert.deepEqual(cut.slides[0].objects.map(({ content }) => content.attrs['data-sim']), ['simulacao-1', 'simulacao-1', 'simulacao-1']);
  validateLecture(cut);

  // Two simulations of the same lesson that start the same are still two: the cut part of one comes back to it, not to the other.
  const twins = lesson();
  twins.simulations.push({ id: 'simulacao-2', app: 'fast-sim', state: structuredClone(twins.simulations[0].state) });
  twins.slides[1].objects.push({ id: 'parte-4', content: lectureSimPartContent('simulacao-2', 'circuit') });
  const onlyOfFirst = twins.slides.flatMap(({ objects }) => objects).filter(({ content }) => content.attrs['data-sim'] === 'simulacao-1')
    .map(object => ({ ...structuredClone(object), simulation: structuredClone(twins.simulations[0]) }));
  twins.slides.forEach(slide => { slide.objects = slide.objects.filter(({ content }) => content.attrs['data-sim'] !== 'simulacao-1'); });
  pruneLectureSimulations(twins);
  assert.deepEqual(twins.simulations.map(({ id: own }) => own), ['simulacao-2']);
  addLectureCopies(twins, 'slide-1', onlyOfFirst);
  assert.deepEqual(twins.simulations.map(({ id: own }) => own).sort(), ['simulacao-1', 'simulacao-2']);
  assert.ok(twins.slides[0].objects.every(({ content }) => content.attrs['data-sim'] === 'simulacao-1'), 'back to its own simulation');
  validateLecture(twins);

  // In another lesson: one with the same start is taken, otherwise it comes as a new simulation, never in the place of another.
  const other = lesson(start('model outro\nend'));
  addLectureCopies(other, 'slide-1', [copy], null, { foreign: true });
  assert.deepEqual(other.simulations.map(({ id: own }) => own), ['simulacao-1', 'simulacao-2']);
  assert.equal(other.slides[0].objects.at(-1).content.attrs['data-sim'], 'simulacao-2');
  assert.deepEqual(other.simulations[1].state, data.simulations[0].state);
  addLectureCopies(other, 'slide-2', [copy], null, { foreign: true });
  assert.equal(other.simulations.length, 2, 'a mesma simulação, outra vez');
  assert.equal(other.slides[1].objects.at(-1).content.attrs['data-sim'], 'simulacao-2');
  validateLecture(other);
});

test('Lecture simulações: slides colados trazem as simulações das suas partes', () => {
  const source = lesson();
  const slides = structuredClone(source.slides);
  const simulations = lectureSimulationsOf(source, slides.flatMap(({ objects }) => objects));
  assert.deepEqual(simulations, source.simulations);
  const target = { version: 1, lang: 'pt-BR', title: 'Outra', slides: [{ id: 'slide-1', title: 'Capa', objects: [] }] };
  addLectureSlides(target, slides, 1, { foreign: true, simulations });
  assert.equal(target.simulations.length, 1);
  const id = target.simulations[0].id;
  assert.deepEqual(lectureSimParts(target).map(({ object }) => object.content.attrs['data-sim']), [id, id, id]);
  validateLecture(target);
  // Duplicated in the same lesson, without the list: the parts keep their simulation.
  const same = lesson();
  addLectureSlides(same, structuredClone(same.slides), 2);
  assert.equal(same.simulations.length, 1);
  assert.equal(lectureSimParts(same, 'simulacao-1').length, 6);
  validateLecture(same);
});

test('Lecture simulações: a página do aluno abre as partes do site, e só dele', () => {
  const html = buildLecturePage(lesson());
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(policy, new RegExp(`frame-src ${EEVL_SITE.replaceAll('.', '\\.')}(?:;|$)`));
  assert.match(policy, /img-src 'self' data: https:\/\/lucasbellinaso\.github\.io\/electrical-engineering-virtual-lab\/logoEEVL\.svg/);
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.deepEqual(scripts.map(([, attrs]) => /data-role="simulation"/.test(attrs) ? 'data' : /data-eevl-lecture-player/.test(attrs) ? 'engine' : attrs), ['data', 'engine']);
  assert.match(scripts[1][2], /mountLectureSimulation/);
  // The page knows the folder of every application whose parts it may open.
  for (const path of Object.values(LECTURE_SIM_APPS)) assert.ok(scripts[1][2].includes(JSON.stringify(path)), path);
});

// The drawing of a circuit as the editor makes it: an SVG, here a small one.
const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 5h10"/></svg>').toString('base64')}`;
/** The lesson with the part of the circuit replaced by its drawing, as the editor does it. */
const drawn = (state = start()) => {
  const data = lesson(state);
  const [part] = data.slides[0].objects;
  part.content.children[0].children = ['EEVL FastSim · rc'];
  part.content = lectureSimDrawingContent(part.content, SVG);
  return data;
};

test('Lecture simulações: o desenho do circuito toma o lugar da parte e guarda a simulação', () => {
  const data = drawn();
  const [object] = data.slides[0].objects;
  assert.deepEqual(object.content, { tag: 'img', attrs: { src: SVG, alt: 'rc', 'data-sim-drawing': 'simulacao-1' }, children: [] });
  assert.equal(object.id, 'parte-1', 'same object, same id');
  assert.deepEqual(object.layout, box(40, 60), 'same place');
  assert.ok(isLectureSimDrawing(object.content) && !isLectureSimPart(object.content), 'a drawing is not a part');
  assert.equal(lectureSimulationIdOf(object.content), 'simulacao-1');
  assert.deepEqual(lectureSimParts(data).map(({ object: { id } }) => id), ['parte-2', 'parte-3']);
  validateLecture(data);
  const html = serializeLecture(data);
  assert.match(html, /<img alt="rc" data-layout-height="260" data-layout-layer="0" data-layout-width="400" data-layout-x="40" data-layout-y="60" data-sim-drawing="simulacao-1" id="parte-1" src="data:image\/svg\+xml;base64,[^"]+">/);
  assert.equal(serializeLecture(structuredClone(data)), html, 'saída estável');
  assert.equal(dataOf(html).length, 1);
  // Back: the part of the circuit, with the name of the model in its link.
  const part = lectureSimPartOfDrawing(object.content);
  assert.deepEqual(part, lectureSimPartContent('simulacao-1', 'circuit', { title: 'EEVL FastSim · rc' }));
  assert.deepEqual(lectureSimPartOfDrawing({ ...object.content, attrs: { ...object.content.attrs, alt: '' } }).children[0].children, ['EEVL FastSim']);
  object.content = part;
  validateLecture(data);
});

test('Lecture simulações: só o desenho também guarda a simulação, e a página não a abre', () => {
  const data = drawn();
  data.slides[1].objects = [];
  pruneLectureSimulations(data);
  assert.deepEqual(data.simulations.map(({ id }) => id), ['simulacao-1'], 'the drawing keeps it, to go back');
  validateLecture(data);
  const page = buildLecturePage(data);
  assert.doesNotMatch(page, /frame-src|mountLectureSimulation/, 'a drawing opens nothing');
  assert.match(page, /data-sim-drawing="simulacao-1"/);
  // Without the drawing either, it goes away.
  data.slides[0].objects = [];
  pruneLectureSimulations(data);
  assert.equal(Object.hasOwn(data, 'simulations'), false);
});

test('Lecture simulações: recusa o desenho de uma simulação que não está na aula', () => {
  const missing = drawn();
  missing.slides[0].objects[0].content.attrs['data-sim-drawing'] = 'simulacao-9';
  fails(missing, 'broken-reference', 'data-sim-drawing');
  const none = drawn();
  none.slides[1].objects = [];
  delete none.simulations;
  fails(none, 'broken-reference', 'data-sim-drawing');
  for (const id of ['', 'Simulação', '1']) {
    const wrong = drawn();
    wrong.slides[0].objects[0].content.attrs['data-sim-drawing'] = id;
    fails(wrong, 'invalid-simulation', 'data-sim-drawing');
  }
  const nested = drawn();
  nested.slides[0].objects.push({ id: 'figura', content: { tag: 'figure', attrs: {}, children: [{ tag: 'img', attrs: { src: SVG, alt: '', 'data-sim-drawing': 'simulacao-1' }, children: [] }] } });
  fails(nested, 'invalid-simulation');
  const div = lesson();
  div.slides[0].objects.push({ id: 'caixa', content: { tag: 'div', attrs: { 'data-role': 'text', 'data-sim-drawing': 'simulacao-1' }, children: [{ tag: 'p', attrs: {}, children: ['x'] }] } });
  fails(div, 'unsupported-attribute');
});

test('Lecture simulações: o desenho copiado leva a sua simulação; sem ela, é só uma imagem', () => {
  // Cut and pasted, the drawing was the last one to keep it: its simulation comes back with the same id.
  const cut = drawn();
  cut.slides[1].objects = [];
  const [object] = cut.slides[0].objects;
  const source = { ...structuredClone(object), simulation: structuredClone(cut.simulations[0]) };
  assert.deepEqual(lectureSimulationsOf(cut, [object]), cut.simulations);
  cut.slides[0].objects = [];
  pruneLectureSimulations(cut);
  addLectureCopies(cut, 'slide-2', [source]);
  assert.deepEqual(cut.simulations.map(({ id }) => id), ['simulacao-1']);
  assert.equal(cut.slides[1].objects[0].content.attrs['data-sim-drawing'], 'simulacao-1');
  validateLecture(cut);
  // In another lesson it comes as a new simulation, never in the place of another.
  const other = lesson(start('model outro\nend'));
  addLectureCopies(other, 'slide-1', [source], null, { foreign: true });
  assert.equal(other.slides[0].objects.at(-1).content.attrs['data-sim-drawing'], 'simulacao-2');
  assert.deepEqual(other.simulations[1].state, source.simulation.state);
  validateLecture(other);
  // Without its simulation, from another lesson or after it went away, the drawing stays as an ordinary image.
  const { simulation: _left, ...alone } = source;
  const foreign = lesson();
  addLectureCopies(foreign, 'slide-1', [alone], null, { foreign: true });
  assert.deepEqual(foreign.slides[0].objects.at(-1).content.attrs, { src: SVG, alt: 'rc' });
  validateLecture(foreign);
  const empty = { version: 1, lang: 'pt-BR', title: 'Outra', slides: [{ id: 'slide-1', title: 'Capa', objects: [] }] };
  addLectureCopies(empty, 'slide-1', [alone]);
  assert.equal(isLectureSimDrawing(empty.slides[0].objects[0].content), false);
  validateLecture(empty);
  // Slides pasted in another lesson bring the simulations of their drawings too.
  const from = drawn();
  const slides = structuredClone(from.slides);
  const target = { version: 1, lang: 'pt-BR', title: 'Outra', slides: [{ id: 'slide-1', title: 'Capa', objects: [] }] };
  addLectureSlides(target, slides, 1, { foreign: true, simulations: lectureSimulationsOf(from, slides.flatMap(({ objects }) => objects)) });
  assert.equal(target.slides[1].objects[0].content.attrs['data-sim-drawing'], target.simulations[0].id);
  validateLecture(target);
});

/** A page that only has what the function that opens a part uses: elements, events, a window that receives messages. */
function fakePage(state) {
  const heard = [], created = [], timers = [], intervals = [], parts = [];
  const window = {
    addEventListener(type, listener) { if (type === 'message') heard.push(listener); },
    removeEventListener(type, listener) { if (type === 'message' && heard.includes(listener)) heard.splice(heard.indexOf(listener), 1); },
    getComputedStyle: () => ({ backgroundColor: 'rgb(250, 251, 252)' }),
    setTimeout: (run, ms) => timers.push({ run, ms }), clearTimeout(id) { if (timers[id - 1]) timers[id - 1].cleared = true; }, setInterval: (run, ms) => intervals.push({ run, ms }), clearInterval(id) { if (intervals[id - 1]) intervals[id - 1].cleared = true; },
  };
  class Element {
    constructor(localName) { Object.assign(this, { localName, dataset: {}, children: [], attributes: {}, listeners: {}, isConnected: true, textContent: '' }); }
    append(...nodes) { for (const node of nodes) node.parentElement = this; this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    remove() { this.removed = true; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    fire(type) { for (const listener of this.listeners[type] ?? []) listener({}); }
    querySelector(selector) { return selector === 'a' ? this.link ?? null : null; }
    closest() { return { lang: 'pt-BR' }; }
  }
  const base = Object.assign(new Element('script'), { dataset: { role: 'simulation' }, textContent: JSON.stringify(state) });
  const document = {
    defaultView: window,
    getElementById: id => (id === 'simulacao-1' ? base : null),
    querySelectorAll: selector => { assert.equal(selector, '[data-sim]'); return parts; },
    createElement(tag) {
      const element = new Element(tag);
      if (tag === 'iframe') element.contentWindow = { posted: [], postMessage(message, origin) { this.posted.push({ message, origin }); } };
      created.push(element);
      return element;
    },
  };
  const part = attrs => {
    const element = new Element('div');
    element.ownerDocument = document;
    element.dataset = attrs;
    element.link = Object.assign(new Element('a'), { textContent: 'EEVL FastSim' });
    parts.push(element);
    return element;
  };
  const say = (source, data) => { for (const listener of heard) listener({ source, data }); };
  /** Runs the timers of `ms` that are still waiting. */
  const elapse = ms => { for (const timer of timers) if (timer.ms === ms && !timer.cleared) { timer.cleared = true; timer.run(); } };
  /** Runs once the intervals of `ms` that are still running. */
  const tick = ms => { for (const interval of intervals) if (interval.ms === ms && !interval.cleared) interval.run(); };
  return { document, part, created, say, elapse, tick, of: tag => created.filter(element => element.localName === tag) };
}
const flush = () => new Promise(done => setImmediate(done));

test('Lecture simulações: as partes abrem uma depois da outra, no mesmo grupo, e cada uma recebe o início', async () => {
  const state = start();
  const site = 'https://example.org/eevl/';
  const page = fakePage(state);
  // The source that goes in the page of the student, run apart: it uses nothing outside its own body.
  const mount = vm.runInNewContext(lectureSimulationSource(site), { URL, encodeURIComponent, JSON, Promise, Math, Date, Object, Number });
  const circuit = page.part({ sim: 'simulacao-1', simPart: 'circuit' });
  const figure = page.part({ sim: 'simulacao-1', simPart: 'figure', simFigure: '2' });
  const workspace = page.part({ sim: 'simulacao-1', simPart: 'workspace', simVars: 'R vC' });
  for (const element of [circuit, figure, workspace]) mount(element);
  await flush();
  assert.equal(page.of('img').length, 1, 'one part at a time');
  mount(circuit);
  await flush();
  assert.equal(page.of('img').length, 1, 'a part that is opening is not opened again');
  page.of('img')[0].fire('load');
  const [first] = page.of('iframe');
  const query = new URL(first.src).searchParams;
  assert.equal(first.src.split('?')[0], `${site}experiments/fast-sim/`);
  assert.deepEqual(Object.fromEntries(query), { lesson: '1', lang: 'pt-BR', theme: 'light', part: 'circuit', group: query.get('group') });
  assert.match(query.get('group'), /^[\w-]{1,80}$/);
  first.fire('load');
  assert.equal(circuit.dataset.appState, 'loading', 'a page that loaded is not yet an application that started');
  // Nothing else opens before the frame says that it is ready; then it takes the start, sent only to the site.
  await flush();
  assert.equal(page.of('img').length, 1);
  page.say({}, { type: 'eevl-lesson-ready' });
  assert.equal(first.contentWindow.posted.length, 0, 'only from its own frame');
  page.say(first.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(circuit.dataset.appState, 'open');
  // The message was made in the context of the page: compared as data.
  assert.deepEqual(JSON.parse(JSON.stringify(first.contentWindow.posted)), [{ message: { type: 'eevl-lesson-start', state, others: 0 }, origin: 'https://example.org' }]);
  await flush();
  assert.equal(page.of('img').length, 2, 'the next part opens');
  page.of('img')[1].fire('load');
  const second = page.of('iframe')[1];
  const asked = new URL(second.src).searchParams;
  assert.deepEqual([asked.get('part'), asked.get('figure'), asked.get('group')], ['figure', '2', query.get('group')], 'same group as the circuit');
  page.say(second.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(second.contentWindow.posted[0].message.others, 1, 'the circuit is open: this one waits for what it says');
  await flush();
  page.of('img')[2].fire('load');
  const third = page.of('iframe')[2];
  assert.equal(new URL(third.src).searchParams.get('vars'), 'R,vC');
  // The page of the third frame loads, but its application never says that it is ready: after the limit, a failure with Try again.
  third.fire('load');
  page.elapse(30000);
  assert.equal(workspace.dataset.appState, 'failed');
  assert.equal(third.removed, true, 'the frame goes away');
  assert.equal(workspace.children.at(0).children.at(-1).textContent, 'Tentar de novo');
  page.say(third.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(third.contentWindow.posted.length, 0, 'it no longer listens');

  // The site does not answer in time, the teacher presses Try again, and then the old image answers late: only the new attempt opens a frame.
  const slow = fakePage(state);
  const params = slow.part({ sim: 'simulacao-1', simPart: 'params' });
  mount(params);
  await flush();
  slow.elapse(15000);
  assert.equal(params.dataset.appState, 'failed');
  mount(params);
  await flush();
  assert.equal(params.dataset.appState, 'loading');
  const [old, fresh] = slow.of('img');
  old.fire('load');
  assert.equal(slow.of('iframe').length, 0, 'the late answer of the old attempt opens nothing');
  old.fire('error');
  assert.equal(params.dataset.appState, 'loading', 'nor fails the new one');
  fresh.fire('load');
  fresh.fire('load');
  assert.equal(slow.of('iframe').length, 1, 'one frame for the part');
  // The frame loaded again says it is ready again, and takes the start again.
  page.say(first.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(first.contentWindow.posted.length, 2);
  // The stage drops the open first frame (the lesson was written again without it): its listener goes, with the start it holds.
  // The second one stays in the page (the stage moved it), and keeps listening.
  first.isConnected = false;
  page.tick(5000);
  page.say(first.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(first.contentWindow.posted.length, 2, 'a dropped frame no longer listens');
  page.say(second.contentWindow, { type: 'eevl-lesson-ready' });
  assert.equal(second.contentWindow.posted.length, 2, 'a frame still in the page keeps listening');

  // Another page of the same lesson (another tab) has a group of its own.
  const other = fakePage(state);
  const element = other.part({ sim: 'simulacao-1', simPart: 'params' });
  mount(element);
  await flush();
  other.of('img')[0].fire('load');
  assert.notEqual(new URL(other.of('iframe')[0].src).searchParams.get('group'), query.get('group'));

  // A part whose simulation is not in the page says so, and opens nothing.
  const lost = page.part({ sim: 'simulacao-9', simPart: 'circuit' });
  mount(lost);
  assert.equal(lost.dataset.appState, 'failed');
  assert.match(lost.children[0].textContent, /não está na aula/);
});

// A start as EEVL Scripts saves it: the script, its figures and the rows of its workspace (experiments/scripts/lesson-core.js).
const scriptsStart = (model = "t = 0:0.1:1;\ny = t.^2\nfigure(1); plot(t, y);\n") => ({
  version: 1, app: 'scripts', model,
  figures: { active: 1, figures: [{ id: 1, spec: { axes: [{ traces: [{ x: [0, .5, 1], y: [0, .25, 1] }] }] } }] },
  workspace: [{ name: 'y', summary: { size: [1, 11], class: 'double', complex: false, min: 0, max: 1, first: [0, .01] } }, { name: 'k', value: { $num: 'Inf' } }],
});
const scriptsLesson = (state = scriptsStart()) => ({
  version: 1, lang: 'pt-BR', title: 'Um script', slides: [
    { id: 'slide-1', title: 'O código', objects: [{ id: 'parte-1', content: lectureSimPartContent('simulacao-1', 'code', { app: 'scripts' }), layout: box(40, 60) }] },
    { id: 'slide-2', title: 'O gráfico', objects: [
      { id: 'parte-2', content: lectureSimPartContent('simulacao-1', 'figure', { app: 'scripts', figure: 1 }), layout: box(40, 60) },
      { id: 'parte-3', content: lectureSimPartContent('simulacao-1', 'workspace', { app: 'scripts', vars: ['y'] }), layout: box(480, 60) },
    ] },
  ],
  simulations: [{ id: 'simulacao-1', app: 'scripts', state }],
});

test('Lecture simulações: o EEVL Scripts entra em partes, o código, uma figura e a workspace', () => {
  assert.equal(LECTURE_SIM_APPS.scripts, 'experiments/scripts/');
  assert.equal(LECTURE_SIM_APP_TITLES.scripts, 'EEVL Scripts');
  assert.deepEqual(lectureSimAppParts('scripts'), ['code', 'figure', 'workspace']);
  assert.deepEqual(LECTURE_SIM_DRAWN_APPS, ['fast-sim'], 'only a circuit of FastSim becomes a drawing');
  const data = scriptsLesson();
  validateLecture(data);
  const html = serializeLecture(data);
  assert.match(html, /data-sim="simulacao-1" data-sim-part="code" id="parte-1"><a href="https:\/\/lucasbellinaso\.github\.io\/electrical-engineering-virtual-lab\/experiments\/scripts\/">EEVL Scripts<\/a><\/div>/);
  assert.match(html, /data-sim="simulacao-1" data-sim-part="workspace" data-sim-vars="y" id="parte-3"/);
  const [[, app, id, json]] = dataOf(html);
  assert.deepEqual([app, id], ['scripts', 'simulacao-1']);
  assert.deepEqual(JSON.parse(json), data.simulations[0].state);
  assert.equal(lectureSimLinkApp(data.slides[0].objects[0].content), 'scripts');
  assert.equal(lectureSimLinkApp(lesson().slides[0].objects[0].content), 'fast-sim');
  // A script that only has its text: the teacher runs it and saves the start in the editor.
  const fresh = scriptsLesson(lectureSimulationStart('x = 1', 'scripts'));
  validateLecture(fresh);
  assert.deepEqual(fresh.simulations[0].state, { version: 1, app: 'scripts', model: 'x = 1', figures: null });
});

test('Lecture simulações: cada parte é do aplicativo da sua simulação, com o link dele', () => {
  // A part that FastSim has and EEVL Scripts does not, and the other way round.
  const circuit = scriptsLesson();
  circuit.slides[0].objects[0].content.attrs['data-sim-part'] = 'circuit';
  fails(circuit, 'invalid-simulation', 'data-sim-part');
  const code = lesson();
  code.slides[0].objects[0].content.attrs['data-sim-part'] = 'code';
  fails(code, 'invalid-simulation', 'data-sim-part');
  // The link of the part opens the application of its simulation.
  const link = scriptsLesson();
  link.slides[0].objects[0].content.children[0].attrs.href = FASTSIM;
  fails(link, 'invalid-simulation', 'href');
  const other = lesson();
  other.slides[0].objects[0].content = lectureSimPartContent('simulacao-1', 'figure', { app: 'scripts', figure: 1 });
  fails(other, 'invalid-simulation', 'href');
  const empty = scriptsLesson(scriptsStart(' \n'));
  fails(empty, 'invalid-simulation', 'state.model');
  const mixed = scriptsLesson(scriptsStart());
  mixed.simulations[0].state.app = 'fast-sim';
  fails(mixed, 'invalid-simulation', 'state');
});

test('Lecture simulações: uma parte do EEVL Scripts abre o Scripts do site, com a figura e as variáveis', async () => {
  const state = scriptsStart();
  const site = 'https://example.org/eevl/';
  const page = fakePage(state);
  const mount = vm.runInNewContext(lectureSimulationSource(site), { URL, encodeURIComponent, JSON, Promise, Math, Date, Object, Number });
  const code = page.part({ sim: 'simulacao-1', simPart: 'code' });
  const workspace = page.part({ sim: 'simulacao-1', simPart: 'workspace', simVars: 'y k' });
  mount(code);
  mount(workspace);
  await flush();
  page.of('img')[0].fire('load');
  const [first] = page.of('iframe');
  assert.equal(first.src.split('?')[0], `${site}experiments/scripts/`);
  assert.equal(new URL(first.src).searchParams.get('part'), 'code');
  page.say(first.contentWindow, { type: 'eevl-lesson-ready', parts: ['code', 'figure', 'workspace'] });
  assert.deepEqual(JSON.parse(JSON.stringify(first.contentWindow.posted)), [{ message: { type: 'eevl-lesson-start', state, others: 0 }, origin: 'https://example.org' }]);
  await flush();
  page.of('img')[1].fire('load');
  const second = page.of('iframe')[1];
  assert.equal(second.src.split('?')[0], `${site}experiments/scripts/`);
  assert.deepEqual([new URL(second.src).searchParams.get('vars'), new URL(second.src).searchParams.get('group')], ['y,k', new URL(first.src).searchParams.get('group')]);
});
