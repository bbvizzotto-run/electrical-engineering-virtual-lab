// Development only: the questions of the tests of the Moodle XML. A real Moodle grades them in scripts/benchmarks/lecture-moodle-xml/moodle.mjs.
import { LECTURE_VERSION, validateLecture } from '../../assets/js/lecture/document.js';

export const el = (tag, attrs, ...children) => ({ tag, attrs, children }), p = (...children) => el('p', {}, ...children), part = (name, ...children) => el('div', { 'data-part': name }, ...children);
export const math = (tex, display = false, more = {}) => el('code', { 'data-math': display ? 'display' : 'inline', ...more }, tex);
export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', image = el('img', { alt: 'Um "ponto"', src: `data:image/png;base64,${PNG}` });
export const feedback = text => part('feedback', p(text)), item = (attrs, ...children) => el('li', attrs, ...children);
export const question = (id, type, attrs, ...parts) => ({ id, content: el('div', { 'data-role': 'question', 'data-question': type, ...attrs }, ...parts) });
const when = (name, text) => el('div', { 'data-part': 'feedback', 'data-when': name }, p(text));
export const options = (...items) => el('ol', { 'data-part': 'options' }, ...items), answers = (...items) => el('ul', { 'data-part': 'answers' }, ...items);
export const statement = (...nodes) => part('statement', ...(nodes.length ? nodes : [p('Enunciado.')]));

/** One or more of each type, with what is hard to write in the XML. */
export const QUESTIONS = [
  question('uma', 'choice', { 'data-title': 'Tipo & <filtro>', 'data-weight': '3', 'data-penalty': '25', 'data-shuffle': 'true' },
    statement(p('Com ', math('\\frac{1}{2\\pi RC} < 1'), ' e a < b & c, vale ', el('strong', {}, 'sempre'), ':'), math2(), image),
    options(item({ 'data-grade': '100' }, p(math('f_c = \\left\\{ x \\right\\}'))), item({ 'data-grade': '50' }, p('metade'), feedback('Quase: "50%".')), item({}, p('nada'))),
    part('hint', p('Uma pista.')), when('correct', 'Isso.'), when('incorrect', 'Não.'), part('solution', p('Porque ', math('x^2'), '.'), image)),
  question('varias', 'choice', { 'data-multiple': 'true' }, statement(), options(item({ 'data-grade': '33.33333' }, p('a')), item({ 'data-grade': '33.33333' }, p('b')), item({ 'data-grade': '33.33334' }, p('c')), item({ 'data-grade': '-50' }, p('d')))),
  question('todas', 'choice', { 'data-multiple': 'true' }, statement(), options(item({ 'data-grade': '50' }, p('a')), item({ 'data-grade': '50' }, p('b')), item({}, p('c')))),
  question('negativa', 'choice', {}, statement(), options(item({ 'data-grade': '100' }, p('a')), item({ 'data-grade': '-50' }, p('b')))),
  question('verdade', 'truefalse', { 'data-answer': 'true' }, statement(), when('correct', 'Sim.'), when('incorrect', 'Não.')),
  question('mentira', 'truefalse', { 'data-answer': 'false' }, statement()),
  question('corte', 'numeric', { 'data-units': 'Hz=1 kHz=0.001 rad/s=6.283185307' }, statement(), answers(item({ 'data-value': '1591.55', 'data-relative-tolerance': '0.02' }), item({ 'data-value': '10000', 'data-tolerance': '100', 'data-grade': '50' }, feedback('Faltou 2π.')))),
  question('pequeno', 'numeric', { 'data-units': 'F' }, statement(), answers(item({ 'data-value': '1e-7', 'data-tolerance': '1e-9' }), item({ 'data-value': '-0.5', 'data-tolerance': '0.25', 'data-grade': '0' }))),
  question('escala', 'numeric', { 'data-units': 'pF=1 nF=0.001 F=1e-12' }, statement(), answers(item({ 'data-value': '470', 'data-relative-tolerance': '0.05' }))),
  question('misturadas', 'numeric', { 'data-units': 'V=1 mV=1000' }, statement(), answers(item({ 'data-value': '2000', 'data-tolerance': '1', 'data-grade': '0' }), item({ 'data-value': '2', 'data-tolerance': '0.1' }))),
  question('curta', 'short', {}, statement(), answers(item({ 'data-value': "d'Alembert" }), item({ 'data-value': 'cap*tor' }), item({ 'data-value': '2\\*x' }), item({ 'data-value': 'tensão', 'data-grade': '50' }), item({ 'data-value': 'a.b|c(d', 'data-grade': '20' }), item({ 'data-value': '"onda"' }))),
  question('espacos', 'short', {}, statement(), answers(item({ 'data-value': "lei de  d'Alembert" }))),
  question('pratica', 'truefalse', { 'data-answer': 'true', 'data-weight': '0' }, statement()),
  question('exata', 'short', { 'data-case': 'true' }, statement(), answers(item({ 'data-value': 'Volt' }))),
  question('pares', 'matching', { 'data-shuffle': 'true' }, statement(), el('dl', { 'data-part': 'pairs' }, el('dt', {}, p('Capacitância ', math('C'))), el('dd', {}, p('farad < 1')), el('dt', {}, p('Indutância'), image), el('dd', {}, p('henry')),
    el('dt', {}, p('Mútua')), el('dd', {}, p('henry')), el('dt', {}), el('dd', {}, p('tesla'))), when('partial', 'Em parte.')),
  question('texto', 'essay', { 'data-lines': '6' }, statement(), part('solution', p('A solução.'))),
  question('lacunas', 'cloze', {}, statement(p('Um filtro ', el('span', { 'data-gap': 'tipo' }), ' com {1:SA:=x} e {#1} atenua ', el('span', { 'data-gap': 'ganho' }), ', na lei de ', el('span', { 'data-gap': 'nome' }), ' com ', el('span', { 'data-gap': 'eq' }), '.'), image),
    gap('tipo', 'choice', { 'data-shuffle': 'true' }, options(item({ 'data-grade': '100' }, p('passa-baixas ~ 100% = {a} #1 "b" \\x')), item({ 'data-grade': '37' }, p('passa-altas'), feedback('Não: } ~ # é o contrário.')), item({}, p('=nada')))),
    gap('ganho', 'numeric', { 'data-units': 'dB', 'data-weight': '2' }, answers(item({ 'data-value': '-20', 'data-tolerance': '0.5' }), item({ 'data-value': '1e-7', 'data-grade': '50' }))),
    gap('nome', 'short', {}, answers(item({ 'data-value': "d'Alembert" }, feedback('Boa.')), item({ 'data-value': 'a}b#c~d', 'data-grade': '50' }), item({ 'data-value': '\\*' }))),
    gap('eq', 'choice', {}, options(item({ 'data-grade': '100' }, p(math('\\frac{a}{b} \\left\\{ c \\right\\} \\#'))), item({}, p(math('x_{1}')))))),
  // Gaps of 1, 1 and 2 in a question of 8: 2, 2 and 4.
  question('dividida', 'cloze', { 'data-weight': '8' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }), ' ', el('span', { 'data-gap': 'c' }))),
    gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'choice', {}, options(item({ 'data-grade': '100' }, p('sim')), item({}, p('não')))), gap('c', 'short', { 'data-weight': '2' }, answers(item({ 'data-value': 'dois' }), item({ 'data-value': 'quase', 'data-grade': '50' })))),
  question('indivisa', 'cloze', { 'data-weight': '3' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'short', {}, answers(item({ 'data-value': 'duas palavras' })))),
  // Only practice: there it is worth the sum of the gaps, and not 1.
  question('treino', 'cloze', { 'data-weight': '0' }, statement(p(el('span', { 'data-gap': 'a' }), ' ', el('span', { 'data-gap': 'b' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' }))), gap('b', 'short', { 'data-weight': '2' }, answers(item({ 'data-value': 'dois' })))),
  question('treino-uma', 'cloze', { 'data-weight': '0' }, statement(p(el('span', { 'data-gap': 'a' }))), gap('a', 'short', {}, answers(item({ 'data-value': 'um' })))),
  question('numero', 'cloze', { 'data-weight': '2' }, statement(p(el('span', { 'data-gap': 'a' }))), gap('a', 'numeric', {}, answers(item({ 'data-value': '5' })))),
];
function math2() { return p(math('V = RI', true, { id: 'eq-1', 'data-number': '' })); }
export function gap(name, type, attrs, list) { return el('div', { 'data-part': 'gap', 'data-gap-type': type, 'data-name': name, ...attrs }, list); }

/** What Moodle grades or weighs in another way, and why. */
export const NEAR = { todas: ['all'], negativa: ['negative'], misturadas: ['units'], espacos: ['spaces'], pratica: ['practice'], texto: ['essay'], lacunas: ['cloze-weight', 'gap-number'], indivisa: ['cloze-weight', 'spaces'], treino: ['practice'], 'treino-uma': ['practice'] };
/** The reasons that change only the total of the question, and not the part of it that an answer gets. The teacher grades an essay. */
export const WEIGHT = ['practice', 'cloze-weight', 'essay'];

export const lessonOf = (objects, title = 'Aula 1/2: R & C') => validateLecture({ version: LECTURE_VERSION, lang: 'pt-BR', title, slides: [{ id: 's', title: 'S', objects }] });
