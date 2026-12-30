// One file with the prototype, the library and the fonts, under a policy without unsafe-inline: script and style enter by their hash.
//   node scripts/benchmarks/equation-editors/build-prototype.mjs <mathlive package> <file.html>
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [library, output] = process.argv.slice(2), here = fileURLToPath(new URL('.', import.meta.url));
const read = (folder, name) => readFile(join(folder, name), 'utf8');
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const fonts = join(here, '../../../assets/vendor/katex/fonts');
let faces = '';
for (const name of (await readdir(fonts)).filter(name => name.endsWith('.woff2'))) {
  const [family, variant] = name.replace('.woff2', '').split('-');
  faces += `@font-face{font-family:${family};font-weight:${variant.startsWith('Bold') ? 700 : 400};font-style:${variant.endsWith('Italic') ? 'italic' : 'normal'};src:url(data:font/woff2;base64,${(await readFile(join(fonts, name))).toString('base64')}) format("woff2")}\n`;
}
const mathlive = (await read(library, 'mathlive.min.mjs')).replace(/<\/script/gi, '<\\/script');
const exported = /export\s*\{([^}]*)\}\s*;?\s*(?:\/\/[^\n]*)?\s*$/.exec(mathlive);
const local = /([\w$]+) as MathfieldElement/.exec(exported[1])?.[1] ?? 'MathfieldElement';
const code = (await read(here, 'csp-markup.js') + await read(here, 'visual-source.js')).replace(/^export (?=function|const)/gm, '') + (await read(here, 'prototype.js')).replace(/^import .*\n/gm, '');
// The library keeps its own scope: only the element leaves it.
const script = `const MathfieldElement = (() => {\n${mathlive.slice(0, exported.index)}\nreturn ${local};\n})();\n${code}`;
const style = faces + await read(here, 'prototype.css');
const policy = `default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; font-src data:; base-uri 'none'; form-action 'none'`;
const { version } = JSON.parse(await read(library, 'package.json'));
const license = (await read(library, 'LICENSE.txt')).trim();
const page = (await read(here, 'prototype.html'))
  .replace('<meta charset="utf-8">', () => `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n<!-- MathLive ${version}\n${license.replaceAll('--', '- -')}\n-->`)
  .replace('</head>', () => `<style>${style}</style>\n</head>`)
  .replace('</body>', () => `<script type="module">${script}</script>\n</body>`);
await writeFile(output, page);
console.log(`${output}: ${(page.length / 1e6).toFixed(2)} MB`);
