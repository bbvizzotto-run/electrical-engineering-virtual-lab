// Shared startup indicator. Module resource timings are indicative, not proof of execution.
// Apps set data-loading-phase on <html>, followed by data-ready="1" (html or body)
// or data-error. No dependency on app translations, storage or service worker.
export const TEXTS = {
  "pt-BR": {
    "loading": "Carregando {app}…",
    "progress": "Carregando {app}… {done} de {total} arquivos",
    "slow": "A primeira abertura pode demorar em conexões lentas.",
    "error": "Não foi possível carregar {app}.",
    "errorHint": "Verifique a conexão ou recarregue a página. Nenhum dado local será apagado.",
    "reload": "Recarregar",
    "init": "Inicializando {app}…",
    "modules": "módulos JavaScript",
    "translations": "traduções",
    "interface": "interface",
    "editors": "editores de código",
    "storage": "armazenamento",
    "model": "modelo inicial",
    "slowInit": "A inicialização está demorando. Etapa: {phase}.",
    "diagnostic": "Etapa: {phase}. {detail}",
    "timeout": "Tempo limite de carregamento excedido."
  },
  "en": {
    "loading": "Loading {app}…",
    "progress": "Loading {app}… {done} of {total} files",
    "slow": "The first visit may take longer on slow connections.",
    "error": "Could not load {app}.",
    "errorHint": "Check your connection or reload the page. Local data will not be cleared.",
    "reload": "Reload",
    "init": "Initializing {app}…",
    "modules": "JavaScript modules",
    "translations": "translations",
    "interface": "interface",
    "editors": "code editors",
    "storage": "storage",
    "model": "initial model",
    "slowInit": "Initialization is taking longer than expected. Stage: {phase}.",
    "diagnostic": "Stage: {phase}. {detail}",
    "timeout": "Startup timed out."
  },
  "es": {
    "loading": "Cargando {app}…",
    "progress": "Cargando {app}… {done} de {total} archivos",
    "slow": "La primera visita puede tardar más con conexiones lentas.",
    "error": "No se pudo cargar {app}.",
    "errorHint": "Compruebe la conexión o recargue la página. No se borrarán datos locales.",
    "reload": "Recargar",
    "init": "Inicializando {app}…",
    "modules": "módulos JavaScript",
    "translations": "traducciones",
    "interface": "interfaz",
    "editors": "editores de código",
    "storage": "almacenamiento",
    "model": "modelo inicial",
    "slowInit": "La inicialización está tardando. Etapa: {phase}.",
    "diagnostic": "Etapa: {phase}. {detail}",
    "timeout": "Se agotó el tiempo de carga."
  }
};
export const SLOW_AFTER_MS = 8000;
export const STALL_AFTER_MS = 120000;
export const MAX_STARTUP_MS = 600000;

/** Idioma salvo (`eevl-language`) se for um dos suportados; senão o do navegador; senão pt-BR. */
export function pickLanguage(saved, browser) {
  for (const raw of [saved, browser]) {
    const l = String(raw ?? '').toLowerCase();
    if (l.startsWith('pt')) return 'pt-BR';
    if (l.startsWith('es')) return 'es';
    if (l.startsWith('en')) return 'en';
  }
  return 'pt-BR';
}

const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

/** Download progress is separate from app initialization; neither implies readiness. */
export function loadingMessage(lang, {state = 'loading', app = '', done = 0, total = 0, slow = false, phase = 'modules', detail = '', timedOut = false} = {}) {
  const t = TEXTS[lang] ?? TEXTS['pt-BR'], vars = {app, done, total, phase: t[phase] ?? phase};
  if (state === 'error') return {text: fill(t.error, vars), hint: [fill(t.diagnostic, {...vars, detail: timedOut ? t.timeout : detail}), t.errorHint].join(' '), reload: t.reload};
  if (phase !== 'modules') return {text: fill(t.init, vars) + ' (' + vars.phase + ')', hint: slow ? fill(t.slowInit, vars) : '', reload: ''};
  return {text: fill(total > 0 && done > 0 ? t.progress : t.loading, vars), hint: slow ? t.slow : '', reload: ''};
}

export function initPageLoading({doc = globalThis.document, win = globalThis.window, storage, now = () => Date.now(), stallMs = STALL_AFTER_MS, maxMs = MAX_STARTUP_MS} = {}) {
  const box = doc?.getElementById?.('eevl-loading');
  if (!box) return null;
  const root = doc.documentElement, app = box.dataset.app || doc.title || 'EEVL';
  let saved = null;
  try { saved = (storage ?? win.localStorage)?.getItem('eevl-language'); } catch { /* storage denied */ }
  const lang = pickLanguage(saved, win.navigator?.language);
  const text = box.querySelector('.eevl-loading-text'), hint = box.querySelector('.eevl-loading-hint'), fillBar = box.querySelector('.eevl-loading-fill'), reload = box.querySelector('.eevl-loading-reload');
  const scripts = [...doc.querySelectorAll('script[type="module"][src]')].filter(s => !s.hasAttribute('data-loader'));
  const expected = new Set([...doc.querySelectorAll('link[rel="modulepreload"]')].map(l => l.href));
  for (const s of scripts) expected.add(s.src);
  const total = expected.size, seen = new Set(), started = now();
  let lastProgress = started, phase = root.dataset.loadingPhase || 'modules';
  let finished = false, failure = null, timer = null, observer = null, mutations = null;
  const messageOf = value => String(value?.message ?? value ?? '').slice(0, 300);

  const paint = () => {
    const state = failure ? 'error' : 'loading';
    const m = loadingMessage(lang, {state, app, done: seen.size, total, phase, slow: now() - started >= SLOW_AFTER_MS, ...failure});
    text.textContent = m.text; hint.textContent = m.hint;
    reload.hidden = !m.reload; reload.textContent = m.reload;
    if (!failure && phase === 'modules' && total) {
      box.dataset.determinate = ''; fillBar.style.width = `${Math.min(100, Math.round(100 * seen.size / total))}%`;
    } else { delete box.dataset.determinate; fillBar.style.width = ''; }
    box.dataset.phase = phase; box.dataset.state = state;
  };
  const stop = () => {
    finished = true; clearInterval(timer); observer?.disconnect(); mutations?.disconnect();
    win.removeEventListener?.('error', onError, true);
    win.removeEventListener?.('unhandledrejection', onRejection);
    for (const s of scripts) s.removeEventListener?.('error', onModuleError);
  };
  const fail = (detail, timedOut = false) => {
    if (finished || failure) return;
    failure = {detail: messageOf(detail), timedOut};
    clearInterval(timer); observer?.disconnect();
    box.hidden = false; box.setAttribute('role', 'alert'); paint();
    // Retain the ready observer: a slow or noncritical operation may still finish.
  };
  function onModuleError(event) { fail(event?.target?.src || 'Module load failed'); }
  function onError(event) {
    if (event.message || event.error) fail(event.error ?? event.message);
    else if (expected.has(event.target?.src) || expected.has(event.target?.href)) fail(event.target.src || event.target.href);
  }
  function onRejection(event) { fail(event.reason); }
  const check = () => {
    if (finished) return true;
    const next = root.dataset.loadingPhase || (total && seen.size === total ? 'interface' : 'modules');
    if (next !== phase) { phase = next; lastProgress = now(); }
    if (root.dataset.error) { fail(root.dataset.error); return false; }
    if (root.dataset.ready || doc.body?.dataset?.ready) { stop(); box.hidden = true; box.remove(); return true; }
    if (!failure && (now() - lastProgress >= stallMs || now() - started >= maxMs)) fail('', true);
    paint(); return false;
  };

  reload.addEventListener('click', () => win.location.reload());
  win.addEventListener?.('error', onError, true);
  win.addEventListener?.('unhandledrejection', onRejection);
  if (typeof win.PerformanceObserver === 'function') {
    const count = entries => {
      if (finished) return;
      const previous = seen.size;
      for (const e of entries) if (expected.has(e.name)) seen.add(e.name);
      if (seen.size !== previous && phase === 'modules') lastProgress = now();
      check();
    };
    try { observer = new win.PerformanceObserver(list => count(list.getEntries())); observer.observe({type: 'resource', buffered: true}); } catch { observer = null; }
  }
  if (typeof win.MutationObserver === 'function') {
    mutations = new win.MutationObserver(check);
    mutations.observe(root, {attributes: true, attributeFilter: ['data-ready', 'data-error', 'data-loading-phase']});
    if (doc.body) mutations.observe(doc.body, {attributes: true, attributeFilter: ['data-ready']});
  }
  for (const s of scripts) s.addEventListener('error', onModuleError);
  if (!check() && !failure) timer = setInterval(check, 1000);
  return {box, lang, total, get done() { return seen.size; }, stop};
}

if (typeof document !== 'undefined') initPageLoading();
