import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { lectureAiGuide } from '../experiments/lecture-l2/ai-guide.js';
import { EEVL_SITE, LECTURE_COMPACT_APPS, lectureAppProblem } from '../assets/js/lecture/app.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const markdown = await read('docs/EEVL-LECTURE-AI.md');
const apps = JSON.parse(await read('data/simulators.json')).filter(app => app.status === 'available');

test('Guia para IA: o texto copiado tem só a parte da IA, com todo o catálogo', () => {
  const guide = lectureAiGuide(markdown, apps);
  assert.match(guide, /^# Instruções para escrever uma aula/);
  assert.doesNotMatch(guide, /<!-- /);
  // The AI does not have the repository: a relative link would go nowhere.
  assert.doesNotMatch(guide, /\]\((?!https?:)/);
  const rows = guide.slice(guide.indexOf('| `data-app` |')).split('\n\n')[0].split('\n').slice(2);
  assert.equal(rows.length, apps.length);
  for (const [index, app] of apps.entries()) {
    const [, id, title, , compact, path] = rows[index].split(/(?<!\\)\|/).map(item => item.trim());
    assert.deepEqual([id, title.replaceAll('\\|', '|'), compact], [`\`${app.id}\``, app.title['pt-BR'] ?? app.title.en, app.id in LECTURE_COMPACT_APPS ? 'sim' : 'não']);
    assert.equal(lectureAppProblem({ attrs: { 'data-app': app.id }, children: [{ tag: 'a', attrs: { href: EEVL_SITE + path.replaceAll('`', '') } }] }), null);
  }
});

test('Guia para IA: o aplicativo do modelo está no catálogo, com o mesmo endereço', () => {
  const [, id, address] = /data-app="([^"]+)"><a href="([^"]+)"/.exec(markdown);
  assert.equal(address, EEVL_SITE + apps.find(app => app.id === id).path);
});

test('Guia para IA: textos do catálogo não quebram a tabela, e um guia sem as marcas é recusado', () => {
  const app = { id: 'a', title: { 'pt-BR': 'Um | dois' }, description: { 'pt-BR': 'Linha\ncom $& e $1' }, path: 'simulators/a/index.html' };
  assert.match(lectureAiGuide(markdown, [app]), /\| `a` \| Um \\\| dois \| Linha com \$& e \$1 \| não \| `simulators\/a\/index\.html` \|/);
  assert.throws(() => lectureAiGuide('# Guia', apps));
  assert.throws(() => lectureAiGuide(markdown.replace('<!-- catálogo -->', ''), apps));
});

test('Guia para IA: o exemplo da simulação em partes abre no editor, e o modelo dele é um .evlm válido', async () => {
  const { validateLecture } = await import('../assets/js/lecture/document.js');
  const { evlmValidate } = await import('../assets/js/evlm/tools.js');
  const guide = lectureAiGuide(markdown, apps);
  const section = guide.slice(guide.indexOf('### Simulação do FastSim em partes'));
  const example = /```html\n([\s\S]*?)```/.exec(section)[1];
  const attrsOf = text => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  // The parts as the editor reads them: a div with its attributes and one link.
  const parts = [...example.matchAll(/<div ([^>]*)><a href="([^"]+)">([^<]+)<\/a><\/div>/g)].map(([, attrs, href, title]) => {
    const { id, ...rest } = attrsOf(attrs);
    return { id, content: { tag: 'div', attrs: rest, children: [{ tag: 'a', attrs: { href }, children: [title] }] } };
  });
  const [, scriptAttrs, json] = /<script ([^>]*)>([^<]*)<\/script>/.exec(example);
  const { id, 'data-sim-app': app } = attrsOf(scriptAttrs);
  const state = JSON.parse(json);
  assert.equal(parts.length, 2);
  assert.doesNotThrow(() => validateLecture({
    version: 1, lang: 'pt-BR', title: 'Exemplo', slides: [{ id: 'slide-degrau', title: 'Resposta ao degrau', objects: parts }],
    simulations: [{ id, app, state }],
  }));
  assert.equal(state.figures, null, 'the teacher simulates and saves the graphs in the editor');
  assert.ok(!json.includes('<'), 'every < of the model is written as \\u003c');
  const checked = evlmValidate({ text: state.model });
  assert.equal(checked.ok, true, JSON.stringify(checked.problems));
});
