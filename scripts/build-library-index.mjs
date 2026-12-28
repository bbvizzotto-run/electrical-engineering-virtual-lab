// Gera assets/libraries/index.json a partir dos cabeçalhos das bibliotecas do repositório e das externas listadas em external.json (component-library/official.js).
// Uso: node scripts/build-library-index.mjs [--check]   (--check só confere se o arquivo está atualizado)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { libraryIndex } from '../assets/js/component-library/official.js';

const dir = new URL('../assets/libraries/', import.meta.url), out = new URL('index.json', dir);
const external = JSON.parse(readFileSync(new URL('external.json', dir), 'utf8'));
if (external?.version !== 1 || !Array.isArray(external.libraries)) throw new Error('assets/libraries/external.json: {version: 1, libraries: [...]}');
const files = readdirSync(dir).filter((f) => f.endsWith('.evlib')).map((file) => ({ file, text: readFileSync(new URL(file, dir), 'utf8') }));
const text = `${JSON.stringify(libraryIndex(files, external.libraries), null, 2)}\n`;
if (process.argv.includes('--check')) {
  let old = ''; try { old = readFileSync(out, 'utf8'); } catch { /* sem índice */ }
  if (old !== text) { console.error('assets/libraries/index.json está desatualizado: rode node scripts/build-library-index.mjs'); process.exit(1); }
} else writeFileSync(out, text);
