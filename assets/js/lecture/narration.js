// Narration of a slide: the text that is said, which is also the caption, and an MP3 with it. Both belong to the slide, as
// `narration: { text, audio, cues }`, with at least one of the first two. `cues` are the seconds of the audio when each thing that waits
// for a click appears, in the order of lectureSteps (reading.js); without them, everything is there from the start. In the file it is an `aside` with data-role="narration". No DOM here
// but in lectureNarration, which goes inside the saved lesson.

/** The only audio of the format: every browser plays it, and any recorder or voice program gives it. */
export const LECTURE_AUDIO = 'data:audio/mpeg;base64,';
const TEXT_LIMIT = 20000;
/** The most times of one slide. */
export const LECTURE_CUE_LIMIT = 200;
/** The largest MP3 of a slide, in bytes: in the editor and in any file that is opened. */
export const LECTURE_AUDIO_LIMIT = 20 * 1024 * 1024;
/** Said to the teacher, not refused: an MP3 of voice at 48 kbit/s has about 0.35 MB per minute. */
export const LECTURE_AUDIO_LARGE = 5 * 1024 * 1024;

/** One paragraph per line, without empty ones and with single spaces, as it comes back from the file. */
export const lectureNarrationText = value => value.split(/[\r\n]+/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

// The lesson is validated at every change, and an audio has megabytes: the ones of the last valid lesson are not read again.
// Only those are kept, so that an audio that was removed, or is of a lesson that was closed, does not stay in memory because of this.
let known = new Set();
export function keepLectureAudios({ slides }) {
  known = new Set(slides.map(({ narration }) => narration?.audio).filter(Boolean));
}
/** How many audios are kept, for the tests. */
export const keptLectureAudios = () => known.size;
function isAudio(value) {
  if (typeof value !== 'string' || !value.startsWith(LECTURE_AUDIO)) return false;
  if (known.has(value)) return true;
  const data = value.slice(LECTURE_AUDIO.length);
  // What is not of the alphabet is searched for: matching megabytes in one go can exhaust the stack of the expression.
  if (!data || data.length % 4 || /[^A-Za-z0-9+/]/.test(data.replace(/={1,2}$/, '')) || !isLectureMp3(data)) return false;
  return true;
}

/** Does it start as an MP3, with an ID3 tag or a frame of layer III? `base64`: at least its first four characters. */
export function isLectureMp3(base64) {
  let bytes;
  try { bytes = atob(base64.slice(0, 4)); } catch { return false; }
  // The two bits of the layer, 01 for III, tell it from the AAC of an .aac file, which starts in the same way.
  return bytes === 'ID3' || (bytes.charCodeAt(0) === 0xff && (bytes.charCodeAt(1) & 0xe6) === 0xe2);
}

/** Bytes of the audio, from its text. */
export const lectureAudioSize = audio => audio ? Math.floor((audio.length - LECTURE_AUDIO.length) * 3 / 4) - (/=*$/.exec(audio.slice(-2))[0].length) : 0;

/** What is wrong with the narration of a slide, as { name, message }, or null. */
export function lectureNarrationProblem(narration) {
  const fields = narration && typeof narration === 'object' && !Array.isArray(narration) ? Object.keys(narration) : [];
  if (!fields.length || !(fields.includes('text') || fields.includes('audio')) || fields.some(name => !['text', 'audio', 'cues'].includes(name))) return { name: 'text', message: 'A narração tem o texto da fala, o áudio ou os dois.' };
  const { text, audio, cues } = narration;
  if (fields.includes('text')) {
    if (typeof text !== 'string' || !text || text.includes('\0') || text !== lectureNarrationText(text)) return { name: 'text', message: 'O texto da fala tem um parágrafo por linha, sem linhas vazias.' };
    if (text.length > TEXT_LIMIT) return { name: 'text', message: `O texto da fala tem no máximo ${TEXT_LIMIT} caracteres.` };
  }
  // The size comes first: nothing else reads an audio that is too large.
  if (typeof audio === 'string' && lectureAudioSize(audio) > LECTURE_AUDIO_LIMIT) return { name: 'audio', message: 'O áudio da narração de um slide tem no máximo 20 MB.' };
  if (fields.includes('audio') && !isAudio(audio)) return { name: 'audio', message: 'O áudio da narração é um MP3 dentro da aula, em Base64: data:audio/mpeg;base64,….' };
  if (fields.includes('cues')) {
    if (!audio) return { name: 'cues', message: 'Os tempos dos itens precisam do áudio.' };
    if (!Array.isArray(cues) || !cues.length || cues.length > LECTURE_CUE_LIMIT || [...cues].some((cue, index) => typeof cue !== 'number' || !(cue >= (cues[index - 1] ?? 0)) || cue > 86400 || cue !== roundCue(cue))) {
      return { name: 'cues', message: `Os tempos dos itens são segundos em ordem crescente, com até duas casas decimais, e no máximo ${LECTURE_CUE_LIMIT}.` };
    }
  }
  return null;
}
const roundCue = cue => Math.round(cue * 100) / 100;

/** Writes one field of the narration of a slide. Without text and without audio there is no narration. The times are of one audio: another one has its own. */
export function setLectureNarration(slide, name, value) {
  const written = name === 'text' ? lectureNarrationText(value) : name === 'cues' ? value.slice(0, LECTURE_CUE_LIMIT).map(cue => roundCue(Math.max(0, cue))).sort((one, other) => one - other) : value;
  const { text = '', audio = '', cues = [] } = { ...slide.narration, ...(name === 'audio' && value !== slide.narration?.audio ? { cues: [] } : {}), [name]: written };
  if (text || audio) slide.narration = { ...(text ? { text } : {}), ...(audio ? { audio } : {}), ...(audio && cues.length ? { cues } : {}) };
  else delete slide.narration;
}

export const hasLectureNarration = ({ slides }) => slides.some(({ narration, skip }) => narration && !skip);

/**
 * Narration of the lesson of the student. Its source is embedded in the saved file, so it must not use anything outside its own body.
 * `slides` are the sections that are shown. `advance(index)` goes on after the audio of that slide, and
 * `complete(index, count, paced)` shows what waits for a click: the first `count` of a slide, or all of it, and says whether it follows the audio.
 * The audio is the clock: a slide goes to the next one when its audio ends, but not when there is something for the student to do in it.
 */
export function lectureNarration(document, lang, slides, { advance, complete }) {
  const TEXTS = {
    pt: ['Ouvir a narração', 'Pausar a narração', 'Narração', 'Posição na fala deste slide', 'Legenda', 'Fim da fala deste slide. Avance quando quiser.', 'Este slide não tem fala.', 'O áudio deste slide não pôde ser tocado.', 'de'],
    en: ['Play the narration', 'Pause the narration', 'Narration', 'Position in the speech of this slide', 'Caption', 'End of the speech of this slide. Go on when you want.', 'This slide has no speech.', 'The audio of this slide could not be played.', 'of'],
    es: ['Escuchar la narración', 'Pausar la narración', 'Narración', 'Posición en la locución de esta diapositiva', 'Subtítulos', 'Fin de la locución de esta diapositiva. Avance cuando quiera.', 'Esta diapositiva no tiene locución.', 'No se pudo reproducir el audio de esta diapositiva.', 'de'],
  };
  const [playText, pauseText, nameText, positionText, captionText, endText, silentText, failText, ofText] = TEXTS[lang.split('-')[0]] ?? TEXTS.en;
  const window = document.defaultView;
  const speeches = slides.map(section => {
    const source = section.querySelector(':scope > aside[data-role="narration"]');
    if (!source) return null;
    const sound = source.querySelector('audio');
    const data = sound?.getAttribute('src').split(',')[1] ?? '';
    sound?.remove();
    return { data, cues: (source.dataset.cues ?? '').split(' ').filter(Boolean).map(Number), lines: Array.from(source.querySelectorAll('p'), line => line.textContent) };
  });
  if (!speeches.some(Boolean)) return null;
  // The student answers, or uses a simulator, for as long as it takes.
  const waits = slides.map(section => !!section.querySelector('[data-role="question"], [data-app], [data-sim]'));

  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const button = make('button');
  button.type = 'button';
  button.dataset.narration = '';
  const strip = make('div', 'lecture-narration');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', nameText);
  strip.hidden = true;
  const row = make('div', 'narration-row');
  const place = make('input');
  place.type = 'range';
  place.min = '0';
  place.step = '0.1';
  place.setAttribute('aria-label', positionText);
  const time = make('span', 'narration-time');
  time.setAttribute('aria-hidden', 'true');
  const note = make('span', 'narration-note');
  note.setAttribute('role', 'status');
  const toggle = make('button', '', captionText);
  toggle.type = 'button';
  const caption = make('div', 'narration-caption');
  row.append(place, time, note, toggle);
  strip.append(caption, row);

  // A single element: a phone only lets the one that the student started go on by itself.
  const audio = document.createElement('audio');
  audio.preload = 'auto';
  let index = -1;
  let loaded = -1;
  let playing = false;
  let captions = true;
  let address = null;
  // The student is moving the position, and the audio does not take it back.
  let moving = false;
  // How many things the times have shown, and the wait for the next one.
  let given = null;
  // The student chose what is shown: it stays while the audio is paused, and until the audio gets there.
  let held = false;
  let timer = 0;

  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  function paint() {
    // U+FE0E: as text, and not as the picture that some phones have for it.
    button.textContent = playing ? '❚❚' : '▶\uFE0E';
    button.title = playing ? pauseText : playText;
    button.setAttribute('aria-label', button.title);
  }
  function paintTime() {
    const { duration, currentTime } = audio;
    const ready = loaded === index && Number.isFinite(duration);
    place.disabled = !ready;
    if (!ready) {
      place.value = '0';
      time.textContent = '';
      return;
    }
    place.max = String(duration);
    if (!moving) place.value = String(currentTime);
    const at = moving ? Number(place.value) : currentTime;
    time.textContent = `${clock(at)} / ${clock(duration)}`;
    place.setAttribute('aria-valuetext', `${clock(at)} ${ofText} ${clock(duration)}`);
  }
  function paintCaption() {
    const lines = speeches[index]?.lines ?? [];
    caption.replaceChildren(...lines.map(line => make('p', '', line)));
    caption.scrollTop = 0;
    caption.hidden = !captions || !lines.length;
    toggle.hidden = !lines.length;
    toggle.setAttribute('aria-pressed', String(captions));
  }
  // A little early, so that a time is not missed for the precision of the audio.
  const early = .03;
  /**
   * What can be shown with the audio, as a map from the number of things to the first second with exactly that. Things of the same time
   * come and go together, and the ones of the start are never hidden. The last time also brings what has no time of its own.
   */
  function stops(total) {
    const { cues } = speeches[index], result = new Map();
    for (const time of [0, ...cues]) {
      const reached = cues.filter(cue => cue <= time + early).length;
      const count = reached === cues.length ? total : Math.min(reached, total);
      if (!result.has(count)) result.set(count, time);
    }
    return result;
  }
  const follows = () => loaded === index && !!speeches[index]?.cues.length;
  const nextCue = time => speeches[index].cues.findIndex(cue => cue > time + early);
  /** Shows what the audio has reached. After the last time, all of the slide, also what has no time of its own. */
  function follow() {
    window.clearTimeout(timer);
    if (!follows() || (held && audio.paused)) return;
    const { cues } = speeches[index];
    const next = audio.ended ? -1 : nextCue(audio.currentTime);
    // A search in an MP3 can stop a little before the place that was asked.
    held = held && next !== -1 && (given === -1 || next < given);
    if (next !== given && !held) {
      given = next;
      complete(index, next === -1 ? undefined : next, true);
    }
    // The events of the audio come four times a second: too far apart for a word.
    if (next !== -1 && !audio.paused) timer = window.setTimeout(follow, Math.min(1000, (cues[next] - audio.currentTime) * 1000 / (audio.playbackRate || 1)));
  }
  function unload() {
    window.clearTimeout(timer);
    given = null;
    held = false;
    audio.pause();
    if (address) window.URL.revokeObjectURL(address);
    address = null;
    loaded = -1;
    audio.removeAttribute('src');
  }
  function load() {
    if (loaded === index) return;
    unload();
    const bytes = window.atob(speeches[index].data);
    const array = new window.Uint8Array(bytes.length);
    for (let at = 0; at < bytes.length; at++) array[at] = bytes.charCodeAt(at);
    address = window.URL.createObjectURL(new window.Blob([array], { type: 'audio/mpeg' }));
    audio.src = address;
    loaded = index;
  }
  function fail() {
    playing = false;
    note.textContent = failText;
    paint();
  }
  /** The narration stays on through a slide without audio, and goes on in the next one that has it. */
  function speak() {
    note.textContent = '';
    if (!speeches[index]?.data) {
      unload();
      paintTime();
      if (!speeches[index]) note.textContent = silentText;
      return;
    }
    load();
    paintTime();
    if (audio.ended) audio.currentTime = 0;
    if (speeches[index].cues.length) follow();
    else complete(index);
    const asked = index;
    // Another slide, or a pause, can come before the audio starts.
    audio.play()?.catch(error => { if (playing && asked === index && error.name !== 'AbortError') fail(); });
  }
  function start() {
    playing = true;
    strip.hidden = false;
    paint();
    paintCaption();
    speak();
  }
  function pause() {
    playing = false;
    audio.pause();
    note.textContent = '';
    paint();
  }

  button.addEventListener('click', () => { if (playing) pause(); else start(); });
  toggle.addEventListener('click', () => { captions = !captions; paintCaption(); });
  place.addEventListener('input', () => { moving = true; paintTime(); });
  place.addEventListener('change', () => {
    moving = false;
    held = false;
    if (loaded === index) audio.currentTime = Number(place.value);
    note.textContent = '';
    if (playing && audio.paused) speak();
    paintTime();
  });
  for (const type of ['timeupdate', 'durationchange', 'seeked']) audio.addEventListener(type, paintTime);
  for (const type of ['timeupdate', 'playing', 'seeked', 'ended']) audio.addEventListener(type, follow);
  audio.addEventListener('error', () => { if (loaded === index && audio.hasAttribute('src')) fail(); });
  // Headphones, a call or the controls of the phone also pause it. The event comes late: another slide can already be playing.
  audio.addEventListener('pause', () => { if (playing && audio.paused && !audio.ended && loaded !== -1) pause(); });
  audio.addEventListener('play', () => { if (!playing) { playing = true; paint(); } });
  audio.addEventListener('ended', () => {
    if (!playing) return;
    if (waits[index] || index === slides.length - 1) {
      note.textContent = index === slides.length - 1 ? '' : endText;
      playing = index !== slides.length - 1;
      paint();
      return;
    }
    advance(index);
  });
  paint();

  return {
    button, strip,
    /** Another slide is on stage. */
    visit(value) {
      if (value === index) return;
      index = value;
      moving = false;
      note.textContent = '';
      if (strip.hidden) return;
      paintCaption();
      if (playing) speak();
      else {
        unload();
        paintTime();
      }
    },
    /** How much of the slide is shown after a step by hand, of what has `shown` of `total`: null when the step is to another slide, undefined when the times do not say it. */
    near(way, shown, total) {
      if (!follows()) return undefined;
      const counts = [...stops(total).keys()].filter(count => way > 0 ? count > shown : count < shown);
      return counts.length ? Math[way > 0 ? 'min' : 'max'](...counts) : null;
    },
    /** That step was taken: the audio goes to its time. */
    step(count, total) {
      if (!follows()) return;
      const time = stops(total).get(count);
      held = true;
      given = nextCue(time);
      audio.currentTime = time;
      note.textContent = '';
      if (playing && audio.paused) speak();
    },
    /** The reading is silent. */
    leave(value) {
      if (value && playing) pause();
      button.hidden = value;
      if (value) strip.hidden = true;
    },
    /** Paper takes the page over: the voice waits. */
    rest() { if (playing) pause(); },
    destroy() {
      playing = false;
      unload();
    },
  };
}

export const lectureNarrationSource = () => String(lectureNarration);
