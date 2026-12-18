# Contract — F07: Organizer Dashboard

## Pré-requisitos de ambiente
- F01–F06 integradas na `main`; `./scripts/gates.sh` funcional.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F07-01` | Em evento novo com lotação 2 e R$ 100,00: comprar 1 ingresso pela vitrine (`0001`), 1 pela API (`0004`) e aguardar recusa; comprar outro pela API (`0001`); aumentar lotação para 3 e preço para R$ 150,00; comprar mais 1 pela API (`0001`) | Painel exibe: `Confirmados 3`, `Pendentes 0`, `Check-ins 0`, `Vagas disponíveis 0`, `Receita R$ 350,00`, `Estornados 0` |
| `C-F07-02` | Durante estado `pending` de compra (vitrine ou API), consultar painel | `Pendentes` incrementa e `Vagas disponíveis` decrementa; `Receita` não soma pendente nem recusado |
| `C-F07-03` | Alterar lotação (aumento) em evento publicado | `Vagas disponíveis` atualiza imediatamente no painel |
| `C-F07-04` | Executar check-in válido em 1 ingresso confirmado | Painel exibe `Check-ins 1` e mantém `Confirmados 3` |
| `C-F07-05` | Cancelar evento E3 com 1 ingresso `pending` (`0003`) e 1 `confirmed` (`0001`); aguardar gateway lento; consultar API de parceiros e check-in | Painel exibe `Confirmados 0`, `Pendentes 0`, `Check-ins 0`, `Vagas disponíveis 0`, `Receita R$ 0,00`, `Estornados 1`; API responde `404 event_not_available`; check-in exibe `Evento cancelado` |
| `C-F07-06` | Organizador B, Participante e Visitante acessam `/organizer/events/:id` | Nenhum número ou dado do painel é exposto |
| `C-F07-07` | Executar `./scripts/gates.sh` | Todos os testes (unit + integração + concorrência + E2E) passam |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F07-01` | `C-F07-01`, `C-F07-02` |
| `AC-F07-02` | `C-F07-01` |
| `AC-F07-03` | `C-F07-05` |
| `AC-F07-04` | `C-F07-06` |
| `CF-10` (`F02 → F07`) | `C-F07-03`, `C-F07-06` |
| `CF-11` (`F03 → F07`) | `C-F07-01`, `C-F07-02` |
| `CF-12` (`F04 → F07`) | `C-F07-01`, `C-F07-02` |
| `CF-13` (`F05 → F07`) | `C-F07-04` |
| `CF-14` (`F06 → F07`) | `C-F07-05` |
