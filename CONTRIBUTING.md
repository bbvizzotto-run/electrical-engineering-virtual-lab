# Contribuir / Contributing

Este guia resume o fluxo de contribuição. As regras completas de arquitetura, idioma, APIs e validação estão em [ARCHITECTURE.md](ARCHITECTURE.md), [docs/I18N.md](docs/I18N.md), [docs/API.md](docs/API.md) e [docs/VALIDATION.md](docs/VALIDATION.md).

Para apresentação matemática e gráficos, seguir as [convenções de interface](docs/UI-CONVENTIONS.md):
LaTeX em equações e variáveis de toda a UI e limites Y estáveis durante atualização contínua.

> **EN:** Keep numerical models reusable and separate from UI, document assumptions, and provide reproducible tests and evidence.
>
> **ES:** Mantenga los modelos numéricos reutilizables y separados de la interfaz; documente hipótesis y aporte pruebas y evidencias reproducibles.

## Criar ou modificar um aplicativo

1. Inspecione os módulos existentes e reutilize-os quando adequado. Comece por uma cópia de `templates/simulator/`; ajuste imports e referências para caminhos relativos compatíveis com GitHub Pages.
2. Mantenha o modelo matemático separado da UI. Documente equações e deduções, unidades, convenções, condições iniciais, hipóteses, método numérico, limites e singularidades pertinentes. Preserve parâmetros e algoritmos existentes; justifique alterações.
3. Preveja **EN, PT-BR e ES** para novos aplicativos. Metadados de `languages` devem listar somente idiomas realmente implementados e revisados no aplicativo, não os idiomas disponíveis nas descrições do catálogo. Preserve aplicativos legados no idioma original e declare seus idiomas reais.
4. Valide entradas e custos; inclua testes apropriados ao modelo: casos analíticos, convergência, limites, equilíbrio, estabilidade, resíduos e entradas inválidas, conforme aplicável. Afirmações de validação científica exigem evidência versionada e reproduzível; ver [docs/VALIDATION.md](docs/VALIDATION.md).
5. Registre o aplicativo em `data/simulators.json` e categorias novas em `data/categories.json`. Inclua os arquivos no caminho indicado. Não altere os originais fornecidos; preserve autoria, licenças e hashes de proveniência.
6. Não edite `VERSION` em `service-worker.js`: ela é carimbada automaticamente a partir do conteúdo de todos os recursos em cache (`scripts/update-sw-version.mjs`, executado pelo workflow *Stamp service worker version* a cada push na `main`). Para conferir ou gerar localmente: `npm run sw:version`. Como a PR não toca nessa linha, não há conflito de `VERSION` entre PRs. Evite dependências de execução externas e mantenha caminhos relativos.
7. Ao criar ou remover imports nos módulos de uma página que usa `modulepreload` (hoje o FastSim), rode `npm run preload:build`; veja "Carregamento de página" em [ARCHITECTURE.md](ARCHITECTURE.md). Use a mesma URL (`?v=`) em todos os importadores de um arquivo.
8. Ao criar ou alterar um componente do FastSim (tipo, parâmetro, nível ou variação), atualize a página dele em `assets/js/help/components/fastsim/` no mesmo PR, se ela existir; `tests/component-help.test.mjs` reprova explicação de parâmetro que não existe mais e âncora do botão Help sem seção. Formato, referências (IEEE, só verificadas na fonte) e como adicionar uma página: [docs/COMPONENT-HELP.md](docs/COMPONENT-HELP.md).

## TypeScript

TypeScript é permitido, especialmente em novos módulos compartilhados com contratos
complexos. Consulte a política em [ARCHITECTURE.md](ARCHITECTURE.md). Documente a ferramenta e versão de conversão e a verificação de tipos, e teste os módulos
publicados. O JavaScript gerado deve ser commitado; execute o gerador localmente ao atualizar essas fontes. O site permanece estático, sem instalação ou
compilação obrigatória para execução. Não migre código JavaScript existente apenas
para uniformizar linguagens.

## Biblioteca compartilhada

Antes de implementar cálculos, consulte [docs/API.md](docs/API.md) e os módulos em `assets/js/core/`. Reutilize as funções existentes quando atenderem às necessidades do aplicativo; confira entradas, saídas, convenções e limites numéricos.

Quando faltar uma função de uso geral necessária ao experimento, apresente no pull request uma proposta para incluí-la na biblioteca compartilhada. Descreva sua finalidade, API, hipóteses, limites e uso pelo aplicativo, além de testes e evidências de correção. Quando possível, inclua a implementação genérica, sua documentação e os testes no próprio pull request e faça o aplicativo chamá-la. A lógica específica do experimento deve permanecer no aplicativo.

> **EN:** Check the shared API before implementing calculations. If a reusable function is missing, propose its addition in the pull request, including its contract and validation; when possible, implement and document it in the shared library and use it from the application.
>
> **ES:** Consulte la API compartida antes de implementar cálculos. Si falta una función reutilizable, proponga su incorporación en la solicitud de cambios, con su contrato y validación; cuando sea posible, impleméntela y documéntela en la biblioteca compartida y utilícela desde la aplicación.

Para adicionar apresentação ou anotações, reutilize os componentes existentes conforme
[guia de integração](docs/PRESENTER-INTEGRATION.md), com contratos em [API.md](docs/API.md).

Para tarefas de cálculo sem estado de sessão, consulte o [gerenciador de Workers](docs/WORKER-EXECUTION.md)
antes de repetir criação, cancelamento, prazo e tratamento de mensagens.

## Exemplo de registro no catálogo

Os textos abaixo ilustram o formato completo. Ajuste `languages` à implementação real: neste exemplo, a interface está disponível em EN/PT-BR, sem espanhol.

```json
{
  "id": "unique-id",
  "title": {
    "en": "Circuit response",
    "pt-BR": "Resposta do circuito",
    "es": "Respuesta del circuito"
  },
  "description": {
    "en": "Explore the circuit response.",
    "pt-BR": "Explore a resposta do circuito.",
    "es": "Explore la respuesta del circuito."
  },
  "category": "electrical-circuits",
  "keywords": {
    "en": ["circuit", "response"],
    "pt-BR": ["circuito", "resposta"],
    "es": ["circuito", "respuesta"]
  },
  "path": "simulators/electrical-circuits/unique-id/index.html",
  "thumbnail": "assets/images/unique-id.svg",
  "authors": ["Nome"],
  "contributors": [],
  "version": "1.0.0",
  "created": "2026-11-26",
  "updated": "2026-11-26",
  "difficulty": "beginner",
  "languages": ["en", "pt-BR"],
  "status": "available",
  "validation": ["experimental"],
  "validationEvidence": [],
  "references": []
}
```

A página principal abre todos os aplicativos em nova aba (cards, recentes e destaque), para não perder o catálogo. Autores e contribuidores são escritos em `authors`/`contributors` exatamente como em `data/people.json`, onde cada pessoa tem título (chave de tradução, por exemplo `titleProfDr`) e instituição; a página principal mostra "Autor:"/"Autores:" com o título no padrão de cada idioma. Citação: cada aplicativo tem o botão **Citar** (`assets/js/cite-button.js`, ABNT/APA/BibTeX); aplicativos maiores e autônomos com registro e DOI próprios ficam em `units` de `data/citation.json` (os demais usam o DOI da plataforma). Depois de mudar autores, aplicativos ou DOIs, rode `node scripts/build-citation.mjs` para regenerar o [CITATION.md](CITATION.md).

Use `category` para a categoria principal e, quando necessário, `additionalCategories` (lista opcional de outros IDs cadastrados, sem repetições nem a categoria principal). Mantenha uma única entrada por aplicativo: ele aparece em cada categoria associada, mas é contado uma única vez no total do catálogo.

Para registros `planned`, use `path: null`, versão nula e validação vazia; não apresente recursos planejados como disponíveis. Títulos, descrições e palavras-chave do catálogo podem ter traduções em espanhol independentemente dos idiomas efetivos do app. Consulte o contrato vigente em [ARCHITECTURE.md](ARCHITECTURE.md) e [docs/I18N.md](docs/I18N.md).

## Dependências para uso offline

O botão de preparação offline usa `data/offline-manifest.json`, gerado por `npm run offline:manifest`. O gerador percorre os arquivos do diretório de cada simulador, importações locais, referências estáticas de HTML e CSS e URLs locais literais de módulos e workers. Recursos comuns de interface e os três idiomas também entram no inventário.

O EEVL Scripts possui uma entrada no catálogo; suas dependências explícitas
incluem CodeMirror, runtime e núcleo
matemático. O preparo usa o mesmo componente, com destino e tradução fornecidos
pelo EEVL Scripts. Contrato em [SCRIPT-EXECUTION.md](docs/SCRIPT-EXECUTION.md#preferências-e-offline).

Ao criar ou mudar um simulador, execute o gerador e inclua o manifesto atualizado no pull request. Referências calculadas dinamicamente fora do diretório do simulador não podem ser inferidas com segurança: liste os arquivos ou diretórios locais adicionais em `offlineDependencies` no registro de `data/simulators.json`. Não dependa de recursos externos para executar o simulador offline. Após preparar o aplicativo com a rede ligada, teste em uma sessão limpa sem rede, incluindo modos, idiomas e carregamentos sob demanda pertinentes. O teste automático verifica se o manifesto está atualizado, mas não comprova todos os caminhos dinâmicos de execução.

## Testes e pull request

O controle compartilhado em `assets/js/offline.js` e `assets/css/main.css` usa cinza
com download antes do preparo, cinza com contagem durante o preparo, verde preenchido
com check branco quando a versão atual está pronta e vermelho em caso de erro.
Quando uma nova versão está disponível, o mesmo botão fica amarelo; ao tocar, o novo
service worker assume e o aplicativo é baixado de novo (verde ao concluir). A nova
versão só é detectada com rede: offline a verificação falha em silêncio e o botão não
muda. O status é consultado no service worker após recarregar; um registro de outra
`VERSION` não confirma disponibilidade. Ao tocar em "disponibilizar offline", o
componente também pede armazenamento persistente (`navigator.storage.persist()`,
melhor esforço, vale para todos os aplicativos da origem) para que o navegador não
apague os laboratórios salvos quando faltar espaço.
Verifique esses contratos com `node --test tests/offline-button.test.mjs tests/offline-worker.test.mjs tests/offline-manifest.test.mjs tests/service-worker.test.mjs`.

Execute `npm.cmd test` no Windows (ou `npm test`), com Node.js 22 ou superior; não é necessária instalação de pacotes. O comando executa até dois arquivos de teste em paralelo para reduzir interferência entre os testes de desempenho e de layout; ele mantém a mesma cobertura e os mesmos limites. Verifique os fluxos afetados, idiomas, teclado, responsividade e paths em subdiretório. Relate testes não executados e limites conhecidos.

No GitHub Actions, o workflow Verify portal sempre executa as verificações de integridade (`scripts/check.mjs`) e, em pull
requests, escolhe os testes a partir do diff (`scripts/run-ci-tests.mjs`): os testes que importam ou leem os arquivos
alterados, os testes do módulo afetado (.evlm, FastSim, Scripts, Spice, SISO, canvas) e uma base curta; as checagens de
navegador são escolhidas por job Chromium (Spice/canvas, editor FastSim, offline FastSim, tutorial, SEP/compartilhamento,
Scripts e compartilhamento de Scripts, solver e três grupos Lecture). O grupo de configuração de aplicativos do Lecture
executa três fases independentes em paralelo (controles da visão compacta, configuração pelo professor e casos
compartilhados); a checagem de scripts da aula roda uma vez na fase compartilhada. O comando local
`node scripts/check-lecture-app-setup-browser.mjs` continua executando todas as fases. Os navegadores mantêm perfis isolados;
os timeouts de encerramento e do apresentador são cancelados assim que a operação termina. Cada job tem seu próprio mapa de páginas e scripts; alterações em arquivos de
funcionalidades isoladas de tutorial e Help selecionam apenas seus jobs. O resultado agregado aguarda todos os jobs
selecionados. O mapa fica em `scripts/ci/test-map.mjs`. Infraestrutura compartilhada (core, util, gráficos, workers, WASM, vendor), arquivos do CI,
caminhos sem módulo mapeado, arquivos removidos ou diff indisponível executam tudo. Uma seleção acima de 60% do tempo da
suíte Node executa todos os testes Node, sem ampliar por esse motivo a seleção independente dos jobs Chromium.
Em PRs selecionadas, FastSim offline e tutorial usam `--smoke` por padrão; alterações diretas no motor/exemplos,
manifesto/infraestrutura offline ou tutorial/layout relevante acionam `--full` no teste correspondente (mapa `BROWSER_FULL`).
O smoke offline mantém download, rede realmente desligada, exemplos de transiente, SEP fluxo/RMS, Help nos três idiomas
e compilação C; o tutorial mantém percurso desktop, simulação RC analítica, pausa/resume e verificação de celular.
O modo padrão dos scripts locais é completo; `--smoke` é opcional. Em main, execução semanal/manual e fallback completo
os dois rodam em modo completo. Se a PR modifica o próprio script de checagem, ambos os modos são exercitados nessa PR.
Os benchmarks comparativos de solvers no Chromium usam `--benchmark-profile=smoke` em PRs e pushes
(1 aquecimento + 3 amostras por candidato; todos os 11 cenários, mesmas tolerâncias, 88 tentativas).
A execução semanal/manual e o comando local sem essa opção mantêm `full` (5 + 30, 770 tentativas).
O perfil reduz repetições, não as verificações de CSP, subdiretório, Worker, offline ou a suíte numérica Node;
o artefato inclui o perfil e seu nome o distingue da evidência completa. Não use o smoke para comparar medianas/p95 de desempenho.
Na main, na execução semanal e na manual a suíte é sempre completa, em quatro jobs Node. O planejador distribui os arquivos
por até três filas seriais por job, balanceadas globalmente pelos tempos medidos (o Node ordena os arquivos alfabeticamente;
filas explícitas evitam que um teste longo no fim deixe os demais processos ociosos). As filas executam em paralelo, limitadas
pela CPU disponível, e todo arquivo selecionado roda uma vez. PRs seletivas usam de um a quatro jobs conforme a soma dos tempos.
O cache de tempos é atualizado apenas por execuções completas bem-sucedidas, com média suavizada da previsão anterior e da
nova medição. A chave do cache inclui o hash da semente, de modo que uma redistribuição versionada de tempos (por exemplo,
quando um arquivo de teste é dividido) não herda as estimativas antigas. Os casos Node longos e independentes podem ser
separados em arquivos `*.test.mjs` mantendo as asserções, os dados, os limites e a família de seleção originais. Os exemplos
PSO do Scripts têm um arquivo por idioma; IEEE-30 separa fluxo de potência e faltas, e as regressões de roteamento e LTspice
separam seus casos longos. A semente versionada usa as medianas dos runs 52186767708, 52187574390 e 52187675743 de 27/12/2026;
os tempos dos arquivos divididos foram redistribuídos a partir das durações dos subtestes do último desses runs.
Nos testes de roteamento, os mesmos exemplos reconstruídos do FastSim compartilham a geração de um documento congelado
por arquivo/processo de teste (não há cache em disco ou entre runs); saltos, folgas, junções, curvas e legibilidade ainda
executam suas asserções separadamente. As variantes Spice com e sem `keepNodeNames` não se misturam; testes de edição,
pureza, desenho armazenado e layout do zero continuam independentes. As três previsões de tempo afetadas foram ajustadas
conservadoramente pelas razões medidas antes/depois em Node local serial (36,3 s para 14,5 s nos três arquivos, medição informativa).
São estimativas iniciais e os arquivos sem medição recente mantêm os valores anteriores. Uma auditoria registra os arquivos que cada teste realmente carrega, lê ou lista: se a mudança de algum
deles não selecionaria o teste, o job falha e indica o arquivo, para corrigir o mapa. Um push novo cancela a execução
anterior da mesma PR; execuções da main não são canceladas. O CI não instala o ngspice: as comparações externas são
ignoradas lá e só rodam localmente, com `NGSPICE` definida. `npm test` permanece disponível para validação completa local.

Abra um pull request descrevendo o comportamento, mudanças no modelo, hipóteses, testes e evidências. O fluxo de revisão **não faz merge automático**. Não faça push, publicação ou alterações destrutivas sem autorização. Não edite arquivos originais fornecidos para padronizar aparência ou código; integrações preservam proveniência conforme `docs/provenance.json`.

> **EN:** Fork or branch the repository, implement and document the model, update catalog metadata, run `npm.cmd test`, and open a pull request with reproducible evidence. Review does not merge automatically.
>
> **ES:** Trabaje en una rama, documente el modelo, actualice los metadatos, ejecute `npm.cmd test` y abra una solicitud de cambios con evidencias reproducibles. La revisión no realiza la integración automáticamente.

## AI Connection

Ao criar ou alterar aplicativos, avalie se há funcionalidades especializadas relevantes e não redundantes para expor em AI Connection. Reutilize os algoritmos existentes, priorize EEVL Scripts para cálculos genéricos e documente contratos de entrada/saída, unidades, limites, exemplos e testes. Atualize o catálogo de ferramentas, sem alterar a Skill por cada nova ferramenta. Consulte [AI Connection](docs/AI-CONNECTION.md).

## Links dos exemplos

No EEVL Scripts, FastSim e Spice, mantenha estável o `id` de cada exemplo em
`examples.js`. O endereço compartilhável segue `experiments/<app>/examples/<id>/`,
por exemplo `experiments/fast-sim/examples/dab-battery/`. O botão ao lado de
Exemplos copia o endereço do original publicado. Alterações locais ficam na aba.
Ao adicionar exemplos, rode `npm run examples:build` e depois `npm run offline:manifest`.
Inclua os arquivos gerados no commit. Cada página estática abre o editor com
`?example=<id>` e o aplicativo só aceita itens do próprio catálogo.
