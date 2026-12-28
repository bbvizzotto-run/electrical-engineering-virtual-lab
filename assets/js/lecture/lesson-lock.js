// The password of the scripts of a whole lesson. No DOM here. The lesson keeps every script as its file has it: what is opened here is for who has
// the password, and is never put in the lesson that way. See "Script oculto" in docs/EEVL-LECTURE-QUESTIONS.md.
import { isLectureScripted, isLectureSealed, lectureScriptPart } from './question.js';
import { sealLectureScript, unsealLectureScript } from './script-lock.js';

const WAITS = [0, 0, 0, 2, 4, 8, 16, 32];
/** Seconds before another password, after so many wrong ones. Only the editor asks for it: who has the file can try outside. */
export const lecturePasswordWait = wrong => (wrong > 0 ? WAITS[wrong - 1] ?? 60 : 0);

/** The questions with a script, in order: { slide, id, content }. */
export const lectureScriptedQuestions = ({ slides }) => slides.flatMap(({ objects }, slide) => objects.filter(({ content }) => isLectureScripted(content)).map(({ id, content }) => ({ slide, id, content })));

const plainPart = source => ({ tag: 'pre', attrs: { 'data-part': 'script' }, children: [{ tag: 'code', attrs: {}, children: [source] }] });
/** The question with its script ciphered, or in view when there is no `key`. */
export async function withLectureScript(content, source, key = null) {
  const part = key ? { tag: 'p', attrs: { 'data-part': 'script', ...await sealLectureScript(source, key) }, children: [] } : plainPart(source);
  return { ...content, children: content.children.map(child => (child === lectureScriptPart(content) ? part : child)) };
}

/** The script of a question: { source, same }, as in unsealLectureScript. The `key` is only for a hidden one. */
export async function readLectureScript(content, key) {
  const part = lectureScriptPart(content);
  return isLectureSealed(content) ? unsealLectureScript(part.attrs, key) : { source: part.children[0].children.join(''), same: true };
}
/** All of them: { slide, id, content, source, same }. One that the key does not open is an Error with kind 'password'. */
export const readLectureScripts = (lesson, key = null) => Promise.all(lectureScriptedQuestions(lesson).map(async question => ({ ...question, ...await readLectureScript(question.content, key) })));

/**
 * What changes in the lesson for a new password, or for none: a function that changes a draft of it. `scripts` comes from readLectureScripts.
 * All of the scripts are ciphered again, each one with other keys.
 */
export async function lectureLockChange(scripts, lock = null, key = null) {
  const contents = new Map(await Promise.all(scripts.map(async ({ id, content, source }) => [id, await withLectureScript(content, source, key)])));
  return draft => {
    for (const { objects } of draft.slides) for (const object of objects) if (contents.has(object.id)) object.content = contents.get(object.id);
    if (lock) draft.scriptLock = { ...lock };
    else delete draft.scriptLock;
  };
}
