# Contract — F02: Events & Organizer Management

## Pré-requisitos de ambiente
- F01 integrada; `./scripts/gates.sh` e `./scripts/up.sh` funcionais.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F02-01` | Como Organizador A, criar evento E1 (lotação 2, R$ 100,00, data futura) sem publicar | Nasce `draft`; aparece em `/organizer/events` de A; **não** aparece em `GET /` deslogado |
| `C-F02-02` | Como Organizador A, tentar criar/editar evento com data no passado (ontem) | Operação rejeitada (`400`/`422`) com mensagem de erro; evento não criado/alterado |
| `C-F02-03` | Validar campos inválidos (lotação `0`, preço `0` ou negativo, nome/local vazio) | Rejeitados com erro claro |
| `C-F02-04` | Publicar E1 na página de gestão `/organizer/events/:id` | Status muda para `published`; E1 passa a aparecer na vitrine `/` com `R$ 100,00` e `2` vagas disponíveis |
| `C-F02-05` | Editar preço e aumentar lotação de E1 | Atualizações persistidas e visíveis na vitrine |
| `C-F02-06` | Reduzir lotação abaixo das vagas ocupadas (validado com mock de `SeatOccupancyReader` em F02 e real em F03) | Rejeitado com erro e lotação mantida |
| `C-F02-07` | Acessar `/organizer/events` e `/organizer/events/<E1>` como Organizador B, Participante e Visitante | B não vê E1 na lista e recebe `404` sem nenhum dado de E1 no HTML; Participante recebe `403`; Visitante é redirecionado para `/login` |
| `C-F02-08` | Executar `./scripts/gates.sh` | Todos os testes de F02 passam |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F02-01` | `C-F02-02`, `C-F02-03` |
| `AC-F02-02` | `C-F02-01`, `C-F02-04` |
| `AC-F02-03` | `C-F02-05`, `C-F02-06` |
| `AC-F02-04` | `C-F02-04`, `C-F02-05` |
| `AC-F02-05` | `C-F02-07` |
| `CF-01` (`F01 → F02`) | `C-F02-01`, `C-F02-07` |
