// State of an application in an address: index.html#lecture-state=1.<JSON, deflate, base64url>
// It goes after the #, a part of the address that is not sent to the server. An application declares { id, version, check, read, write }:
// `check(state)` returns a clean copy of a state or throws, `read()` gives the state that is on the page, and `write(state)` puts one there.
// What comes in an address is data written by anyone: it is limited, checked, and never run. See docs/LESSON-VIEW.md.

const PREFIX = '#lecture-state=';
const PACKING = '1.';
/** Characters after the prefix. Chrome, Firefox and Safari open addresses of this size. */
export const STATE_LIMIT = 8000;
/** Bytes of the unpacked JSON: a few characters can grow a thousand times. */
const CONTENT_LIMIT = 200000;

const refuse = code => { throw Object.assign(new RangeError(code), {code}); };

async function through(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel().catch(() => {}); refuse('STATE_INVALID'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const toText = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const toBytes = text => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0));

/** Fragment for the present state, or '' when it is too long for an address. Throws when the state is not valid. */
export async function appStateHash({id, version, check, read}) {
  const content = JSON.stringify({app: id, version, state: check(read())});
  const text = PACKING + toText(await through(new TextEncoder().encode(content), new CompressionStream('deflate-raw')));
  return text.length > STATE_LIMIT ? '' : PREFIX + text;
}

/** State of an address: null when it has none. Throws STATE_VERSION, or STATE_INVALID for anything that this application does not accept. */
export async function readAppState({id, version, check}, hash = '') {
  if (!hash.startsWith(PREFIX)) return null;
  const text = hash.slice(PREFIX.length);
  if (text.length > STATE_LIMIT) refuse('STATE_INVALID');
  if (/^\d+\./.test(text) && !text.startsWith(PACKING)) refuse('STATE_VERSION');
  let content;
  try {
    const bytes = await through(toBytes(text.slice(PACKING.length)), new DecompressionStream('deflate-raw'), CONTENT_LIMIT);
    content = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes));
  } catch { refuse('STATE_INVALID'); }
  if (content?.app !== id || !Number.isInteger(content.version)) refuse('STATE_INVALID');
  if (content.version !== version) refuse('STATE_VERSION');
  if (!content.state || typeof content.state !== 'object') refuse('STATE_INVALID');
  try { return check(content.state); } catch { return refuse('STATE_INVALID'); }
}

const NOTES = {opened: 'stateOpened', STATE_VERSION: 'stateVersion', STATE_INVALID: 'stateInvalid'};

/**
 * Puts the state of the address on the page, now and when the address changes, and says so in a line below the introduction.
 * `translate` is `t` of i18n.js. The address keeps the state: a reload opens the same values.
 */
export async function openAppState(app, translate) {
  const open = async () => {
    let result = 'opened';
    try {
      const state = await readAppState(app, location.hash);
      if (!state) return;
      app.write(state);
    } catch (error) {
      result = NOTES[error?.code] ? error.code : 'STATE_INVALID';
    }
    let note = document.getElementById('app-state-note');
    if (!note) {
      note = document.createElement('p');
      note.id = 'app-state-note';
      note.className = 'notice';
      note.setAttribute('role', 'status');
      document.querySelector('.sim-wrapper > .intro').after(note);
    }
    // translate() of i18n.js follows data-i18n when the language changes.
    note.dataset.i18n = NOTES[result];
    note.textContent = translate(NOTES[result]);
  };
  addEventListener('hashchange', open);
  await open();
}
