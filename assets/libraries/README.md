# Bibliotecas do EEVL

Bibliotecas de componentes (`.evlib`, [docs/EVLIB.md](../../docs/EVLIB.md)) mantidas no repositório. Só trazem componentes novos montados como submodelos;
o que já está na paleta continua na paleta (D14 do plano de componentes personalizados, PR #665).

| Arquivo | Id | Conteúdo |
| --- | --- | --- |
| [hvdc.evlib](hvdc.evlib) | `eevl.hvdc` | Estação conversora VSC, modelo médio em EMT ([docs/SEP-REGION-CANVAS.md](../../docs/SEP-REGION-CANVAS.md)) |

Ids `eevl.*` são das bibliotecas do EEVL: instale pela janela **Bibliotecas** do FastSim, em **Bibliotecas do EEVL…**, que lê `index.json` e confere o `sha256`
de cada arquivo ([docs/EVLIB.md](../../docs/EVLIB.md)). Pelo arquivo ou por link, um id `eevl.*` é recusado. Num `.evlm`, `library(...)` com o arquivo na pasta também serve.

Ao mudar ou acrescentar uma biblioteca: suba `version`, rode `node scripts/build-library-index.mjs` e mantenha os testes próprios dela em `tests/`.
