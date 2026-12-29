# Bibliotecas do EEVL

Bibliotecas de componentes (`.evlib`, [docs/EVLIB.md](../../docs/EVLIB.md)) mantidas no repositório. Só trazem componentes novos montados como submodelos;
o que já está na paleta continua na paleta (D14 do plano de componentes personalizados, PR #665).

| Arquivo | Id | Conteúdo |
| --- | --- | --- |
| [cc-cc.evlib](cc-cc.evlib) | `eevl.cc_cc` | Buck, boost, buck-boost, bidirecional (bateria) e ponte H, chaveados e médios ([docs/BIBLIOTECA-CC-CC.md](../../docs/BIBLIOTECA-CC-CC.md)) |
| [inversores.evlib](inversores.evlib) | `eevl.inversores` | Inversor trifásico de dois níveis e NPC de três níveis, chaveados e médios ([docs/BIBLIOTECA-INVERSORES.md](../../docs/BIBLIOTECA-INVERSORES.md)) |
| [hvdc.evlib](hvdc.evlib) | `eevl.hvdc` | Estação conversora VSC, modelo médio em EMT ([docs/SEP-REGION-CANVAS.md](../../docs/SEP-REGION-CANVAS.md)) |

Ids `eevl.*` são das bibliotecas do EEVL: instale pela janela **Bibliotecas** do FastSim, em **Catálogo de bibliotecas…**, que lê `index.json` e confere o `sha256`
de cada arquivo ([docs/EVLIB.md](../../docs/EVLIB.md), seção 6). Pelo arquivo ou por link, um id `eevl.*` é recusado. Num `.evlm`, `library(...)` com o arquivo na pasta também serve.

Ao mudar ou acrescentar uma biblioteca: suba `version`, rode `node scripts/build-library-index.mjs` e mantenha os testes próprios dela em `tests/`.

`external.json` lista bibliotecas de outros autores, num link fixado num commit e com o `sha256` do arquivo (formato na seção 6 de docs/EVLIB.md); uma entrada nova
entra por PR, com aprovação do autor do EEVL, e o índice é gerado de novo.
