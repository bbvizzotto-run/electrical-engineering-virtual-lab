# EEVL Lecture: a aula dentro do Moodle, por SCORM 1.2

Segundo ensaio da etapa **L11k.0** do [plano](EEVL-LECTURE-PLAN.md#768-interoperabilidade-com-moodle-proposta-de-30122026), de 30/12/2026. É uma prova de viabilidade: **nada aqui está no editor nem na aula que ele salva**. O código fica em [`scripts/benchmarks/lecture-scorm`](../scripts/benchmarks/lecture-scorm/adapter.js).

**Resultado:** uma aula do Lecture, sem mudança no motor nem nas questões, abre numa atividade SCORM e registra a nota no livro de notas. **[Verificado por execução]** num Moodle 4.5.17+ de verdade, instalado só para isto, com Chrome 159. **[Pendente]** no Moodle da UFSM.

Ele complementa o protótipo que o autor validou na UFSM no mesmo dia, registrado no plano. Aquele era uma página avulsa, feita para o teste; este usa a página que o Lecture salva, com as questões e a correção dele, e cobre itens que ficaram abertos lá: livro de notas, nova janela, contas diferentes, falhas de rede e o limite de `cmi.suspend_data`.

## O pacote

Um `.zip` com dois arquivos, `imsmanifest.xml` e `index.html`. A página é a que o editor salva, com um segundo script antes do motor, o [adaptador](../scripts/benchmarks/lecture-scorm/adapter.js), e o hash dele na CSP. O resto da política não muda.

O adaptador procura a API do SCORM nas janelas acima da aula. Se não a encontra, a aula funciona como sempre e avisa que a nota não será registrada.

As questões guardam as respostas em `localStorage`. No Moodle, todos os alunos do mesmo computador dividem o mesmo `localStorage`, e um veria as respostas do outro. Por isso, com sessão SCORM, o adaptador entrega ao motor outro armazenamento, que começa com o que o Moodle guardou daquele aluno e tentativa (`cmi.suspend_data`).

## O que foi conferido no Moodle

A saída completa está em [`results/moodle.txt`](../scripts/benchmarks/lecture-scorm/results/moodle.txt). As notas foram lidas do banco e do livro de notas do Moodle, e não da tela da aula.

| Situação | Resultado |
|---|---|
| Identidade | O aviso mostra o nome do aluno que entrou |
| Uma questão certa; depois, uma parcialmente certa | 33,33 e 50 no livro de notas, logo depois de Conferir |
| Sair no meio e voltar | Mesma tentativa, com as respostas, também a que só foi marcada |
| Outro aluno no mesmo navegador | Não vê as respostas do primeiro |
| Só abrir e sair | Sem nota, e a atividade não consta como terminada |
| Terminar | `completed`. Ao reabrir, o Moodle entra em revisão, e mudanças não contam |
| Segunda tentativa | Começa vazia; com o padrão do Moodle, o livro fica com a maior nota |
| Tela cheia dentro da atividade | Abre, e a nota continua a ser registrada |
| Janela nova, configurada no Moodle | A nota também chega |
| Sem rede | A aula avisa que não registrou; **Tentar de novo** registra |
| Sessão do Moodle encerrada | A aula avisa; ao entrar de novo na mesma aba, registra o que faltou |
| Registro recusado (outra entrada no Moodle com a aula aberta) | A aula avisa, e registra ao reabrir a atividade |
| Respostas acima de 4.096 caracteres | A nota é registrada; as respostas ficam na aba, e a aula avisa |
| Algo pendente na aba, e uma tentativa nova | Não passa de uma tentativa para a outra |
| Fora do Moodle | Aula comum, com aviso |

## Três cuidados que só o Moodle real mostrou

1. **"Gravado" pode não ser verdade.** Se o pedido falha, o Moodle tenta `navigator.sendBeacon`, que não tem resposta, e `LMSCommit` devolve `true` (`mod/scorm/request.js`). O adaptador observa se isso aconteceu durante a chamada e, nesse caso, não diz que registrou.
2. **O que falhou não é enviado de novo.** O Moodle marca cada valor como enviado antes de enviar (`CollectData`, em `mod/scorm/datamodels/scorm_12.js`), e o próximo `LMSCommit` vai vazio e devolve `true`. Por isso o adaptador primeiro confere se o servidor responde e ainda reconhece o aluno, e só então entrega os valores. O que não foi confirmado fica em `sessionStorage`, por aluno e por aula, e é registrado na próxima abertura da mesma tentativa, se for mais novo que o do Moodle.
3. **Quem só abre a aula seria dado como terminado.** Em `LMSFinish`, o Moodle troca `not attempted` por `completed`. O adaptador informa `incomplete` ao abrir.

## Política provisória de nota

Só para o ensaio; a L11j decide.

- Questões com pesos iguais, de 0 a 100. Vale o que a tela mostra agora: **Recomeçar** zera a questão.
- Terminada quando cada questão foi acertada, ficou sem tentativas ou teve a solução aberta.
- `cmi.interactions` leva tipo e resultado de cada questão, sem a resposta do aluno. O professor os vê no relatório de interações.

Para decidir: abrir a solução e recomeçar permite 100; uma questão sem limite de tentativas só termina com o acerto ou a solução; e se vale a última ou a melhor resposta.

## Limites

- **Avaliação formativa.** A nota é calculada no navegador, e o gabarito está na página. Um aluno pode alterar os dois.
- **4.096 caracteres** em `cmi.suspend_data`. Três questões curtas usaram cerca de 450. Quando não cabem, as respostas só voltam na mesma aba: em outro computador, o aluno vê as últimas que couberam.
- O que fica na aba some quando ela é fechada.
- O ensaio aceita questões que se conferem sem script. Calculadas e exercícios com algoritmo precisam que o motor entregue o resultado de cada questão.
- **Não testado:** Moodle da UFSM, outras versões do Moodle, aplicativo do Moodle, celular, Firefox, Safari, aulas com simuladores ou narração.

## Para a L11k.1

- O motor passa a receber o armazenamento e a avisar os resultados, em vez de o adaptador trocar `window.localStorage` e refazer a conferência.
- Textos do aviso em três idiomas. Exportação no menu, com o tamanho do arquivo.
- Um teste no CI com uma API simulada que repita os três comportamentos acima. O Moodle completo não cabe no CI.

## Testar no Moodle de uma instituição

1. Num curso de teste, **Adicionar uma atividade → Pacote SCORM**, e envie o `.zip`. As outras opções podem ficar como estão; o plano recomenda ocultar a navegação do Moodle em **Aparência → Mostrar navegação → Não**.
2. Com um usuário aluno, responda a uma questão e confira o aviso no alto da aula.
3. Como professor, veja o livro de notas e **Relatórios** na atividade.
4. Como aluno, saia, volte, termine e faça uma nova tentativa. Teste também a tela cheia.
5. Repita com **Aparência → Exibir pacote → Nova janela**.

Anote a versão do Moodle, o navegador e o que saiu diferente da tabela acima.

## Repetir o ensaio

```sh
# O pacote
CHROME=/caminho/do/chrome node scripts/benchmarks/lecture-scorm/build.mjs aula.zip
# Um Moodle local, numa máquina descartável (Ubuntu 24.04, root)
bash scripts/benchmarks/lecture-scorm/moodle/install.sh /opt/moodle-teste
CHROME=/caminho/do/chrome node scripts/benchmarks/lecture-scorm/moodle.mjs /opt/moodle-teste/moodle
```
