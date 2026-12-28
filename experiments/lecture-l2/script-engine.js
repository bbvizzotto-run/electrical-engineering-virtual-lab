import { openLectureScript } from '../../assets/js/lecture/script-lock.js';
import { createLectureScripts } from '../../assets/js/lecture/script-run.js';

const FILE = 'data/lecture-script-engine.json';
let engine = null;

/** The engine that goes in a lesson with scripts, in Base64. The single-file editor carries a copy of it. */
export function loadLectureEngine() {
  engine ??= (async () => {
    const embedded = document.getElementById('lecture-app-files');
    if (embedded) return JSON.parse(JSON.parse(embedded.textContent)[FILE]).engine;
    const response = await fetch(`../../${FILE}`);
    if (!response.ok) throw new Error(`${FILE}: ${response.status}`);
    return (await response.json()).engine;
  })();
  engine.catch(() => { engine = null; });
  return engine;
}

/** Runs the scripts of a lesson in the editor, with the engine that the student will have. */
export const lectureScripts = createLectureScripts(loadLectureEngine, {}, openLectureScript);
