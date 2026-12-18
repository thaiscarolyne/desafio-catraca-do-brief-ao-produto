# Contract — F04: Partner API

## Pré-requisitos de ambiente
- F01, F02 e F03 integradas; `./scripts/gates.sh` funcional.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F04-01` | Chamar as 3 rotas sem `X-Api-Key` e com chave errada | Todas retornam `401 {"error":"unauthorized"}` |
| `C-F04-02` | Criar evento em rascunho e depois publicar; chamar `GET /api/partner/events` | Rascunho ausente; publicado presente com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` |
| `C-F04-03` | `POST /api/partner/events/:id/purchases` com corpo inválido (`cardNumber: "123"`, e-mail inválido, campo faltando) em evento inexistente | `422 {"error":"invalid_request"}` (checado antes de `404`/`409`) |
| `C-F04-04` | Compra válida em evento inexistente, em rascunho e cancelado | `404 {"error":"event_not_available"}` |
| `C-F04-05` | Compra válida em evento publicado com vaga | `202` com `ticketId`, `code`, `status: "pending"`; `availableSeats` cai na listagem da API e na vitrine |
| `C-F04-06` | Compra válida com evento esgotado (ex.: vaga retida por ticket `pending` de cartão `0004`) | `409 {"error":"sold_out"}`; vitrine exibe `Ingressos esgotados`; após recusa do gateway, `availableSeats` sobe e status vira `declined` |
| `C-F04-07` | Duas rodadas independentes de 30 compras HTTP simultâneas em eventos novos de lotação 5 | Exatamente `5 × 202` e `25 × 409` em cada rodada |
| `C-F04-08` | `GET /api/partner/tickets/:ticketId` para ticket comprado na vitrine, pela API e inexistente | Vitrine/API retornam `200` com `{ticketId, code, eventId, status, checkedIn}`; inexistente retorna `404 {"error":"ticket_not_found"}` |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F04-01` | `C-F04-01` |
| `AC-F04-02` | `C-F04-02` |
| `AC-F04-03` | `C-F04-03`, `C-F04-04`, `C-F04-05`, `C-F04-06` |
| `AC-F04-04` | `C-F04-07` |
| `AC-F04-05` | `C-F04-08` |
| `CF-04` (`F02 → F04`) | `C-F04-02` |
| `CF-05` (`F03 → F04`) | `C-F04-05`, `C-F04-06`, `C-F04-08` |
