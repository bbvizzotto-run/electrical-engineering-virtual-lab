# EEVL Lecture — primeiro ensaio de implementação (L0)

O leitor usa os slides 3, 12 e 22 da aula de Fundamentos de Sistemas Distribuídos de Bruno Boessio Vizzotto (UNIPAMPA). A versão inclui uma atividade de demonstração sobre a atualização perdida no NFS. Ela reproduz a ordem de escritas na memória, sem acessar uma rede NFS. [Aula de referência no plano](EEVL-LECTURE-PLAN.md#11-aulas-de-validação-futura-proposta)

## Gerar e verificar

```sh
node scripts/build-lecture-l0.mjs aula-lecture-l0.html
node --test tests/lecture-l0.test.mjs
```

Abra o HTML gerado diretamente no navegador. O arquivo usa o HTML semântico como fonte do conteúdo, incorpora o leitor e o CSS e calcula os hashes desses recursos no momento da geração. O Worker usa código conhecido do leitor. Navegar para um link de referência depende de rede. A lógica de estudo e a navegação funcionam localmente.

Para repetir a verificação com um Chromium, use o mesmo suporte de desenvolvimento dos outros testes de navegador do EEVL.

```sh
CHROME=/caminho/do/chrome node scripts/check-lecture-l0-browser.mjs
```

## Evidência

| Caso | Resultado |
| --- | --- |
| HTML local, com rede desativada | A tabela abre e os três slides ficam acessíveis pela navegação. O Worker responde nas duas vistas da atividade. |
| Teclado e foco | A seta avança quando o conteúdo tem foco. No campo numérico, a seta fica com o campo. O foco vai para o título quando o slide muda. |
| Toque e tela estreita | A navegação por toque funciona a 390 px, sem rolagem horizontal da página. |
| Impressão | A folha de estilo exibe os três slides e suprime os controles. |
| HTTP local | O mesmo arquivo carrega o leitor e o Worker sob a CSP declarada, sem erros de execução registrados pelo navegador. |
| JavaScript desativado | Os três slides continuam legíveis em sequência. |

Verificação em Chrome for Testing 151.0.7922.34 headless. A prova local e a prova via HTTP são executadas separadamente. O teste de impressão verifica a visibilidade na mídia `print`.

## Reuso para o editor

- `assets/js/editor/view/geometry.js` converte entre coordenadas do navegador e do documento e aplica o encaixe em grade. O teste converte a mesma posição em duas escalas e obtém a mesma coordenada final.
- `assets/js/graphics/figure-editor.js` faz seleção e transações de deslocamento com desfazer e refazer em um rótulo simples. O contrato serve para testar a interação com uma caixa de texto. Seu modelo descreve anotações gráficas.
- `assets/js/editor/commands.js` depende do documento de circuitos, das portas e das regras de conexão. A extração de um histórico genérico depende de um consumidor real no editor. A aula permanece representada em HTML semântico.

## Limites desta entrega

O ensaio cobre o caminho de leitura em pt-BR. Versão de marcação e atributos são experimentais. A convenção pública, o editor visual, a importação de HTML externo, a projeção em duas telas, o FastSim e a execução no Moodle pertencem às etapas seguintes. Firefox, Safari, captura de PDF e armazenamento persistente ainda requerem verificação.
