// The stage of the presenter mode: the lesson as the students see it, in a frame of the editor that the teacher never sees. The
// projection mirrors this frame, so it shows only the lesson (later, its exercises too, as they are part of the page of the
// student), never the editor. When the lesson changes in the editor, the stage is written again on the same slide, as a slide
// program does with a slide edited during the show.
import { buildLecturePage } from '../../assets/js/lecture/page.js';
import { renderLecturePresentation } from './presentation.js';

/** Size of the stage: the projection scales it to its screen, as it does with any mirrored window. */
export const LECTURE_STAGE_SIZE = Object.freeze({ width: 1280, height: 720 });
// A key as the teacher would press it in the presentation: the player handles black and white screens itself.
const press = (page, key) => page.body.dispatchEvent(new page.defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const STYLE = { position: 'fixed', left: '0', top: '0', width: `${LECTURE_STAGE_SIZE.width}px`, height: `${LECTURE_STAGE_SIZE.height}px`,
  border: '0', opacity: '0', 'pointer-events': 'none', 'z-index': '-1' };

/**
 * `render(model, equations)` writes the lesson; it does nothing when the page of the student is the same as the one shown.
 * `index` is the slide on the stage in the lesson, `step`, `goTo` and `cover` move it as the presentation does.
 */
export function createLectureStage({ document }) {
  let frame = null, player = null, html = '', generation = 0;
  function ensure() {
    if (frame?.isConnected) return frame;
    frame = document.createElement('iframe');
    frame.className = 'lecture-stage';
    frame.title = 'EEVL Lecture';
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    for (const [name, value] of Object.entries(STYLE)) frame.style.setProperty(name, value);
    document.body.append(frame);
    player = null; html = '';
    return frame;
  }
  const page = () => (player && frame?.isConnected ? frame.contentDocument : null);
  return {
    /** The window that the projection mirrors: an empty page until the lesson is written. */
    get window() { return ensure().contentWindow; },
    get ready() { return !!page(); },
    /** Grows each time the page is written again: a copy of the old page must be made anew (its document was replaced). */
    get generation() { return generation; },
    get index() { return player ? player.number - 1 : -1; },
    get screen() {
      const blank = page()?.querySelector('.lecture-blank');
      if (!blank) return null;
      return /255|#fff/i.test(blank.style.getPropertyValue('background')) ? 'white' : 'black';
    },
    /** Writes the lesson, keeping the slide on the stage (`slideId`, if it is still in the lesson) and its black or white screen. */
    render(model, equations, slideId) {
      const next = buildLecturePage(model, { equations });
      if (player && next === html && frame?.isConnected) return false;
      const screen = this.screen;
      const id = slideId ?? model.slides[this.index]?.id;
      let index = model.slides.findIndex(slide => slide.id === id);
      if (index < 0) index = Math.max(0, Math.min(this.index, model.slides.length - 1));
      ensure();
      player = renderLecturePresentation(frame, model, equations, index, { html: next, focus: false });
      html = next; generation++;
      if (screen) this.cover(screen);
      return true;
    },
    /** One click forward or back, as the buttons of the bar: the next step of the slide, or else the next slide. */
    step(direction) {
      const control = page()?.querySelector(direction > 0 ? '.lecture-bar [data-next]' : '.lecture-bar [data-previous]');
      if (control && control.getAttribute('aria-disabled') !== 'true') control.click();
    },
    goTo(index) {
      if (!page() || !Number.isSafeInteger(index) || index < 0) return;
      if (this.screen) press(page(), 'u');
      player.show(player.placeOf(index + 1), { focus: false, hash: false });
    },
    cover(color) {
      if (!page()) return;
      if (this.screen) press(page(), 'u');
      if (color) press(page(), color === 'white' ? 'w' : 'b');
    },
    destroy() { frame?.remove(); frame = null; player = null; html = ''; generation++; },
  };
}
