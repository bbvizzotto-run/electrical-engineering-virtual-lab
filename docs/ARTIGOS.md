# Artigos para simular

A página [papers.html](../papers.html) lista modelos do FastSim que acompanham artigos já publicados. Não há cadastro nem envio pelo site: o autor manda o modelo por e-mail ou por PR, e o
responsável pelo EEVL, ou um colega que ele indicar, confere e aprova.

**Envie o arquivo pronto, e não só o artigo:** o modelo do FastSim (`.evlm`) ou o script do EEVL Scripts (`.m`). O PDF ou o link do artigo não bastam: o EEVL não converte artigos em modelos nem em scripts, e o arquivo é o que entra na página. Junto vão o DOI e as figuras que ele reproduz (cenários com `shows` no modelo; `@shows` no script).

**Dois caminhos, FastSim ou Scripts.** FastSim (`.evlm`) quando os resultados vêm de simular um circuito ou um sistema de blocos no tempo; EEVL Scripts (`.m`) quando vêm de cálculo (equações,
sinais, projeto de controle, otimização, dados). A página tem, para cada caminho, um **guia para a IA** (arquivo único para baixar e anexar com o PDF) e um **prompt para copiar**, para que o
autor peça a uma IA (ChatGPT, Claude…) o arquivo a partir do artigo. Os guias são **gerados** por `node scripts/build-ai-packs.mjs` (e conferidos por teste) a partir da documentação:
`assets/ai/evlm-fastsim-para-ia.md` (tarefa em `docs/evlm/AI-ARTIGO.template.md`, linguagem e catálogo de `docs/evlm/`) e `assets/ai/scripts-para-ia.md` (tarefa em `docs/SCRIPT-ARTIGO.template.md`, ajuda
e registro de funções do EEVL Scripts). Para testar um `.m` na linha de comando: `node scripts/run-script.mjs arquivo.m`; para um `.evlm`: `node scripts/evlm.mjs check arquivo.evlm`.
Um agente (Haiku), só com o guia e um artigo de teste, escreveu um modelo e um script que rodam; o que ele achou confuso foi corrigido nos guias.

## O que o artigo precisa ter

- Publicado, com DOI. De preferência em acesso aberto; os outros também podem entrar, porque a página não copia o texto nem as figuras, só aponta para o DOI.
- Um `.evlm` com `authors`, `license` e `publication = paper(...)` com autores, título, ano, revista ou congresso (`venue`) e DOI.
- Ao menos um [cenário](FAST-SIM.md#cenários) com `shows=['Fig. 6']`, que diz o que ele reproduz.
- O que difere do artigo: valores que ele não informa e números que não coincidem. Esses valores são marcados como escolhidos, nunca atribuídos ao artigo.

O modelo aprovado fica no EEVL como exemplo do FastSim. Assim ele abre protegido, continua disponível se o repositório do autor sair do ar, e os
[exemplos de referência](FAST-SIM.md) avisam se uma mudança no simulador alterar os resultados.

**Estar na página não é validação** dos resultados científicos do artigo. Quer dizer que o modelo abre, roda e diz o que reproduz.

## Artigo reproduzido por um script (EEVL Scripts)

O script é um `.m` com o cabeçalho de [Dados do trabalho](SCRIPT-STUDIO.md#scripts-por-link-e-dados-do-trabalho) (`@title`, `@author`, `@license`, `@publication` com autores, título, ano, revista ou congresso e DOI), mais:

- `% @reference` com a citação do artigo em uma linha, contendo o DOI;
- `% @shows Fig. 6; Tabela 5`: o que o script reproduz, como no `shows` dos cenários do FastSim.

Ele fica em `data/paper-scripts/<id>.m` e a entrada de `data/papers.json` ganha `"app": "scripts"` e `"script": "data/paper-scripts/<id>.m"` no lugar de `example`. `node scripts/build-papers.mjs` escreve `model`
(título, autores, revista ou congresso, DOI, citação e figuras, lidos do cabeçalho) e o `sha256` do arquivo; recusa um cabeçalho incompleto, dizendo o que falta. O botão do cartão abre o script no EEVL Scripts por link
(`?script=`, protegido), a partir da `main` do repositório e com o `#sha256=` do arquivo: se o arquivo mudar sem rodar o `build-papers`, o teste reprova. O script roda só no navegador do leitor (Run no original ou Minha análise).
`@author` (quem escreveu o script) e `@license` são obrigatórios na entrada publicada (um rascunho da IA pode deixá-los pendentes, mas não o arquivo aprovado); `year` e `doi` são conferidos; `script` só pode ser `data/paper-scripts/<id>.m`. O teste roda o script (Fast Run, no Node) e reprova se der erro ou se imprimir `FAIL`: por isso o script deve ser autocontido (os dados do artigo dentro dele) e terminar com checks contra os números do artigo.O link aponta para a `main`, com o `#sha256=` do arquivo: o arquivo e a entrada mudam juntos numa PR, e um conteúdo diferente do registrado é recusado. O link não guarda versões antigas (a versão fica no histórico do Git); o `id` da entrada é um só segmento (`a-z`, `0-9` e hífen). Os demais campos da entrada (`topics`, `access`, `reproduces`, `keywords`, `summary`, `differences`) são os mesmos do FastSim. Um script de um artigo só entra no repositório com a autorização de quem o escreveu: ele fica público.

## Como incluir (modelo do FastSim)

1. Ponha o arquivo em `experiments/fast-sim/examples/` e registre-o em `experiments/fast-sim/examples.js`, com o nome nos três idiomas em `experiments/fast-sim/locales.json`.
2. Rode `npm run examples:build` e `node scripts/reference-examples.mjs --update <id> --reason "artigo novo"`.
3. Acrescente a entrada em `data/papers.json`:

| Campo | Conteúdo |
|---|---|
| `id`, `example` | identificador do artigo e do exemplo |
| `topics` | uma ou mais áreas de `data/categories.json` |
| `access`, `license` | `open` ou `closed`; licença do texto do artigo, se houver |
| `added` | dia em que entrou, `2026-12-23` |
| `reproduces` | `full` quando os cenários dão os resultados indicados; `partial` quando algo difere |
| `keywords`, `summary`, `differences` | nos três idiomas; `differences` é obrigatório com `partial` |

4. Rode `node scripts/build-papers.mjs`. Ele escreve `model` (título, autores, revista ou congresso, DOI, citação e figuras) a partir do `.evlm` e recusa um modelo incompleto, dizendo o que falta. Não edite esse campo à mão.
5. Rode `npm run offline:manifest` e `npm test`.

A busca vê título, autores, revista ou congresso, ano, DOI, figuras, palavras-chave, resumo e área nos três idiomas, sem diferenciar acentos. Um nome também acha o autor escrito com iniciais ou invertido (`L. V. Bellinaso`, `Bellinaso, L.`), e o que vem entre aspas é buscado como frase. No cartão, cada autor e a revista ou congresso são botões que fazem essa busca. `papers.html?q=mrac` abre a página já com a busca.

Para um **script**: ponha o `.m` em `data/paper-scripts/<id>.m`, acrescente a entrada em `data/papers.json` com `"app": "scripts"`, `"script"` e os campos da tabela acima (sem `example`), rode `node scripts/build-papers.mjs` (escreve `model` e o `sha256`), `npm run offline:manifest` e `npm test`. Teste antes com `node scripts/run-script.mjs data/paper-scripts/<id>.m`.

Código: `assets/js/papers-core.js` (busca e filtros), `assets/js/papers.js` (página), `scripts/build-papers.mjs`. Testes: `tests/papers.test.mjs` e `scripts/check-papers-browser.mjs`.
