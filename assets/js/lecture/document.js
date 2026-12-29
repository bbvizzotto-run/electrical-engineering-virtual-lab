import { LECTURE_CODE_LANGUAGES } from './code.js';
import { escapeHtml } from '../util.js?v=1.1.183';
import { validateFilePath } from '../virtual-files.js';
import { isLectureApp, LECTURE_APP_SETUP, lectureAppProblem } from './app.js';
import { LECTURE_CROP_ATTRIBUTES, lectureCropProblem } from './crop.js';
import { lectureFileProblem } from './files.js';
import { keepLectureAudios, lectureNarrationProblem } from './narration.js';
import { LECTURE_BOX_ATTRIBUTES, LECTURE_FONT_ATTRIBUTES, LECTURE_STYLE_ATTRIBUTES, lectureStyleAttributes, lectureStyleProblem } from './font.js';
import { lectureGroupProblem } from './group.js';
import { LECTURE_GUIDE_AXES, lectureGuidesProblem, writeLectureGuide } from './guides.js';
import { isLecturePlaceholder, LECTURE_AREA_ROLES, LECTURE_LAYOUTS } from './layouts.js';
import { checkLectureQuestion, isLectureQuestion, isLectureQuestionKey, isLectureQuestionPart, LECTURE_QUESTION_BLOCKS, lectureLockProblem } from './question.js';
import { isLectureReadingText, LECTURE_APPEARS, LECTURE_SHOW } from './reading.js';
import { isLectureLine, isLectureShape, LECTURE_SHAPE_ATTRIBUTES, lectureShapeProblem } from './shape.js';
import { isLectureReference, LECTURE_NUMBERING, lectureNumbers, resolveLectureObject } from './numbering.js';
import { isLectureAddress, LECTURE_SOURCE_FIELDS } from './sources.js';
import { isLectureShapeBlocks, isLectureTextBox, isPlainTextBox, LECTURE_TEXT_BLOCKS } from './text.js';
import { LECTURE_CELL_ATTRIBUTES, LECTURE_ROW_ATTRIBUTES, LECTURE_TABLE_ATTRIBUTES, lectureTableProblem } from './table.js';
import { LECTURE_NO_IMAGE, LECTURE_THEME_FIELDS, lectureThemeProblem, lectureThemeStylesheet } from './theme.js';
import { isLectureSimDrawing, isLectureSimPart, LECTURE_SIM_ATTRIBUTES, LECTURE_SIM_DRAWING, lectureSimAppParts, lectureSimDrawingProblem, lectureSimLinkApp, lectureSimPartProblem, lectureSimulationProblem, lectureSimulationText } from './sim.js';

export const LECTURE_VERSION = 1;
export const LECTURE_LAYOUT_FIELDS = Object.freeze(['x', 'y', 'width', 'height', 'layer']);

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const INLINE = ['a', 'br', 'code', 'em', 's', 'span', 'strong', 'sub', 'sup', 'u'];
const BLOCKS = ['aside', 'blockquote', 'div', 'figure', 'img', 'pre', 'table'];
const CHILDREN = {
  a: INLINE, br: [],
  caption: INLINE, code: [], div: INLINE, em: INLINE, figcaption: INLINE, figure: ['img', 'figcaption'],
  h3: INLINE, h4: INLINE, h5: INLINE, img: [], li: [...INLINE, 'p', 'ol', 'ul'], ol: ['li'], p: INLINE,
  pre: ['code'], s: INLINE, span: INLINE, strong: INLINE, sub: INLINE, sup: INLINE, u: INLINE,
  table: ['caption', 'thead', 'tbody'], tbody: ['tr'], td: INLINE, th: INLINE,
  thead: ['tr'], tr: ['th', 'td'], ul: ['li'],
};
const ATTRIBUTES = {
  a: ['href', 'data-ref'], aside: ['data-role'], code: ['data-math', 'data-number', 'id'], pre: ['data-language'], div: ['aria-label', 'data-role', 'data-app', 'data-app-view', 'data-app-from', ...LECTURE_APP_SETUP, ...LECTURE_SIM_ATTRIBUTES, ...LECTURE_SHAPE_ATTRIBUTES, 'data-from', 'data-to'], img: ['alt', 'src', LECTURE_SIM_DRAWING, ...LECTURE_CROP_ATTRIBUTES], table: LECTURE_TABLE_ATTRIBUTES, tr: LECTURE_ROW_ATTRIBUTES, td: LECTURE_CELL_ATTRIBUTES, th: ['scope', ...LECTURE_CELL_ATTRIBUTES],
};
const NO_TEXT = new Set(['aside', 'blockquote', 'br', 'figure', 'img', 'ol', 'pre', 'table', 'tbody', 'thead', 'tr', 'ul']);
const VOID = new Set(['br', 'img']);

export class LectureFormatError extends Error {
  constructor(code, path, message) {
    super(`${path}: ${message}`);
    this.name = 'LectureFormatError';
    this.code = code;
    this.path = path;
  }
}

function requireValue(condition, code, path, message) {
  if (!condition) throw new LectureFormatError(code, path, message);
}

function shape(value, keys, path, optional = []) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value) &&
    keys.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => keys.includes(key) || optional.includes(key)),
  'invalid-model', path, `Campos esperados: ${keys.join(', ')}.`);
}

function text(value, path, required = false) {
  requireValue(typeof value === 'string' && !value.includes('\0') && (!required || value.trim()),
    'invalid-text', path, 'Texto inválido.');
}

function addId(ids, id, path) {
  requireValue(typeof id === 'string' && id.length <= 80 && ID.test(id),
    'invalid-id', path, 'Use um identificador em minúsculas, sem espaços, com até 80 caracteres.');
  requireValue(!ids.has(id), 'duplicate-id', path, `Identificador repetido: ${id}.`);
  ids.add(id);
}

function imageSource(src) {
  if (typeof src !== 'string') return false;
  const embedded = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (embedded) {
    return embedded[1].length % 4 === 0;
  }
  if (!/\.(?:apng|gif|jpe?g|png|svg|webp)$/i.test(src) || /[#%?]/.test(src)) return false;
  try { validateFilePath(src); return true; } catch { return false; }
}

function validateAttributes(tag, attrs, path, { references, ids }) {
  requireValue(attrs && typeof attrs === 'object' && !Array.isArray(attrs),
    'invalid-attributes', path, 'Atributos inválidos.');
  for (const [name, value] of Object.entries(attrs)) {
    requireValue((ATTRIBUTES[tag] ?? []).includes(name) || lectureStyleAttributes(tag).includes(name), 'unsupported-attribute', path, `Atributo não aceito: ${name}.`);
    text(value, `${path}.${name}`);
  }
  if (tag === 'a' && Object.hasOwn(attrs, 'data-ref')) {
    // The target can be missing: the reference shows it, and the lesson still opens.
    requireValue(ID.test(attrs['data-ref']) && Object.keys(attrs).length === 1, 'invalid-reference', path, 'Uma referência numerada tem só data-ref, com o identificador do alvo.');
  } else if (tag === 'a') {
    const href = Object.hasOwn(attrs, 'href') ? attrs.href : null;
    const fragment = typeof href === 'string' && href[0] === '#' && ID.test(href.slice(1));
    const url = typeof href === 'string' && /^https?:\/\//i.test(href) && URL.canParse(href) && !/\s/.test(href);
    requireValue(fragment || url, 'invalid-link', path, 'Use um endereço HTTP(S) ou uma referência #id da aula.');
    if (fragment) references.push({ id: href.slice(1), path });
  }
  if (tag === 'img') requireValue(Object.hasOwn(attrs, 'alt') && Object.hasOwn(attrs, 'src') && imageSource(attrs.src),
    'invalid-image', path, 'Informe alt e um caminho relativo ou dado de imagem aceito.');
  if (tag === 'img') {
    const problem = lectureCropProblem(attrs);
    if (problem) throw new LectureFormatError('invalid-crop', `${path}.${problem.name}`, problem.message);
  }
  const style = lectureStyleProblem(attrs, tag);
  if (style) throw new LectureFormatError('invalid-style', `${path}.${style.name}`, style.message);
  requireValue(tag !== 'span' || Object.keys(attrs).length > 0, 'invalid-style', path, 'Um trecho com span tem data-font, data-size, data-color ou data-highlight.');
  if (tag === 'div' && Object.hasOwn(attrs, 'data-role')) {
    requireValue(attrs['data-role'] === 'text' && Object.keys(attrs).every(name => name === 'data-role' || ((LECTURE_FONT_ATTRIBUTES.includes(name) && name !== 'data-highlight') || LECTURE_BOX_ATTRIBUTES.includes(name))), 'invalid-attributes', path,
      'Uma caixa de texto tem data-role="text" e, se quiser, data-font e data-size.');
  } else if (tag === 'div' && !Object.hasOwn(attrs, 'data-app') && !Object.hasOwn(attrs, 'data-sim')) {
    const problem = lectureShapeProblem(attrs);
    if (problem) throw new LectureFormatError('invalid-shape', `${path}.${problem.name}`, problem.message);
  }
  if (tag === 'pre' && Object.hasOwn(attrs, 'data-language')) requireValue(Object.hasOwn(LECTURE_CODE_LANGUAGES, attrs['data-language']),
    'invalid-code', path, `Use ${Object.keys(LECTURE_CODE_LANGUAGES).join(', ')}.`);
  if (tag === 'aside') requireValue(Object.hasOwn(attrs, 'data-role') && attrs['data-role'] === 'speaker-note', 'invalid-note', path,
    'O bloco aside precisa de data-role="speaker-note".');
  if (tag === 'th' && Object.hasOwn(attrs, 'scope')) requireValue(['row', 'col'].includes(attrs.scope),
    'invalid-attributes', path, 'Use scope="row" ou "col".');
  if (tag === 'code' && Object.hasOwn(attrs, 'data-math')) requireValue(['inline', 'display'].includes(attrs['data-math']),
    'invalid-attributes', path, 'Use data-math="inline" ou "display".');
  if (tag === 'code' && Object.hasOwn(attrs, 'id')) {
    requireValue(attrs['data-math'] === 'display', 'invalid-number', path, 'Só uma equação em destaque tem id.');
    addId(ids, attrs.id, `${path}.id`);
  }
  requireValue(!Object.hasOwn(attrs, 'data-number') || (Object.hasOwn(attrs, 'id') && attrs['data-number'] === ''), 'invalid-number', path,
    'Uma equação numerada precisa de id. O número é calculado, e não faz parte do modelo.');
}

/** A text box has blocks, and not text of its own. The label of a shape is text. */
export function lectureAcceptsText(tag, attrs = {}) {
  return !NO_TEXT.has(tag) && !isPlainTextBox({ tag, attrs });
}

/** The texts inside of a question follow the rules of the others. Its own elements are checked by question.js. */
function validateQuestion(question, path, context) {
  checkLectureQuestion(question, path, {
    fail(at, message) { throw new LectureFormatError('invalid-question', at, message); },
    shape: (node, at) => shape(node, ['tag', 'attrs', 'children'], at),
    text,
    blocks(nodes, at, { gaps = null, parameters = null, numbered = false }) {
      nodes.forEach((node, index) => validateNode(node, LECTURE_QUESTION_BLOCKS, `${at}.children[${index}]`, { ...context, gaps, parameters, numbered }, 1));
    },
  });
  const style = lectureStyleProblem(question.attrs, 'div');
  if (style) throw new LectureFormatError('invalid-style', `${path}.${style.name}`, style.message);
}

function validateNode(node, allowed, path, context, depth = 0, inLink = false) {
  requireValue(depth < 40, 'invalid-depth', path, 'Marcação aninhada além do limite do formato.');
  shape(node, ['tag', 'attrs', 'children'], path);
  const { tag, attrs, children } = node;
  requireValue(allowed.includes(tag) && !(tag === 'a' && inLink), 'unsupported-element', path,
    `Elemento não aceito nesta posição: ${String(tag)}.${!depth && LECTURE_TEXT_BLOCKS.includes(tag) ? ' Coloque o texto em <div data-role="text">.' : ''}`);
  if (!depth && isLectureQuestion(node)) { validateQuestion(node, path, context); return; }
  if (tag === 'span' && attrs && Object.hasOwn(attrs, 'data-gap')) {
    requireValue(context.gaps && !inLink && Object.keys(attrs).length === 1 && typeof attrs['data-gap'] === 'string' && Array.isArray(children) && !children.length,
      'invalid-question', path, 'Uma lacuna é um span vazio, só com data-gap, no enunciado de uma questão cloze e fora de links.');
    context.gaps.push(attrs['data-gap']);
    return;
  }
  if (tag === 'span' && attrs && Object.hasOwn(attrs, 'data-parameter')) {
    requireValue(context.parameters && Object.keys(attrs).length === 1 && typeof attrs['data-parameter'] === 'string' && Array.isArray(children) && !children.length,
      'invalid-question', path, 'Um parâmetro é um span vazio, só com data-parameter, nos textos de uma questão com script.');
    context.parameters.push(attrs['data-parameter']);
    return;
  }
  validateAttributes(tag, attrs, path, context);
  // The number of an equation that the student does not see yet would be missing from the sequence.
  requireValue(context.numbered !== false || tag !== 'code' || !Object.hasOwn(attrs, 'id'), 'invalid-question', path, 'Em uma questão, só o enunciado tem equações com id.');
  requireValue(Array.isArray(children), 'invalid-model', path, 'Filhos precisam ser uma lista.');
  requireValue(!isLectureReference(node) || (children.length === 0 && !inLink), 'invalid-reference', path, 'O texto de uma referência é calculado: ela não tem conteúdo e não fica dentro de um link.');
  if (isLectureApp(node)) {
    const problem = lectureAppProblem(node);
    if (problem) throw new LectureFormatError('invalid-app', `${path}.${problem.name}`, problem.message);
  }
  if (isLectureSimPart(node)) {
    requireValue(!depth && !isLectureApp(node), 'invalid-simulation', path, 'Uma parte de simulação é um objeto do slide.');
    const problem = lectureSimPartProblem(node);
    if (problem) throw new LectureFormatError('invalid-simulation', `${path}.${problem.name}`, problem.message);
    context.parts?.push({ id: attrs['data-sim'], part: attrs['data-sim-part'], app: lectureSimLinkApp(node), path });
  }
  if (isLectureSimDrawing(node)) {
    // It takes the place of a part, and so is an object of the slide too.
    requireValue(!depth, 'invalid-simulation', path, 'O desenho de uma simulação é um objeto do slide.');
    const problem = lectureSimDrawingProblem(node);
    if (problem) throw new LectureFormatError('invalid-simulation', `${path}.${problem.name}`, problem.message);
    context.drawings?.push({ id: attrs[LECTURE_SIM_DRAWING], path });
  }
  const checkTable = () => {
    const problem = lectureTableProblem(node);
    if (problem) throw new LectureFormatError('invalid-table', `${path}.${problem.name}`, problem.message);
  };
  if (['tr', 'td', 'th'].includes(tag)) checkTable();
  if (tag === 'pre') requireValue(children.length === 1 && children[0]?.tag === 'code', 'invalid-code', path,
    'Um bloco pre contém exatamente um elemento code.');
  const box = isLectureTextBox(node);
  const blocks = box || isLectureShapeBlocks(node);
  requireValue(!isLectureShapeBlocks(node) || children.every(child => typeof child === 'object'), 'invalid-text', path, 'Uma forma com blocos de texto não mistura blocos e texto solto.');
  requireValue(!box || children.length > 0, 'invalid-text', path, 'Uma caixa de texto tem ao menos um bloco.');
  for (const [index, child] of children.entries()) {
    const childPath = `${path}.children[${index}]`;
    if (typeof child === 'string') {
      requireValue(lectureAcceptsText(tag, attrs), 'unexpected-text', childPath, 'Texto fora de um objeto de conteúdo.');
      text(child, childPath);
      continue;
    }
    validateNode(child, blocks ? LECTURE_TEXT_BLOCKS : CHILDREN[tag], childPath, context, depth + 1, inLink || tag === 'a');
  }
  // The places of the cells depend on all of them.
  if (tag === 'table') checkTable();
}

function validateLayout(layout, path) {
  shape(layout, LECTURE_LAYOUT_FIELDS, path, ['rotation']);
  requireValue(LECTURE_LAYOUT_FIELDS.every(key => Number.isFinite(layout[key])) &&
    layout.width > 0 && layout.height > 0 && Number.isSafeInteger(layout.layer) && layout.layer >= 0,
  'invalid-layout', path, 'Posição e dimensões precisam ser finitas, com dimensões positivas e camada inteira não negativa.');
  requireValue(!Object.hasOwn(layout, 'rotation') || Number.isFinite(layout.rotation), 'invalid-layout', path, 'A rotação é um número de graus.');
}

/** Layout of the catalog and place of the title. Only a slide with a layout can have an empty title or none at all. */
function validateSlideLayout(slide, path) {
  const { layout, titleLayout, title } = slide;
  if (Object.hasOwn(slide, 'layout')) requireValue(typeof layout === 'string' && Object.hasOwn(LECTURE_LAYOUTS, layout), 'invalid-layout', `${path}.layout`,
    `Layout de slide desconhecido. Use ${Object.keys(LECTURE_LAYOUTS).join(', ')}.`);
  text(title, `${path}.title`, !layout);
  if (Object.hasOwn(slide, 'titleAttrs')) {
    const { titleAttrs } = slide;
    requireValue(titleAttrs && typeof titleAttrs === 'object' && Object.keys(titleAttrs).length > 0 && Object.keys(titleAttrs).every(name => LECTURE_STYLE_ATTRIBUTES.includes(name)),
      'invalid-style', `${path}.titleAttrs`, `O título aceita ${LECTURE_STYLE_ATTRIBUTES.join(', ')}.`);
    const problem = lectureStyleProblem(titleAttrs);
    if (problem) throw new LectureFormatError('invalid-style', `${path}.titleAttrs`, problem.message);
  }
  if (Object.hasOwn(slide, 'titleLayout')) {
    requireValue(!!layout, 'invalid-layout', `${path}.titleLayout`, 'A posição do título exige o layout do slide.');
    validateLayout(titleLayout, `${path}.titleLayout`);
  } else requireValue(!layout || !title.trim(), 'invalid-layout', `${path}.titleLayout`, 'Em um slide com layout, o título precisa de posição.');
}

function validateArea(object, path) {
  if (Object.hasOwn(object, 'column')) {
    requireValue((object.column === 0 || object.column === 1) && Object.hasOwn(object, 'area'), 'invalid-area', path,
      'A coluna de um conteúdo é 0 ou 1 e exige uma área do layout.');
  }
  if (!Object.hasOwn(object, 'area')) return;
  requireValue(typeof object.area === 'string' && Object.hasOwn(LECTURE_AREA_ROLES, object.area), 'invalid-area', path,
    `Função de área desconhecida. Use ${Object.keys(LECTURE_AREA_ROLES).join(', ')}.`);
  requireValue(object.content.tag !== 'aside' && !isLectureShape(object.content), 'invalid-area', path, 'Notas e formas não ocupam uma área do layout.');
}

/** Link to the file that an image, a code or a table came from. */
function validateFile({ file, content }, path) {
  const problem = lectureFileProblem(file);
  if (problem) throw new LectureFormatError('invalid-file', `${path}.${problem.name}`, problem.message);
  requireValue(['img', 'pre', 'table'].includes(content.tag), 'invalid-file', path, 'Só uma imagem, um código ou uma tabela tem arquivo vinculado.');
}

/** In the presentation the object waits for a click, whole or one paragraph and item at a time. */
function validateAppear(object, path) {
  if (!Object.hasOwn(object, 'appear')) return;
  requireValue(LECTURE_APPEARS.includes(object.appear), 'invalid-appear', `${path}.appear`, `Use data-appear="${LECTURE_APPEARS.join('" ou "')}".`);
  requireValue(object.content.tag !== 'aside', 'invalid-appear', `${path}.appear`, 'A nota do professor não aparece na apresentação.');
  requireValue(object.appear !== 'items' || !isLectureQuestion(object.content), 'invalid-appear', `${path}.appear`, 'Uma questão aparece inteira: use data-appear="object".');
}

/** Mode where the object appears: only on the slides, or only in the reading. Without it, in both. */
function validateShow(object, path) {
  if (!Object.hasOwn(object, 'show')) return;
  requireValue(LECTURE_SHOW.includes(object.show), 'invalid-show', `${path}.show`, `Use data-show="${LECTURE_SHOW.join('" ou "')}".`);
  requireValue(object.content.tag !== 'aside', 'invalid-show', `${path}.show`, 'A nota do professor não aparece em nenhum dos modos.');
  requireValue(!isLectureReadingText(object) || (isPlainTextBox(object.content) && !['layout', 'area', 'generated'].some(key => Object.hasOwn(object, key))),
    'invalid-show', `${path}.show`, 'O texto de leitura é uma caixa de texto sem posição no slide.');
}

/** Background images: each one is in the file once, and the themes refer to it by id. */
function validateImages(document, ids) {
  if (!Object.hasOwn(document, 'images')) return new Set();
  requireValue(Array.isArray(document.images) && document.images.length > 0, 'invalid-model', 'aula.images', 'Imagens de fundo precisam ser uma lista.');
  return new Set(document.images.map((image, index) => {
    const path = `aula.images[${index}]`;
    shape(image, ['id', 'src'], path);
    addId(ids, image.id, `${path}.id`);
    requireValue(image.id !== LECTURE_NO_IMAGE, 'invalid-id', `${path}.id`, `O identificador ${LECTURE_NO_IMAGE} é reservado.`);
    requireValue(imageSource(image.src), 'invalid-image', path, 'Informe um caminho relativo ou dado de imagem aceito.');
    return image.id;
  }));
}

function validateTheme(owner, path, images) {
  if (!Object.hasOwn(owner, 'theme')) return;
  const problem = lectureThemeProblem(owner.theme);
  if (problem) throw new LectureFormatError('invalid-theme', [path, 'theme', problem.field].filter(Boolean).join('.'), problem.message);
  const { image } = owner.theme;
  requireValue(image === undefined || image === LECTURE_NO_IMAGE || images.has(image), 'broken-reference', `${path}.theme.image`,
    `Imagem de fundo não encontrada: ${image}.`);
}

function validateNumbering(document) {
  if (!Object.hasOwn(document, 'numbering')) return;
  const { numbering } = document;
  shape(numbering, [], 'aula.numbering', Object.keys(LECTURE_NUMBERING));
  requireValue(Object.keys(numbering).length > 0, 'invalid-model', 'aula.numbering', 'A numeração precisa de ao menos uma escolha.');
  for (const [key, value] of Object.entries(numbering)) requireValue(LECTURE_NUMBERING[key].includes(value), 'invalid-number', `aula.numbering.${key}`, `Use ${LECTURE_NUMBERING[key].join(' ou ')}.`);
}

function validateGuides(document) {
  if (!Object.hasOwn(document, 'guides')) return;
  const problem = lectureGuidesProblem(document.guides);
  if (problem) throw new LectureFormatError('invalid-guide', ['aula.guides', problem.field].filter(Boolean).join('.'), problem.message);
}

function validateSources(document, ids) {
  if (!Object.hasOwn(document, 'sources')) return;
  requireValue(Array.isArray(document.sources) && document.sources.length > 0, 'invalid-model', 'aula.sources', 'As referências bibliográficas precisam ser uma lista.');
  document.sources.forEach((source, index) => {
    const path = `aula.sources[${index}]`;
    shape(source, ['id', 'title'], path, LECTURE_SOURCE_FIELDS);
    addId(ids, source.id, `${path}.id`);
    for (const field of LECTURE_SOURCE_FIELDS) if (Object.hasOwn(source, field)) text(source[field], `${path}.${field}`, true);
    requireValue(!Object.hasOwn(source, 'link') || isLectureAddress(source.link), 'invalid-link', `${path}.link`, 'Use um endereço HTTP(S). Um DOI é escrito como https://doi.org/….');
  });
}

/** Simulations whose parts are on the slides: each one is in the file once, and the parts refer to it by id. */
function validateSimulations(document, ids) {
  if (!Object.hasOwn(document, 'simulations')) return new Map();
  requireValue(Array.isArray(document.simulations) && document.simulations.length > 0, 'invalid-model', 'aula.simulations', 'As simulações precisam ser uma lista.');
  return new Map(document.simulations.map((simulation, index) => {
    const path = `aula.simulations[${index}]`;
    shape(simulation, ['id', 'app', 'state'], path);
    addId(ids, simulation.id, `${path}.id`);
    const problem = lectureSimulationProblem(simulation);
    if (problem) throw new LectureFormatError('invalid-simulation', `${path}.${problem.name}`, problem.message);
    return [simulation.id, simulation.app];
  }));
}

export function validateLecture(document) {
  shape(document, ['version', 'lang', 'title', 'slides'], 'aula', ['author', 'license', 'theme', 'images', 'numbering', 'sources', 'guides', 'lessonId', 'simulations', 'scriptLock']);
  const { version, lang, title, slides } = document;
  requireValue(version === LECTURE_VERSION, 'unsupported-version', 'aula', `Versão ${String(version)} sem migração disponível.`);
  requireValue(typeof lang === 'string' && LOCALE.test(lang), 'invalid-language', 'aula.lang', 'Informe o idioma, como pt-BR.');
  text(title, 'aula.title', true);
  for (const key of ['author', 'license']) if (Object.hasOwn(document, key)) text(document[key], `aula.${key}`, true);
  requireValue(!Object.hasOwn(document, 'lessonId') || (typeof document.lessonId === 'string' && /^[0-9a-f]{32}$/.test(document.lessonId)), 'invalid-id', 'aula.lessonId',
    'O identificador da aula tem 32 algarismos hexadecimais, e é criado pelo editor.');
  requireValue(Array.isArray(slides) && slides.length > 0, 'empty-lesson', 'aula.slides', 'A aula precisa de ao menos um slide.');
  const ids = new Set();
  const images = validateImages(document, ids);
  validateTheme(document, 'aula', images);
  validateNumbering(document);
  validateGuides(document);
  validateSources(document, ids);
  const simulations = validateSimulations(document, ids);
  const references = [], parts = [], drawings = [];
  for (const [index, slide] of slides.entries()) {
    const path = `aula.slides[${index}]`;
    shape(slide, ['id', 'title', 'objects'], path, ['theme', 'layout', 'titleLayout', 'titleAttrs', 'section', 'skip', 'narration']);
    requireValue(!Object.hasOwn(slide, 'skip') || slide.skip === true, 'invalid-model', `${path}.skip`, 'Um slide oculto é marcado com true.');
    validateTheme(slide, path, images);
    addId(ids, slide.id, `${path}.id`);
    if (Object.hasOwn(slide, 'section')) {
      shape(slide.section, ['id', 'title'], `${path}.section`);
      addId(ids, slide.section.id, `${path}.section.id`);
      text(slide.section.title, `${path}.section.title`, true);
    }
    validateSlideLayout(slide, path);
    const speech = Object.hasOwn(slide, 'narration') ? lectureNarrationProblem(slide.narration) : null;
    if (speech) throw new LectureFormatError('invalid-narration', `${path}.narration.${speech.name}`, speech.message);
    requireValue(Array.isArray(slide.objects), 'invalid-model', `${path}.objects`, 'Objetos precisam ser uma lista.');
    for (const [at, object] of slide.objects.entries()) {
      const objectPath = `${path}.objects[${at}]`;
      shape(object, ['id', 'content'], objectPath, ['layout', 'area', 'column', 'generated', 'group', 'file', 'show', 'appear']);
      addId(ids, object.id, `${objectPath}.id`);
      validateNode(object.content, BLOCKS, objectPath, { references, ids, parts, drawings });
      requireValue(!Object.hasOwn(object, 'generated') || (object.generated === true && isPlainTextBox(object.content)), 'invalid-model', objectPath,
        'A lista de referências é uma caixa de texto.');
      validateArea(object, objectPath);
      if (Object.hasOwn(object, 'file')) validateFile(object, objectPath);
      validateShow(object, objectPath);
      validateAppear(object, objectPath);
      requireValue(!isLectureShape(object.content) || Object.hasOwn(object, 'layout'), 'invalid-layout', objectPath,
        'Uma forma precisa dos cinco atributos de layout.');
      if (Object.hasOwn(object, 'layout')) validateLayout(object.layout, `${objectPath}.layout`);
      requireValue(!object.layout?.rotation || !isLectureLine(object.content.attrs['data-shape']), 'invalid-layout', objectPath,
        'Uma linha ou seta não tem rotação: mude as suas pontas.');
      const problem = Object.hasOwn(object, 'group') ? lectureGroupProblem(object) : null;
      if (problem) throw new LectureFormatError('invalid-group', `${objectPath}.group`, problem);
    }
  }
  for (const { id, path } of references) requireValue(ids.has(id), 'broken-reference', path, `Referência não encontrada: #${id}.`);
  for (const { id, part, app, path } of parts) {
    requireValue(simulations.has(id), 'broken-reference', `${path}.data-sim`, `Simulação não encontrada: ${id}.`);
    // Each application has parts of its own: the part has to be one of the application of its simulation.
    const offered = lectureSimAppParts(simulations.get(id));
    requireValue(offered.includes(part), 'invalid-simulation', `${path}.data-sim-part`, `As partes deste aplicativo são ${offered.join(', ')}.`);
    // The link, for paper and for when the site does not answer, opens the application of the simulation.
    requireValue(app === simulations.get(id), 'invalid-simulation', `${path}.href`, 'O link da parte é o do aplicativo da simulação.');
  }
  for (const { id, path } of drawings) requireValue(simulations.has(id), 'broken-reference', `${path}.${LECTURE_SIM_DRAWING}`, `Simulação não encontrada: ${id}.`);
  const lock = lectureLockProblem(document);
  if (lock) throw new LectureFormatError('invalid-lock', `aula.${lock.name}`, lock.message);
  keepLectureAudios(document);
  return document;
}

const normalizedText = value => escapeHtml(value.replace(/\r\n?/g, '\n'));

function layoutAttributes(layout) {
  if (!layout) return {};
  const attributes = Object.fromEntries(LECTURE_LAYOUT_FIELDS.map(key => [`data-layout-${key}`, String(layout[key])]));
  if (layout.rotation) attributes['data-layout-rotation'] = String(layout.rotation);
  return attributes;
}

function serializeTitle({ title, titleLayout, titleAttrs }) {
  const attributes = Object.entries({ ...layoutAttributes(titleLayout), ...titleAttrs }).sort(([a], [b]) => a < b ? -1 : 1).map(([name, value]) => ` ${name}="${value}"`).join('');
  return `<h2${attributes}${title.trim() ? '' : ' hidden'}>${normalizedText(title.trim() ? title : '')}</h2>`;
}

/** `part`: the element is of the question itself. `covered`: the file already hides an element around it. */
function serializeNode(node, object, depth, part = isLectureQuestion(node), covered = false) {
  const { tag, attrs, children } = node;
  const extra = layoutAttributes(object?.layout);
  if (object?.area) extra['data-area'] = object.area;
  if (object?.file) Object.assign(extra, { 'data-file': object.file.path, 'data-file-from': object.file.from, 'data-file-hash': object.file.hash });
  if (object?.generated) extra['data-generated'] = 'references';
  if (object?.group) extra['data-group'] = object.group;
  if (object?.show) extra['data-show'] = object.show;
  if (object?.appear) extra['data-appear'] = object.appear;
  if (object?.column !== undefined) extra['data-column'] = String(object.column);
  const attributes = Object.entries(object ? { id: object.id, ...attrs, ...extra } : attrs)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  // An empty area has no text and stays hidden wherever the lesson is read.
  const key = part && isLectureQuestionKey(attrs);
  const hidden = tag === 'aside' || (object && isLecturePlaceholder(object)) || (key && !covered) ? ' hidden' : '';
  const open = `<${tag}${attributes.map(([key, value]) => ` ${key}="${normalizedText(value)}"`).join('')}${hidden}>`;
  if (VOID.has(tag)) return open;
  if ((part || !lectureAcceptsText(tag, attrs)) && tag !== 'pre' && children.length) {
    const indent = '  '.repeat(depth);
    const body = children.map(child => `${indent}  ${serializeNode(child, null, depth + 1, part && isLectureQuestionPart(child, true, tag), covered || key)}`).join('\n');
    return `${open}\n${body}\n${indent}</${tag}>`;
  }
  const body = children.map(child => typeof child === 'string' ? normalizedText(child) : serializeNode(child, null, depth, false)).join('');
  return `${open}${body}</${tag}>`;
}

/** The narration comes last in the slide. It has no id: nothing refers to it. */
function serializeNarration({ narration }) {
  if (!narration) return [];
  const { text, audio, cues } = narration;
  return [`    <aside${cues ? ` data-cues="${cues.join(' ')}"` : ''} data-role="narration" hidden>`, ...(text ? text.split('\n').map(line => `      <p>${normalizedText(line)}</p>`) : []),
    ...(audio ? [`      <audio preload="none" src="${audio}"></audio>`] : []), '    </aside>'];
}

const themeAttributes = theme => LECTURE_THEME_FIELDS.filter(field => theme && Object.hasOwn(theme, field))
  .map(field => ` data-theme-${field}="${normalizedText(String(theme[field]))}"`).join('');

export function serializeLecture(document) {
  validateLecture(document);
  const { version, lang, title, slides, theme, images = [], numbering = {}, sources = [], guides = {}, lessonId, simulations = [], scriptLock: lock } = document;
  const numbers = lectureNumbers(document);
  const stylesheet = lectureThemeStylesheet(document);
  const style = stylesheet && `<style data-eevl-lecture-theme>\n${stylesheet}\n</style>\n`;
  const metadata = ['author', 'license'].filter(key => Object.hasOwn(document, key))
    .map(key => ` data-${key}="${normalizedText(document[key])}"`)
    .concat(Object.keys(LECTURE_NUMBERING).filter(key => numbering[key]).map(key => ` data-number-${key}="${numbering[key]}"`))
    .concat(LECTURE_GUIDE_AXES.filter(axis => guides[axis]).map(axis => ` data-guides-${axis}="${guides[axis].map(writeLectureGuide).join(' ')}"`)).join('');
  const sectionOf = ({ section }) => section ? ` data-section="${section.id}" data-section-title="${normalizedText(section.title)}"` : '';
  const body = slides.map(slide => [
    `  <section${slide.layout ? ` data-layout="${slide.layout}"` : ''}${sectionOf(slide)}${slide.skip ? ' data-skip="true"' : ''} id="${slide.id}"${themeAttributes(slide.theme)}>`, `    ${serializeTitle(slide)}`,
    ...slide.objects.map(object => `    ${serializeNode(resolveLectureObject(object, numbers), object, 2)}`), ...serializeNarration(slide), '  </section>',
  ].join('\n')).concat(sources.map(source =>
    `  <p${LECTURE_SOURCE_FIELDS.filter(field => source[field]).map(field => ` data-${field}="${normalizedText(source[field])}"`).join('')} data-role="source" hidden id="${source.id}"></p>`,
  ), images.map(({ id, src }) =>
    `  <img alt="" data-role="background" hidden id="${id}" src="${normalizedText(src)}">`), simulations.map(({ id, app, state }) =>
    `  <script data-role="simulation" data-sim-app="${app}" id="${id}" type="application/json">${lectureSimulationText(state)}</script>`), lock ? [
    `  <p data-iterations="${lock.iterations}" data-kdf="PBKDF2-SHA-256" data-role="script-lock" data-salt="${lock.salt}" hidden></p>`] : []).join('\n');
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${normalizedText(title)}</title>
${style}</head>
<body>
<main data-eevl-lecture-version="${version}"${lessonId ? ` data-lesson-id="${lessonId}"` : ''} lang="${lang}"${metadata}${themeAttributes(theme)}>
  <h1>${normalizedText(title)}</h1>
${body}
</main>
</body>
</html>
`;
}
