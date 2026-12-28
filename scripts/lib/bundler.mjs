// The bundler of what goes inside the file of a lesson (build-lecture-apps.mjs, build-lecture-engine.mjs).
import {existsSync} from 'node:fs';
import {basename, delimiter, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const BUNDLER = '0.25.12';

/** The module of esbuild that "npm exec" put in the path, or the folder in ESBUILD. */
export async function loadBundler(script) {
  const commands = (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter(folder => basename(folder) === '.bin');
  const folder = process.env.ESBUILD ?? commands.map(place => resolve(place, '../esbuild')).find(place => existsSync(join(place, 'lib/main.js')));
  if (!folder) throw new Error(`Run: npm exec --package=esbuild@${BUNDLER} -- node ${script}`);
  const esbuild = (await import(pathToFileURL(join(folder, 'lib/main.js')))).default;
  if (esbuild.version !== BUNDLER) throw new Error(`Use esbuild ${BUNDLER}, so that the packages are the same for everyone (found ${esbuild.version}).`);
  return esbuild;
}
