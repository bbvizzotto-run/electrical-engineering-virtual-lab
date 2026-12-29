import {language, setLanguage, t, storage, configureLanguagePicker} from './i18n.js';
import {setupOfflineButton} from './offline.js';
import {setupCiteButton} from './cite-button.js';
import {lessonView} from './lesson-view.js';
export const siteRoot = new URL('../../', import.meta.url);
export let config = {};
const system = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(value) { document.documentElement.dataset.theme = value === 'auto' ? (system.matches ? 'dark' : 'light') : value; }
export function setupTheme() {
  if (lessonView?.theme) { applyTheme(lessonView.theme); return; }
  let theme = storage.get('eevl-theme') || 'auto';
  if (!['auto','light','dark'].includes(theme)) theme = 'auto';
  applyTheme(theme); system.addEventListener('change', () => { if (theme === 'auto') applyTheme(theme); });
  const themePicker = document.querySelector('#theme');
  if (themePicker) { themePicker.value = theme; themePicker.addEventListener('change', e => { theme = e.target.value; storage.set('eevl-theme',theme); applyTheme(theme); }); }
  window.addEventListener('storage', e => {
    if (e.key !== 'eevl-theme' && e.key !== null) return;
    const saved = storage.get('eevl-theme');
    theme = ['auto','light','dark'].includes(saved) ? saved : 'auto';
    if (themePicker) themePicker.value = theme;
    applyTheme(theme);
  });
}
export async function initialize() {
  setupTheme();
  configureLanguagePicker();
  await setLanguage(language);
  document.querySelector('#language')?.addEventListener('change', e => { setLanguage(e.target.value).catch(() => { e.target.value = language; alert(t('loadError')); }); });
  try { const res = await fetch(new URL('data/config.json',siteRoot)); if (res.ok) config = await res.json(); } catch { /* A repository link is optional. */ }
  document.querySelectorAll('[data-repository]').forEach(a => { if (config.repositoryUrl && /^https:\/\/github\.com\//.test(config.repositoryUrl)) { a.href = config.repositoryUrl; a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.hidden = true; });
  // An update reloads the page, which would lose what was done during the lesson.
  if (!lessonView) registerPWA();
  setupOfflineButton();
  setupCiteButton({before: document.querySelector('.offline-button') || document.querySelector('#language')}).catch(() => {});
}
export async function registerPWA() {
  if (!('serviceWorker' in navigator)) return;
  // A page inside another one (an application in a slide of the Lecture) leaves the worker to the page that holds it.
  if (globalThis.top && globalThis.top !== globalThis) return;
  // The pages come from the network first, so a new worker has nothing to teach the page that is open: it takes over by itself, and the
  // page is never reloaded behind the person's back, which would lose the work in it. Only when the page has just opened, and
  // nothing was done in it, the new version is loaded at once.
  let touched = false, reloading = false;
  for (const type of ['pointerdown', 'keydown', 'input']) addEventListener(type, () => { touched = true; }, {capture: true, once: true});
  const controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled || reloading || touched || !navigator.serviceWorker.controller) return;
    reloading = true; location.reload();
  });
  try {
    const registration = await navigator.serviceWorker.register(new URL('service-worker.js', siteRoot), {scope: siteRoot.pathname});
    const takeOver = () => registration.waiting?.postMessage({type: 'SKIP_WAITING'});
    if (registration.waiting && navigator.serviceWorker.controller) takeOver();
    registration.addEventListener('updatefound', () => { registration.installing?.addEventListener('statechange', e => { if (e.target.state === 'installed' && navigator.serviceWorker.controller) takeOver(); }); });
  } catch (error) { console.warn('PWA:',error); }
}
