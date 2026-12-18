# Contract — F05: Check-in

## Pré-requisitos de ambiente
- F01, F02 e F03 integradas; `./scripts/gates.sh` funcional.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F05-01` | Informar código inexistente (`ZZZZZZZZ`) e código válido de **outro evento** no check-in de E1 | Mensagem exata `Ingresso inválido para este evento` (em ambos os casos) |
| `C-F05-02` | Informar código de ingresso do próprio evento quando o evento está `cancelled` | Mensagem exata `Evento cancelado` (ou exibida no lugar do campo) |
| `C-F05-03` | Informar código de ingresso `pending` e `declined` (e `cancelled`/`refunded` em evento não cancelado se aplicável) | Mensagem exata `Ingresso não confirmado` |
| `C-F05-04` | Informar código de ingresso `confirmed` pela 1ª vez | Mensagem exata `Entrada liberada` e `checked_in` passa a `true` no banco |
| `C-F05-05` | Informar o mesmo código `confirmed` pela 2ª vez (e em chamada dupla simultânea) | Mensagem exata `Ingresso já utilizado` (apenas 1 liberação) |
| `C-F05-06` | Organizador B tenta `POST /organizer/events/<E1>/check-in` com código válido de E1 | Bloqueado (`404`), `checked_in` permanece `false` e nenhum dado de E1 é exposto |
| `C-F05-07` | Executar `./scripts/gates.sh` | Todos os testes de F05 passam |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F05-01` | `C-F05-01`, `C-F05-02`, `C-F05-03`, `C-F05-04`, `C-F05-05` |
| `AC-F05-02` | `C-F05-06` |
| `CF-06` (`F02 → F05`) | `C-F05-06` |
| `CF-07` (`F03 → F05`) | `C-F05-01`, `C-F05-03`, `C-F05-04`, `C-F05-05` |
