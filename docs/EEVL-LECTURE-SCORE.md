# EEVL Lecture — nota da aula (L11j)

**Estado: a aula salva calcula a nota e avisa quem estiver ouvindo.** O envio ao Moodle é a L11k.1, e ainda não existe no editor. A aula não mostra a nota ao aluno: ele vê só certo, parcialmente certo ou errado.

**A nota é formativa.** Ela é calculada no navegador do aluno, que tem o gabarito no arquivo e pode mudar o que quiser. Não serve para prova.

## Regras

| Situação | O que acontece |
| --- | --- |
| Várias respostas para a mesma questão | Fica a melhor |
| Desconto por erro (`data-penalty`) | Cada erro anterior tira essa porcentagem da questão. Com 25, acertar na terceira resposta vale 50. O padrão é 0, sem desconto |
| Resposta parcialmente certa | Vale a porcentagem dela, já com o desconto, e conta como erro para as seguintes. O que já valeu não diminui |
| Questão certa, ou tentativas esgotadas | A nota da questão se encerra |
| O aluno pediu a solução | A nota se encerra com o que já tinha, ou com zero |
| `data-reveal="check"`, que mostra a solução a cada conferência | Só a primeira conferência conta |
| **Recomeçar** e **Novos valores** | O aluno pode treinar à vontade. Os erros continuam contando, e a nota encerrada não muda mais |
| A mesma resposta conferida de novo | Não é outra tentativa, nem outro erro |
| `data-weight="0"` | Só para praticar: aparece no resultado, e não entra na nota |
| Dissertativa | Fica como não corrigida, e não entra na nota até existir a rubrica (L11m) |

- **Total:** a média das questões com peso, de 0 a 100, com duas casas. Questão sem resposta conta zero, e o resultado diz que ela não foi respondida. Sem nenhuma questão com peso, a nota é `null`, e não zero.
- **Terminada** é a aula com todas as questões de peso encerradas.
- **Mudar a questão** zera a nota dela, como já acontece com a resposta guardada. Mudar só o peso ou o desconto mantém as duas: o peso novo vale na hora, e o desconto novo, nas próximas respostas.

A política foi escolhida por Bruno B. Vizzotto em 30/12/2026.

## O resultado

A aula lança o evento `eevl-lecture-result` no `main`, ao abrir e a cada mudança, com o resultado em `detail`. Ele não sobe na página: quem escuta de fora do `main` usa a fase de captura.

```js
document.addEventListener('eevl-lecture-result', event => console.log(event.detail), true);
```

```json
{
  "format": "eevl-lecture-result", "version": 1,
  "score": 50, "complete": false, "answered": 2, "counted": 3,
  "questions": [
    { "id": "questao-1", "type": "choice", "weight": 2, "state": "closed", "grade": 75, "errors": 1 },
    { "id": "questao-2", "type": "numeric", "weight": 1, "state": "open", "grade": 50, "errors": 1 },
    { "id": "questao-3", "type": "short", "weight": 1, "state": "unanswered", "grade": null, "errors": 0 },
    { "id": "questao-4", "type": "essay", "weight": null, "state": "unchecked", "grade": null, "errors": 0 }
  ]
}
```

| Campo | Significado |
| --- | --- |
| `score` | Nota da aula, de 0 a 100, ou `null` sem questão com peso |
| `complete` | Todas as questões com peso estão encerradas |
| `answered`, `counted` | Questões com peso já respondidas, e quantas são |
| `state` | `unanswered`, `open` (ainda pode subir), `closed` ou `unchecked` (sem correção automática) |
| `grade`, `errors` | A melhor resposta, já com o desconto, e quantos erros foram |

O resultado não leva gabarito, respostas, script nem dados do aluno.

## O que fica guardado

No `localStorage`, na chave `eevl-lecture-grades/1/<identificador da aula>`, um objeto por questão: `hash`, `best`, `errors`, `tried` e `closed`. É outra chave, e não a das [respostas](EEVL-LECTURE-QUESTIONS.md#respostas-do-aluno), porque **Recomeçar** apaga a resposta e não pode apagar os erros. Sem armazenamento, a nota dura enquanto a página está aberta.

Uma aula respondida antes desta versão começa sem nota. A resposta guardada continua lá.

## O que falta

- As respostas, os valores sorteados e as medições no resultado.
- O arquivo de resultado para o aluno entregar, com o hash (L11j, depois do núcleo).
- O envio ao Moodle (L11k.1).

## Verificação

```bash
node --test tests/lecture-score.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-score-browser.mjs
```

O teste abre uma aula salva como arquivo e confere cada regra da tabela, a reabertura, o armazenamento cheio e os campos do editor.
