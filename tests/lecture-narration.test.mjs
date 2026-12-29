import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeLecture, validateLecture } from '../assets/js/lecture/document.js';
import { blankLecture, copyLecture, createLectureEditor } from '../assets/js/lecture/editor-state.js';
import { hasLectureNarration, isLectureMp3, keptLectureAudios, LECTURE_AUDIO, LECTURE_AUDIO_LIMIT, lectureAudioSize, lectureNarrationProblem, lectureNarrationText, setLectureNarration } from '../assets/js/lecture/narration.js';
import { buildLecturePage } from '../assets/js/lecture/page.js';

// Silence: frames of 24 bytes, MPEG-2 layer III, 8 kbit/s, 24 kHz, mono.
const silence = frames => LECTURE_AUDIO + Buffer.concat(Array.from({ length: frames }, () => Buffer.from([0xff, 0xf3, 0x14, 0xc4, ...Array(20).fill(0)]))).toString('base64');
const lesson = narration => {
  const result = blankLecture('pt-BR', 'Aula', 'Início');
  if (narration) result.slides[0].narration = narration;
  return result;
};
const policyOf = html => /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];

test('narração: o texto da fala fica com um parágrafo por linha, sem linhas vazias nem espaços repetidos', () => {
  assert.equal(lectureNarrationText('  Um   dois \r\n\r\n\ttrês\u00a0quatro \n'), 'Um dois\ntrês quatro');
  assert.equal(lectureNarrationText(' \n '), '');
});

test('narração: aceita texto, áudio ou os dois, e recusa o que não é um MP3 dentro da aula', () => {
  const audio = silence(3);
  for (const narration of [{ text: 'Fala' }, { audio }, { text: 'Uma\nDuas', audio }]) assert.equal(lectureNarrationProblem(narration), null);
  assert.equal(lectureNarrationProblem({ audio: `${LECTURE_AUDIO}SUQzBAAA` }), null, 'com etiqueta ID3');
  for (const narration of [null, {}, [], { text: '' }, { text: 'Um\n\nDois' }, { text: ' Fala' }, { text: 3 }, { text: 'a\0' }, { text: 'a'.repeat(20001) }, { text: 'Fala', voice: 'x' }]) {
    assert.equal(lectureNarrationProblem(narration)?.name, 'text', JSON.stringify(narration)?.slice(0, 40));
  }
  for (const wrong of ['', 'fala.mp3', 'https://exemplo.org/fala.mp3', LECTURE_AUDIO, `${LECTURE_AUDIO}SUQ`, `${LECTURE_AUDIO}SUQ"AAAA`, `${LECTURE_AUDIO}UklGRgAA`,
    'data:audio/webm;base64,GkXfowAA', `${LECTURE_AUDIO}SU=zAAAA`]) assert.equal(lectureNarrationProblem({ audio: wrong })?.name, 'audio', wrong);
});

test('narração: reconhece o começo de um MP3 e o separa do AAC', () => {
  const start = bytes => isLectureMp3(Buffer.from([...bytes, 0, 0, 0]).toString('base64'));
  for (const bytes of [[0xff, 0xfb, 0x90], [0xff, 0xf3, 0x14], [0xff, 0xe3, 0x14], [0xff, 0xfa, 0x90], [0x49, 0x44, 0x33]]) assert.ok(start(bytes), String(bytes));
  for (const bytes of [[0xff, 0xf1, 0x50], [0xff, 0xf9, 0x50], [0xff, 0xfd, 0x90], [0x4f, 0x67, 0x67], [0x52, 0x49, 0x46]]) assert.ok(!start(bytes), String(bytes));
  assert.ok(!isLectureMp3('%%%%'));
});

test('narração: o tamanho do áudio é o dos bytes, e não o do texto', () => {
  assert.equal(lectureAudioSize(silence(3)), 72);
  assert.equal(lectureAudioSize(`${LECTURE_AUDIO}${Buffer.from([0x49, 0x44, 0x33, 1]).toString('base64')}`), 4);
  assert.equal(lectureAudioSize(undefined), 0);
});

test('narração: um áudio de vários megabytes é conferido inteiro', () => {
  const body = 'SUQz' + 'A'.repeat(20 * 1024 * 1024);
  assert.equal(lectureNarrationProblem({ audio: LECTURE_AUDIO + body }), null);
  assert.equal(lectureNarrationProblem({ audio: `${LECTURE_AUDIO + body.slice(0, -4)}AA"A` })?.name, 'audio');
});

test('narração: o limite de 20 MB vale também para a aula aberta de um arquivo', () => {
  const audio = bytes => LECTURE_AUDIO + Buffer.concat([Buffer.from('ID3'), Buffer.alloc(bytes - 3)]).toString('base64');
  assert.equal(lectureNarrationProblem({ audio: audio(LECTURE_AUDIO_LIMIT) }), null);
  assert.match(lectureNarrationProblem({ audio: audio(LECTURE_AUDIO_LIMIT + 1) }).message, /no máximo 20 MB/);
  assert.throws(() => validateLecture(lesson({ audio: audio(22020099) })), { code: 'invalid-narration', path: 'aula.slides[0].narration.audio' });
});

test('narração: só os áudios da última aula válida ficam guardados para a validação', () => {
  const many = blankLecture('pt-BR', 'Muitos', 'Início');
  many.slides = Array.from({ length: 30 }, (_, index) => ({ id: `slide-${index + 1}`, title: 'T', objects: [], narration: { audio: silence(index + 1) } }));
  validateLecture(many);
  assert.equal(keptLectureAudios(), 30);
  delete many.slides[0].narration;
  validateLecture(many);
  assert.equal(keptLectureAudios(), 29, 'o áudio tirado não fica');
  for (let index = 1; index <= 10; index++) validateLecture(lesson({ audio: silence(100 + index) }));
  assert.equal(keptLectureAudios(), 1, 'nem os das aulas anteriores');
  // A lesson that is refused changes nothing, and a narration checked alone is not kept.
  assert.throws(() => validateLecture({ ...many, title: '' }));
  lectureNarrationProblem({ audio: silence(50) });
  assert.equal(keptLectureAudios(), 1);
  validateLecture(lesson());
  assert.equal(keptLectureAudios(), 0);
});

test('narração: fica no fim do slide, escondida, com o texto protegido', () => {
  const html = serializeLecture(lesson({ text: 'Se x < 3 & y\nDepois', audio: silence(1) }));
  assert.match(html, /<aside data-role="narration" hidden>\n {6}<p>Se x &lt; 3 &amp; y<\/p>\n {6}<p>Depois<\/p>\n {6}<audio preload="none" src="data:audio\/mpeg;base64,[A-Za-z0-9+/]+"><\/audio>\n {4}<\/aside>\n {2}<\/section>/);
  assert.throws(() => validateLecture(lesson({ text: '' })), { code: 'invalid-narration', path: 'aula.slides[0].narration.text' });
});

test('narração: só a aula que a tem leva o motor dela e a permissão de áudio', () => {
  const [plain, spoken, hidden] = [lesson(), lesson({ text: 'Fala' }), lesson({ text: 'Fala' })];
  hidden.slides[0].skip = true;
  assert.deepEqual([plain, spoken, hidden].map(hasLectureNarration), [false, true, false]);
  for (const other of [plain, hidden]) {
    const html = buildLecturePage(other);
    assert.doesNotMatch(policyOf(html), /media-src/);
    assert.doesNotMatch(html, /lectureNarration\(|narration-caption/);
  }
  const html = buildLecturePage(spoken);
  assert.match(policyOf(html), /; media-src blob: data:;/);
  assert.doesNotMatch(policyOf(html), /https?:|\*|unsafe/);
  assert.match(html, /function lectureNarration\(/);
});

test('narração: apagar o texto e o áudio tira a narração do slide', () => {
  const [slide] = lesson().slides, audio = silence(1);
  setLectureNarration(slide, 'text', ' Fala \n');
  setLectureNarration(slide, 'audio', audio);
  assert.deepEqual(slide.narration, { text: 'Fala', audio });
  setLectureNarration(slide, 'text', ' ');
  assert.deepEqual(slide.narration, { audio });
  setLectureNarration(slide, 'audio', '');
  assert.ok(!Object.hasOwn(slide, 'narration'));
});

test('editor: a cópia da aula não divide listas nem objetos com ela, e a mesma aula não é uma mudança', () => {
  const data = lesson({ text: 'Fala', audio: silence(1) });
  const copy = copyLecture(data);
  assert.deepEqual(copy, data);
  copy.slides[0].narration.text = 'Outra';
  copy.slides.push(1);
  assert.equal(data.slides.length, 1);
  assert.equal(data.slides[0].narration.text, 'Fala');
  const editor = createLectureEditor(data);
  assert.equal(editor.change(draft => { draft.title = 'Aula'; draft.author = undefined; delete draft.author; }), false);
  assert.equal(editor.change(draft => { draft.slides[0].narration.text = 'Nova'; }), true);
  editor.undo();
  assert.deepEqual(editor.model, data);
});
