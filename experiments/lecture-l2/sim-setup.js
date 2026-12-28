import { LECTURE_SIM_APPS, LECTURE_SIM_APP_TITLES, lectureSimulationProblem } from '../../assets/js/lecture/sim.js';
import { makeElement } from './canvas.js';
import { previewSite } from './presentation.js';

const get = id => document.getElementById(id);

/**
 * The teacher prepares where a simulation of the lesson starts: the whole application runs in the dialog (setup=1), takes the start
 * that the lesson has, and gives back a new one each time the teacher uses Save as the start of the slide in it. The start is the
 * same for every part of the simulation, on any slide. See docs/LESSON-START.md.
 */
export function createSimSetup({ label, lessonLanguage }) {
  const dialog = get('sim-setup');
  const [place, status] = ['sim-setup-place', 'sim-setup-status'].map(get);
  let frame = null, simulation = null, saved = null, count = 0;
  // The texts name the application of the simulation (EEVL FastSim, EEVL Scripts).
  const say = key => label(key).replaceAll('{app}', LECTURE_SIM_APP_TITLES[simulation?.app] ?? '');

  window.addEventListener('message', ({ source, data }) => {
    if (!frame || source !== frame.contentWindow || !data || typeof data !== 'object') return;
    if (data.type === 'eevl-lesson-ready') {
      // Only the site of the application gets the model of the teacher.
      frame.contentWindow.postMessage({ type: 'eevl-lesson-start', state: simulation.state }, new URL(previewSite).origin);
      status.textContent = say('sim-setup-ready');
      return;
    }
    if (data.type !== 'eevl-lesson-save') return;
    // What a run leaves without a number (NaN) is written as null, as the file keeps it.
    let state = null;
    try { state = JSON.parse(JSON.stringify(data.state)); } catch { state = null; }
    if (!state || typeof state !== 'object' || lectureSimulationProblem({ app: simulation.app, state })) {
      status.textContent = say('sim-setup-refused');
      return;
    }
    simulation = { ...simulation, state };
    saved?.(state);
    status.textContent = label('sim-setup-saved').replace('{n}', count);
  });

  get('sim-setup-close').addEventListener('click', () => dialog.close());
  // Without the dialog, the application does not go on running.
  dialog.addEventListener('close', () => { if (!dialog.open) { place.replaceChildren(); frame = null; saved = null; } });

  return {
    /** `simulation` is { id, app, state }, shown by `parts` objects. `onSave(state)` gets each start that the teacher saves. */
    open(base, parts, onSave) {
      simulation = structuredClone(base);
      saved = onSave;
      count = parts;
      get('sim-setup-title').textContent = `${label('sim-setup-title')} · ${base.id}`;
      status.textContent = say('sim-setup-opening');
      frame = makeElement('iframe', 'app-frame');
      frame.title = LECTURE_SIM_APP_TITLES[base.app];
      // The application cannot replace the editor. It keeps its own storage, downloads and full screen.
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
      frame.allow = 'fullscreen';
      frame.src = `${previewSite}${LECTURE_SIM_APPS[base.app]}?lesson=1&lang=${encodeURIComponent(lessonLanguage())}&theme=light&setup=1`;
      place.replaceChildren(frame);
      dialog.showModal();
    },
  };
}
