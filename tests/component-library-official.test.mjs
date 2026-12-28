// Bibliotecas do EEVL (assets/libraries/, ids eevl.*): o índice gerado dos cabeçalhos, a conferência pelo sha256 do índice e a instalação só por essa origem.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {libraryIndex, createOfficialLibraries} from '../assets/js/component-library/official.js';
import {createLibraryStore} from '../assets/js/component-library/store.js';
import {createLibraryCatalog} from '../assets/js/component-library/catalog.js';
import {sha256Text} from '../assets/js/evlm/sha256.js';

const DIR = new URL('../assets/libraries/', import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith('.evlib')).map((file) => ({file, text: readFileSync(new URL(file, DIR), 'utf8')}));
const INDEX = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const HVDC = files.find((f) => f.file === 'hvdc.evlib').text, ENTRY = INDEX.libraries.find((e) => e.id === 'eevl.hvdc');
const catalog = () => createLibraryCatalog({store: createLibraryStore({indexedDB: null, BroadcastChannel: null})});
const mini = (id, version = '1.0.0') => `evlib 1\nlibrary mini\n  id = '${id}'\n  version = '${version}'\n\n  model dobro\n    ports\n      u = input()\n      y = output()\n    end\n    netlist\n      G = gain(u=u, y=y, K=2)\n    end\n  end\nend\n`;

test('o índice do repositório é o gerado dos arquivos (node scripts/build-library-index.mjs) e descreve cada biblioteca', () => {
  assert.deepEqual(INDEX, libraryIndex(files), 'índice desatualizado: rode node scripts/build-library-index.mjs');
  assert.deepEqual([ENTRY.file, ENTRY.components, ENTRY.simulators, ENTRY.sha256], ['hvdc.evlib', ['vsc_station'], ['fastsim'], sha256Text(HVDC)]);
  assert.equal(ENTRY.title['pt-BR'], 'HVDC');
});
test('o índice recusa arquivo que não é biblioteca do EEVL: id fora de eevl.*, nome de arquivo, conteúdo inválido e id repetido', () => {
  assert.throws(() => libraryIndex([{file: 'a.evlib', text: mini('joana.mini')}]), /eevl\./);
  assert.throws(() => libraryIndex([{file: 'A B.evlib', text: mini('eevl.mini')}]), /nome de arquivo/);
  assert.throws(() => libraryIndex([{file: 'a.evlib', text: 'evlm 1\nmodel x\nend\n'}]));
  assert.throws(() => libraryIndex([{file: 'a.evlib', text: mini('eevl.mini')}, {file: 'b.evlib', text: mini('eevl.mini')}]), /mesmo id/);
});

test('um id eevl.* só é aceito com a entrada do índice e o conteúdo exato dela; uma do EEVL não vira cópia', async () => {
  const c = catalog(); await c.load();
  assert.deepEqual(c.check(HVDC).errors.map((e) => e.key), ['reserved'], 'pelo arquivo ou por link continua recusada');
  assert.equal(c.check(HVDC, {official: ENTRY}).status, 'new');
  const tampered = HVDC.replace("Pref = param(10e3", "Pref = param(20e3");
  assert.deepEqual(c.check(tampered, {official: ENTRY}).errors.map((e) => e.key), ['reserved'], 'outro conteúdo com a mesma entrada é recusado');
  assert.deepEqual(c.check(mini('eevl.hvdc'), {official: {id: 'eevl.hvdc', sha256: sha256Text(mini('eevl.hvdc'))}}).status, 'new', 'a regra é id e sha256 da entrada');
  assert.deepEqual(c.check(HVDC, {official: {...ENTRY, id: 'eevl.outra'}}).errors.map((e) => e.key), ['reserved'], 'entrada de outro id');
  await assert.rejects(c.install(HVDC), (e) => e.kind === 'invalid');
  assert.equal(await c.install(HVDC, {official: ENTRY}), 'eevl.hvdc');
  assert.equal(c.check(HVDC, {official: ENTRY}).status, 'same');
  // uma versão nova do repositório: substitui; cópia, não (o id novo seria eevl.* de novo)
  const next = HVDC.replace("version = '", "version = '9"), entry2 = {...ENTRY, sha256: sha256Text(next)};
  assert.equal(c.check(next, {official: entry2}).status, 'changed');
  await assert.rejects(c.install(next, {official: entry2, mode: 'copy'}), (e) => e.kind === 'reservedCopy');
  assert.equal(await c.install(next, {official: entry2, mode: 'replace'}), 'eevl.hvdc');
  assert.equal(c.entries.length, 1);
});

test('createOfficialLibraries: lê o índice e a biblioteca do próprio site e confere o sha256; erros de rede, de índice e de conteúdo', async () => {
  const site = new Map([['index.json', JSON.stringify(INDEX)], ['hvdc.evlib', HVDC]]), asked = [];
  const fetch = async (url) => { const name = String(url).split('/').pop(); asked.push(String(url)); return site.has(name) ? {ok: true, text: async () => site.get(name)} : {ok: false, text: async () => ''}; };
  const o = createOfficialLibraries({base: 'https://eevl.example/assets/libraries/', fetch});
  const list = await o.index();
  assert.deepEqual(list.map((e) => e.id), ['eevl.hvdc']);
  assert.deepEqual(await o.get(list[0]), {text: HVDC, name: 'hvdc.evlib'});
  assert.deepEqual(asked, ['https://eevl.example/assets/libraries/index.json', 'https://eevl.example/assets/libraries/hvdc.evlib'], 'só o índice e o arquivo pedido, na pasta das bibliotecas');
  site.set('hvdc.evlib', HVDC + '\n');
  await assert.rejects(o.get(list[0]), (e) => e.kind === 'officialChanged');
  await assert.rejects(o.get({...list[0], file: '../segredo.evlib'}), (e) => e.kind === 'officialIndex', 'nome de arquivo fora do índice válido');
  await assert.rejects(createOfficialLibraries({base: 'https://x/', fetch: async () => ({ok: false})}).index(), (e) => e.kind === 'officialFetch');
  await assert.rejects(createOfficialLibraries({base: 'https://x/', fetch: async () => { throw new Error('offline'); }}).index(), (e) => e.kind === 'officialFetch');
  await assert.rejects(createOfficialLibraries({base: 'https://x/', fetch: async () => ({ok: true, text: async () => '{'})}).index(), (e) => e.kind === 'officialIndex');
  const filtered = await createOfficialLibraries({base: 'https://x/', fetch: async () => ({ok: true, text: async () => JSON.stringify({version: 1, libraries: [{...ENTRY, id: 'joana.x'}, ENTRY]})})}).index();
  assert.deepEqual(filtered.map((e) => e.id), ['eevl.hvdc'], 'uma entrada que não é do EEVL é ignorada');
});
