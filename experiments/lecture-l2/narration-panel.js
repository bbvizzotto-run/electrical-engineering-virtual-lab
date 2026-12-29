import { isLectureMp3, LECTURE_AUDIO, LECTURE_AUDIO_LARGE, LECTURE_AUDIO_LIMIT, lectureAudioSize, setLectureNarration } from '../../assets/js/lecture/narration.js';

const get = id => document.getElementById(id);
const MEGABYTE = 1024 * 1024;

const failure = (code, file) => Object.assign(new Error(), { code, file: file.name });

/** The address of an audio for this page, from its text in the lesson. */
function audioAddress(audio) {
  const bytes = atob(audio.slice(LECTURE_AUDIO.length));
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes, letter => letter.charCodeAt(0))], { type: 'audio/mpeg' }));
}

/** Does the browser open it? The start of a file does not say that the rest is of the same kind. */
function opens(address) {
  const probe = new Audio();
  probe.preload = 'metadata';
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 10000, false);
    probe.onloadedmetadata = () => { clearTimeout(timer); resolve(probe.duration > 0); };
    probe.onerror = () => { clearTimeout(timer); resolve(false); };
    probe.src = address;
  });
}

/** An MP3 of the computer as the text that the lesson has. The type of the file is told by its bytes: the system does not always know it. */
export async function readLectureAudio(file) {
  if (file.size > LECTURE_AUDIO_LIMIT) throw failure('narration-big', file);
  const address = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const data = address.slice(address.indexOf(',') + 1);
  if (!file.size || !isLectureMp3(data)) throw failure('narration-type', file);
  const audio = LECTURE_AUDIO + data;
  const url = audioAddress(audio);
  try { if (!await opens(url)) throw failure('narration-type', file); } finally { URL.revokeObjectURL(url); }
  return audio;
}

/**
 * Narration of the slide: what is said, which is also the caption, and an MP3 with it. Below the slide, beside the notes.
 * Several files at once go to this slide and the next ones, in the order of their names.
 * `revision()` changes with every change of the lesson and with another lesson.
 */
export function createNarrationPanel({ edit, endGroup, slide, lesson, revision, label, language, say }) {
  const [field, choose, listen, remove, info, input] = ['narration-field', 'narration-choose', 'narration-listen', 'narration-remove', 'narration-info', 'narration-file'].map(get);
  const player = new Audio();
  let address = null;
  // The audio in the player, and the slide of the text in the field.
  let current = '';
  let shown = null;
  let busy = false;

  const clock = seconds => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
  const size = bytes => `${new Intl.NumberFormat(language(), { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(bytes / MEGABYTE)} MB`;
  // In the file the audio is text, a third larger than the MP3.
  const total = () => lesson().slides.reduce((sum, { narration }) => sum + (narration?.audio?.length ?? 0), 0);
  function paint() {
    const playing = !player.paused;
    choose.textContent = label(current ? 'narration-change' : 'narration-choose');
    choose.disabled = busy;
    listen.hidden = remove.hidden = !current;
    listen.textContent = label(playing ? 'narration-stop' : 'narration-listen');
    const { duration } = player;
    const parts = current ? [Number.isFinite(duration) ? clock(duration) : '', size(lectureAudioSize(current))] : [];
    const all = total();
    if (all) parts.push(label('narration-total').replace('{size}', size(all)));
    // Until the first audio, the line says how to put them.
    info.textContent = parts.filter(Boolean).join(' · ') || label('narration-hint');
    info.toggleAttribute('data-large', lectureAudioSize(current) > LECTURE_AUDIO_LARGE);
  }
  function load(audio) {
    if (audio === current) return;
    player.pause();
    if (address) URL.revokeObjectURL(address);
    address = audio ? audioAddress(audio) : null;
    current = audio;
    if (address) player.src = address;
    else player.removeAttribute('src');
  }
  for (const type of ['play', 'pause', 'ended', 'durationchange']) player.addEventListener(type, paint);

  field.addEventListener('input', () => {
    const { id } = slide();
    edit(draft => setLectureNarration(draft.slides.find(item => item.id === id), 'text', field.value), { group: `narration:${id}`, preserveFields: true });
  });
  field.addEventListener('focus', endGroup);
  field.addEventListener('blur', endGroup);
  listen.addEventListener('click', () => {
    if (!player.paused) { player.pause(); return; }
    player.currentTime = 0;
    player.play().catch(() => say('narration-type', true, { name: '' }));
  });
  remove.addEventListener('click', () => {
    const { id } = slide();
    endGroup();
    edit(draft => setLectureNarration(draft.slides.find(item => item.id === id), 'audio', ''));
    choose.focus();
  });
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = [...input.files].sort((one, other) => one.name.localeCompare(other.name, undefined, { numeric: true }));
    input.value = '';
    if (!files.length || busy) return;
    const { slides } = lesson();
    const from = slides.findIndex(({ id }) => id === slide().id);
    // A hidden slide has no turn, unless it is the one being edited.
    const places = slides.map(({ id, skip }, index) => ({ id, skip, index })).filter(({ skip, index }) => index === from || (index > from && !skip));
    if (files.length > places.length) { say('narration-many', true, { files: files.length, slides: places.length }); return; }
    const started = revision();
    busy = true;
    paint();
    try {
      const sounds = [];
      for (const file of files) sounds.push(await readLectureAudio(file));
      // While the files were read, another lesson can have been opened, or a slide removed: the same id can then be of another slide.
      if (revision() !== started) { say('narration-changed', true); return; }
      endGroup();
      const changed = edit(draft => sounds.forEach((audio, at) => setLectureNarration(draft.slides.find(({ id }) => id === places[at].id), 'audio', audio)));
      if (changed && files.length > 1) say('narration-spread', false, { files: files.length, first: places[0].index + 1, last: places[files.length - 1].index + 1 });
    } catch (error) {
      say(error.code?.startsWith?.('narration-') ? error.code : 'narration-type', true, { name: error.file ?? '' });
    } finally {
      busy = false;
      paint();
    }
  });

  return {
    field,
    render(typing) {
      const { id, narration } = slide();
      const text = narration?.text ?? '';
      if (!(typing && document.activeElement === field && shown === id) && field.value !== text) field.value = text;
      if (shown !== id) field.scrollTop = 0;
      shown = id;
      field.setAttribute('aria-label', label('narration-text'));
      field.placeholder = label('narration-placeholder');
      load(narration?.audio ?? '');
      paint();
    },
    /** Out of sight, nothing plays. */
    stop() { player.pause(); },
  };
}
