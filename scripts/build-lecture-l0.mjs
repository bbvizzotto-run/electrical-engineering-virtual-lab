import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const source = new URL('../experiments/lecture-l0/', import.meta.url);
const hash = source => `'sha256-${createHash('sha256').update(source, 'utf8').digest('base64')}'`;

export async function buildLectureL0() {
  const [template, css, js] = await Promise.all(
    ['aula.template.html', 'study.css', 'study.js'].map(name =>
      readFile(new URL(name, source), 'utf8').then(value => value.replace(/\r\n?/g, '\n'))),
  );
  const policy = [
    "default-src 'none'", "base-uri 'none'", "form-action 'none'",
    `script-src ${hash(js)}`, `style-src ${hash(css)}`, 'worker-src blob:',
  ].join('; ');
  return template.replace('<!-- STUDY_CSP -->', () =>
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`)
    .replace('<!-- STUDY_CSS -->', () => `<style>${css}</style>`)
    .replace('<!-- STUDY_JS -->', () => `<script>${js}</script>`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const output = process.argv[2];
  if (!output) throw Error('Uso: node scripts/build-lecture-l0.mjs arquivo.html');
  await writeFile(output, await buildLectureL0(), 'utf8');
}
