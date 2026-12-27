/**
 * The translator and the runtime of EEVL Scripts in a single classic script, for the lessons that have a question with a script:
 * data/lecture-script-engine.json, in gzip and Base64, as it goes inside the file of the lesson.
 *   npm run lecture:engine
 * A change in EEVL Scripts does not make the package wrong: the editor and the student use the same one. Build it again to bring the change to
 * the lessons. --check needs no bundler: it reads the package, and says how many of its files changed since.
 */
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync, gzipSync} from 'node:zlib';
import {loadBundler} from './lib/bundler.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const target = resolve(root, 'data/lecture-script-engine.json');
const digest = (text, length = 64) => createHash('sha256').update(text).digest('hex').slice(0, length);
const read = async path => (await readFile(resolve(root, path), 'utf8')).replace(/\r\n?/g, '\n');

if (process.argv.includes('--check')) {
  const {engine, bytes, sha256, sources} = JSON.parse(await readFile(target, 'utf8'));
  const text = gunzipSync(Buffer.from(engine, 'base64')).toString();
  if (Buffer.byteLength(text) !== bytes || digest(text) !== sha256) throw new Error('data/lecture-script-engine.json is damaged. Run npm run lecture:engine.');
  let changed = 0;
  for (const [path, known] of Object.entries(sources)) if (digest(await read(path).catch(() => ''), 16) !== known) changed += 1;
  console.log(changed ? `Engine of the lessons: ${changed} of ${Object.keys(sources).length} files changed since it was built.` : 'Engine of the lessons: up to date.');
} else {
  const esbuild = await loadBundler('scripts/build-lecture-engine.mjs');
  const {outputFiles: [{text}], metafile} = await esbuild.build({
    absWorkingDir: root, entryPoints: ['assets/js/lecture/script-worker.js'], bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'utf8',
    legalComments: 'none', write: false, metafile: true, logLevel: 'error', outfile: 'engine.js',
    // The address of the site has no use in the Worker of a lesson, that cannot reach it.
    define: {'import.meta.url': '"https://eevl.invalid/"'},
  });
  // Same module with two addresses would be two registries of functions.
  const files = Object.keys(metafile.inputs);
  if (files.some(path => path.includes('?'))) throw new Error('A module came with a version in its address.');
  const sources = Object.fromEntries(await Promise.all(files.sort().map(async path => [path, digest(await read(path), 16)])));
  const engine = gzipSync(text, {level: 9}).toString('base64');
  await writeFile(target, `${JSON.stringify({engine, bytes: Buffer.byteLength(text), sha256: digest(text), sources}, null, 1)}\n`, 'utf8');
  console.log(`${files.length} files, ${Math.round(text.length / 1000)} KB, ${Math.round(engine.length / 1000)} KB in the lesson.`);
}
