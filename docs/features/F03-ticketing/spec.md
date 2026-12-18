# Spec — F03: Ticketing, Concurrency & Async Gateway

## Objetivo
Implementar o motor transacional de compra de ingressos com garantia estrita de lotação sob concorrência (R07), snapshot de preço (R03), código único (R09), gateway de pagamento simulado assíncrono (R06, R08), segurança contra resposta tardia (R11), compra na vitrine e página "Meus ingressos".

## Decisões Técnicas
- **Schema** (`migrations/003_ticketing.sql`):
  - `tickets`:
    - `id TEXT PK` (`tkt_...`)
    - `event_id TEXT NOT NULL REFERENCES events(id)`
    - `user_id TEXT NULL REFERENCES users(id)` (nulo em compras pela API de parceiros)
    - `buyer_email TEXT NOT NULL`
    - `code TEXT UNIQUE NOT NULL` (8 chars alfanuméricos sem ambiguidade: `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`)
    - `price_cents INTEGER NOT NULL CHECK (price_cents > 0)` (snapshot do preço vigente na compra)
    - `status TEXT NOT NULL CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')) DEFAULT 'pending'`
    - `checked_in BOOLEAN NOT NULL DEFAULT false`
    - `checked_in_at TIMESTAMPTZ NULL`
    - `channel TEXT NOT NULL CHECK (channel IN ('web','partner'))`
    - `card_last4 TEXT NOT NULL`
    - `gateway_responded_at TIMESTAMPTZ NULL`
    - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
  - `payment_jobs`:
    - `id BIGSERIAL PK`
    - `ticket_id TEXT UNIQUE NOT NULL REFERENCES tickets(id) ON DELETE CASCADE`
    - `outcome TEXT NOT NULL CHECK (outcome IN ('confirmed','declined'))`
    - `run_at TIMESTAMPTZ NOT NULL`
    - `processed_at TIMESTAMPTZ NULL`
    - `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
  - Índices: `tickets(event_id, status)`, `tickets(user_id)`, `payment_jobs(run_at) WHERE processed_at IS NULL`.
- **Concorrência (`purchaseTicket`)**:
  1. `BEGIN`
  2. `lockEventForUpdate(client, eventId)` (`SELECT ... FROM events WHERE id = $1 FOR UPDATE`)
  3. Se evento não existe ou `status !== 'published'`, retorna `{ ok: false, error: 'event_not_available' }`
  4. Conta ocupadas: `SELECT COUNT(*)::int FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`
  5. Se `occupied >= event.capacity`, retorna `{ ok: false, error: 'sold_out' }`
  6. Gera `ticketId` e `code` único (retry em colisão de constraint `23505`).
  7. Insere `ticket` (`status = 'pending'`, `price_cents = event.price_cents`).
  8. Insere `payment_job` com `outcome` e `run_at` determinados por `resolveGatewayDecision(cardNumber, config)`.
  9. `COMMIT` e responde imediatamente sem aguardar o gateway.
- **Gateway simulado (`src/modules/ticketing/gateway.ts`)**:
  - Valida cartão: `/^\d{16}$/`.
  - Padrão (`GATEWAY_FAST_MIN_MS=2000`, `GATEWAY_FAST_MAX_MS=5000`, `GATEWAY_SLOW_MIN_MS=30000`, `GATEWAY_SLOW_MAX_MS=40000`):
    - Final `0001`: `confirmed`, 2–5s
    - Final `0002`: `declined`, 2–5s
    - Final `0003`: `confirmed`, 30–40s
    - Final `0004`: `declined`, 30–40s
    - Outro final: `declined`, 2–5s
- **Worker (`src/modules/ticketing/worker.ts`)**:
  - Polling rápido (ex.: `250ms` em produção / `50ms` em testes) usando `FOR UPDATE SKIP LOCKED` em `payment_jobs WHERE processed_at IS NULL AND run_at <= now()`.
  - Aplica resultado com **dupla trava**:
    ```sql
    UPDATE tickets t
    SET status = $1, gateway_responded_at = now()
    FROM events e
    WHERE t.id = $2
      AND t.event_id = e.id
      AND t.status = 'pending'
      AND e.status = 'published'
    ```
  - Marca `payment_jobs.processed_at = now()` na mesma transação (mesmo que o ticket não tenha sido atualizado por já estar `cancelled`/`refunded`!).
- **SeatOccupancyReader real**: substitui o stub de `F02` passando a contar `pending + confirmed` no Postgres.
- **Vitrine / Meus ingressos**:
  - Slot de compra em `/events/:id` (se `availableSeats === 0`, exibe literalmente `Ingressos esgotados` e oculta/desabilita botão).
  - `POST /events/:id/purchase` exige participante autenticado (visitante -> `/login`; organizador -> `403`).
  - `GET /my-tickets` exige participante autenticado e exibe evento, status em português (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e código único.
