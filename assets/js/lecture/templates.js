// Slides to start from. The texts are in the language of the lesson, and tell what to write in each place.
// Positions are in the area below the title: 874 units wide, about 390 high.
import { nextLectureId } from './editor-state.js';

const node = (tag, children = [], attrs = {}) => ({ tag, attrs, children: [children].flat() });
const list = (tag, items) => node(tag, items.map(item => node('li', item)));
const math = latex => node('code', latex, { 'data-math': 'display' });
const at = (x, y, width, height, layer = 0) => ({ layout: { x, y, width, height, layer } });
const READING = { show: 'reading' };

/** `text(pt, en, es)` picks the text. Each object is [id prefix, content, { layout, show }]. */
const TEMPLATES = {
  cover: text => [text('Título da aula', 'Lesson title', 'Título de la clase'), [
    ['subtitulo', node('h3', text('Uma frase sobre o que será visto', 'One sentence about what comes next', 'Una frase sobre lo que se verá')), at(0, 110, 874, 60)],
    ['autoria', node('p', text('Professor · Disciplina · Data', 'Teacher · Course · Date', 'Profesor · Asignatura · Fecha')), at(0, 180, 874, 50)],
  ]],
  topics: text => [text('Tópicos', 'Topics', 'Temas'), [
    ['topicos', list('ul', [text('Primeira ideia', 'First idea', 'Primera idea'), text('Segunda ideia', 'Second idea', 'Segunda idea'), text('Terceira ideia', 'Third idea', 'Tercera idea')]), { show: 'slides' }],
    ['leitura', node('p', text('Explique aqui as ideias em texto corrido. Este parágrafo só aparece no modo leitura.', 'Explain the ideas here as continuous text. This paragraph only appears in the reading mode.', 'Explique aquí las ideas en texto continuo. Este párrafo solo aparece en el modo lectura.')), READING],
  ]],
  columns: text => [text('Dois lados', 'Two sides', 'Dos lados'), [
    ['lado', node('h3', text('Lado A', 'Side A', 'Lado A')), at(0, 0, 420, 44)],
    ['texto', node('p', text('Descreva o primeiro caso.', 'Describe the first case.', 'Describa el primer caso.')), at(0, 50, 420, 300)],
    ['lado', node('h3', text('Lado B', 'Side B', 'Lado B')), at(454, 0, 420, 44)],
    ['texto', node('p', text('Descreva o segundo caso.', 'Describe the second case.', 'Describa el segundo caso.')), at(454, 50, 420, 300)],
  ]],
  table: text => [text('Comparação', 'Comparison', 'Comparación'), [
    ['tabela', node('table', [
      node('thead', node('tr', ['', text('Opção A', 'Option A', 'Opción A'), text('Opção B', 'Option B', 'Opción B')].map(name => node('th', name || text('Critério', 'Criterion', 'Criterio'), { scope: 'col' })))),
      node('tbody', [1, 2, 3].map(number => node('tr', [node('th', `${text('Critério', 'Criterion', 'Criterio')} ${number}`, { scope: 'row' }), node('td', '…'), node('td', '…')]))),
    ])],
    ['conclusao', node('p', text('O que a comparação mostra.', 'What the comparison shows.', 'Lo que muestra la comparación.'))],
  ]],
  equation: text => [text('Equação', 'Equation', 'Ecuación'), [
    ['contexto', node('p', text('De onde vem e para que serve.', 'Where it comes from and what it is for.', 'De dónde viene y para qué sirve.'))],
    ['equacao', node('p', math('H(X) = -\\sum_{i=1}^{K} p_i \\log_2 p_i'))],
    ['simbolos', list('ul', [text('Primeiro símbolo e sua unidade', 'First symbol and its unit', 'Primer símbolo y su unidad'), text('Segundo símbolo e sua unidade', 'Second symbol and its unit', 'Segundo símbolo y su unidad')])],
  ]],
  steps: text => [text('Passo a passo', 'Step by step', 'Paso a paso'), [
    ['contexto', node('p', text('O que este processo faz.', 'What this process does.', 'Qué hace este proceso.'))],
    ...[1, 2, 3].map(number => ['etapa', node('div', `${number}. ${text('Etapa', 'Step', 'Etapa')}`, { 'data-shape': 'box' }), at((number - 1) * 317, 120, 240, 110)]),
    ...[1, 2].map(number => ['seta', node('div', [], { 'data-shape': 'arrow' }), at((number - 1) * 317 + 248, 167, 61, 16)]),
  ]],
  code: text => [text('Código comentado', 'Commented code', 'Código comentado'), [
    ['codigo', node('pre', node('code', text('para cada símbolo:\n    some a frequência\nmonte a árvore', 'for each symbol:\n    add the frequency\nbuild the tree', 'para cada símbolo:\n    sume la frecuencia\narme el árbol'))), at(0, 0, 520, 300)],
    ['comentario', list('ul', [text('O que esta parte faz', 'What this part does', 'Qué hace esta parte'), text('Onde é fácil errar', 'Where mistakes are common', 'Dónde es fácil equivocarse')]), at(550, 0, 324, 300)],
  ]],
  exercise: text => [text('Exercício', 'Exercise', 'Ejercicio'), [
    ['enunciado', node('p', text('Escreva a pergunta.', 'Write the question.', 'Escriba la pregunta.'))],
    ['alternativas', list('ol', [1, 2, 3, 4].map(number => `${text('Alternativa', 'Alternative', 'Alternativa')} ${number}`))],
    ['resolucao', node('p', [node('strong', text('Resolução.', 'Solution.', 'Resolución.')), text(' Explique o caminho até a resposta. Só aparece no modo leitura.', ' Explain how to get to the answer. It only appears in the reading mode.', ' Explique el camino hasta la respuesta. Solo aparece en el modo lectura.')]), READING],
  ]],
  references: text => [text('Para saber mais', 'Further reading', 'Para saber más'), [
    ['referencias', list('ul', [text('Autor. Título. Ano.', 'Author. Title. Year.', 'Autor. Título. Año.'), text('Autor. Título. Ano.', 'Author. Title. Year.', 'Autor. Título. Año.')])],
  ]],
};
export const LECTURE_TEMPLATES = Object.freeze(Object.keys(TEMPLATES));

/** Slide of a template, with identifiers that are free in the lesson. */
export function lectureTemplateSlide(name, lesson) {
  const index = Math.max(0, ['en', 'es'].indexOf(lesson.lang.split('-')[0]) + 1);
  const [title, objects] = TEMPLATES[name]((...texts) => texts[index]);
  const slide = { id: nextLectureId(lesson, 'slide'), title, objects: [] };
  const draft = { slides: [...lesson.slides, slide] };
  for (const [prefix, content, place = {}] of objects) slide.objects.push({ id: nextLectureId(draft, prefix), content: structuredClone(content), ...place });
  return slide;
}

const prefixOf = id => id.replace(/-\d+$/, '');

export function duplicateLectureObject(object, lesson) {
  const copy = structuredClone(object);
  copy.id = nextLectureId(lesson, prefixOf(object.id));
  // Beside the original, so that both can be seen.
  if (copy.layout) for (const key of ['x', 'y']) copy.layout[key] += 24;
  return copy;
}

export function duplicateLectureSlide(slide, lesson) {
  const copy = structuredClone(slide);
  const draft = { slides: [...lesson.slides, copy] };
  const names = new Map();
  for (const item of [copy, ...copy.objects]) {
    const id = nextLectureId(draft, prefixOf(item.id));
    names.set(item.id, id);
    item.id = id;
  }
  // A link to something of the slide points at the copy.
  const relink = part => {
    if (typeof part === 'string') return;
    const { href } = part.attrs;
    if (part.tag === 'a' && names.has(href?.slice(1)) && href[0] === '#') part.attrs.href = `#${names.get(href.slice(1))}`;
    part.children.forEach(relink);
  };
  copy.objects.forEach(({ content }) => relink(content));
  return copy;
}

/** What `moveLectureObject` can do with an object: order in the text, or layer when it has a position. */
export function lectureObjectOrder(slide, id) {
  const object = slide.objects.find(item => item.id === id);
  const layered = !!object.layout;
  const group = slide.objects.filter(item => item.content.tag !== 'aside' && !!item.layout === layered && (layered || (item.show === 'reading') === (object.show === 'reading')));
  if (layered) group.sort((a, b) => a.layout.layer - b.layout.layer);
  const index = group.indexOf(object);
  return { layered, group, index, back: index > 0, forward: index >= 0 && index < group.length - 1 };
}

/** Back (-1) or forward (1): to the other end of the pile with a position, one place in the text without it. */
export function moveLectureObject(slide, id, direction) {
  const { layered, group, index, back, forward } = lectureObjectOrder(slide, id);
  if (!(direction < 0 ? back : forward)) return;
  const [object] = group.splice(index, 1);
  if (layered) {
    if (direction < 0) group.unshift(object);
    else group.push(object);
    group.forEach((item, layer) => { item.layout.layer = layer; });
    return;
  }
  const neighbor = group[direction < 0 ? index - 1 : index];
  slide.objects.splice(slide.objects.indexOf(object), 1);
  slide.objects.splice(slide.objects.indexOf(neighbor) + (direction < 0 ? 0 : 1), 0, object);
}
