import { downloadBlob } from '../../assets/js/util.js?v=1.1.183';
import { lectureLockChange, lecturePasswordWait, lectureScriptedQuestions, readLectureScript, readLectureScripts, withLectureScript } from '../../assets/js/lecture/lesson-lock.js';
import { isLectureSealed } from '../../assets/js/lecture/question.js';
import { LECTURE_PASSWORD_LENGTH, lectureLockKey, newLectureLock } from '../../assets/js/lecture/script-lock.js';
import { makeElement } from './canvas.js';

const get = id => document.getElementById(id);
export const saveLectureScript = (source, name) => downloadBlob(new Blob([source], { type: 'text/plain;charset=utf-8' }), `${name}.evls`);

/**
 * The password of the scripts, in the editor: the window that creates, asks, changes and removes it, and who opens a script for the other windows. The
 * lesson always has the ciphered scripts, and here stay only the keys of the passwords that were given, until another lesson opens. A key is of one
 * lock, so that undoing a change of password finds the one of before.
 * `change(operation, done)` changes the lesson and says `done`. `warn(names)` says that the student runs another script in these questions. `name()` is the one of the file, for the exported scripts.
 */
export function createScriptVault({ label, lesson, change, warn, name }) {
  const dialog = get('lock-dialog');
  const [body, wrong, cancel, remove, use] = ['lock-body', 'lock-wrong', 'lock-cancel', 'lock-remove', 'lock-use'].map(get);
  const keys = new Map();
  /** For each lock, how many wrong passwords there were, and until when the next one waits. */
  const tries = new Map();
  let answer = null;
  let timer = null;
  let working = false;
  let visible = false;
  const lockId = ({ salt, iterations }) => `${iterations} ${salt}`;
  const keyNow = () => { const { scriptLock } = lesson(); return scriptLock ? keys.get(lockId(scriptLock)) ?? null : null; };
  const stateNow = () => (!lectureScriptedQuestions(lesson()).length ? 'none' : !globalThis.crypto?.subtle ? 'no-cipher' : !lesson().scriptLock ? 'create' : keyNow() ? 'opened' : 'closed');
  const nameOf = ({ slide, id }) => `${label('slide')} ${slide + 1} · ${id}`;
  const value = field => body.querySelector(`[data-field="${field}"]`)?.value ?? '';

  function close(result) {
    const resolve = answer;
    answer = null;
    clearInterval(timer);
    body.replaceChildren();
    if (dialog.open) dialog.close();
    resolve?.(result);
  }

  function field(name, title) {
    const line = makeElement('label', 'window-field');
    const input = makeElement('input');
    input.type = visible ? 'text' : 'password';
    input.dataset.field = name;
    // The one of the scripts is not the password of a site.
    input.autocomplete = name === 'password' ? 'off' : 'new-password';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-describedby', 'lock-wrong');
    line.append(makeElement('span', '', title), input);
    return line;
  }
  function show() {
    const line = makeElement('label', 'window-check');
    const box = makeElement('input');
    box.type = 'checkbox';
    box.dataset.action = 'show';
    box.checked = visible;
    box.addEventListener('change', () => { visible = box.checked; for (const input of body.querySelectorAll('[data-field]')) input.type = visible ? 'text' : 'password'; });
    line.append(box, label('lock-show'));
    return line;
  }
  const notes = (...names) => { const list = makeElement('ul', 'lock-notes'); list.append(...names.map(name => makeElement('li', '', label(name)))); return list; };
  /** The scripts to save without a password, one file for each question. */
  function exports() {
    const place = makeElement('div', 'lock-exports');
    place.append(makeElement('h3', '', label('lock-export')));
    for (const question of lectureScriptedQuestions(lesson())) {
      const button = makeElement('button', '', nameOf(question));
      button.type = 'button';
      button.dataset.export = question.id;
      button.addEventListener('click', async () => {
        const read = await readLectureScript(question.content, keyNow()).catch(() => null);
        if (read) saveLectureScript(read.source, `${name()}-${question.id}`);
        else wrong.textContent = label('lock-wrong');
      });
      place.append(button);
    }
    return place;
  }

  function draw() {
    const state = stateNow();
    dialog.dataset.state = state;
    clearInterval(timer);
    wrong.textContent = '';
    remove.hidden = state !== 'opened';
    use.hidden = ['none', 'no-cipher'].includes(state);
    use.disabled = false;
    remove.textContent = label('lock-remove');
    if (!use.hidden) use.textContent = label({ create: 'lock-create', closed: 'lock-open', opened: 'lock-change' }[state]);
    cancel.textContent = label(use.hidden || state === 'opened' ? 'close' : 'crop-cancel');
    const pair = () => [field('new', label('lock-new')), field('again', label('lock-repeat')), show()];
    body.replaceChildren(makeElement('p', '', label(`lock-${state}-hint`)), ...({
      create: () => [notes('lock-limit', 'lock-reuse', 'lock-lost', 'lock-restart'), exports(), ...pair()],
      closed: () => [field('password', label('lock-password')), show()],
      opened: () => [exports(), makeElement('h3', '', label('lock-change')), notes('lock-reuse', 'lock-restart'), ...pair()],
    }[state]?.() ?? []));
    if (state === 'closed') wait();
    if (state === 'opened') void tellCopies();
    (body.querySelector('[data-field]') ?? cancel).focus();
  }

  /** The button waits after some wrong passwords, and says for how long. */
  function wait() {
    clearInterval(timer);
    const { until = 0 } = tries.get(lockId(lesson().scriptLock)) ?? {};
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      use.disabled = left > 0;
      if (left > 0) wrong.textContent = `${label('lock-wrong')} ${label('lock-wait').replace('{n}', left)}`;
      else { clearInterval(timer); if (until) wrong.textContent = label('lock-wrong'); }
    };
    if (until) { tick(); if (until > Date.now()) timer = setInterval(tick, 250); }
  }

  async function enter() {
    const lock = lesson().scriptLock;
    const known = tries.get(lockId(lock)) ?? { wrong: 0, until: 0 };
    if (known.until > Date.now() || !value('password')) return;
    const key = await lectureLockKey(value('password'), lock);
    let scripts;
    try { scripts = await readLectureScripts(lesson(), key); } catch (error) {
      if (error.kind !== 'password') throw error;
      const count = known.wrong + 1;
      tries.set(lockId(lock), { wrong: count, until: Date.now() + lecturePasswordWait(count) * 1000 });
      wait();
      body.querySelector('[data-field="password"]')?.select();
      return;
    }
    keys.set(lockId(lock), key);
    tries.delete(lockId(lock));
    // The student would be checked by a script that the teacher does not see. The windows that ask for the password say it too.
    const names = differing(scripts);
    if (names) warn(names);
    if (answer) { close(true); return; }
    draw();
  }
  const differing = scripts => scripts.filter(({ same }) => !same).map(nameOf).join(', ');
  /** Each time that the window opens, while the two copies of a script are not the same. */
  async function tellCopies() {
    const model = lesson();
    const names = differing(await readLectureScripts(model, keyNow()).catch(() => []));
    if (names && dialog.open && lesson() === model && stateNow() === 'opened' && !working) wrong.textContent = label('lock-copies').replace('{names}', () => names);
  }
  async function renew() {
    const password = value('new');
    if ([...password.normalize('NFC')].length < LECTURE_PASSWORD_LENGTH) { wrong.textContent = label('lock-short').replace('{n}', LECTURE_PASSWORD_LENGTH); body.querySelector('[data-field="new"]').focus(); return; }
    if (password.normalize('NFC') !== value('again').normalize('NFC')) { wrong.textContent = label('lock-differs'); body.querySelector('[data-field="again"]').focus(); return; }
    const before = lesson().scriptLock;
    const scripts = await readLectureScripts(lesson(), keyNow());
    const lock = newLectureLock();
    const key = await lectureLockKey(password, lock);
    const operation = await lectureLockChange(scripts, lock, key);
    keys.set(lockId(lock), key);
    close(true);
    change(operation, before ? 'lock-changed' : 'lock-created');
  }
  async function clear() {
    const operation = await lectureLockChange(await readLectureScripts(lesson(), keyNow()));
    close(true);
    change(operation, 'lock-removed');
  }
  /** One at a time: the key of a password takes a while. */
  async function run(action) {
    if (working || use.disabled) return;
    working = true;
    wrong.textContent = label('lock-working');
    for (const button of [use, remove]) button.disabled = true;
    try {
      await action();
      if (wrong.textContent === label('lock-working')) wrong.textContent = '';
    } catch (error) { wrong.textContent = error.kind === 'password' ? label('lock-wrong') : error.message; } finally {
      working = false;
      remove.disabled = false;
      const { until = 0 } = dialog.open && lesson().scriptLock ? tries.get(lockId(lesson().scriptLock)) ?? {} : {};
      use.disabled = until > Date.now();
    }
  }
  const act = () => run(stateNow() === 'closed' ? enter : renew);
  use.addEventListener('click', act);
  remove.addEventListener('click', () => run(clear));
  cancel.addEventListener('click', () => { if (!working) close(false); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!working) close(false); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.dataset.field) { event.preventDefault(); act(); } });

  const open = () => { visible = false; dialog.showModal(); draw(); };
  /** Asks for the password when it is not known. Returns whether the scripts are open. */
  async function ask() {
    if (!lesson().scriptLock || keyNow()) return true;
    if (dialog.open) return false;
    open();
    return new Promise(resolve => { answer = resolve; });
  }
  return {
    open, ask,
    get locked() { return !!lesson().scriptLock; },
    /** The script of a question as { source, same }, or null while it is hidden. */
    async read(content) {
      if (isLectureSealed(content) && !keyNow()) return null;
      return readLectureScript(content, keyNow()).catch(() => null);
    },
    /** The question to put in the lesson, with its script as the others are. Null when the password was not given. */
    async protect(content) {
      if (!lesson().scriptLock || isLectureSealed(content)) return content;
      if (!await ask()) return null;
      return withLectureScript(content, (await readLectureScript(content)).source, keyNow());
    },
    forget() { keys.clear(); tries.clear(); },
  };
}
