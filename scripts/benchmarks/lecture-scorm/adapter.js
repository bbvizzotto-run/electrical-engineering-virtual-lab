// L11k.0: a lesson inside a SCORM 1.2 activity. Prototype, apart from the product. See docs/EEVL-LECTURE-SCORM.md.

/**
 * Its source goes in the page, before the presentation engine: it must not use anything outside its own body. `rules` is createLectureAnswers().
 *
 * The questions keep their answers in window.localStorage. In a Moodle, every student of the same computer has the same one: the answers of one
 * would open for the other. So, with a session of SCORM, the engine receives another storage, that begins with what the LMS kept for this student and
 * attempt, and whose changes go to the LMS. Inside an LMS that gave no session, that storage lasts as long as the page, and nothing is read from the
 * shared one. Only a page out of an LMS is an ordinary lesson.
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
    if (!['failed', 'lost', 'closed'].includes(state)) hiding = window.setTimeout(() => { notice.style.opacity = 0; notice.style.pointerEvents = 'none'; }, 6000);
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
  const others = new Map();
  /** In the place of localStorage. The key of the answers goes to `changed`, when there is one, and the others stay here. */
  const isolate = (current, changed) => Object.defineProperty(window, 'localStorage', { configurable: true, value: {
    getItem: name => (current && name === key ? current() : others.get(name) ?? null),
    setItem: (name, value) => { if (changed && name === key) changed(String(value)); else others.set(name, String(value)); },
    removeItem: name => { if (changed && name === key) changed('{}'); else others.delete(name); },
  } });
  if (!open) {
    // In a window of something else, or sent by Moodle: other students use this browser with the same localStorage.
    const inside = !!api || window.parent !== window || !!window.opener || window.location.pathname.includes('/pluginfile.php/');
    if (inside) isolate();
    say(inside ? 'closed' : 'outside', inside ? 'O Moodle não abriu a sessão. A nota não será registrada, e as respostas só duram enquanto esta página estiver aberta.' : 'Aula fora do Moodle: a nota não será registrada.');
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
  // SCORM 1.2 gives no name to the activity nor to the attempt. `run` is that name: it goes to the LMS when an attempt opens, before any answer, and what
  // waits in the tab is only used where the LMS gives the same one back. Without it nobody can tell whose answers those are, and they are not kept.
  /** The storage of the tab. A browser that blocks it can refuse even the property: every use is inside a try. */
  const tab = () => window.sessionStorage;
  const student = get('cmi.core.student_id');
  const read = text => {
    try {
      const kept = JSON.parse(text);
      return kept.version === 1 && typeof kept.run === 'string' && Number.isInteger(kept.turn) && kept.answers && typeof kept.answers === 'object' ? kept : null;
    } catch { return null; }
  };
  const recorded = read(get('cmi.suspend_data'));
  const run = recorded?.run ?? Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const backup = `eevl-lecture-scorm/1/${main.dataset.lessonId}/${student}/${run}`;
  const forget = () => { try { tab().removeItem(backup); } catch { /* It was not there. */ } };
  let pending = null;
  try { pending = recorded && student && counts ? read(tab().getItem(backup)) : null; } catch { /* No storage in this browser. */ }
  if (pending && (pending.run !== run || pending.turn <= recorded.turn)) { forget(); pending = null; }
  const newer = !!pending;
  let { turn, answers } = pending ?? recorded ?? { turn: 0, answers: {} };
  /** The LMS has the name of this attempt. */
  let known = !!recorded;
  /** The LMS has a grade of this attempt. From then on zero is a grade too: who starts everything again does not keep the old one there. */
  let graded = get('cmi.core.score.raw') !== '';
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
  let changed = newer || !known;
  let finished = false;
  let lost = false;
  const keep = () => {
    if (!known || !student) return false;
    try { tab().setItem(backup, JSON.stringify({ version: 1, run, turn, answers: JSON.parse(answers) })); return true; } catch { return false; }
  };

  /** Gives everything to the LMS. True only when it has it. */
  function record() {
    const { each, score, over } = result();
    const kept = JSON.stringify({ version: 1, run, turn, answers: JSON.parse(answers) });
    const fits = kept.length <= ROOM;
    const values = [
      // Half of a text is not JSON anymore: what does not fit is not sent, and the student knows. The name of the attempt always goes.
      ...(fits ? [['cmi.suspend_data', kept]] : known ? [] : [['cmi.suspend_data', JSON.stringify({ version: 1, run, turn: 0, answers: {} })]]),
      ...(graded || each.some(({ tried }) => tried) ? [['cmi.core.score.min', '0'], ['cmi.core.score.max', '100'], ['cmi.core.score.raw', String(score)]] : []),
      ['cmi.core.lesson_status', over ? 'completed' : 'incomplete'], ['cmi.core.exit', over ? '' : 'suspend'],
      ...each.flatMap(({ id, type, tried, grade }, index) => [[`cmi.interactions.${index}.id`, id], [`cmi.interactions.${index}.type`, TYPES[type] ?? 'fill-in'],
        [`cmi.interactions.${index}.result`, !tried ? 'neutral' : grade >= 99.99 ? 'correct' : grade > 0 ? String(Math.round(grade) / 100) : 'wrong']]),
    ];
    let sent = false;
    try {
      const refused = values.filter(([name, value]) => !yes(api.LMSSetValue(name, value))).map(([name]) => name);
      if (refused.length) window.console.warn('SCORM:', refused.join(', '), api.LMSGetLastError());
      sent = commit() && !refused.length;
      if (sent && values.some(([name]) => name === 'cmi.core.score.raw')) graded = true;
    } catch (error) { window.console.warn('SCORM:', error.message); }
    return { sent, fits, score, each };
  }
  /**
   * Whether the server answers, and still gives this page: asked by the window of the LMS (this one asks for nothing). It is the best that can be seen
   * from here, and not a proof: the session can end, or be of another student, between this answer and the record.
   */
  async function reachable() {
    const stop = new above.AbortController();
    let timer = 0;
    try {
      const answer = await Promise.race([
        above.fetch(window.location.href.split('#')[0], { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', signal: stop.signal }),
        new Promise((_done, fail) => { timer = window.setTimeout(() => fail(new Error('No answer')), 10000); }),
      ]);
      return answer.ok && !answer.redirected;
    } catch { stop.abort(); return false; } finally { window.clearTimeout(timer); }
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
      say('failed', keep() ? 'O Moodle não respondeu, e a nota não foi registrada. Suas respostas estão guardadas nesta aba. Se a sua sessão acabou, entre de novo e reabra a atividade nesta aba.'
        : 'O Moodle não respondeu, e a nota não foi registrada. Não saia da aula: suas respostas só estão nesta página.');
      waiting = window.setTimeout(send, 20000);
      return;
    }
    const first = !known && !turn;
    const { sent, fits, score, each } = record();
    if (!sent) {
      lost = true;
      say('lost', keep() ? 'O Moodle não confirmou o registro. Suas respostas estão guardadas nesta aba. Saia da atividade e abra de novo, nesta aba, para registrar.'
        : 'O Moodle não registrou esta tentativa. Saia da atividade e abra de novo antes de responder: o que for respondido agora se perde ao sair.');
      return;
    }
    changed = false;
    // What the LMS does not have stays in the tab.
    known = true;
    const tab = !fits && keep();
    if (fits) forget();
    // The one that only gives the name of the attempt.
    if (first) return;
    const place = `${each.filter(({ tried }) => tried).length} de ${each.length} questões`, grade = String(score).replace('.', ',');
    if (!fits) say('full', `Nota ${grade} registrada (${place}). As respostas são longas demais para o Moodle guardar: ficam só nesta ${tab ? 'aba' : 'página, até você sair'}.`);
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
  isolate(() => answers, change);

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
    if (!newer) say('ready', `Conectado ao Moodle${name ? ` como ${name}` : ''}.${tried ? ` Nota até agora: ${String(score).replace('.', ',')} de 100.` : ''}`);
    send();
  }
}
