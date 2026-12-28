// The scripts of a lesson with a password. No DOM here. See "Script oculto" in docs/EEVL-LECTURE-QUESTIONS.md.
//
// Each script is in the file twice, ciphered. The copy to edit opens with the password of the teacher, that is not in the file. The copy to run
// has its key beside it: it keeps the script out of sight, and is not a secret.

export const LECTURE_LOCK_ITERATIONS = 600000;
export const LECTURE_LOCK_MOST_ITERATIONS = 10000000;
export const LECTURE_PASSWORD_LENGTH = 10;

/**
 * The text of the copy to run: `text`, `iv` and `key` are the Base64 of the file. Its source is embedded in the saved lesson: it must not use anything
 * outside its own body. `subtle` is the WebCrypto of who calls, that a page without HTTPS and a Worker of an isolated frame do not have.
 */
export async function openLectureScript({ text, iv, key }, subtle = globalThis.crypto?.subtle) {
  const bytes = base64 => Uint8Array.from(atob(base64), character => character.charCodeAt(0));
  const own = await subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['decrypt']);
  const open = { name: 'AES-GCM', iv: bytes(iv), additionalData: new TextEncoder().encode('eevl-lecture-script/1/run') };
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await subtle.decrypt(open, own, bytes(text)));
}

const encoded = text => new TextEncoder().encode(text);
const base64Of = bytes => {
  let text = '';
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text);
};
const bytesOf = base64 => Uint8Array.from(atob(base64), character => character.charCodeAt(0));
/** How many bytes a Base64 text has, written in the only way that the format accepts, or -1. */
export function lectureBase64Size(text) {
  if (typeof text !== 'string' || !text || text.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return -1;
  // The bits that the last sign has and no byte takes are zero.
  const last = text.slice(-4);
  return btoa(atob(last)) === last ? text.length / 4 * 3 - (text.length - text.replace(/=+$/, '').length) : -1;
}

const random = count => crypto.getRandomValues(new Uint8Array(count));
const copy = (name, iv) => ({ name: 'AES-GCM', iv, additionalData: encoded(`eevl-lecture-script/1/${name}`) });

/** The lock of a lesson: what goes with the password to make its key. A new password has a new one. */
export const newLectureLock = () => ({ salt: base64Of(random(16)), iterations: LECTURE_LOCK_ITERATIONS });

/** The key that opens the copies to edit. The same letters can be written with different codes: NFC makes them the same password. */
export async function lectureLockKey(password, { salt, iterations }) {
  const base = await crypto.subtle.importKey('raw', encoded(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytesOf(salt), iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The two copies of a script, as the attributes of its part in the file. `bytes(count)` gives the random ones, that are never used twice. */
export async function sealLectureScript(source, key, bytes = random) {
  const text = encoded(source.replace(/\r\n?/g, '\n'));
  const [editIv, runKey, runIv] = [bytes(12), bytes(32), bytes(12)];
  const own = await crypto.subtle.importKey('raw', runKey, 'AES-GCM', false, ['encrypt']);
  const [edit, run] = await Promise.all([crypto.subtle.encrypt(copy('edit', editIv), key, text), crypto.subtle.encrypt(copy('run', runIv), own, text)]);
  return { 'data-edit': base64Of(edit), 'data-edit-iv': base64Of(editIv), 'data-run': base64Of(run), 'data-run-iv': base64Of(runIv), 'data-run-key': base64Of(runKey) };
}

/**
 * The script that the password opens: { source, same }. `same` is false when the copy that the student runs is another script, or does not open.
 * With another password it is an Error with kind 'password'.
 */
export async function unsealLectureScript(attrs, key) {
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await crypto.subtle.decrypt(copy('edit', bytesOf(attrs['data-edit-iv'])), key, bytesOf(attrs['data-edit'])));
  } catch { throw Object.assign(new Error('password'), { kind: 'password' }); }
  const run = await openLectureScript({ text: attrs['data-run'], iv: attrs['data-run-iv'], key: attrs['data-run-key'] }).catch(() => null);
  return { source, same: run === source };
}
