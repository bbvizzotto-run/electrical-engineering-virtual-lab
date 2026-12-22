# EEVL Lecture — modo leitura

Toda aula salva tem dois modos: **Slides**, para apresentar, e **Leitura**, em texto corrido, para estudar. O botão na barra da aula troca de um para o outro no mesmo ponto. No editor, **Ler em texto corrido** abre a prévia da leitura.

## Conteúdo de cada modo

Um slide costuma ter tópicos curtos, que não bastam para estudar. Cada objeto pode aparecer nos dois modos ou em apenas um, pelo campo **Onde aparece**:

| No editor | No arquivo | Uso |
| --- | --- | --- |
| Slides e leitura | sem atributo | Figuras, tabelas, equações, aplicativos |
| Só nos slides | `data-show="slides"` | Tópicos para a fala |
| Só na leitura | `data-show="reading"` | Explicação em parágrafos |

`data-show` vai no elemento raiz do objeto. Um objeto só da leitura não tem posição no slide, e no editor fica abaixo dele. A nota do professor não aparece em nenhum dos modos. Esconder em um modo não protege a informação: quem recebe o arquivo pode ler tudo.

## Na leitura

- Os objetos seguem a ordem do documento, em uma coluna, e a página rola. Objetos posicionados perdem a posição.
- Um slide com formas ou setas mantém o desenho montado, na largura da coluna. O texto só da leitura vem depois dele.
- O número e o endereço acompanham a rolagem. As setas da barra vão ao slide anterior e ao próximo.
- Um aplicativo abre quando chega perto da tela, e continua como estava ao voltar aos slides.
- Na impressão, a leitura sai em folhas A4, e os slides, em uma página cada.
- `aula.html?mode=reading` abre direto na leitura.

Sem JavaScript, o arquivo já é uma página corrida, com o conteúdo dos dois modos.

## Reprodução

```sh
node --test tests/lecture-reading.test.mjs
CHROME=/caminho/do/chrome node scripts/check-lecture-reading-browser.mjs
```

## Limites

- Componentes incorporados pelo motor (`views`) aparecem como instantâneo na leitura.
- Verificado em Chrome. Firefox e Safari ainda requerem teste.
