# Página "C → Wasm" (`experiments/c-wasm/`)

Compila um controlador em C para um módulo `.wasm` no contrato de controladores do FastSim, ABI v2 (descritor com pinos e parâmetros, vetores de entradas e saídas, tarefa rápida e lenta opcional, sem imports; ver `docs/C-CONTROLLER-ABI.md`). O módulo gerado é o que o bloco **BlackBox Controller** importa, endurece o módulo se pedido e o oferece para download. Plano e decisões: `planos/plano-pagina-compilador-wasm.md` do projeto Claude do autor (fora deste repositório).

## Uso

1. **Arquivos:** abrir uma pasta (`.c` e `.h`, subpastas mantidas), adicionar arquivos ou criar um `.c` novo (já com um controlador PI de exemplo em `eevl_step_fast`). O editor é o CodeMirror de `assets/js/ui/code-editor.js` (com janela ampliável, `assets/js/ui/code-editor-window.js`). Marca-se **um único `.c`**; só ele é compilado e traz os próprios `#include` dos `.h` do projeto. Outros `.c` da pasta não entram no módulo.
2. **Compilar:** os campos do passo 2 (nº de entradas e saídas, nomes, parâmetros, tarefa lenta) geram a cola (`cFunctionJob`, `assets/js/fastsim/c-function.js`, a mesma do C Code Block); `createCCompiler` (WCC, Worker). Nível `strip` (padrão) ou `none`; `strip` chama o Binaryen por `createHardener` (`assets/js/c-compiler/harden-client.js`, passes em `harden.js`).
3. **Resultado:** tamanho, saída crua, SHA-256, pinos, parâmetros e tarefa lenta lidos do descritor do módulo (`describeController`, num Worker: `assets/js/fastsim/controller-inspect-worker.js`). "Conferir equivalência" executa o módulo cru e o endurecido por 500 passos com as mesmas entradas pseudoaleatórias e compara cada saída bit a bit (`compareControllers`); o descritor já traz as portas.

## Decisões e limites

- **Privacidade:** o fonte não é enviado nem guardado (sem `localStorage`/IndexedDB); há "Baixar este arquivo" para guardar manualmente.
- **Binaryen por CDN** (`experiments/c-wasm/config.js`, versão fixada em `binaryen@132.0.0`, jsDelivr): a página não precisa funcionar offline, então o arquivo de 14,8 MB não é vendorizado. É exceção documentada à regra "sem CDN". `import()` de CDN não aceita SRI; a versão na URL é a única garantia de integridade. O Binaryen roda num Worker de módulo, cuja CSP não é a `<meta>` da página; a hospedagem não deve enviar CSP por cabeçalho sem `wasm-unsafe-eval` (ver `docs/C-COMPILER.md`). Sem rede, "none" ainda compila.
- **Fora do catálogo e do manifesto offline** (sem entrada em `data/simulators.json`). Nenhum link de navegação aponta para a página ainda.
- **Honestidade sobre proteção:** `strip` não impede a desmontagem; é só dificultar leitura casual.
- Sem funções float de `math.h` no WCC (o `eevl.h` traz `sinf`, `sqrtf` etc. e `sin`, `cos`, `pow` precisos), `double` por padrão, 128 arquivos e 2 MB por projeto.

## Verificação

- `node --test tests/fastsim-blackbox.test.mjs` (módulo compilado, bloco BlackBox, fence `.evlm`, comparação bit a bit; WCC real).
- `node scripts/check-c-wasm-browser.mjs` (Chrome real, CDP; `EEVL_BINARYEN_LOCAL=<index.js do binaryen>` serve o Binaryen localmente quando a CDN não é acessível; só este servidor de teste reescreve `config.js`).
