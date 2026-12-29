// Bibliotecas do EEVL (assets/libraries/, ids eevl.*): o índice gerado dos cabeçalhos, a conferência pelo sha256 do índice e a instalação só por essa origem.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {libraryIndex, createOfficialLibraries, pinnedLink, searchEntries, validEntry} from '../assets/js/component-library/official.js';
import {parseLibrary, printLibrary} from '../assets/js/component-library/format.js';
import {createLibraryStore} from '../assets/js/component-library/store.js';
import {createLibraryCatalog, isOfficialId} from '../assets/js/component-library/catalog.js';
import {sha256Text} from '../assets/js/evlm/sha256.js';

const DIR = new URL('../assets/libraries/', import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith('.evlib')).map((file) => ({file, text: readFileSync(new URL(file, DIR), 'utf8')}));
const INDEX = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const HVDC = files.find((f) => f.file === 'hvdc.evlib').text, ENTRY = INDEX.libraries.find((e) => e.id === 'eevl.hvdc');
const catalog = () => createLibraryCatalog({store: createLibraryStore({indexedDB: null, BroadcastChannel: null})});
const mini = (id, version = '1.0.0') => `evlib 1\nlibrary mini\n  id = '${id}'\n  version = '${version}'\n\n  model dobro\n    ports\n      u = input()\n      y = output()\n    end\n    netlist\n      G = gain(u=u, y=y, K=2)\n    end\n  end\nend\n`;

const EXTERNAL = JSON.parse(readFileSync(new URL('external.json', DIR), 'utf8'));
test('o índice do repositório é o gerado dos arquivos e de external.json (node scripts/build-library-index.mjs) e descreve cada biblioteca', () => {
  assert.deepEqual(INDEX, libraryIndex(files, EXTERNAL.libraries), 'índice desatualizado: rode node scripts/build-library-index.mjs');
  assert.equal(ENTRY.source, 'eevl');
  assert.equal(ENTRY.extras.category, 'power-systems');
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
  const site = new Map([['index.json', JSON.stringify(INDEX)], ...files.map((f) => [f.file, f.text])]), asked = [];
  const fetch = async (url) => { const name = String(url).split('/').pop(); asked.push(String(url)); return site.has(name) ? {ok: true, text: async () => site.get(name)} : {ok: false, text: async () => ''}; };
  const o = createOfficialLibraries({base: 'https://eevl.example/assets/libraries/', fetch});
  const all = await o.index(), list = all.filter((e) => e.id === 'eevl.hvdc');
  assert.deepEqual(all.map((e) => e.id), INDEX.libraries.map((e) => e.id), 'todas as do índice, na ordem dele');
  assert.ok(all.some((e) => e.id === 'eevl.cc_cc'));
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

test('uma biblioteca do EEVL instalada é só leitura: guarda o texto exato, recusa edição (renomear, componente novo, cópia para ela) e aceita mostrar, desinstalar e substituir', async () => {
  const c = catalog(); await c.load();
  await c.install(HVDC, {official: ENTRY});
  assert.equal(c.entries[0].text, HVDC, 'o texto do índice, sem reformatar: o sha256 confere');
  assert.equal(sha256Text(c.entries[0].text), ENTRY.sha256);
  assert.deepEqual([isOfficialId('eevl.hvdc'), isOfficialId('joana.x'), isOfficialId(undefined)], [true, false, false]);
  for (const fn of [(lib) => ({...lib, title: {'pt-BR': 'Minha'}}), (lib) => lib]) await assert.rejects(c.edit('eevl.hvdc', fn), (e) => e.kind === 'readOnly');
  assert.equal(c.entries[0].text, HVDC, 'nada mudou');
  // copiar DELA para uma biblioteca pessoal continua possível
  const mine = await c.create('Minha');
  await c.edit(mine, (lib) => ({...lib, components: [...lib.components, c.entries.find((e) => e.id === 'eevl.hvdc').library.components[0]]}));
  assert.deepEqual(c.entries.find((e) => e.id === mine).library.components.map((x) => x.name), ['vsc_station']);
  await c.setEnabled('eevl.hvdc', false);
  assert.equal(c.entries.find((e) => e.id === 'eevl.hvdc').enabled, false);
  await c.remove('eevl.hvdc');
  assert.equal(c.entries.some((e) => e.id === 'eevl.hvdc'), false, 'desinstalar');
});

test('o índice: entradas que a janela não pode mostrar são ignoradas, e um arquivo que não confere faz o índice ser lido de novo', async () => {
  const bad = [{...ENTRY, version: '1'}, {...ENTRY, components: 'vsc'}, {...ENTRY, simulators: [1]}, {...ENTRY, title: 'HVDC'}, {...ENTRY, sha256: 'x'}];
  const one = createOfficialLibraries({base: 'https://x/', fetch: async () => ({ok: true, text: async () => JSON.stringify({version: 1, libraries: [...bad, ENTRY]})})});
  assert.deepEqual((await one.index()).length, 1);
  let index = {version: 1, libraries: [{...ENTRY, sha256: '0'.repeat(64)}]}, reads = 0;
  const site = createOfficialLibraries({base: 'https://x/', fetch: async (url) => { const n = String(url).split('/').pop(); if (n === 'index.json') reads++; return {ok: true, text: async () => (n === 'index.json' ? JSON.stringify(index) : HVDC)}; }});
  const [old] = await site.index();
  await assert.rejects(site.get(old), (e) => e.kind === 'officialChanged');
  index = INDEX;   // o site já tem o índice novo
  const fresh = (await site.index()).find((e) => e.id === 'eevl.hvdc');
  assert.equal(reads, 2, 'o índice foi pedido de novo');
  assert.deepEqual(await site.get(fresh), {text: HVDC, name: 'hvdc.evlib'});
  site.forget(); await site.index(); assert.equal(reads, 3);
});

// ---- L1: extras, bibliotecas externas listadas, busca e atualização ----
const EXT_TEXT = mini('joana.mini', '1.2.0').replace("  version = '1.2.0'\n", "  version = '1.2.0'\n  extras = {category: 'power-electronics', keywords: ['Ganho', 'teste'], institutions: ['UFSM']}\n");
const EXT_URL = `https://raw.githubusercontent.com/joana/bibs/${'a'.repeat(40)}/lib/mini.evlib`;
const extEntry = (o = {}) => ({url: EXT_URL, id: 'joana.mini', version: '1.2.0', title: {'pt-BR': 'Mini'}, description: {}, components: ['dobro'], componentTitles: [{}], simulators: ['fastsim'], extras: {category: 'power-electronics', keywords: ['Ganho', 'teste']}, authors: ['Joana'], license: 'MIT', sha256: sha256Text(EXT_TEXT), ...o});

test('extras: categoria, palavras-chave e instituições vão e voltam; chave desconhecida é aviso e volta igual; valor inválido é erro', () => {
  const r = parseLibrary(EXT_TEXT.replace("institutions: ['UFSM']", "institutions: ['UFSM'], futuro: {nivel: 2}"));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.library.extras, {category: 'power-electronics', keywords: ['Ganho', 'teste'], institutions: ['UFSM'], other: ['futuro: {nivel: 2}']});
  assert.deepEqual(r.warnings.map((w) => [w.key, w.params.name]), [['extrasUnknown', 'futuro']]);
  const again = parseLibrary(printLibrary(r.library));
  assert.deepEqual(again.library.extras, r.library.extras, 'ida e volta, com a chave futura');
  assert.match(printLibrary(r.library), /extras = \{category: 'power-electronics', institutions: \['UFSM'\], keywords: \['Ganho', 'teste'\], futuro: \{nivel: 2\}\}/);
  assert.doesNotMatch(printLibrary(parseLibrary(mini('a.b')).library), /extras/, 'sem extras, nenhuma linha');
  const bad = (t, key) => assert.deepEqual(parseLibrary(t).errors.map((e) => e.key), [key], t);
  bad(EXT_TEXT.replace("'power-electronics'", "'Power Electronics'"), 'extrasCategory');
  bad(EXT_TEXT.replace("keywords: ['Ganho', 'teste']", "keywords: [1, 2]"), 'extrasList');
  bad(EXT_TEXT.replace("keywords: ['Ganho', 'teste']", `keywords: [${Array.from({length: 21}, (_, i) => `'k${i}'`).join(', ')}]`), 'extrasList');
  bad(EXT_TEXT.replace(/extras = \{[^\n]*\}/, "extras = 'x'"), 'metaExtras');
});

test('externas no índice: link fixado num commit, id fora de eevl.*, campos completos e id sem repetir', () => {
  assert.deepEqual([pinnedLink(EXT_URL), pinnedLink(`https://cdn.jsdelivr.net/gh/joana/bibs@${'b'.repeat(40)}/mini.evlib`)], [true, true]);
  for (const u of ['https://raw.githubusercontent.com/joana/bibs/main/mini.evlib', `https://raw.githubusercontent.com/joana/bibs/${'a'.repeat(40)}/../x.evlib`, `https://example.com/joana/bibs/${'a'.repeat(40)}/mini.evlib`, `https://cdn.jsdelivr.net/gh/joana/bibs@1.0/mini.evlib`])
    assert.equal(pinnedLink(u), false, u);
  const idx = libraryIndex(files, [extEntry()]);
  assert.deepEqual(idx.libraries.map((e) => [e.source, e.id]), [['eevl', 'eevl.cc_cc'], ['eevl', 'eevl.hvdc'], ['eevl', 'eevl.inversores'], ['external', 'joana.mini']]);
  assert.equal(validEntry(idx.libraries.at(-1)), true);
  assert.throws(() => libraryIndex(files, [extEntry({url: 'https://raw.githubusercontent.com/joana/bibs/main/mini.evlib'})]), /fixado/);
  assert.throws(() => libraryIndex(files, [extEntry({id: 'eevl.mini'})]), /eevl/);
  assert.throws(() => libraryIndex(files, [extEntry({sha256: 'x'})]), /campos/);
  assert.throws(() => libraryIndex(files, [extEntry({components: undefined})]), /campos/);
  assert.throws(() => libraryIndex(files, [extEntry(), extEntry()]), /mesmo id/);
  assert.equal(validEntry({...ENTRY, source: 'external'}), false, 'uma do repositório não se passa por externa');
});

test('busca: todas as palavras, sem acento nem maiúscula, em título, descrição, componentes, categoria, palavras-chave, instituições e autores', () => {
  const all = [ENTRY, {...extEntry(), source: 'external', extras: {category: 'power-electronics', keywords: ['Ganho'], institutions: ['UFSM']}}];
  const ids = (q) => searchEntries(all, q, 'pt-BR').map((e) => e.id);
  assert.deepEqual(ids(''), ['eevl.hvdc', 'joana.mini']);
  assert.deepEqual(ids('estacao conversora'), ['eevl.hvdc'], 'sem acento');
  assert.deepEqual(ids('CONVERTER station'), ['eevl.hvdc'], 'em outro idioma');
  assert.deepEqual(ids('vsc_station'), ['eevl.hvdc'], 'nome do componente');
  assert.deepEqual(ids('promedio'), ['eevl.hvdc'], 'título do componente em espanhol');
  assert.deepEqual(ids('ganho ufsm'), ['joana.mini']);
  assert.deepEqual(ids('joana'), ['joana.mini'], 'autor e id');
  assert.deepEqual(ids('hvdc ganho'), [], 'todas as palavras');
});

test('uma externa: baixada pelo link fixado, conferida pelo sha256, id e versão; instala como qualquer biblioteca (editável) e avisa versão nova', async () => {
  const entry = {...extEntry(), source: 'external'};
  const index = {version: 1, libraries: [ENTRY, entry]}, asked = [];
  const fetch = async (url) => { asked.push(String(url)); if (String(url).endsWith('index.json')) return new Response(JSON.stringify(index)); return new Response(String(url) === EXT_URL ? EXT_TEXT : 'x'); };
  const o = createOfficialLibraries({base: 'https://eevl.example/assets/libraries/', fetch});
  const [, ext] = await o.index();
  assert.deepEqual(await o.get(ext), {text: EXT_TEXT, name: 'mini.evlib'});
  assert.equal(asked.at(-1), EXT_URL, 'o link fixado, e não o site do EEVL');
  await assert.rejects(o.get({...ext, sha256: sha256Text('outro')}), (e) => e.kind === 'officialChanged');
  const wrongId = mini('maria.mini', '1.2.0');
  const o2 = createOfficialLibraries({base: 'https://x/', fetch: async () => new Response(wrongId)});
  await assert.rejects(o2.get({...ext, sha256: sha256Text(wrongId)}), (e) => e.kind === 'officialChanged', 'o arquivo do link precisa ter o id e a versão da entrada');
  // no catálogo, uma externa é uma biblioteca comum: instala, edita, e manter as duas continua possível
  const c = catalog(); await c.load();
  assert.equal(await c.install(EXT_TEXT), 'joana.mini');
  await c.edit('joana.mini', (lib) => ({...lib, title: {'pt-BR': 'Minha mini'}}));
  assert.equal(c.entries[0].library.title['pt-BR'], 'Minha mini');
  const newer = EXT_TEXT.replace("version = '1.2.0'", "version = '1.3.0'");
  assert.equal(c.check(newer).status, 'changed');
  assert.equal(await c.install(newer, {mode: 'copy'}), 'joana.mini-2');
});

test('uma do EEVL guardada com outros bytes (mesmo conteúdo) não é a mesma: o resumo oferece restaurar e a instalação traz os bytes do índice', async () => {
  const store = createLibraryStore({indexedDB: null, BroadcastChannel: null});
  const c2 = createLibraryCatalog({store}); await c2.load();
  await c2.install(HVDC, {official: ENTRY});
  await store.change('eevl.hvdc', (r) => ({...r, text: r.text + '\n'}));   // uma linha a mais no fim, como gravada por outra versão
  await c2.load();
  assert.notEqual(sha256Text(c2.entries[0].text), ENTRY.sha256);
  assert.equal(c2.check(HVDC, {official: ENTRY}).status, 'changed', 'não é «a mesma» só por imprimir igual');
  await c2.install(HVDC, {official: ENTRY, mode: 'replace'});
  assert.equal(sha256Text(c2.entries[0].text), ENTRY.sha256, 'restaurada');
});

test('extras: o valor de uma chave futura volta byte a byte (espaços seguidos, quebras, comentários e aninhamento), também ao instalar e ao editar', async () => {
  const future = "futuro: {nome: 'A  B', nivel: {x: 1,   % comentário\n      y: [1, 2]}}";
  const text = EXT_TEXT.replace("institutions: ['UFSM']}", `institutions: ['UFSM'], ${future}}`);
  const r = parseLibrary(text);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.library.extras.other, [future]);
  assert.ok(printLibrary(r.library).includes(future), 'impresso igual');
  assert.deepEqual(parseLibrary(printLibrary(r.library)).library.extras.other, [future], 'ida e volta');
  const other = parseLibrary(text.replace("'A  B'", "'A B'"));
  assert.notEqual(printLibrary(other.library), printLibrary(r.library), 'valores diferentes não são a mesma biblioteca');
  const c = catalog(); await c.load();
  await c.install(text);
  assert.ok(c.entries[0].text.includes(future), 'a instalação (que regrava o texto) preserva');
  await c.edit('joana.mini', (lib) => ({...lib, title: {'pt-BR': 'Outra'}}));
  assert.ok(c.entries[0].text.includes(future), 'a edição preserva');
  assert.equal(c.check(text.replace("'A  B'", "'A B'")).status, 'changed');
});

test('externas: id e versão pelas regras do .evlib e todos os campos presentes e coerentes', () => {
  const bad = {id: 'mini', version: '1.2', version2: '01.2.0', components: [], componentTitles: [{}, {}], simulators: ['matlab'], title: {}, description: undefined, extras: undefined, authors: undefined, license: undefined};
  assert.throws(() => libraryIndex(files, [extEntry({id: 'mini'})]), /campos/, 'id sem ponto');
  assert.throws(() => libraryIndex(files, [extEntry({id: ''})]), /campos|eevl/);
  assert.throws(() => libraryIndex(files, [extEntry({version: bad.version})]), /campos/, 'versão fora do formato');
  assert.throws(() => libraryIndex(files, [extEntry({version: bad.version2})]), /campos/, 'zero à esquerda');
  assert.throws(() => libraryIndex(files, [extEntry({components: bad.components, componentTitles: []})]), /campos/, 'sem componentes');
  assert.throws(() => libraryIndex(files, [extEntry({components: ['a b'], componentTitles: [{}]})]), /campos/, 'nome de componente');
  assert.throws(() => libraryIndex(files, [extEntry({componentTitles: bad.componentTitles})]), /campos/, 'títulos fora da ordem dos componentes');
  assert.throws(() => libraryIndex(files, [extEntry({simulators: bad.simulators})]), /campos/, 'simulador desconhecido');
  assert.throws(() => libraryIndex(files, [extEntry({title: bad.title})]), /campos/, 'título vazio');
  for (const k of ['description', 'componentTitles', 'extras', 'authors', 'license']) {
    const e = extEntry(); delete e[k];
    assert.throws(() => libraryIndex(files, [e]), /campos/, `${k} faltando`);
  }
  assert.equal(validEntry({...ENTRY, id: 'eevl'}), false, 'uma do EEVL também segue a regra do id');
  const old = {...ENTRY}; delete old.source; delete old.extras; delete old.componentTitles; delete old.authors; delete old.license;
  assert.equal(validEntry(old), true, 'uma entrada do EEVL de um índice anterior continua aceita');
});

test('a origem no catálogo fica guardada à parte da versão do arquivo: editar não esconde a versão nova; instalar de outra origem a esquece', async () => {
  const c = catalog(); await c.load();
  await c.install(EXT_TEXT, {from: {version: '1.2.0', sha256: sha256Text(EXT_TEXT)}});
  assert.deepEqual(c.entries[0].catalog, {version: '1.2.0', sha256: sha256Text(EXT_TEXT)});
  await c.edit('joana.mini', (lib) => ({...lib, version: '1.2.1', title: {'pt-BR': 'Minha'}}));
  assert.equal(c.entries[0].library.version, '1.2.1', 'a versão do arquivo sobe com a edição');
  assert.deepEqual(c.entries[0].catalog.version, '1.2.0', 'a de origem continua: uma 1.2.1 publicada ainda é nova para ela');
  const copy = await c.install(EXT_TEXT.replace("version = '1.2.0'", "version = '1.3.0'"), {mode: 'copy', from: {version: '1.3.0', sha256: 'x'.repeat(64)}});
  assert.equal(c.entries.find((e) => e.id === copy).catalog, undefined, 'uma cópia com id novo não é a do catálogo');
  await c.install(EXT_TEXT.replace("version = '1.2.0'", "version = '2.0.0'"), {mode: 'replace'});
  assert.equal(c.entries.find((e) => e.id === 'joana.mini').catalog, undefined, 'substituída por um arquivo, esquece o catálogo');
});

test('o índice relido: index({fresh}) pede de novo e vê uma versão publicada depois; sem rede, a próxima abertura tenta outra vez', async () => {
  let version = '0.2.1', online = true, reads = 0;
  const fetch = async (url, opts) => { reads++; assert.equal(opts?.cache, 'no-cache', 'revalidado com o servidor'); if (!online) throw new Error('offline'); return new Response(JSON.stringify({version: 1, libraries: [{...ENTRY, version}]})); };
  const o = createOfficialLibraries({base: 'https://x/', fetch});
  assert.equal((await o.index())[0].version, '0.2.1');
  version = '0.3.0';
  assert.equal((await o.index())[0].version, '0.2.1', 'sem fresh, o que já foi lido');
  assert.equal((await o.index({fresh: true}))[0].version, '0.3.0', 'com fresh, a nova');
  online = false;
  await assert.rejects(o.index({fresh: true}), (e) => e.kind === 'officialFetch');
  online = true; version = '0.4.0';
  assert.equal((await o.index())[0].version, '0.4.0', 'depois da falha, a próxima leitura tenta de novo');
  assert.equal(reads, 4, 'a leitura sem fresh usou o que tinha');
});

test('conteúdo local igual a uma versão publicada depois: instalar pelo catálogo só adota a origem verificada, sem mudar o texto, e o aviso de versão nova some', async () => {
  const c = catalog(); await c.load();
  await c.install(EXT_TEXT, {from: {version: '1.2.0', sha256: sha256Text(EXT_TEXT)}});
  // editada aqui até ficar igual à 1.3.0 publicada
  await c.edit('joana.mini', (lib) => ({...lib, version: '1.3.0'}));
  const local = c.entries[0].text, published = local, entry13 = {version: '1.3.0', sha256: sha256Text(published)};
  assert.equal(c.entries[0].catalog.version, '1.2.0', 'antes: a origem ainda é a 1.2.0, e o catálogo avisaria da 1.3.0');
  assert.equal(c.check(published).status, 'same');
  assert.equal(await c.install(published, {from: entry13}), 'joana.mini');
  assert.deepEqual(c.entries[0].catalog, entry13, 'a origem passa a ser a 1.3.0');
  assert.equal(c.entries[0].text, local, 'o texto não mudou');
  const again = c.entries[0];
  await c.install(published, {from: entry13});
  assert.strictEqual(c.entries[0].text, again.text, 'adotar de novo não muda nada');
  await c.install(published);
  assert.deepEqual(c.entries[0].catalog, entry13, 'sem `from`, o mesmo conteúdo não mexe na origem');
});

test('adotar a origem com outra aba mexendo no mesmo registro: se ele mudou ou sumiu entre a conferência e a transação, nada é etiquetado e a adoção é recusada', async () => {
  for (const [what, race, kind] of [
    ['editada', (r) => ({...r, text: r.text.replace("version = '1.3.0'", "version = '1.4.0'")}), 'changedMeanwhile'],
    ['removida', () => null, 'gone'],
  ]) {
    const store = createLibraryStore({indexedDB: null, BroadcastChannel: null}), c = createLibraryCatalog({store});
    await c.load();
    await c.install(EXT_TEXT, {from: {version: '1.2.0', sha256: sha256Text(EXT_TEXT)}});
    await c.edit('joana.mini', (lib) => ({...lib, version: '1.3.0'}));
    const published = c.entries[0].text, entry13 = {version: '1.3.0', sha256: sha256Text(published)};
    assert.equal(c.check(published).status, 'same');
    // a outra aba grava logo antes da transação da adoção (a lista em memória ainda é a antiga)
    const real = store.change.bind(store);
    store.change = async (id, fn) => { store.change = real; await real(id, race); return real(id, fn); };
    await assert.rejects(c.install(published, {from: entry13}), (e) => e.kind === kind, what);
    await c.load();
    if (kind === 'gone') assert.equal(c.entries.length, 0, 'removida continua removida');
    else {
      assert.match(c.entries[0].text, /1\.4\.0/, 'o texto da outra aba fica');
      assert.equal(c.entries[0].catalog.version, '1.2.0', 'e a origem não vira a 1.3.0 de um conteúdo diferente');
    }
  }
});
