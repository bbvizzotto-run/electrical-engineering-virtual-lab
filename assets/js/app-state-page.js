// State adapter for complete (non-compact) simulator pages. Same versioned JSON and
// URL format as app-state.js; compact layout/parts are not required for persistence.
import {appStateHash, readAppState} from './app-state.js';

/**
 * Register an application's explicit {id, version, check, read, write} contract.
 * check returns validated data, read obtains the current simulation configuration,
 * and write restores it and recalculates. No DOM scraping or result serialization.
 * Call after initializing the default configuration. Use the returned reset()
 * for the application's reset button; false means there is no prepared state.
 */
export async function registerPageState(app, {
  translate = key => key, document = globalThis.document, window = globalThis.window,
} = {}) {
  let prepared = null, turn = 0, initialized = false;
  const embedded = window.parent !== window;
  const setup = embedded && new URLSearchParams(window.location.search).get('setup') === '1';
  const tell = () => {
    if (!setup || !initialized) return;
    let values = null;
    try { values = {version: app.version, state: app.check(app.read())}; } catch { /* invalid inputs cannot be saved */ }
    window.parent.postMessage({eevlLessonApp: {app: app.id, mode: 'state', values}}, '*');
  };
  const note = code => {
    let node = document.getElementById('app-state-note');
    if (!code) { node?.remove(); return; }
    if (!node) {
      node = document.createElement('p');
      node.id = 'app-state-note';
      node.className = 'notice';
      node.setAttribute('role', 'status');
      (document.querySelector('main') ?? document.body).prepend(node);
    }
    node.dataset.i18n = code;
    node.textContent = translate(code);
  };
  const restore = async () => {
    const revision = ++turn;
    let state, message = '';
    try { state = await readAppState(app, window.location.hash); }
    catch (error) { message = error.code === 'STATE_VERSION' ? 'stateVersion' : 'stateInvalid'; }
    if (revision !== turn) return;
    prepared = null;
    if (state) try {
      app.write(state);
      if (revision !== turn) return;
      if (embedded) prepared = app.check(state);
      else message = 'stateOpened';
    } catch { message = 'stateInvalid'; }
    note(message);
    initialized = true;
    tell();
  };
  // Events arrive after the application's own handlers. appstatechange also
  // covers programmatic updates (e.g. loading a project or moving a probe).
  for (const type of ['input', 'change', 'click', 'appstatechange']) document.addEventListener(type, tell);
  window.addEventListener('hashchange', restore);
  await restore();
  return {
    hash: () => appStateHash(app),
    async shareURL() {
      const {short} = appStateHash(app);
      const hash = await short;
      if (!hash) return null;
      const url = new URL(window.location.href);
      url.searchParams.delete('setup');
      url.hash = hash;
      return url;
    },
    reset() {
      if (!prepared) return false;
      app.write(app.check(prepared));
      tell();
      return true;
    },
    changed: tell,
  };
}
