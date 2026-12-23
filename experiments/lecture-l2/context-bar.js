// Bar above the slide with what belongs to the selected object, as the properties bar of the EEVL Canvas: each button shows the
// present value by a drawing and opens the others, also drawn. The properties at the side keep the same fields, and more.
import { LECTURE_CODE_LANGUAGES } from '../../assets/js/lecture/code.js';
import { LECTURE_FILL_COLORS } from '../../assets/js/lecture/fill.js';
import { LECTURE_FONT_KEYS } from '../../assets/js/lecture/font.js';
import { lectureAlignOf, lectureFontOf } from '../../assets/js/lecture/rich-text.js';
import { isLectureLine, LECTURE_SHAPE_DEFAULTS, LECTURE_SHAPE_OPTIONS } from '../../assets/js/lecture/shape.js';
import { strokeIcon } from '../../assets/js/ui/icons.js?v=1.1.183';
import { makeElement } from './canvas.js';
import { closeFloating, isFloatingOf, openFloating } from './floating.js';
import { createAlignChoice, createFontChoice } from './font-choice.js';
import { LECTURE_STROKE_WIDTHS, shapeSample } from './shape-panel.js';

const ORDER = Object.freeze(['front', 'forward', 'backward', 'back']);
const OPACITIES = Object.freeze(['1', '0.75', '0.5', '0.25']);
const CUSTOM = '#d9480f';

/**
 * `colorOf(name)` is a color of the theme of the slide. `actions`: shape(name, value), font(key, value), align(value),
 * language(value), order(where) and crop().
 */
export function createContextBar({ bar, label, colorOf, actions }) {
  const group = (name, ...items) => {
    const element = makeElement('div', 'context-group');
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', name);
    element.append(...items);
    return element;
  };
  const button = (context, title, ...content) => {
    const element = makeElement('button');
    element.type = 'button';
    element.dataset.context = context;
    element.title = title;
    element.setAttribute('aria-label', title);
    element.append(...content);
    return element;
  };
  const swatch = value => {
    const element = makeElement('span', `context-swatch${value === 'none' ? ' is-none' : ''}`);
    if (value !== 'none') element.style.setProperty('background-color', value[0] === '#' ? value : colorOf(value));
    return element;
  };

  /** A button that opens its options. `choices` are [value, title, drawing]. */
  function menu(context, title, shown, now, choices, choose, extra = []) {
    const opener = button(context, title, shown);
    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');
    const pick = value => {
      closeFloating();
      choose(value);
      bar.querySelector(`[data-context="${context}"]`)?.focus();
    };
    opener.addEventListener('click', () => {
      if (isFloatingOf(opener)) { closeFloating(); return; }
      const items = choices.map(([value, name, drawing]) => {
        const item = button(context, name, drawing);
        delete item.dataset.context;
        item.dataset.value = value;
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', String(value === now));
        item.tabIndex = -1;
        item.addEventListener('click', () => pick(value));
        return item;
      });
      const row = makeElement('div', 'context-choices');
      row.append(...items);
      openFloating({ anchor: opener, title, className: 'context-menu', content: [row, ...extra.map(make => make(pick))],
        buttons: items, first: items.find(item => item.getAttribute('aria-checked') === 'true') ?? items[0] });
    });
    return opener;
  }

  function color(name, value) {
    const title = label(`shape-${name}`);
    const choices = [...(name === 'fill' ? [['none', label('shape-none'), swatch('none')]] : []),
      ...LECTURE_FILL_COLORS.map(id => [id, label(`theme-${id}`), swatch(id)])];
    const free = pick => {
      const field = makeElement('label', 'context-free', label('shape-custom'));
      const input = makeElement('input');
      input.type = 'color';
      input.value = value[0] === '#' ? value.toLowerCase() : CUSTOM;
      input.addEventListener('change', () => pick(input.value));
      field.append(input);
      return field;
    };
    // The line color is a frame, and the fill a full square.
    const shown = makeElement('span', `context-color is-${name}`);
    shown.append(swatch(value));
    return menu(name, title, shown, value, choices, chosen => actions.shape(name, chosen), [free]);
  }

  function shapeTools(attrs) {
    const read = name => attrs[`data-${name}`] ?? LECTURE_SHAPE_DEFAULTS[name];
    const shape = attrs['data-shape'];
    const line = isLectureLine(shape);
    const drawn = (name, values, title) => menu(name, label(`shape-${name}`), shapeSample(name, read(name)), read(name),
      values.map(value => [value, title(value), shapeSample(name, value)]), value => actions.shape(name, value));
    const items = [color('stroke', read('stroke')), ...(line ? [] : [color('fill', read('fill'))]),
      drawn('stroke-width', LECTURE_STROKE_WIDTHS, value => `${label('shape-stroke-width')}: ${value}`),
      drawn('stroke-style', LECTURE_SHAPE_OPTIONS['stroke-style'].filter(id => !line || id !== 'none'), value => label(`stroke-style-${value}`))];
    if (shape === 'arrow') for (const name of ['arrow-start', 'arrow-end']) items.push(drawn(name, LECTURE_SHAPE_OPTIONS[name], value => label(`end-${value}`)));
    const percent = value => `${Math.round(value * 100)}%`;
    items.push(menu('opacity', label('shape-opacity'), makeElement('span', 'context-text', percent(read('opacity'))), read('opacity'),
      OPACITIES.map(value => [value, percent(value), makeElement('span', 'context-text', percent(value))]), value => actions.shape('opacity', value)));
    return group(label('format'), ...items);
  }

  function textTools(content, alignment) {
    const fonts = createFontChoice({ label, onChoose: actions.font });
    fonts.show(Object.fromEntries(LECTURE_FONT_KEYS.map(key => [key, lectureFontOf(content, key)])));
    // The same lists and buttons of the properties, under other names.
    for (const select of fonts.elements) { select.dataset.context = select.dataset.fontChoice; delete select.dataset.fontChoice; }
    const sides = createAlignChoice({ label, onChoose: actions.align });
    const now = lectureAlignOf(content);
    sides.show(now === undefined ? alignment : now);
    for (const item of sides.elements) { item.dataset.context = `align-${item.dataset.alignChoice}`; delete item.dataset.alignChoice; }
    return group(label('format'), ...fonts.elements, ...sides.elements);
  }

  function codeTools(language) {
    const select = makeElement('select');
    select.dataset.context = 'language';
    select.title = label('code-language');
    select.setAttribute('aria-label', select.title);
    for (const [value, name] of [['', label('code-plain')], ...Object.entries(LECTURE_CODE_LANGUAGES)]) select.add(new Option(name, value, false, value === language));
    select.addEventListener('change', () => { actions.language(select.value); bar.querySelector('[data-context="language"]')?.focus(); });
    return group(label('code-language'), select);
  }

  function orderTools(possible) {
    return group(label('layer'), ...ORDER.map(where => {
      const item = button(`order-${where}`, label(`menu-${where}`), strokeIcon(`layer-${where}`, { className: 'tool-icon' }));
      item.disabled = !possible[where];
      item.addEventListener('click', () => {
        actions.order(where);
        bar.querySelector(`[data-context="order-${where}"]:not(:disabled)`)?.focus();
      });
      return item;
    }));
  }

  return {
    /**
     * What is selected: { attrs } of a shape, { text, alignment } of what takes a font, { language } of a code, `crop` for an image
     * and `order` ({ front, forward, backward, back }) for objects. Nothing shows the hint.
     */
    show({ attrs, text, alignment, language, crop, order } = {}) {
      const groups = [];
      if (attrs) groups.push(shapeTools(attrs));
      if (text) groups.push(textTools(text, alignment));
      if (language !== undefined) groups.push(codeTools(language));
      if (crop) {
        const item = button('crop', label('crop-open'), strokeIcon('crop', { className: 'tool-icon' }), label('crop'));
        item.addEventListener('click', actions.crop);
        groups.push(group(label('crop'), item));
      }
      if (order) groups.push(orderTools(order));
      if (!groups.length) groups.push(makeElement('p', 'hint', label('selection-hint')));
      bar.replaceChildren(...groups);
    },
  };
}
