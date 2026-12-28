import { isLectureAppInside } from '../../assets/js/lecture/app.js';
import { buildLectureApp, lectureAppEquations, lectureAppFiles, lectureAppPackage } from '../../assets/js/lecture/embedded-app.js';

/** Applications for the file of the lesson, ready to be saved. `math` is createLectureMath: it draws their equations. */
export function createEmbeddedApps(math) {
  const kept = new Map();
  let files = null;
  /** A file of the site. The single-file editor carries a copy of the ones that it needs. */
  async function read(path) {
    const embedded = document.getElementById('lecture-app-files');
    if (embedded) {
      files ??= JSON.parse(embedded.textContent);
      if (!Object.hasOwn(files, path)) throw new Error(path);
      return files[path];
    }
    const response = await fetch(`../../${path}`);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.text();
  }
  async function build(id, lang) {
    const source = JSON.parse(await read(lectureAppPackage(id)));
    const { language, ...paths } = lectureAppFiles(source, lang);
    const [locales, messages, ...styles] = await Promise.all([paths.locales, paths.messages, ...paths.styles].map(read));
    const texts = JSON.parse(locales)[language];
    const drawings = await Promise.all(lectureAppEquations(source, texts).map(math.request));
    return { ...buildLectureApp(source, { language, styles, texts, messages: JSON.parse(messages), drawings }), complete: drawings.every(({ svg }) => svg) };
  }
  function get(id, lang) {
    const key = `${id} ${lang}`;
    if (!kept.has(key)) {
      const result = build(id, lang);
      kept.set(key, result);
      const forget = () => kept.delete(key);
      // An equation that could not be drawn now can be drawn the next time.
      result.then(({ complete }) => { if (!complete) forget(); }, forget);
    }
    return kept.get(key);
  }
  return {
    get,
    /** The ones that the lesson asks for. `complete` is false in one with an equation that stays as LaTeX, and `failed` has the title of each one that has to open from the site. */
    async all({ lang, slides }) {
      const asked = new Map(slides.flatMap(({ objects }) => objects).filter(({ content }) => isLectureAppInside(content))
        .map(({ content }) => [content.attrs['data-app'], content.children.find(child => child.tag === 'a').children.join('')]));
      const failed = [];
      const packages = await Promise.all([...asked].map(([id, title]) => get(id, lang).catch(() => { failed.push(title); return null; })));
      return { packages: packages.filter(Boolean), failed };
    },
  };
}
