/**
 * Asks the frames of a lesson for their pictures (lesson-picture.js, on the other side), and decides how long to wait for them.
 *
 * Frames can divide a thread: while one opens or makes its picture, the others are silent. So the silence of each one counts from the last sign of any:
 * at most `silence` ms until a frame says that it can answer, and `work` ms from there. Whatever the others do, everything ends `total` ms after this starts.
 * Its source is embedded in the saved file: it must not use anything outside its own body.
 */
export function lecturePictures(window, { silence = 10000, work = 30000, total = 120000 } = {}) {
  const end = Date.now() + total;
  let heard = 0;
  return {
    /** A frame is opening: the others cannot be asked for more. */
    opening() { heard = Date.now(); },
    /** No time left, also for a frame that is still opening. */
    get over() { return Date.now() >= end; },
    /** Asks a frame that is open -> { svg, width, height } as it came, or null: it did not answer in time, or `stopped` (a promise) ended first. */
    ask(frame, stopped) {
      heard = Date.now();
      const id = `p${Math.random().toString(36).slice(2)}`;
      return new Promise(resolve => {
        let limit = silence, able = false, timer = 0;
        const finish = answer => {
          window.clearTimeout(timer);
          window.removeEventListener('message', listen);
          resolve(answer);
        };
        const wait = () => {
          const left = Math.min(heard + limit, end) - Date.now();
          if (left > 0) timer = window.setTimeout(wait, left); else finish(null);
        };
        const listen = ({ source, data }) => {
          if (source !== frame.contentWindow || data?.type !== 'eevl-lesson-picture' || data.id !== id) return;
          if (data.svg === undefined) {
            // Said once: again, it is not a sign of anything new.
            if (able) return;
            able = true;
            limit = work;
          }
          heard = Date.now();
          if (data.svg !== undefined) finish(data);
        };
        window.addEventListener('message', listen);
        void stopped.then(() => finish(null));
        wait();
        frame.contentWindow.postMessage({ type: 'eevl-lesson-picture', id }, '*');
      });
    },
  };
}
