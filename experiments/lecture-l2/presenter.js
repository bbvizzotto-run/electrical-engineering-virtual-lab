// Presenter mode of the Lecture, on the shared one of assets/js/presenter (docs/PRESENTER-INTEGRATION.md). As in the other
// applications, the projection is a passive mirror and the annotation screen draws over it. Unlike them, the mirror is never the
// editor: from the moment the presenter mode opens, it is the lesson as the students see it, on a stage of its own
// (presenter-stage.js) that follows every change made in the editor, as in a slide program; when the teacher also presents in the
// editor, it is that presentation. Each slide keeps its own annotations and the annotation screen shows the next slide, the notes
// and the controls to move, as in the presenter view of the slide programs.
import { createPresenterController } from '../../assets/js/presenter/controller.js?v=1.1.107';
import { createMirrorCapture, snapshotElement } from '../../assets/js/presenter/mirror.js?v=1.1.90';
import { presenterIcon } from '../../assets/js/presenter/icons.js?v=1.1.107';
import { PRESENTER_HOST_MESSAGES } from '../../assets/js/presenter/messages.js?v=1.1.86';
import { LECTURE_NOTES_LIMIT, lectureSlideIndex, validLectureAction, validLectureState } from './presenter-core.js';
import { createLectureStage } from './presenter-stage.js';

const LANGS = ['pt-BR', 'en', 'es'];
// The miniature of the next slide: the slide is 960 × 540, drawn at half its size.
export const LECTURE_NEXT_SIZE = Object.freeze({ width: 480, height: 270 });
const PREVIEW = 'presenter-preview';

// A change in the editor reaches the stage this long after the last one, so that typing does not write the lesson at every key.
const STAGE_DELAY = 300;

/**
 * `presentation` is createPresentation. `deck` gives what the editor knows: `model()` (the lesson, a new object at each change),
 * `equations(model)` (a promise of its drawn equations), `slides()` of the lesson, `current()` index of the slide in the editor,
 * `notes(index, model)` and `title(index, model)` of a slide of the lesson on the screen, and `miniature(index)` (a miniature of a
 * slide of the lesson in the editor, which is not in the page).
 */
export function createLecturePresenter({ button, presentation, deck, announce = () => {} }) {
  const document = button.ownerDocument, editor = document.defaultView;
  let capture = null, source = null, sourceGeneration = -1, sourceKey = 0, lastKey = '', revision = 0, stageWindow = null;
  const stage = createLectureStage({ document });
  // The lesson on the stage: written when the presenter mode first needs it, then again shortly after each change in the editor.
  let staged = null, pending = null, stageVersion = 0, lastSlide;
  function writeStage(model, slideId) {
    const version = ++stageVersion;
    return deck.equations(model).then(equations => {
      if (version === stageVersion) stage.render(model, equations, slideId);
    }, () => {});
  }
  // The first time, on the slide where the presentation of the editor stopped, else on the slide that the teacher is editing.
  const firstSlide = (model, resume) => (model.slides.some(slide => slide.id === resume) ? resume : model.slides[deck.current()]?.id);
  function followEditor(resume) {
    const model = deck.model();
    if (model === staged || pending) return;
    if (!staged) { staged = model; void writeStage(model, firstSlide(model, resume)); return; }
    // After that, shortly after the last change, on the slide shown.
    pending = editor.setTimeout(() => {
      pending = null; staged = deck.model();
      void writeStage(staged, stage.ready ? undefined : firstSlide(staged, resume));
    }, STAGE_DELAY);
  }
  function stopStage() {
    editor.clearTimeout(pending); pending = null; stageVersion++;
    stage.destroy(); staged = null; stageWindow = null;
  }
  // What the projection shows and what moves it: the presentation of the editor while it is open, else the stage.
  const view = () => (presentation.isOpen ? presentation : stage);
  // The mirror follows the window of the lesson on the screen. Its revision keeps growing when that window changes.
  function mirror() {
    if (presentation.isOpen) lastSlide = presentation.slideId;
    else {
      // Back from the presentation of the editor: the stage goes on from the slide where it stopped.
      if (lastSlide !== undefined && stage.ready) stage.goToSlide(lastSlide);
      followEditor(lastSlide);
      lastSlide = undefined;
    }
    if (!presentation.isOpen) stageWindow = stage.window;
    const target = presentation.window ?? stageWindow;
    // A stage written again has a new page in the same window: its copy is made anew too.
    const generation = target === stageWindow ? stage.generation : -1;
    if (target !== source || generation !== sourceGeneration) {
      try { capture?.destroy(); } catch { /* the frame of a closed presentation is gone */ }
      source = target; sourceGeneration = generation; sourceKey++;
      capture = createMirrorCapture({ source: target,
        // The bar that the teacher uses to move and the black or white screen of the player stay out of the copy: the projection
        // draws that screen from `slides.screen`, and the annotation screen keeps showing the slide.
        exclude: node => !!node?.closest?.('.lecture-bar, .lecture-blank'),
        // The pointer of the teacher is shown only over the presentation in the editor; the stage is seen by nobody but the copy.
        cursorHidden: () => !presentation.isOpen || !!document.getElementById(PREVIEW)?.open });
    }
    const picture = capture.capture(), key = `${sourceKey}:${picture.revision}`;
    if (key !== lastKey) { lastKey = key; revision++; }
    return { ...picture, revision };
  }

  // The picture of the next slide is taken again only when its miniature changes (an equation drawn later, for example).
  let next = { host: null, observer: null, picture: null, revision: 0 };
  function nextPicture(id) {
    // The miniatures are those of the lesson in the editor: a slide that is no longer there has none.
    const index = id === undefined ? -1 : deck.slides().findIndex(slide => slide.id === id);
    if (index < 0) return null;
    const host = deck.miniature(index);
    if (host !== next.host) {
      next.observer?.disconnect();
      next = { host, observer: new editor.MutationObserver(() => { next.picture = null; }), picture: null, revision: next.revision };
      next.observer.observe(host.shadowRoot ?? host, { subtree: true, childList: true, attributes: true, characterData: true });
    }
    if (!next.picture) {
      const { width, height } = LECTURE_NEXT_SIZE;
      host.style.setProperty('width', `${width}px`);
      host.style.setProperty('height', `${height}px`);
      host.shadowRoot?.querySelector('.sheet')?.style.setProperty('transform', `scale(${width / 960})`);
      next.observer.takeRecords();
      next.picture = { ...snapshotElement(host, { width, height }), revision: ++next.revision };
    }
    return next.picture;
  }

  let startedAt = null;
  function slides() {
    const on = view(), model = on.model;
    // The stage is still being written (equations are drawn first): nothing is presented yet.
    if (!model) return { presenting: false, position: 0, total: deck.slides().filter(slide => !slide.skip).length, title: '', next: null, nextTitle: '', notes: '', screen: null, startedAt: null };
    startedAt ??= Date.now();
    // Everything comes from the lesson on the screen, which can be behind the editor for a moment after a change.
    const lesson = model.slides, shown = lesson.map((_slide, index) => index).filter(index => !lesson[index].skip);
    const index = on.index, following = shown.find(at => at > index) ?? -1;
    return { presenting: true, position: Math.max(1, shown.filter(at => at <= index).length), total: Math.max(1, shown.length),
      title: deck.title(index, model).slice(0, 500), next: nextPicture(lesson[following]?.id),
      nextTitle: following < 0 ? '' : deck.title(following, model).slice(0, 500),
      notes: deck.notes(index, model).slice(0, LECTURE_NOTES_LIMIT), screen: on.screen, startedAt };
  }
  const slideId = () => view().slideId;

  const controller = createPresenterController({ button, announce,
    presentationUrl: new URL('presenter.html', import.meta.url),
    validateState: validLectureState, validateAction: validLectureAction,
    getAnnotationContext: () => (slideId() ? `slide:${slideId()}` : 'lesson'),
    getContent: () => ({ mirror: mirror(), lang: LANGS.includes(document.documentElement.lang) ? document.documentElement.lang : 'en',
      theme: 'light', options: { layout: 'mirror', showConsole: false, fontSize: 22 }, slides: slides() }),
    getContentSignature: state => [state.slides.presenting, state.slides.position, state.slides.total, state.slides.title,
      state.slides.next?.revision ?? null, state.slides.nextTitle, state.slides.notes, state.slides.screen, state.slides.startedAt],
    onAppAction(action) {
      if (action.type !== 'lecture') return false;
      const on = view();
      if (!on.model) return true;
      const covered = on.screen;
      // As in the player, B or W again, or a move, shows the slide again (a move does not change the slide while it is covered);
      // a slide number goes there and shows it.
      if (action.command === 'black' || action.command === 'white') on.cover(covered === action.command ? null : action.command);
      // The number is the position shown on the annotation screen ("Slide 3 of 5"), counted among the slides presented.
      else if (action.command === 'go') { const at = lectureSlideIndex(on.model.slides, action.position); if (at >= 0) on.goTo(at); }
      else if (action.command === 'show' || covered) on.cover(null);
      else on.step(action.command === 'next' ? 1 : -1);
      return true;
    },
    // Nobody looks at the lesson: the stage and what runs in it (the applications of its slides) stop until a window connects again.
    onIdle() {
      try { capture?.pause(); } catch { /* gone */ }
      if (source && source === stageWindow) { try { capture?.destroy(); } catch { /* gone */ } capture = null; source = null; }
      stopStage(); startedAt = null;
    },
    onDestroy() { try { capture?.destroy(); } catch { /* gone */ } stopStage(); next.observer?.disconnect(); },
  });

  /** The same control in the bar of the presentation, where the button of the editor is covered. */
  function decorate(page) {
    // The presentation has just opened: the lesson time counts from here if the presenter mode has not started it already.
    startedAt ??= Date.now();
    const control = page.createElement('button');
    control.type = 'button';
    control.dataset.presenter = '';
    const text = (PRESENTER_HOST_MESSAGES[document.documentElement.lang] ?? PRESENTER_HOST_MESSAGES.en).open;
    control.title = text;
    control.setAttribute('aria-label', text);
    control.append(presenterIcon('presenter', page));
    // The click in the frame counts as a gesture of the editor, which opens the projection.
    control.addEventListener('click', () => button.click());
    page.querySelector('.lecture-bar [data-back]')?.before(control);
  }
  return { ...controller, decorate, stage };
}
