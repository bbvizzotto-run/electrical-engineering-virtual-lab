import {
  isLectureSimDrawing, isLectureSimPart, LECTURE_SIM_DRAWING, LECTURE_SIM_DRAWN_APPS, lectureSimAppParts, lectureSimDrawingContent, lectureSimLink, lectureSimPartContent, lectureSimPartOfDrawing, lectureSimParts,
  lectureSimulationOf, lectureSimVars,
} from '../../assets/js/lecture/sim.js';
import { openContextMenu } from '../../assets/js/ui/context-menu.js?v=1.1.183';
import { makeElement } from './canvas.js';

/** Names of the rows of the workspace that a start has. */
const rowsOf = state => Array.isArray(state?.workspace) ? [...new Set(state.workspace.map(row => row?.name).filter(name => typeof name === 'string' && /^[^\s,]{1,120}$/.test(name)))] : [];
const figuresOf = state => Array.isArray(state?.figures?.figures) ? state.figures.figures.length : 0;
/** An object on any slide: the lesson may change while the drawing of a circuit is made. */
const objectIn = (draft, id) => draft.slides.flatMap(({ objects }) => objects).find(object => object.id === id);

/**
 * Properties of a part of a simulation: which part it shows (the circuit, a figure, the workspace and its rows, the parameters), where
 * the simulation starts, and more parts of the same simulation. `lesson()` is the lesson; `edit(operation, options)` and
 * `changeObject(draft, id)` are the editor's; `add(content, near)` puts a new part on the current slide beside the object `near`;
 * `setup(simulation, parts, onSave)` opens the dialog of the start. `draw(simulation)` gives the drawing of its circuit, the src of an SVG
 * image; `status(key, error)` writes in the status line of the editor. The part of the circuit can become that drawing, and back.
 */
export function createSimPanel({ label, lesson, edit, changeObject, add, setup, endGroup, draw, status }) {
  const say = (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), label(key));
  // A part of another application, without a text of the editor, goes by its own name.
  const partLabel = name => { try { return label(`sim-part-${name}`) || name; } catch { return name; } };

  function change(id, operation) {
    endGroup();
    edit(draft => operation(changeObject(draft, id).content.attrs));
  }

  function panel(host, object) {
    const { attrs } = object.content;
    const id = attrs['data-sim'], part = attrs['data-sim-part'];
    const simulation = lectureSimulationOf(lesson(), id);
    const parts = lectureSimParts(lesson(), id).length;
    const figures = figuresOf(simulation?.state);
    host.append(makeElement('p', 'hint', say('sim-parts', { id, n: parts })));

    const choice = makeElement('label');
    const select = makeElement('select');
    select.dataset.simPart = '';
    // The parts that the application of the simulation offers.
    select.append(...lectureSimAppParts(simulation?.app).map(name => {
      const option = makeElement('option', '', partLabel(name));
      option.value = name;
      option.selected = name === part;
      return option;
    }));
    select.addEventListener('change', () => change(object.id, own => {
      own['data-sim-part'] = select.value;
      delete own['data-sim-vars'];
      if (select.value === 'figure') own['data-sim-figure'] = '1';
      else delete own['data-sim-figure'];
    }));
    choice.append(makeElement('span', '', label('sim-part')), select);
    host.append(choice);

    if (part === 'figure') {
      const field = makeElement('label');
      const number = makeElement('input');
      number.type = 'number';
      number.min = '1';
      number.max = String(Math.max(1, Math.min(99, figures || 99)));
      number.step = '1';
      number.dataset.simFigure = '';
      number.value = attrs['data-sim-figure'] ?? '1';
      number.addEventListener('change', () => {
        const value = number.valueAsNumber;
        if (!Number.isInteger(value) || value < 1 || value > 99) { number.value = attrs['data-sim-figure'] ?? '1'; return; }
        change(object.id, own => { own['data-sim-figure'] = String(value); });
      });
      field.append(makeElement('span', '', label('sim-figure')), number);
      host.append(field);
      if (figures) host.append(makeElement('p', 'hint', say('sim-figures', { n: figures })));
    }

    if (part === 'workspace') {
      const chosen = lectureSimVars(attrs);
      // A row that the start no longer has stays in the list while the part asks for it.
      const names = [...new Set([...rowsOf(simulation?.state), ...(chosen ?? [])])];
      if (!names.length) host.append(makeElement('p', 'hint', label('sim-no-vars')));
      else {
        const box = makeElement('fieldset', 'sim-vars');
        box.append(makeElement('legend', '', label('sim-vars')));
        const checks = names.map(name => {
          const line = makeElement('label', 'check');
          const check = makeElement('input');
          check.type = 'checkbox';
          check.value = name;
          check.dataset.simVar = name;
          check.checked = !chosen || chosen.includes(name);
          line.append(check, name);
          box.append(line);
          return check;
        });
        // The part shows at least one row.
        const guard = () => { const on = checks.filter(check => check.checked); for (const check of checks) check.disabled = on.length === 1 && check.checked; };
        guard();
        for (const check of checks) check.addEventListener('change', () => {
          guard();
          const on = checks.filter(item => item.checked).map(item => item.value);
          change(object.id, own => {
            // All the rows of the start, as when the part has none: the list follows the start.
            if (on.length === checks.length && rowsOf(simulation?.state).every(name => on.includes(name))) delete own['data-sim-vars'];
            else own['data-sim-vars'] = on.join(' ');
          });
        });
        host.append(box);
      }
    }

    if (!figures) host.append(makeElement('p', 'hint', label('sim-no-figures')));
    const actions = makeElement('div', 'theme-actions');
    const prepare = makeElement('button', '', label('sim-setup'));
    prepare.type = 'button';
    prepare.dataset.simSetup = '';
    prepare.disabled = !simulation;
    prepare.addEventListener('click', () => {
      endGroup();
      const group = `sim-setup:${id}:${Date.now()}`;
      // Every save in the dialog is one step of the history.
      setup(simulation, parts, state => edit(draft => { lectureSimulationOf(draft, id).state = state; }, { group }));
    });
    const more = makeElement('button', '', label('sim-add'));
    more.type = 'button';
    more.dataset.simAdd = '';
    more.addEventListener('click', () => {
      const box = more.getBoundingClientRect();
      const used = new Set(lectureSimParts(lesson(), id).filter(({ object: { content } }) => content.attrs['data-sim-part'] === 'figure').map(({ object: { content } }) => content.attrs['data-sim-figure'] ?? '1'));
      // The next figure that no part shows yet.
      let figure = 1;
      while (used.has(String(figure)) && figure < Math.max(figures, 1)) figure++;
      openContextMenu({ x: box.x, y: box.bottom, label: label('sim-add'), items: lectureSimAppParts(simulation?.app).map(name => ({
        id: `sim-add-${name}`, label: partLabel(name),
        run: () => add(lectureSimPartContent(id, name, { app: simulation?.app, title: lectureSimLink(object.content).children.join(''), figure: name === 'figure' ? figure : undefined }), object.id),
      })) });
    });
    actions.append(prepare, more);
    host.append(actions, makeElement('p', 'hint', label('sim-add-hint')));

    // Only a circuit of an application that draws it (FastSim) can become its drawing.
    if (part !== 'circuit' || !LECTURE_SIM_DRAWN_APPS.includes(simulation?.app)) return;
    const swap = makeElement('button', '', label('sim-to-drawing'));
    swap.type = 'button';
    swap.dataset.simToDrawing = '';
    swap.disabled = !simulation;
    swap.addEventListener('click', async () => {
      const { model } = simulation.state;
      // The lesson that asked for the drawing: another lesson opened meanwhile may have the same ids.
      const asked = lesson().lessonId;
      swap.disabled = true;
      status('sim-drawing-busy');
      let src;
      try { src = await draw(simulation); } catch (error) {
        swap.disabled = false;
        status('sim-drawing-error', error?.code === 'file-empty' ? { message: label('file-empty') } : error ?? {});
        return;
      }
      endGroup();
      // One step of the history, in the place of the part, with its id and box. Nothing changes when the part stopped being a circuit,
      // its model changed or another lesson is open now.
      const done = edit(draft => {
        const target = objectIn(draft, object.id);
        if (!target || draft.lessonId !== asked || !isLectureSimPart(target.content) || target.content.attrs['data-sim'] !== id
          || target.content.attrs['data-sim-part'] !== 'circuit' || lectureSimulationOf(draft, id)?.state.model !== model) return;
        target.content = lectureSimDrawingContent(target.content, src, simulation.app);
      });
      if (!done) { swap.disabled = false; status('sim-drawing-error', {}); }
    });
    const drawing = makeElement('div', 'theme-actions');
    drawing.append(swap);
    host.append(drawing, makeElement('p', 'hint', label('sim-to-drawing-hint')));
  }

  /** Properties of the drawing of the circuit of a simulation: it can become the part of the circuit again. */
  function drawingPanel(host, object) {
    const id = object.content.attrs[LECTURE_SIM_DRAWING];
    host.append(makeElement('p', 'hint', say('sim-drawing', { id })));
    const back = makeElement('button', '', label('sim-from-drawing'));
    back.type = 'button';
    back.dataset.simFromDrawing = '';
    back.disabled = !lectureSimulationOf(lesson(), id);
    back.addEventListener('click', () => {
      endGroup();
      edit(draft => {
        const target = objectIn(draft, object.id);
        const simulation = target && isLectureSimDrawing(target.content) && lectureSimulationOf(draft, target.content.attrs[LECTURE_SIM_DRAWING]);
        if (simulation) target.content = lectureSimPartOfDrawing(target.content, simulation.app);
      });
    });
    const actions = makeElement('div', 'theme-actions');
    actions.append(back);
    host.append(actions);
  }

  return { panel, drawingPanel };
}
