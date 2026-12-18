# PRD — Catraca (MVP)

## 1. Visão Geral

A **Catraca** vende ingressos para eventos pequenos (shows em bar, workshops, meetups). Este PRD transforma o brief da fundadora (regras **R01** a **R13**) em features conectadas por contratos explícitos, com dependências acíclicas, execução em waves (incluindo uma wave paralela) e critérios de aceite que atravessam fronteiras entre features.

### Perfis de usuário
- **Visitante**: sem login, vê a vitrine de eventos publicados e não cancelados.
- **Participante**: cria a própria conta (nome, e-mail e senha), entra, sai, compra ingressos na vitrine e vê os próprios ingressos em "Meus ingressos".
- **Organizador**: contas criadas exclusivamente pela seed. Cria e opera apenas os próprios eventos.
- **Parceiro**: sistema externo autenticado por `X-Api-Key` que consulta eventos, compra ingressos e consulta status pela API de parceiros.

### Status do ingresso
| Interface (rótulo) | API (`status`) | Significado |
|---|---|---|
| `pendente` | `pending` | Compra criada, aguardando resposta do gateway |
| `confirmado` | `confirmed` | Gateway aprovou |
| `recusado` | `declined` | Gateway recusou (libera vaga) |
| `cancelado` | `cancelled` | Estava pendente quando o evento foi cancelado |
| `estornado` | `refunded` | Estava confirmado quando o evento foi cancelado |

`checkedIn` (`boolean`) é uma informação separada do status.

---

## 2. Features (`Provides` / `Consumes`)

### F01 — Foundation, Auth & Accounts
- **Regras relacionadas**: Base estrutural para R13.
- **Provides**:
  - Conexão PostgreSQL (`pool`), runner idempotente de migrations SQL e seed idempotente (2 organizadores + 1 participante).
  - Bootstrap Fastify (`buildApp()`), `/health`, layout HTML base e helpers de moeda/data/validação.
  - Sessões persistidas em `sessions` (cookie `HttpOnly; SameSite=Lax`), hash de senha via `crypto.scrypt`.
  - Middleware de autenticação/autorização (`getCurrentUser`, `requireRole('participant' | 'organizer')`).
  - Rotas de cadastro (`/register`), login (`/login`) e logout (`/logout`).
- **Consumes**: nenhuma.

### F02 — Events & Organizer Management
- **Regras relacionadas**: R01, R02, R03, R04, R05, R13.
- **Provides**:
  - Tabela e repositório `events` (`status IN ('draft', 'published', 'cancelled')`, `price_cents`, `capacity`, `starts_at`, `organizer_id`).
  - `listPublishedEvents()` (somente `published`, já com `availableSeats`).
  - `getEventForOrganizer(eventId, organizerId)` com isolamento estrito (R13).
  - `lockEventForUpdate(client, eventId)` para serializar compra, edição e cancelamento (R03, R07, R11).
  - Interface/porta `SeatOccupancyReader` (default 0, conectada por F03).
  - Vitrine pública (`/` e `/events/:id`).
  - Área de organizador: `/organizer/events` (lista própria + criação) e página de gestão própria `/organizer/events/:id` (editar, publicar e slots de extensão para check-in, cancelamento e painel).
- **Consumes**: `F01`.

### F03 — Ticketing, Concurrency & Async Gateway
- **Regras relacionadas**: R03, R05, R06, R07, R08, R09.
- **Provides**:
  - Tabelas `tickets` (com `code UNIQUE`, `price_cents` snapshot, `checked_in`, `channel IN ('web', 'partner')`, `user_id` nullable) e `payment_jobs` (outbox persistente).
  - Implementação real de `SeatOccupancyReader` (`COUNT(*)` de `pending` + `confirmed`).
  - Serviço transacional `purchaseTicket()` usando `SELECT ... FROM events WHERE id = $1 FOR UPDATE` (R07), gravando snapshot `price_cents` (R03) e gerando `code` único (R09).
  - `getTicketById()`, `getTicketByCodeForEvent()`, `listTicketsByUser()`.
  - Gateway simulado configurável (padrão: `0001` ok 2–5s, `0002` recusa 2–5s, `0003` ok 30–40s, `0004` recusa 30–40s, outros recusa 2–5s) + worker assíncrono com `UPDATE` condicional (`t.status = 'pending' AND e.status = 'published'`).
  - Fluxo de compra na vitrine (`POST /events/:id/purchase`) e página "Meus ingressos" (`/my-tickets`).
- **Consumes**: `F01`, `F02`.

### F04 — Partner API
- **Regras relacionadas**: R02, R05, R06, R07, R08.
- **Provides**:
  - Middleware `X-Api-Key` (`401 {"error":"unauthorized"}`).
  - `GET /api/partner/events` (`200` com `id`, `name`, `startsAt`, `priceCents`, `availableSeats`).
  - `POST /api/partner/events/:eventId/purchases` (ordem estrita após auth: `422 invalid_request` → `404 event_not_available` → `409 sold_out` → `202`).
  - `GET /api/partner/tickets/:ticketId` (`200` ou `404 ticket_not_found`, para ambos os canais).
- **Consumes**: `F02`, `F03`.

### F05 — Check-in
- **Regras relacionadas**: R04, R09, R10, R13.
- **Provides**:
  - Serviço atômico `performCheckIn(eventId, rawCode)` seguindo a ordem exata de R10.
  - Rota `POST /organizer/events/:id/check-in` protegida por ownership (R13).
  - Slot/widget de check-in renderizado na página de gestão `/organizer/events/:id` (R04).
- **Consumes**: `F02`, `F03`.

### F06 — Event Cancellation
- **Regras relacionadas**: R02, R04, R05, R11, R13.
- **Provides**:
  - Serviço transacional `cancelEvent(eventId, organizerId)` travando o evento com `FOR UPDATE`, mudando `events.status = 'cancelled'`, `confirmed -> refunded` e `pending -> cancelled` na mesma transação.
  - Rota `POST /organizer/events/:id/cancel` protegida por ownership (R13).
  - Bloqueio irreversível de edição, republicação e compra de evento cancelado (R11).
  - Slot/ação de cancelamento e estado visual cancelado na página de gestão `/organizer/events/:id` (R04).
- **Consumes**: `F02`, `F03`.

### F07 — Organizer Dashboard
- **Regras relacionadas**: R03, R04, R05, R12, R13.
- **Provides**:
  - Serviço `getEventDashboard(eventId)` calculando exatamente os 6 indicadores de R12 (`Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`) agregando compras de vitrine e API.
  - Slot/painel renderizado na página de gestão `/organizer/events/:id` (R04, R12).
  - Suite E2E integrada cobrindo interação entre F01–F07.
- **Consumes**: `F02`, `F03`, `F04`, `F05`, `F06`.

---

## 3. Grafo de Dependências

```mermaid
flowchart LR
    F01["F01: Auth & Foundation"]
    F02["F02: Events & Mgmt"]
    F03["F03: Ticketing & Gateway"]
    F04["F04: Partner API"]
    F05["F05: Check-in"]
    F06["F06: Cancellation"]
    F07["F07: Dashboard"]

    F01 --> F02
    F01 --> F03
    F02 --> F03
    F02 --> F04
    F03 --> F04
    F02 --> F05
    F03 --> F05
    F02 --> F06
    F03 --> F06
    F02 --> F07
    F03 --> F07
    F04 --> F07
    F05 --> F07
    F06 --> F07
```

**Arestas (14 dependências diretas):**
`F01→F02`, `F01→F03`, `F02→F03`, `F02→F04`, `F03→F04`, `F02→F05`, `F03→F05`, `F02→F06`, `F03→F06`, `F02→F07`, `F03→F07`, `F04→F07`, `F05→F07`, `F06→F07`.

---

## 4. Waves de Implementação

| Wave | Features | Modo de execução |
|---|---|---|
| **Wave 0** | Bootstrap, PRD, specs, planos, contratos, harness, CI | Sequencial |
| **Wave 1** | `F01` | Sequencial (branch + PR + avaliação) |
| **Wave 2** | `F02` | Sequencial (branch + PR + avaliação) |
| **Wave 3** | `F03` | Sequencial (branch + PR + avaliação) |
| **Wave 4** | `F04`, `F05`, `F06` | **PARALELA** (3 worktrees simultâneas, 3 branches, 3 PRs) |
| **Wave 5** | `F07` | Sequencial (branch + PR + avaliação) |
| **Wave 6** | Verificação final em clone limpo (18 passos do Fluxo do avaliador) | Sequencial |

---

## 5. Critérios de Aceite por Feature

### F01 — Foundation, Auth & Accounts
- `AC-F01-01`: Migrations rodam de forma idempotente e `/health` responde `200`.
- `AC-F01-02`: Seed cria dois organizadores e um participante e pode ser executada múltiplas vezes sem erro nem duplicação.
- `AC-F01-03`: Participante consegue se cadastrar (nome, e-mail, senha), entrar e sair.
- `AC-F01-04` (**R13**): Visitante e participante são bloqueados em rotas protegidas de organizador.

### F02 — Events & Organizer Management
- `AC-F02-01` (**R01**): Criação/edição valida nome, data/hora futura, local, lotação (inteiro ≥ 1) e preço (> 0); data no passado é rejeitada.
- `AC-F02-02` (**R02**): Todo evento nasce `draft` e só aparece na vitrine quando `published` (e não `cancelled`).
- `AC-F02-03` (**R03**): Edição de preço e aumento de lotação são aceitos; redução abaixo das vagas ocupadas é rejeitada (ver `CF-03`).
- `AC-F02-04` (**R04**): Cada evento possui URL própria `/organizer/events/:id` com edição e publicação.
- `AC-F02-05` (**R13**): Organizador B não vê evento de A na lista nem ao abrir `/organizer/events/:id` diretamente (zero vazamento de nome, números ou ingressos); visitante e participante também não acessam.

### F03 — Ticketing, Concurrency & Async Gateway
- `AC-F03-01` (**R06, R09**): Compra na vitrine (1 ingresso) exige cartão com 16 dígitos, nasce `pending`, ocupa vaga imediatamente, responde sem esperar o gateway, gera código único e aparece em "Meus ingressos" com evento, status e código.
- `AC-F03-02` (**R05, R08**): Cartão final `0001` confirma em 2–5s; final `0002` recusa em 2–5s; final `0003` confirma em 30–40s; final `0004` recusa em 30–40s; outros finais recusam em 2–5s. Recusa libera vaga.
- `AC-F03-03` (**R07**): Sem vagas disponíveis, a vitrine exibe exatamente `Ingressos esgotados` e impede nova compra.
- `AC-F03-04` (**R07**): Sob compras simultâneas (ex.: 30 requisições simultâneas em evento de lotação 5, repetidas vezes), exatamente 5 são aceitas e 25 rejeitadas como `sold_out`.
- `AC-F03-05` (**R03**): Cada ticket armazena `price_cents` vigente no momento da compra; alteração posterior de preço não altera tickets já criados.

### F04 — Partner API
- `AC-F04-01`: Sem `X-Api-Key` ou com chave inválida, as 3 rotas respondem `401 {"error":"unauthorized"}`.
- `AC-F04-02` (**R02, R05**): `GET /api/partner/events` retorna `200` com array de eventos publicados e não cancelados contendo `id`, `name`, `startsAt`, `priceCents`, `availableSeats`.
- `AC-F04-03` (**R06, R07**): `POST /api/partner/events/:eventId/purchases` verifica nesta ordem após auth: `422 {"error":"invalid_request"}`, `404 {"error":"event_not_available"}`, `409 {"error":"sold_out"}`; sucesso responde `202` com `ticketId`, `code`, `status: "pending"`.
- `AC-F04-04` (**R07**): Duas rodadas independentes de 30 compras simultâneas pela API em eventos novos de lotação 5 retornam exatamente `5 × 202` e `25 × 409`.
- `AC-F04-05` (**R08**): `GET /api/partner/tickets/:ticketId` retorna `200` com `ticketId`, `code`, `eventId`, `status`, `checkedIn` (de qualquer canal); inexistente retorna `404 {"error":"ticket_not_found"}`.

### F05 — Check-in
- `AC-F05-01` (**R10**): Valida a lista exatamente nesta ordem:
  1. Inexistente ou de outro evento → `Ingresso inválido para este evento`
  2. Evento cancelado → `Evento cancelado`
  3. Status diferente de `confirmed` → `Ingresso não confirmado`
  4. Já utilizado → `Ingresso já utilizado`
  5. Válido → `Entrada liberada` (marca `checkedIn = true` atomicamente).
- `AC-F05-02` (**R04, R13**): Check-in ocorre na página de gestão do evento e respeita isolamento entre organizadores.

### F06 — Event Cancellation
- `AC-F06-01` (**R02, R11**): Cancelar evento publicado é irreversível; ele sai da vitrine e não pode mais ser editado, republicado nem receber compras.
- `AC-F06-02` (**R05, R11**): Em até 10 segundos (na prática na mesma transação), ingressos `confirmed` viram `refunded`, `pending` viram `cancelled` e vagas disponíveis tornam-se `0`.
- `AC-F06-03` (**R08, R11**): Resposta tardia do gateway (cartões `0003`/`0004`) após o cancelamento não altera o status de nenhum ingresso.
- `AC-F06-04` (**R04, R13**): Somente o organizador dono pode cancelar o próprio evento.

### F07 — Organizer Dashboard
- `AC-F07-01` (**R04, R05, R12**): Página de gestão exibe exatamente: `Confirmados` (inclui check-ins), `Pendentes`, `Check-ins`, `Vagas disponíveis` (R05), `Receita` (soma do preço vigente de cada compra confirmada) e `Estornados`.
- `AC-F07-02` (**R03, R12**): Mudança de preço entre compras reflete corretamente na soma da receita (`R$ 100 + R$ 100 + R$ 150 = R$ 350,00`).
- `AC-F07-03` (**R11, R12**): Evento cancelado exibe `Confirmados 0`, `Pendentes 0`, `Check-ins 0`, `Vagas disponíveis 0`, `Receita R$ 0,00` e `Estornados` com a quantidade estornada.
- `AC-F07-04` (**R13**): Dados do painel nunca vazam para outro organizador, participante ou visitante.

---

## 6. Critérios Cross-Feature (Cobertura de 100% das Arestas do Grafo)

| ID | Aresta | Regras | Critério verificável |
|---|---|---|---|
| `CF-01` | `F01 → F02` | R04, R13 | Organizador autenticado via F01 cria e gerencia evento em `/organizer/events/:id`; participante e visitante recebem bloqueio/redirect. |
| `CF-02` | `F01 → F03` | R06, R09, R13 | Participante cadastrado/autenticado via F01 compra na vitrine e visualiza o ingresso em `/my-tickets`; visitante não compra sem login. |
| `CF-03` | `F02 → F03` | R02, R03, R05, R06 | Evento em rascunho não aceita compras; após publicado e com ingressos `pending`/`confirmed`, reduzir `capacity` abaixo de `occupied` é rejeitado e aumentar é aceito. |
| `CF-04` | `F02 → F04` | R02, R05 | Criar evento em rascunho em F02 o mantém fora de `GET /api/partner/events`; ao publicar, aparece com `priceCents` e `availableSeats` exatos. |
| `CF-05` | `F03 → F04` | R05, R06, R07, R08 | Compra pela API F04 usa o motor de F03, reduz `availableSeats` na vitrine, exibe `Ingressos esgotados` ao lotar, libera vaga ao recusar (`0004`) e `GET /api/partner/tickets/:id` enxerga ingressos comprados na vitrine. |
| `CF-06` | `F02 → F05` | R04, R10, R13 | Check-in na URL de gestão de F02 bloqueia organizador B de operar check-in no evento de A. |
| `CF-07` | `F03 → F05` | R09, R10 | Código único gerado por F03 libera entrada quando `confirmed`, recusa quando `pending`/`declined`, recusa código de outro evento e impede reuso após primeiro check-in. |
| `CF-08` | `F02 → F06` | R02, R04, R11, R13 | Somente o dono cancela evento publicado; após cancelamento via F06, F02 remove o evento da vitrine e bloqueia edição e republicação. |
| `CF-09` | `F03 → F06` | R05, R08, R11 | Ao cancelar evento com ingresso `confirmed` e `pending` (cartão `0003`), F06 os converte para `refunded`/`cancelled` e o worker de F03 não sobrescreve os status quando o gateway responde depois. |
| `CF-10` | `F02 → F07` | R04, R05, R12, R13 | Alteração de lotação em F02 atualiza imediatamente `Vagas disponíveis` no painel de F07; acesso de outro organizador é negado sem vazar métricas. |
| `CF-11` | `F03 → F07` | R03, R05, R06, R08, R12 | Compras pela vitrine atualizam `Pendentes`, `Confirmados`, `Vagas disponíveis` e `Receita` (com preço histórico por compra) no painel de F07; recusas liberam vaga e não entram na receita. |
| `CF-12` | `F04 → F07` | R05, R06, R08, R12 | Compras pela API de parceiros (F04) somam em `Pendentes`, `Confirmados`, `Vagas disponíveis` e `Receita` no painel de F07 exatamente como compras da vitrine. |
| `CF-13` | `F05 → F07` | R10, R12 | Após check-in válido em F05, `Check-ins` incrementa em F07 e `Confirmados` continua incluindo o ingresso utilizado. |
| `CF-14` | `F06 → F07` | R11, R12 | Após cancelamento em F06, F07 exibe `Confirmados 0`, `Pendentes 0`, `Check-ins 0`, `Vagas disponíveis 0`, `Receita R$ 0,00` e `Estornados` com o total estornado; API F04 responde `404 event_not_available` e check-in F05 exibe `Evento cancelado`. |

---

## 7. Rastreabilidade de Regras (R01–R13)

| Regra | Critérios que a cobrem |
|---|---|
| R01 | `AC-F02-01` |
| R02 | `AC-F02-02`, `AC-F04-02`, `AC-F06-01`, `CF-03`, `CF-04`, `CF-08` |
| R03 | `AC-F02-03`, `AC-F03-05`, `AC-F07-02`, `CF-03`, `CF-11` |
| R04 | `AC-F02-04`, `AC-F05-02`, `AC-F06-04`, `AC-F07-01`, `CF-01`, `CF-06`, `CF-08`, `CF-10` |
| R05 | `AC-F03-02`, `AC-F04-02`, `AC-F06-02`, `AC-F07-01`, `CF-03`, `CF-04`, `CF-05`, `CF-09`, `CF-10`, `CF-11`, `CF-12` |
| R06 | `AC-F03-01`, `AC-F04-03`, `CF-02`, `CF-03`, `CF-05`, `CF-11`, `CF-12` |
| R07 | `AC-F03-03`, `AC-F03-04`, `AC-F04-03`, `AC-F04-04`, `CF-05` |
| R08 | `AC-F03-02`, `AC-F04-05`, `AC-F06-03`, `CF-05`, `CF-09`, `CF-11`, `CF-12` |
| R09 | `AC-F03-01`, `AC-F05-01`, `CF-02`, `CF-07` |
| R10 | `AC-F05-01`, `CF-06`, `CF-07`, `CF-13`, `CF-14` |
| R11 | `AC-F06-01`, `AC-F06-02`, `AC-F06-03`, `AC-F07-03`, `CF-08`, `CF-09`, `CF-14` |
| R12 | `AC-F07-01`, `AC-F07-02`, `AC-F07-03`, `CF-10`, `CF-11`, `CF-12`, `CF-13`, `CF-14` |
| R13 | `AC-F01-04`, `AC-F02-05`, `AC-F05-02`, `AC-F06-04`, `AC-F07-04`, `CF-01`, `CF-02`, `CF-06`, `CF-08`, `CF-10` |

---

## 8. Fora de Escopo

- Deploy em nuvem e qualquer ambiente além do local.
- Gateway de pagamento real, envio de e-mail e notificações.
- Aplicativo mobile e avaliação estética/visual.
- Cadastro de organizador pelo produto (exclusivamente via seed).
- Compra de mais de um ingresso por operação, mapa de assentos, cancelamento ou transferência pelo participante.
- Atualização em tempo real (WebSocket/SSE): recarregar a página basta.
- Suporte avançado a múltiplos fusos horários (usa `America/Sao_Paulo` por padrão; o fluxo usa datas com folga).
