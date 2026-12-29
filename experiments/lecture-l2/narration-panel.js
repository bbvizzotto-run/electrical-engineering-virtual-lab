import { lectureExcerpt } from '../../assets/js/lecture/check.js';
import { isLectureMp3, LECTURE_AUDIO, LECTURE_AUDIO_LARGE, LECTURE_AUDIO_LIMIT, LECTURE_CUE_LIMIT, lectureAudioSize, setLectureNarration } from '../../assets/js/lecture/narration.js';
import { lectureSteps } from '../../assets/js/lecture/reading.js';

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
  const [cueBox, mark, cancel, clear, hint, list] = ['narration-cues', 'narration-mark', 'narration-cancel', 'narration-clear', 'narration-cue-hint', 'narration-cue-list'].map(get);
  const player = new Audio();
  let address = null;
  // The audio in the player, and the slide of the text in the field.
  let current = '';
  let shown = null;
  let busy = false;
  // The times that are being marked: { id, audio, names, cues }. They only go to the lesson when they are all there.
  let marking = null;

  const clock = seconds => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
  const size = bytes => `${new Intl.NumberFormat(language(), { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(bytes / MEGABYTE)} MB`;
  // In the file the audio is text, a third larger than the MP3.
  const total = () => lesson().slides.reduce((sum, { narration }) => sum + (narration?.audio?.length ?? 0), 0);
  function paint() {
    const playing = !player.paused;
    choose.textContent = label(current ? 'narration-change' : 'narration-choose');
    choose.disabled = busy;
    listen.hidden = remove.hidden = !current || !!marking;
    choose.hidden = !!marking;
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

  const cuesNow = () => slide().narration?.cues ?? [];
  const words = (key, values) => Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), label(key));
  /** Follows the audio in the list, while it plays. */
  function paintReached() {
    const at = player.paused ? -1 : player.currentTime;
    for (const [index, item] of [...list.children].entries()) item.toggleAttribute('data-reached', at >= (cuesNow()[index] ?? Infinity));
  }
  function paintCues() {
    const names = lectureSteps(slide()).map(node => lectureExcerpt(node, 32));
    const cues = cuesNow();
    if (marking && (marking.id !== slide().id || marking.audio !== current || marking.names.join('\n') !== names.join('\n'))) stopMarking();
    cueBox.hidden = !current;
    if (!current) return;
    const many = names.length > LECTURE_CUE_LIMIT;
    mark.hidden = !names.length || many;
    mark.toggleAttribute('data-marking', !!marking);
    mark.textContent = marking ? words('narration-mark-now', { number: marking.cues.length + 1, total: names.length, name: names[marking.cues.length] })
      : label(cues.length ? 'narration-mark-again' : 'narration-mark');
    cancel.hidden = !marking;
    clear.hidden = !!marking || !cues.length;
    hint.textContent = many ? words('narration-cue-many', { total: names.length, limit: LECTURE_CUE_LIMIT }) : marking ? label('narration-mark-hint') : !names.length && !cues.length ? label('narration-no-steps')
      : cues.length && cues.length !== names.length ? words('narration-cue-count', { cues: cues.length, total: names.length }) : cues.length ? label('narration-cue-units') : '';
    list.hidden = !!marking || !cues.length;
    // A field that is being written is not replaced.
    if (list.contains(document.activeElement) && list.children.length === cues.length) return;
    list.replaceChildren(...cues.map((cue, index) => {
      const item = document.createElement('li'), name = document.createElement('span'), time = document.createElement('input');
      name.textContent = `${index + 1} · ${names[index] ?? '?'}`;
      name.title = names[index] ?? '';
      time.type = 'number';
      time.min = '0';
      time.step = '0.1';
      time.value = String(cue);
      time.setAttribute('aria-label', words('narration-cue', { number: index + 1 }));
      time.addEventListener('change', () => {
        const all = [...cuesNow()];
        const value = time.valueAsNumber;
        // An item never comes before the one above it.
        const wanted = Number.isFinite(value) ? Math.min(Math.max(value, all[index - 1] ?? 0), all[index + 1] ?? (Number.isFinite(player.duration) ? player.duration : 86400)) : all[index];
        all[index] = wanted;
        endGroup();
        write('cues', all);
        time.value = String(cuesNow()[index]);
      });
      item.append(name, time);
      return item;
    }));
    paintReached();
  }
  function write(name, value) {
    const { id } = slide();
    return edit(draft => setLectureNarration(draft.slides.find(item => item.id === id), name, value));
  }
  function stopMarking() {
    marking = null;
    player.pause();
  }
  function finishMarking() {
    const { cues } = marking;
    stopMarking();
    endGroup();
    if (cues.length) write('cues', cues);
    paint();
    paintCues();
    mark.focus();
    if (cues.length) say('narration-marked', false, { cues: cuesNow().length });
  }
  let marked = 0;
  mark.addEventListener('click', event => {
    if (!marking) {
      marking = { id: slide().id, audio: current, names: lectureSteps(slide()).map(node => lectureExcerpt(node, 32)), cues: [] };
      marked = event.timeStamp;
      player.currentTime = 0;
      player.play().catch(() => { stopMarking(); paint(); paintCues(); });
    } else {
      // A key that is held repeats the click, and two items at once are rarely wanted: their times can be written.
      if (event.timeStamp - marked < 200) return;
      marked = event.timeStamp;
      marking.cues.push(player.currentTime);
      if (marking.cues.length === marking.names.length) { finishMarking(); return; }
    }
    paint();
    paintCues();
  });
  cancel.addEventListener('click', () => { stopMarking(); paint(); paintCues(); mark.focus(); });
  clear.addEventListener('click', () => { endGroup(); write('cues', []); mark.focus(); });
  // The items that were left come with the last one.
  player.addEventListener('ended', () => { if (marking) finishMarking(); });
  // Headphones or another program paused it: the times would all be the same.
  player.addEventListener('pause', () => { if (marking && player.paused && !player.ended) { stopMarking(); paint(); paintCues(); } });
  for (const type of ['timeupdate', 'play', 'pause']) player.addEventListener(type, paintReached);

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
      paintCues();
      paint();
    },
    /** Out of sight, nothing plays. */
    stop() {
      if (marking) { stopMarking(); paint(); paintCues(); }
      player.pause();
    },
  };
}
