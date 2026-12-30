// Guppy with the policy of the editor and the equations of the study.
//   npm pack guppy-js@2.0.0-beta.3 && tar xzf guppy-js-2.0.0-beta.3.tgz
//   node scripts/benchmarks/equation-editors/guppy.mjs <guppy-js package>
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchPage } from '../../lib/browser-page.mjs';
import { siteEquations, TOPICS } from './corpus.mjs';
import { editorPolicy, serve } from './server.mjs';

const library = process.argv[2];
assert.ok(library, 'Diga a pasta do pacote guppy-js.');
const all = [...new Set([...await siteEquations(), ...Object.values(TOPICS).flat()])];
const server = await serve(library, await editorPolicy()), page = await launchPage({});
try {
  console.log(`guppy-js ${JSON.parse(await readFile(join(library, 'package.json'), 'utf8')).version}, ${(await page.cdp('Browser.getVersion')).product}`);
  await page.cdp('Page.navigate', { url: `${server.url}guppy.html` });
  await page.wait(() => page.ev('!!window.study'), 'Guppy');
  const read = list => page.ev(`${JSON.stringify(list)}.map(latex => { try { study.field.import_latex(latex); return [latex, study.field.latex()]; } catch (error) { return [latex, null, String(error.message ?? error)]; } })`);
  for (const [latex, back, error] of await read(['x+1', 'x^2', String.raw`\frac{1}{2}`, String.raw`\sqrt{x}`])) console.log(' ', latex, '→', back ?? `refused: ${error}`);
  // Spaces and braces do not count.
  const bare = latex => latex.replace(/[\s{}]/g, ''), results = await read(all);
  console.log(`Imported and read back equal: ${results.filter(([latex, back]) => back !== null && bare(latex) === bare(back)).length} of ${all.length}; refused: ${results.filter(([, back]) => back === null).length}`);
  console.log('Violations:', await page.ev('study.violations'));
} finally { await page.close(); server.close(); }
