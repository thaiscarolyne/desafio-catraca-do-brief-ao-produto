# Contract — F03: Ticketing, Concurrency & Async Gateway

## Pré-requisitos de ambiente
- F01 e F02 integradas; `./scripts/gates.sh` e `./scripts/up.sh` funcionais.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F03-01` | Visitante tenta `POST /events/:id/purchase` e `GET /my-tickets` | Redirecionado para `/login` |
| `C-F03-02` | Participante compra ingresso em evento `draft` | Rejeitado (`event_not_available`), nenhum ticket criado |
| `C-F03-03` | Participante compra com cartão inválido (`"123"`) | Rejeitado antes de criar ticket |
| `C-F03-04` | Participante compra com cartão final `0001` | Resposta imediata com ticket `pending` ocupando vaga; em `/my-tickets` aparece `pendente` com evento e código único; após delay do gateway vira `confirmado` |
| `C-F03-05` | Compra com cartão final `0002` / `0004` / `9999` | Nasce `pending` ocupando vaga; após gateway responde `declined` e vaga é liberada |
| `C-F03-06` | Com vagas esgotadas, acessar vitrine e `/events/:id` e tentar comprar | Exibe exatamente `Ingressos esgotados` e impede nova compra |
| `C-F03-07` | Alterar preço de evento após 1ª compra e realizar 2ª compra | 1º ticket mantém `price_cents` original; 2º ticket grava novo `price_cents` |
| `C-F03-08` | Com 2 tickets `pending`/`confirmed` em evento de lotação 2, tentar reduzir lotação para 1 e depois aumentar para 3 | Redução para 1 rejeitada; aumento para 3 aceito |
| `C-F03-09` | Disparar 3 rodadas de 30 compras simultâneas via `purchaseTicket()` em eventos novos de lotação 5 | Em cada rodada: exatamente 5 aceitas e 25 rejeitadas com `sold_out` |
| `C-F03-10` | Simular evento cancelado antes do worker processar job pendente (cartão `0003`) | Worker marca job como processado e **não** altera status do ticket |
| `C-F03-11` | Verificar delays padrão do gateway (sem overrides de teste) | `0001`/`0002`/outros em 2000–5000ms; `0003`/`0004` em 30000–40000ms |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F03-01` | `C-F03-03`, `C-F03-04` |
| `AC-F03-02` | `C-F03-04`, `C-F03-05`, `C-F03-10`, `C-F03-11` |
| `AC-F03-03` | `C-F03-06` |
| `AC-F03-04` | `C-F03-09` |
| `AC-F03-05` | `C-F03-07` |
| `CF-02` (`F01 → F03`) | `C-F03-01`, `C-F03-04` |
| `CF-03` (`F02 → F03`) | `C-F03-02`, `C-F03-08` |
