// L11k.0: a lesson inside a SCORM 1.2 activity. Prototype, apart from the product. See docs/EEVL-LECTURE-SCORM.md.

/**
 * Its source goes in the page, before the presentation engine: it must not use anything outside its own body. `rules` is createLectureAnswers().
 *
 * The questions keep their answers in window.localStorage. In a Moodle, every student of the same computer has the same one: the answers of one
 * would open for the other. So, with a session of SCORM, the engine receives another storage, that begins with what the LMS kept for this student and
 * attempt, and whose changes go to the LMS. Without a session nothing changes in the lesson.
 */
export function lectureScorm(window, rules) {
  const { document } = window;
  const main = document.querySelector('main[data-eevl-lecture-version]');
  const key = `eevl-lecture-answers/1/${main.dataset.lessonId}`;
  /** Room of cmi.suspend_data in SCORM 1.2. */
  const ROOM = 4096;

  const notice = document.createElement('div');
  const words = document.createElement('span');
  const retry = document.createElement('button');
  notice.dataset.scormNotice = '';
  notice.setAttribute('role', 'status');
  retry.type = 'button';
  retry.textContent = 'Tentar de novo';
  retry.hidden = true;
  notice.append(words, retry);
  // Through the CSSOM: the policy of the page has no place for another style.
  Object.assign(notice.style, { position: 'fixed', zIndex: 6, top: '8px', right: '8px', maxWidth: 'min(26rem, calc(100vw - 16px))', padding: '6px 12px', borderRadius: '6px', background: '#17365a', color: '#f3f8ff', font: '14px/1.4 system-ui, sans-serif', boxShadow: '0 2px 10px #0006', transition: 'opacity .4s' });
  Object.assign(retry.style, { marginInlineStart: '10px', minHeight: '32px', font: 'inherit' });
  let hiding = 0;
  /** `state` is what a check reads. A failure stays on the screen. */
  function say(state, text) {
    window.clearTimeout(hiding);
    notice.dataset.scormNotice = state;
    notice.style.opacity = 1;
    notice.style.pointerEvents = '';
    words.textContent = text;
    retry.hidden = state !== 'failed';
    if (!['failed', 'lost'].includes(state)) hiding = window.setTimeout(() => { notice.style.opacity = 0; notice.style.pointerEvents = 'none'; }, 6000);
  }
  document.body.append(notice);

  /** The API is in a window above this one, or above the one that opened it. */
  function findApi() {
    for (const start of [window, window.opener]) {
      let place = start;
      for (let step = 0; place && step < 10; step++) {
        try { if (place.API?.LMSInitialize) return [place.API, place]; } catch { break; } // Another site.
        if (place === place.parent) break;
        place = place.parent;
      }
    }
    return [null, null];
  }
  const [api, above] = findApi();
  const yes = value => String(value) === 'true';
  let open = false;
  try { open = !!api && yes(api.LMSInitialize('')); } catch { /* As without one. */ }
  if (!open) {
    say('outside', api ? 'O Moodle não abriu a sessão. A nota não será registrada.' : 'Aula fora do Moodle: a nota não será registrada.');
    return;
  }
  const get = name => String(api.LMSGetValue(name) ?? '');
  /** In review, or without credit, the LMS does not take a grade. */
  const counts = !['review', 'browse'].includes(get('cmi.core.lesson_mode')) && get('cmi.core.credit') !== 'no-credit';

  // Who only looks and leaves did not finish: without this, LMSFinish of Moodle turns "not attempted" into "completed".
  if (counts && ['', 'not attempted'].includes(get('cmi.core.lesson_status'))) { api.LMSSetValue('cmi.core.lesson_status', 'incomplete'); api.LMSSetValue('cmi.core.exit', 'suspend'); }

  // The questions as they are in the file, before the engine changes them.
  const BOXES = ['div', 'ol', 'ul', 'dl', 'dt', 'dd', 'li', 'figure'];
  const nodeOf = element => ({
    tag: element.localName, attrs: Object.fromEntries(element.getAttributeNames().map(name => [name, element.getAttribute(name)])),
    children: [...element.childNodes].filter(child => child.nodeType === 1 || (child.nodeType === 3 && (child.data.trim() || !BOXES.includes(element.localName)))).map(child => (child.nodeType === 1 ? nodeOf(child) : child.data)),
  });
  const questions = [...main.querySelectorAll('[data-role="question"]')].map(element => ({ id: element.id, data: rules.read(nodeOf(element)) }));

  // What the LMS has, or what it did not confirm in this tab, when this is the newer one. `turn` counts the changes: it does not depend on a clock.
  // `run` is of one attempt: what waits in the tab never goes to another.
  const { sessionStorage } = window;
  const backup = `eevl-lecture-scorm/1/${main.dataset.lessonId}/${get('cmi.core.student_id')}`;
  const read = text => {
    try {
      const kept = JSON.parse(text);
      return kept.version === 1 && typeof kept.run === 'string' && Number.isInteger(kept.turn) && kept.answers && typeof kept.answers === 'object' ? kept : null;
    } catch { return null; }
  };
  const forget = () => { try { sessionStorage.removeItem(backup); } catch { /* It was not there. */ } };
  const recorded = read(get('cmi.suspend_data'));
  let pending = null;
  try { pending = read(sessionStorage.getItem(backup)); } catch { /* No storage in this browser. */ }
  // An attempt without anything in the LMS can only be the one of the tab when the LMS never confirmed anything of it.
  if (pending && counts && (recorded ? pending.run !== recorded.run || pending.turn <= recorded.turn : pending.confirmed)) { forget(); pending = null; }
  const newer = !!pending && counts;
  let { run, turn, answers } = newer ? pending : recorded ?? { run: Math.random().toString(36).slice(2, 10), turn: 0, answers: {} };
  let confirmed = !!recorded;
  answers = JSON.stringify(answers);

  /** Prototype of the policy that L11j has to decide: equal weights, and what the screen shows now. */
  function result() {
    const all = JSON.parse(answers);
    const each = questions.map(({ id, data }) => {
      const state = Object.hasOwn(all, id) ? all[id] : null;
      const checked = !!state?.checked;
      return { id, type: data.type, tried: checked || !!state?.done, over: !!state?.done, grade: checked ? rules.check(data, state.answer).grade : 0 };
    });
    return { each, score: Math.round(each.reduce((sum, { grade }) => sum + grade, 0) / Math.max(1, each.length) * 100) / 100, over: each.length > 0 && each.every(({ over }) => over) };
  }

  const started = Date.now();
  const clock = () => {
    const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000)), two = number => String(number).padStart(2, '0');
    return `${String(Math.floor(seconds / 3600)).padStart(4, '0')}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  };
  const TYPES = { choice: 'choice', truefalse: 'true-false', numeric: 'numeric', matching: 'matching' };
  /**
   * LMSCommit, and whether the answer is of the server. When its request fails, or the page is leaving, Moodle (mod/scorm/request.js) sends the data by
   * navigator.sendBeacon, that has no answer, and says "true" all the same: without a network the student would read that the grade is there.
   */
  function commit() {
    const { navigator } = above, own = Object.getOwnPropertyDescriptor(navigator, 'sendBeacon');
    let blind = false;
    try {
      const real = navigator.sendBeacon;
      Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (...args) => { blind = true; return real.apply(navigator, args); } });
      return yes(api.LMSCommit('')) && !blind;
    } finally { if (own) Object.defineProperty(navigator, 'sendBeacon', own); else delete navigator.sendBeacon; }
  }
  let waiting = 0;
  let changed = newer;
  let finished = false;
  let lost = false;
  const keep = () => { try { sessionStorage.setItem(backup, JSON.stringify({ version: 1, run, turn, confirmed, answers: JSON.parse(answers) })); return true; } catch { return false; } };
  const here = () => (keep() ? 'Suas respostas estão guardadas nesta aba.' : 'Suas respostas continuam nesta página.');

  /** Gives everything to the LMS. True only when it has it. */
  function record() {
    const { each, score, over } = result();
    const kept = JSON.stringify({ version: 1, run, turn, answers: JSON.parse(answers) });
    const fits = kept.length <= ROOM;
    const values = [
      // Half of a text is not JSON anymore: what does not fit is not sent, and the student knows.
      ...(fits ? [['cmi.suspend_data', kept]] : []),
      ...(each.some(({ tried }) => tried) ? [['cmi.core.score.min', '0'], ['cmi.core.score.max', '100'], ['cmi.core.score.raw', String(score)]] : []),
      ['cmi.core.lesson_status', over ? 'completed' : 'incomplete'], ['cmi.core.exit', over ? '' : 'suspend'],
      ...each.flatMap(({ id, type, tried, grade }, index) => [[`cmi.interactions.${index}.id`, id], [`cmi.interactions.${index}.type`, TYPES[type] ?? 'fill-in'],
        [`cmi.interactions.${index}.result`, !tried ? 'neutral' : grade >= 99.99 ? 'correct' : grade > 0 ? String(Math.round(grade) / 100) : 'wrong']]),
    ];
    let sent = false;
    try {
      const refused = values.filter(([name, value]) => !yes(api.LMSSetValue(name, value))).map(([name]) => name);
      if (refused.length) window.console.warn('SCORM:', refused.join(', '), api.LMSGetLastError());
      sent = commit() && !refused.length;
    } catch (error) { window.console.warn('SCORM:', error.message); }
    return { sent, fits, score, each };
  }
  /** Whether the server answers, and still knows the student: the page of the lesson itself, asked by the window of the LMS (this one asks for nothing). */
  async function reachable() {
    try {
      const answer = await above.fetch(window.location.href.split('#')[0], { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
      return answer.ok && !answer.redirected;
    } catch { return false; }
  }
  let running = false;
  /**
   * Moodle takes what it could not send as sent, and does not send it again: another LMSCommit says "true" with nothing in it. So nothing is given to it
   * before the server answers. If it is lost even so, only another opening of the activity can record it, from what this tab kept.
   */
  async function send() {
    window.clearTimeout(waiting);
    if (!counts || finished || lost || running || !changed) return;
    running = true;
    const there = await reachable();
    running = false;
    if (finished) return;
    if (!there) {
      say('failed', `O Moodle não respondeu, e a nota não foi registrada. ${here()} Se a sua sessão acabou, entre de novo e reabra a atividade nesta aba.`);
      waiting = window.setTimeout(send, 20000);
      return;
    }
    const { sent, fits, score, each } = record();
    if (!sent) {
      lost = true;
      say('lost', `O Moodle não confirmou o registro. ${here()} Saia da atividade e abra de novo, nesta aba, para registrar.`);
      return;
    }
    changed = false;
    // What the LMS does not have stays in the tab.
    if (fits) { confirmed = true; forget(); }
    const place = `${each.filter(({ tried }) => tried).length} de ${each.length} questões`, grade = String(score).replace('.', ',');
    if (!fits) say('full', `Nota ${grade} registrada (${place}). As respostas são longas demais para o Moodle guardar: ficam só nesta aba.`);
    else say('saved', `Registrado no Moodle: nota ${grade} de 100 (${place}).`);
  }
  function change(text) {
    const before = result();
    answers = text;
    turn += 1;
    changed = true;
    if (counts) keep();
    const after = result();
    window.clearTimeout(waiting);
    // A checked answer goes at once. What is still being written can wait.
    waiting = window.setTimeout(send, before.score !== after.score || before.each.some(({ tried, over }, at) => tried !== after.each[at].tried || over !== after.each[at].over) ? 0 : 1500);
  }
  const others = new Map();
  const storage = {
    getItem: name => (name === key ? answers : others.get(name) ?? null),
    setItem: (name, value) => { if (name === key) change(String(value)); else others.set(name, String(value)); },
    removeItem: name => { if (name === key) change('{}'); else others.delete(name); },
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });

  retry.addEventListener('click', send);
  window.addEventListener('online', send);
  window.addEventListener('pagehide', () => {
    if (finished) return;
    finished = true;
    // Without an answer to wait for: what is on the way stays in the tab, and the next opening compares the two.
    if (counts && changed && !lost) record();
    try { if (counts) api.LMSSetValue('cmi.core.session_time', clock()); api.LMSFinish(''); } catch { /* The window is closing. */ }
  });
  // Back from the memory of the browser: that session is over.
  window.addEventListener('pageshow', event => { if (event.persisted && finished) window.location.reload(); });

  const name = get('cmi.core.student_name');
  if (!counts) say('review', 'Visualização ou revisão: o que você mudar agora não altera a nota.');
  else {
    const { score, each } = result(), tried = each.some(item => item.tried);
    if (newer) send();
    else say('ready', `Conectado ao Moodle${name ? ` como ${name}` : ''}.${tried ? ` Nota até agora: ${String(score).replace('.', ',')} de 100.` : ''}`);
  }
}
