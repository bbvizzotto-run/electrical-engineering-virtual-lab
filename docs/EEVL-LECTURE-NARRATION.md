# EEVL Lecture — narração

Cada slide pode ter uma fala: o **texto** do que é dito, que também é a legenda, e um **MP3** com a voz. Na aula salva, o aluno toca em ▶ e os slides passam sozinhos, no ritmo do áudio. É a primeira parte da etapa L9b do [plano](EEVL-LECTURE-PLAN.md).

O áudio vem pronto: gravado pelo professor em qualquer programa, ou gerado por um serviço de voz. O EEVL não grava, não sintetiza nem converte áudio. As condições de uso da voz escolhida são de quem a gerou.

## Escrever

A aba **Narração** fica abaixo do slide, ao lado das anotações e do texto de leitura, e também abre pelo menu Mais.

- **Texto da fala:** texto simples, um parágrafo por linha.
- **Escolher MP3…:** um arquivo para o slide atual. Vários de uma vez vão para este slide e os seguintes, na ordem dos nomes (`fala 2` vem antes de `fala 10`), sem contar os slides ocultos. Havendo mais arquivos que slides, nada muda.
- **Ouvir** toca o áudio no editor. **Tirar o áudio** mantém o texto.
- A linha ao lado mostra a duração, o tamanho do MP3 e quanto todos os áudios ocupam no arquivo da aula. Acima de 5 MB num slide, ela fica em destaque; acima de 20 MB, o arquivo é recusado.
- Se a aula muda enquanto os arquivos são lidos (outra aula aberta, um slide apagado ou um texto editado), nenhum áudio é colocado, e o editor pede para escolher de novo.

### Itens no ritmo da fala

Vale para o que espera um clique na apresentação ("Aparecer com um clique" ou "Aparecer um item por clique"), num slide com áudio.

1. **Marcar tempos dos itens** toca o áudio desde o começo e mostra qual é o próximo item.
2. O professor aperta o botão, Enter ou Espaço no momento em que o item deve aparecer. Depois do último, os tempos são gravados. **Cancelar** não muda nada. Se o áudio acaba antes, os itens que faltam aparecem junto com o último marcado. Num slide com mais de 200 itens, não há marcação.
3. Cada tempo pode ser corrigido em segundos. Um item não passa para antes do anterior nem para depois do seguinte.

Os tempos seguem a **ordem** dos itens, e não o texto deles. Ao acrescentar ou tirar um item, a aba e "Conferir aula" avisam que os números não batem; ao trocar itens de lugar, é preciso conferir os tempos. Trocar o MP3 apaga os tempos do slide, e desfazer os traz de volta.

"Conferir aula" avisa quando um áudio está sem o texto da fala e, numa aula com áudio, quando um slide não tem fala.

## Na aula do aluno

- Nada toca antes de um clique: os navegadores bloqueiam o som automático.
- O botão ▶ pausa e continua. Acima da barra ficam a legenda, que pode ser escondida, e a posição na fala, que pode ser arrastada.
- Avançar, voltar ou escolher outro slide leva o áudio para a fala dele. O que esperaria um clique para aparecer já aparece, ou então aparece no seu tempo, quando há [tempos marcados](#itens-no-ritmo-da-fala).
- Com tempos, arrastar a posição mostra só o que já foi dito até ali, e mostrar ou esconder um item à mão leva o áudio até ele. Com o áudio pausado, fica o que o aluno escolheu.
- Itens com o mesmo tempo (ou com menos de 0,03 s entre eles) aparecem e somem juntos, também à mão. Os do tempo zero estão no slide desde o começo: voltar a partir deles leva ao slide anterior.
- Ao fim da fala, a aula vai para o próximo slide. Ela **espera o aluno** num slide com questão, aplicativo ou parte de simulação, e num slide sem áudio. A narração continua ligada e volta no próximo slide que a tem.
- No modo leitura e no papel não há narração. O modo Apresentar do editor também não a toca, porque ali quem fala é o professor.

## Formato

No fim do `section`, um único `aside`, sem `id`:

```html
<aside data-role="narration" hidden>
  <p>Primeiro, o filtro limita a banda do sinal.</p>
  <p>Depois vem a amostragem.</p>
  <audio preload="none" src="data:audio/mpeg;base64,…"></audio>
</aside>
```

- Os `p` têm só texto simples, até 20 000 caracteres no total. O `audio` é um só e pode faltar; sem ele, o texto aparece como legenda. Sem texto e sem áudio, não há narração.
- `data-cues`, opcional no `aside`: os segundos em que cada item aparece, em ordem crescente, com até duas casas decimais, como em `data-cues="1.5 4.2 8"`. Precisa do áudio. São no máximo 200. A ordem é a dos itens que esperam um clique, na ordem do arquivo.
- O áudio é um MP3 em Base64, dentro do arquivo. Os outros formatos e os endereços são recusados. O limite de 20 MB por slide vale para qualquer arquivo aberto, e não só para o que o editor escolhe.
- A aula com narração recebe `media-src blob: data:` na política de segurança: só toca o som que está no próprio arquivo. As demais aulas continuam sem permissão de áudio e sem o código da narração.

## Tamanho

Medido com 10 min de voz sintética, em mono a 24 kHz. O arquivo da aula cresce um terço a mais que o MP3, por causa do Base64.

| MP3 | Na aula, por minuto | 30 min |
| --- | --- | --- |
| 32 kbit/s | 0,31 MB | 9 MB |
| 48 kbit/s | 0,46 MB | 14 MB |
| 64 kbit/s | 0,61 MB | 18 MB |

Para reduzir um arquivo antes de escolher, por exemplo com o FFmpeg: `ffmpeg -i fala.wav -ac 1 -ar 24000 -b:a 48k fala.mp3`.

Numa aula de 10 slides com 3 min cada (14 MB), no Chrome de um computador: abriu em 0,3 s, começou a tocar em menos de 0,1 s, e cada tecla no editor levou cerca de 5 ms.

## Arquitetura

- [`narration.js`](../assets/js/lecture/narration.js): regras do texto e do áudio, e `lectureNarration`, o motor que vai dentro da aula. Um só elemento `audio` toca todas as falas.
- [`reading.js`](../assets/js/lecture/reading.js): `lectureSteps`, o que espera um clique num slide. O motor da apresentação segue a mesma regra.
- [`narration-panel.js`](../experiments/lecture-l2/narration-panel.js): a aba do editor. A leitura confere os primeiros bytes e pede ao navegador para abrir o arquivo.
- [`editor-state.js`](../assets/js/lecture/editor-state.js): as cópias da aula para desfazer dividem os textos longos, em vez de repetir os megabytes do áudio a cada mudança.

## Limitações

- A legenda mostra o texto inteiro do slide, sem acompanhar a frase que está sendo dita.
- Não há gravação no editor. Num quadro isolado, como o de uma plataforma de ensino, o Chrome e o Firefox recusaram o microfone nos testes.
- O áudio vai sempre dentro da aula; não há versão com arquivos separados.
- **[Pendente]** Safari e iPhone não foram testados.

## Reprodução

```text
node --test tests/lecture-narration.test.mjs tests/lecture-check.test.mjs
node scripts/check-lecture-narration-browser.mjs
```

O segundo usa silêncio gerado no próprio teste, no Chrome. A reprodução da aula salva, aberta como arquivo e em quadro isolado, também foi conferida à mão no Firefox 162. No Moodle, a aula de teste com narração foi conferida à mão e funcionou.
