// Legacy simulations expose an explicit adapter in their own lexical scope.
// The wrapper is the protocol endpoint: Lecture never reaches into the inner frame.
import {registerPageState} from './app-state-page.js';

export function validateLegacyState(value, schema) {
  function validate(v, rule) {
    if (rule === 'boolean') {
      if (typeof v === 'boolean') return v;
    } else if (Array.isArray(rule)) {
      if (rule.includes(v)) return v;
    } else if (rule.range) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= rule.range[0] && v <= rule.range[1]) return v;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const keys = Object.keys(rule);
      if (Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k)))
        return Object.fromEntries(keys.map(k => [k, validate(v[k], rule[k])]));
    }
    throw new RangeError('Invalid simulator state');
  }
  return validate(value, schema);
}

export function connectLegacyState(frame, id, translate) {
  if (!frame) return;
  let connected = false;
  async function connect() {
    const child = frame.contentWindow;
    const adapter = child?.eevlLegacyState;
    if (!adapter || connected) return;
    connected = true;
    const protocol = {
      id, version: 1, read: () => adapter.read(),
      check: state => {
        const clean = validateLegacyState(state, adapter.schema);
        if (adapter.valid && !adapter.valid(clean)) throw new RangeError('Invalid simulator state');
        return clean;
      },
      write: state => adapter.write(state),
    };
    const portable = await registerPageState(protocol, {translate});
    const changed = () => queueMicrotask(portable.changed);
    for (const name of ['input', 'change', 'click', 'keydown', 'appstatechange'])
      child.document.addEventListener(name, changed, true);
    child.addEventListener('hashchange', changed);
    if (adapter.reset) child.document.addEventListener('click', event => {
      if (event.target.closest(adapter.reset) && portable.reset()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    // Every prepared app has a reset, even if the original has no reset control.
    if (window.parent !== window && location.hash.startsWith('#lecture-state=')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button';
      button.dataset.i18n = 'reset';
      button.textContent = translate('reset');
      button.addEventListener('click', () => portable.reset());
      document.querySelector('.sim-header')?.append(button);
    }
  }
  frame.addEventListener('load', connect);
  connect();
}
