# Bibliotecas de componentes: arquivo `.evlib`

Contrato do que está **implementado** no FastSim e no EEVL Spice. O histórico das
decisões e o que ficou para depois estão em [BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md).

Uma biblioteca funciona como uma *playlist*: a pessoa cria componentes no canvas (submodelos com portas no FastSim, circuitos ou
subcircuitos no EEVL Spice) e os coloca na biblioteca que quiser. Ela serve
**somente para a paleta**. O circuito recebe uma cópia do componente e não depende mais da biblioteca.

Um `.evlm` também pode citar uma biblioteca, com `lib = library('x.evlib')` e `X = lib.buck(...)` (etapa 14 de [evlm/PLANO.md](evlm/PLANO.md), por arquivo
da pasta; por link é a 15). Ao abrir o modelo no FastSim, a biblioteca aparece na paleta e o modelo recebe uma cópia de cada componente que usa, como a paleta faz,
com a linha do `library` guardada ([evlm/README.md](evlm/README.md), «Bibliotecas e arquivos por link»; Decisão 24). Biblioteca é sempre o `.evlib`; o `.evlm` não é
biblioteca ([BIBLIOTECAS-COMPONENTES.md](BIBLIOTECAS-COMPONENTES.md), Decisão 23 e Questões 23 a 29).

## 1. O arquivo

```
evlib 1
library conversores
  title = text(pt_BR='Conversores prontos', en='Ready-made converters')
  id = 'joana.conversores'
  version = '1.2.0'
  authors = ['Joana Silva']
  license = 'CC-BY-4.0'

  model buck                       % primeiro nível: componente da paleta
    title = text(pt_BR='Buck síncrono')
    ports
      vin = electrical()
      vout = electrical()
      gnd = electrical()
    end
    netlist
      X1 = celula(p=vin, n=vout, m=gnd)
    end
    model celula ... end           % dentro de outro modelo: peça auxiliar, fora da paleta
  end

  model boost ... end
end
```

- Texto UTF-8. A primeira linha é `evlib 1`; a seguinte, `library nome`. Cada `model` tem a sintaxe do `.evlm` ([evlm/README.md](evlm/README.md)) e passa pelo mesmo leitor.
- Fora dos modelos só há `title`, `description` (`text(...)`), `id`, `version`, `license` (textos) e `authors` (lista de textos), uma vez cada.
- **Obrigatórios:** `id` (`autor.nome`, minúsculas, até 64 caracteres) e `version` (`1.2.3`). O aplicativo os preenche nas bibliotecas criadas nele. Ids `eevl.*` são recusados: ficam para as bibliotecas do próprio EEVL.
- **Nome de componente:** letras, dígitos e `_`, começando por letra, até 48, sem `__`. A ordem no arquivo é a da paleta. Dois modelos de mesmo nome no mesmo nível são erro.
- Um componente não usa outro do primeiro nível; a peça comum aos dois se repete dentro de cada um.
- **Limites:** 2 MiB, 200 componentes, títulos de 80 caracteres e descrições de 2 000.
- **`extras`** (opcional): o que o catálogo usa para achar e agrupar, `extras = {category: 'power-electronics', institutions: ['UFSM'], keywords: ['buck', 'boost']}`. `category` em minúsculas com hífens (até 40 caracteres); até 10 instituições (120 caracteres cada) e 20 palavras-chave (40 cada). Uma chave que este EEVL não conhece é aviso, e não erro, e volta igual ao gravar: campos futuros não quebram versões antigas.
- **Autores:** cada item de `authors` é um nome ou `person('Nome', institution='...', orcid='...')`, como no `.evlm`. Na janela, um por linha: `Nome; instituição; ORCID`.
- Autoria e licença são **declaradas** por quem fez a biblioteca; o EEVL não as confirma, nem revisa ou valida bibliotecas de terceiros, e a janela diz isso.

## 2. No FastSim

- **Aba Modelo › Submodelos › Adicionar à biblioteca…** escolhe uma biblioteca ou cria outra. O nome digitado vira o título na paleta e, sem acentos nem espaços, o nome do modelo. Um nome que já existe só é substituído com a caixa marcada.
- **Componentes › Bibliotecas…** cria, renomeia, dá autoria, licença e descrição, mostra ou esconde, exporta, instala um arquivo e exclui bibliotecas; e reordena, renomeia, copia e remove componentes. Com um modelo aberto que tem portas (ou dentro de um submodelo), oferece adicioná-lo.
- **Trabalho a citar** (opcional, na mesma janela da descrição): só para componentes propostos num trabalho. Uma citação completa por linha, com o DOI se houver, na linha `references = works('...', '...')` do `model`; até 10, de 1 000 caracteres. Vai com a cópia, aparece nas propriedades e no botão **Citar** do FastSim e do EEVL Spice, que lista só os trabalhos dos componentes usados no circuito. O EEVL repete o que o autor do componente escreveu: não confere nem completa a citação.
- **Descrição e citação…** de um componente: para que serve e como usar, um texto por idioma, na linha `description = text(...)` do `model`. Aparece na dica da paleta e nas propriedades do componente colocado, nos dois simuladores. Gravar o modelo outra vez conserva a descrição, se o novo não traz a sua.
- **Como usar**, na mesma janela, abre a página «Bibliotecas de componentes» da ajuda (`assets/js/help/tutorials/fastsim/libraries.*.json`).
- **Paleta:** uma categoria por biblioteca mostrada, antes de «Submodelos». Cada componente só é lido e desenhado quando o botão dele está perto de aparecer.
- **Grupos do EEVL na paleta**, na mesma janela (FastSim e EEVL Spice): cada categoria do próprio EEVL tem uma caixa que a mostra ou esconde. Tudo vem ligado. A escolha fica neste navegador, uma para cada aplicativo, e só muda a paleta: os tipos continuam no simulador, os circuitos que os usam abrem e simulam igual, e a busca ainda encontra o componente, com o botão que traz o grupo de volta.
- **Instalar por link:** só de `raw.githubusercontent.com`, `gist.githubusercontent.com` e `cdn.jsdelivr.net` (o endereço da página do arquivo no GitHub ou de um Gist é convertido), só quando a pessoa pede, sem credenciais, até 2 MiB e 10 s. Com `#sha256=<hash do arquivo>` no fim do link, só serve aquele conteúdo exato. O aplicativo nunca instala nem baixa nada sozinho. Para atualizar, use o mesmo link outra vez.
- **Catálogo de bibliotecas…** (seção 6) lista as bibliotecas do EEVL e as externas, com busca, e **Ver e instalar** traz o resumo. Uma biblioteca do EEVL instalada é só leitura (`readOnly`): sem renomear, sem detalhes, sem mudar, reordenar ou remover componentes, e fora dos destinos de «copiar para» e de «Adicionar à biblioteca»; continua possível mostrar ou esconder, exportar, desinstalar, substituir pela origem oficial e copiar um componente dela para uma biblioteca sua. Uma biblioteca que declara um perfil SEP conferido (seção 3) fica habilitada na paleta dentro de uma região que ele cobre e é colocada nela.
- **Instalar** sempre mostra antes o resumo do arquivo. Com um `id` já instalado e conteúdo diferente, pergunta: substituir ou manter as duas.
- As bibliotecas ficam neste navegador (IndexedDB `eevl-component-libraries`), uma cópia para todas as abas. Limpar os dados do site as apaga: exporte o `.evlib`. Ao gravar, a página pede ao navegador que não as apague por falta de espaço (`navigator.storage.persist()`); ele pode recusar, e o Firefox pergunta à pessoa. Se o banco não abre (navegação privada restrita), valem até fechar a página, e a janela avisa. Depois de aberto, um erro ao gravar (falta de espaço, por exemplo) é mostrado e nada é dado como guardado.

## 3. A cópia no circuito

- Entram em `submodels` só o componente e as peças dentro dele. Desistir antes de colocar tira a cópia.
- **Mesmo nome e mesmo conteúdo** de um submodelo que já está no circuito: é reaproveitado. **Mesmo nome e outro conteúdo** (outra versão, ou uma cópia modificada): entra ao lado, como `buck_2`, e as duas convivem.
- Mudar, substituir ou excluir a biblioteca nunca altera um circuito.
- **Atualizar a cópia:** quando a biblioteca instalada tem outro conteúdo para o componente (outro `sha256`), as propriedades dele dizem isso e oferecem **Atualizar a cópia**, com confirmação. Mudam todas as cópias de mesmo nome no circuito, e o que foi editado nelas se perde; ficam os fios, o lado dos pinos (Spice) e os valores dos parâmetros que ainda existem. Se uma porta que a cópia tinha mudou ou sumiu, nada muda e o aviso diz qual. No EEVL Spice, desfaz-se com um passo; no FastSim, os submodelos não entram no desfazer. No FastSim, só a partir do modelo principal.
- **Procedência:** o submodelo copiado leva `provenance` (no `.evlm`, `provenance = source(library=..., title=..., version=..., component=..., sha256=..., authors=..., license=..., origin=...)`; `origin` é a linha `library(...)` que fez a cópia, o arquivo ou link e, se a linha o fixa, `#sha256=...` (`origin='lib/a.evlib#sha256=...'`), e só a cópia feita ao abrir um modelo o tem), que não tem efeito na simulação e sobrevive a salvar e reabrir. Ao pôr esse submodelo em outra biblioteca, o crédito continua.
- **`sha256`** é do componente sem comentários, linhas em branco, espaços de estilo nem `provenance`: mudar o `boost` não muda o do `buck`.

**Componentes com escolhas** (`variants`, parâmetro estrutural ou parâmetro de modelo, `component(...)`) são copiados pelo texto. O editor desenha só a opção padrão, e um desenho
não guarda as outras; por isso o bloco `model ... end`, com todas as opções e os comentários, entra no `.evlm` do circuito. Cada instância escolhe a sua nas propriedades, e duas
instâncias podem usar opções diferentes. A partir daí o documento é um texto cujas linhas são mantidas, como o de um `.evlm` aberto. O que muda em relação aos outros:

- no caminho para a biblioteca, as peças que qualquer opção usa entram no bloco, mesmo as que o desenho não mostra;
- um componente que usa um arquivo do projeto (`component('cargas/rl.evlm')`) é recusado: a biblioteca é um arquivo só;
- ao atualizar uma cópia, uma versão nova que não serve a uma instância (um tipo ou um valor que ela usa e a versão não aceita) é recusada, com o motivo, e nada muda;
- o texto do circuito precisa poder ser escrito: se as mudanças do diagrama não cabem nele, nada é copiado e o motivo aparece.

O script `post`, os ajustes da simulação, as pontas de prova e os `checks` são do circuito e não vão para a biblioteca.

## 4. No EEVL Spice

O arquivo, as bibliotecas instaladas e as janelas são os mesmos. O modelo Spice de um componente é uma cerca `spice` dentro do `model`:

````
model divisor
  title = text(pt_BR='Divisor')
  ```spice
  * @pins in:l,out:r,gnd:b
  .subckt divisor in out gnd params: k=0.5
  R1 in out {1k*(1-k)}
  R2 out gnd {1k*k}
  .ends divisor
  ```
end
````

- **Um `.subckt` só**, do começo ao `.ends`, com o que ele usa dentro dele: subcircuitos auxiliares, `.model`, `.param`, `.func`, `.ic` e `.nodeset`. Arquivos (`.include`, `.lib`), análises, `.control` e `.end` são recusados, com o motivo. Até 64 KiB e 32 pinos.
- O nome no circuito é o do `model`, qualquer que seja o do `.subckt`. Os parâmetros do cabeçalho viram os da instância.
- `* @pins nome:lado,...` (opcional; `l`, `r` ou `b`, um só embaixo) diz onde fica cada pino. Sem a linha, ou se ela não confere com o cabeçalho, vale a regra do bloco «Subcircuito SPICE».
- **Cada simulador mostra na paleta só os componentes com modelo para ele.** Um componente pode ter os dois (a cerca ao lado de `ports` e `netlist`), sem garantia de que deem o mesmo resultado. Substituir um componente a partir de um simulador conserva o modelo do outro.
- **Colocar** cria um bloco «Subcircuito SPICE» que leva a própria definição. O netlist fica completo: o `.subckt` é escrito uma vez, sem `.include`, e abre em qualquer navegador, sem a biblioteca. Editar esse `.subckt` na aba Netlist muda os blocos que o usam.
- **Mesmo nome e mesma definição:** reaproveitada. **Mesmo nome e outra definição** (de outro bloco, ou de um arquivo da pasta incluído): entra como `divisor_2`.
- **Procedência:** vai em `origin` na linha `* @block`, com os mesmos campos do FastSim, e aparece nas propriedades do bloco.
- **Símbolo:** a mesma seção `external` do FastSim pode ficar ao lado da cerca (`circuits/subckt-symbol.js`). O componente continua só de Spice, e o bloco desenha dela o
  tamanho, o título, as linhas, setas, círculos e traços (`pen`) e os textos simples, com as cores por papel (`color='muted'`, `'accent'`, `fill='fill'`); os pinos ficam nas bordas da
  caixa, sem os nomes quando há desenho. Os lados de `pin(side='left'|'right'|'bottom')` valem para os pinos de mesmo nome do `.subckt`, se não houver `* @pins`. Ficam de
  fora, com o nome no aviso: `glyph` (é do FastSim), texto com LaTeX, desenho com `when=` ou com `view=`, imagem, pino no alto, título com mais de 80
  caracteres e os últimos desenhos que passariam de 24 000 caracteres no campo do bloco (cerca de cem linhas). Uma caixa dentro do símbolo não existe em `external`:
  `box` é só a moldura (`symbol`) ou o ícone. O símbolo vai no campo `symbol` da linha `* @block`, então o
  arquivo desenha o bloco sem a biblioteca, e atualizar a cópia a partir da biblioteca traz o símbolo novo.
- **Adicionar à biblioteca:** nas propriedades de um bloco «Subcircuito SPICE» (o de um arquivo da pasta leva junto o que usa); ou, em **Bibliotecas…**, o circuito inteiro. Nesse caso cada rótulo de rede vira um pino, à esquerda ou à direita conforme a posição no desenho, e as análises ficam de fora. O nó `0` continua sendo o terra do circuito.

## 5. Módulos

| Módulo | O que faz |
|---|---|
| `assets/js/component-library/format.js` | ler, conferir, alterar e escrever o `.evlib`; versões; *hash* |
| `assets/js/component-library/store.js` | IndexedDB, com alternativa em memória e aviso entre abas |
| `assets/js/component-library/catalog.js` | as bibliotecas instaladas: criar, editar, instalar, mostrar, excluir |
| `assets/js/component-library/official.js` | o catálogo (seção 6): índice gerado, externas fixadas num commit, busca e download conferido pelo `sha256` |
| `assets/js/component-library/link.js` | o download de um `.evlib` por link, sobre `assets/js/remote-file.js` (links aceitos e limites, comum aos modelos `.evlm`) |
| `assets/js/ui/component-library-panel.js` | as janelas; recebe do aplicativo os textos e quem confere um componente |
| `assets/js/fastsim/component-library.js` | submodelo → bloco da biblioteca, e bloco → submodelos do circuito |
| `assets/js/fastsim/component-text.js` | o mesmo, pelo texto, para os componentes com escolhas |
| `assets/js/circuits/component-library.js` | subcircuito ou circuito Spice → bloco da biblioteca, e bloco → parâmetros do `spice_subckt` |

Os quatro primeiros não conhecem simulador. **Versões automáticas:** componente novo sobe o segundo número; removido ou renomeado, o primeiro; o resto, o terceiro.

**Segurança:** o arquivo é só dado. Nada é executado na leitura; os scripts do componente rodam depois, na simulação, pelo caminho dos scripts do FastSim
([SCRIPT-STUDIO.md](SCRIPT-STUDIO.md)). Os textos entram na página como texto. A única rede é o download por link, limitado às três origens também
no `connect-src` das duas páginas.

**Testes:** `tests/component-library.test.mjs`, `tests/component-library-link.test.mjs`, `tests/spice-component-library.test.mjs` e, no navegador, `scripts/check-fastsim-libraries-browser.mjs` e
`scripts/check-spice-libraries-browser.mjs`.

## 6. Catálogo

O índice do catálogo é `assets/libraries/index.json`, gerado por `node scripts/build-library-index.mjs` (o teste `tests/component-library-official.test.mjs`
recusa um índice desatualizado; `component-library/official.js`). Ele junta duas origens:

- **Do EEVL** (`source: 'eevl'`): cada `assets/libraries/*.evlib`, de id `eevl.*`, revisada no repositório ([assets/libraries/](../assets/libraries/README.md)). Lida do próprio site. Só por esse caminho um id `eevl.*` é instalado; uma versão nova substitui a instalada, sem a opção de manter as duas. Instalada, guarda o texto exato do índice, e a lista diz «Instalada» só quando o texto guardado tem o `sha256` do índice; senão, oferece instalar de novo, e o resumo trata como diferente mesmo um texto que só muda na formatação.
- **Externas** (`source: 'external'`): bibliotecas de outros autores, listadas em `assets/libraries/external.json` por PR, com aprovação do autor do EEVL (D6 de COMPONENTES-PERSONALIZADOS.md). Cada entrada traz `url`, fixado num commit (`https://raw.githubusercontent.com/<dono>/<repo>/<commit de 40 hexadecimais>/<caminho>.evlib` ou `https://cdn.jsdelivr.net/gh/<dono>/<repo>@<commit>/<caminho>.evlib`), `sha256` do arquivo, e os campos que o gerador escreve para as do EEVL: `id` (fora de `eevl.*`), `version`, `title`, `description`, `components`, `componentTitles`, `simulators`, `extras`, `authors` e `license`. O arquivo fica no repositório do autor; ao instalar, ele é baixado pelo caminho dos links (seção 2) e precisa ter o `sha256`, o id e a versão da entrada. Listar não é revisar: o resumo diz que autoria e licença são as declaradas pelo autor. Instalada, é uma biblioteca como qualquer outra, editável.

- **Busca:** todas as palavras digitadas, sem acento nem maiúsculas, no id, título, descrição, componentes (nomes e títulos), categoria, palavras-chave, instituições e autores, em qualquer idioma.
- **Carga:** o índice é pedido ao abrir o catálogo e, com alguma biblioteca instalada, ao abrir a janela de bibliotecas (para avisar de versão nova); a biblioteca, só com **Ver e instalar** ou **Atualizar…**. Cada abertura explícita (da janela ou do catálogo) lê o índice de novo, revalidado com o servidor (`cache: 'no-cache'`): uma versão publicada depois aparece sem recarregar a página, e uma falha sem rede não fica presa; enquanto isso, o que já se sabia continua na tela, e só a resposta do último pedido vale. Nada entra na abertura da página, e o índice não vai para o cache offline. Um arquivo que não confere com o índice também faz o índice ser lido de novo.
- **Atualização:** a biblioteca instalada pelo catálogo guarda à parte a versão e o `sha256` da entrada de onde veio (`catalog` no registro), porque a versão do arquivo sobe a cada edição feita aqui. Uma biblioteca cuja versão no catálogo é mais nova que essa origem (ou, sem ela, que a do arquivo) mostra «Há a versão X no catálogo» e **Atualizar…**, que traz o mesmo resumo; nada muda antes da confirmação, e as cópias já colocadas nos circuitos não mudam (seção 3). Uma externa editada aqui diz de que versão do catálogo veio. Instalar de outra origem (arquivo ou link) esquece a do catálogo. Se o conteúdo instalado já é igual ao de uma versão do catálogo (por exemplo, editado aqui até ficar igual à publicada), o resumo oferece **Adotar a versão do catálogo**, que só registra a origem, sem mudar a biblioteca, e o aviso some.
