# Contract — F06: Event Cancellation

## Pré-requisitos de ambiente
- F01, F02 e F03 integradas; `./scripts/gates.sh` funcional.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F06-01` | Organizador A cancela evento publicado E3 com 1 ingresso `confirmed` e 1 ingresso `pending` (cartão `0003`) | Evento passa para `cancelled`; em até 10s (imediato na transação), `confirmed` vira `refunded` e `pending` vira `cancelled` |
| `C-F06-02` | Aguardar resposta do gateway do cartão lento (`0003` e `0004`) após o cancelamento | Status dos ingressos permanece `cancelled` e `refunded`; nenhum volta para `confirmed` ou `declined` |
| `C-F06-03` | Após cancelamento, verificar vitrine `/`, `/events/:id` e tentativa de edição/republicação | E3 sai da vitrine, `/events/:id` retorna `404`, edição e republicação são bloqueadas na UI e no backend |
| `C-F06-04` | Verificar vagas disponíveis após cancelamento | `availableSeats` passa a ser `0` |
| `C-F06-05` | Organizador B tenta `POST /organizer/events/<E3>/cancel` | Rejeitado (`404`), evento não cancelado e nenhum dado exposto |
| `C-F06-06` | Tentar cancelar evento em rascunho ou já cancelado | Rejeitado de forma idempotente/segura |
| `C-F06-07` | Executar `./scripts/gates.sh` | Todos os testes de F06 passam |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F06-01` | `C-F06-03`, `C-F06-06` |
| `AC-F06-02` | `C-F06-01`, `C-F06-04` |
| `AC-F06-03` | `C-F06-02` |
| `AC-F06-04` | `C-F06-05` |
| `CF-08` (`F02 → F06`) | `C-F06-03`, `C-F06-05` |
| `CF-09` (`F03 → F06`) | `C-F06-01`, `C-F06-02`, `C-F06-04` |
