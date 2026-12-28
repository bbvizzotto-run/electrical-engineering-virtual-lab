# Bibliotecas do EEVL

Bibliotecas de componentes (`.evlib`, [docs/EVLIB.md](../../docs/EVLIB.md)) mantidas no repositório. Só trazem componentes novos montados como submodelos;
o que já está na paleta continua na paleta (D14 do plano de componentes personalizados, PR #665).

| Arquivo | Id | Conteúdo |
| --- | --- | --- |
| [hvdc.evlib](hvdc.evlib) | `eevl.hvdc` | Estação conversora VSC, modelo médio em EMT ([docs/SEP-REGION-CANVAS.md](../../docs/SEP-REGION-CANVAS.md)) |

Ids `eevl.*` são das bibliotecas do EEVL, e instalar uma pelo arquivo ou por link é recusado. Até o Catálogo (L1), use a biblioteca com `library(...)` num
`.evlm`, com o arquivo na pasta aberta. Cada biblioteca tem testes próprios em `tests/`.
