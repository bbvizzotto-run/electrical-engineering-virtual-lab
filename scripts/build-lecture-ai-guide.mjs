// Catalog of applications in docs/EEVL-LECTURE-AI.md, from data/simulators.json. With --check, only compares.
import { readFile, writeFile } from 'node:fs/promises';
import { EEVL_SITE } from '../assets/js/lecture/app.js';

const file = new URL('../docs/EEVL-LECTURE-AI.md', import.meta.url);
const [guide, apps] = [(await readFile(file, 'utf8')).replace(/\r\n?/g, '\n'), JSON.parse(await readFile(new URL('../data/simulators.json', import.meta.url), 'utf8'))];
const cell = text => text.replace(/\s+/g, ' ').replaceAll('|', '\\|').trim();
const rows = apps.filter(app => app.status === 'available').map(app =>
  `| \`${app.id}\`${app.lessonView ? ' (compacto)' : ''} | ${cell(app.title['pt-BR'] ?? app.title.en)} | ${cell(app.description?.['pt-BR'] ?? app.description?.en ?? '')} | \`${app.path}\` |`);
const catalog = `Endereço: \`${EEVL_SITE}\` seguido do caminho.\n\n| \`id\` | Título | O que ensina | Caminho |\n| --- | --- | --- | --- |\n${rows.join('\n')}`;
const parts = /^([\s\S]*<!-- catálogo: início[^\n]*-->\n)[\s\S]*(<!-- catálogo: fim -->[\s\S]*)$/.exec(guide);
if (!parts) throw new Error('Marcas do catálogo não encontradas.');
const result = `${parts[1]}\n${catalog}\n\n${parts[2]}`;
if (process.argv.includes('--check')) {
  if (result !== guide) { console.error('docs/EEVL-LECTURE-AI.md desatualizado: rode npm run lecture:guide.'); process.exitCode = 1; }
} else await writeFile(file, result);
