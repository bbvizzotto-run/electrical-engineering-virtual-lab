// The application in a slide answers the lesson that asks for a still picture of it (lesson-picture.js), as when the lesson becomes a PDF.
// The code of the picture only comes with the first question.
import {PICTURE_MESSAGE} from './lesson-picture-message.js';

/** Is `source` the window that holds this page, or one around that one? The editor presents a lesson in a frame of its own page. */
export function isAround(source, host = globalThis) {
  for (let window = host, depth = 0; depth < 20 && window.parent && window.parent !== window; window = window.parent, depth++) if (window.parent === source) return true;
  return false;
}

/** Only for a page in a slide: it shows what the lesson gave it and what was done there, and nothing of the browser of the reader. */
export function answerPictures(host = globalThis) {
  host.addEventListener('message', ({data, source}) => {
    if (data?.type !== PICTURE_MESSAGE || typeof data.id !== 'string' || !/^[\w-]{1,64}$/.test(data.id) || !source || !isAround(source, host)) return;
    // So that the lesson knows that it is worth waiting.
    host.parent.postMessage({type: PICTURE_MESSAGE, id: data.id}, '*');
    import('./lesson-picture.js').then(({sendPicture}) => sendPicture(data.id, host))
      .catch(() => { host.parent.postMessage({type: PICTURE_MESSAGE, id: data.id, svg: null, width: 0, height: 0}, '*'); });
  });
}
