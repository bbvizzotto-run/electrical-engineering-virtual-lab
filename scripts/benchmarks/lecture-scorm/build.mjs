// Builds the package of the lesson of L11k.0.
//   CHROME=… node scripts/benchmarks/lecture-scorm/build.mjs [lesson.html] <package.zip>
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchPage } from '../../lib/browser-page.mjs';
import { lectureScormZip } from './package.js';

/** The page for the student, as the editor saves it: the equations are drawn in the browser. */
export async function buildScorm(lesson = fileURLToPath(new URL('aula.html', import.meta.url))) {
  const html = await readFile(lesson, 'utf8');
  const browser = await launchPage({});
  try {
    await browser.navigate('/experiments/lecture-l2/');
    const { page, title, id } = await browser.ev(`(async () => {
      const [{ parseLectureHtml }, { buildLecturePage }, { createLectureMath }] = await Promise.all(['html', 'page', 'math'].map(name => import('/assets/js/lecture/' + name + '.js')));
      const lesson = parseLectureHtml(${JSON.stringify(html)});
      return { page: buildLecturePage(lesson, { equations: await createLectureMath(document).all(lesson) }), title: lesson.title, id: lesson.lessonId };
    })()`);
    return lectureScormZip({ page, title, id });
  } finally { await browser.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2), output = files.pop();
  if (!output) throw new Error('Diga o arquivo .zip.');
  const zip = await buildScorm(...files);
  await writeFile(output, zip);
  console.log(`${output}: ${(zip.length / 1000).toFixed(0)} KB`);
}
