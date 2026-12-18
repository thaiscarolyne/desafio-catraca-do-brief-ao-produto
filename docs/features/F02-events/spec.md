# Spec — F02: Events & Organizer Management

## Objetivo
Implementar o ciclo de vida inicial de eventos (criação como rascunho, validação R01, edição R03, publicação R02), vitrine pública e área de gestão privada por organizador (R04, R13).

## Decisões Técnicas
- **Schema** (`migrations/002_events.sql`):
  - `events`: `id TEXT PK` (`evt_...`), `organizer_id TEXT NOT NULL REFERENCES users(id)`, `name TEXT NOT NULL`, `starts_at TIMESTAMPTZ NOT NULL`, `location TEXT NOT NULL`, `capacity INTEGER NOT NULL CHECK (capacity >= 1)`, `price_cents INTEGER NOT NULL CHECK (price_cents > 0)`, `status TEXT NOT NULL CHECK (status IN ('draft','published','cancelled')) DEFAULT 'draft'`, `cancelled_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`.
- **Validações (R01)**:
  - `name` e `location` obrigatórios não-vazios.
  - `startsAt` parseado em `APP_TIMEZONE` (`America/Sao_Paulo` por padrão) e deve ser estritamente `> new Date()` ao criar e ao editar.
  - `capacity` inteiro `>= 1`.
  - `price` em reais (`> 0`), parseado sem erros de ponto flutuante para `price_cents`.
- **Porta `SeatOccupancyReader`**:
  - Interface `{ countOccupiedSeats(client, eventId): Promise<number>; countOccupiedSeatsByEventIds(pool, eventIds): Promise<Map<string, number>> }`.
  - Default retorna `0` até `F03` registrar a implementação real.
- **Lock para concorrência**:
  - `lockEventForUpdate(client, eventId)` faz `SELECT * FROM events WHERE id = $1 FOR UPDATE`.
  - Usado na edição de evento (R03) e exportado para `F03` (compra) e `F06` (cancelamento).
- **Edição (R03)**:
  - Dentro de transação com `lockEventForUpdate`: rejeita se `status === 'cancelled'` (já prepara R11), rejeita se `newCapacity < occupied` (lido de `SeatOccupancyReader`).
- **Isolamento (R13)**:
  - `/organizer/events` lista apenas `WHERE organizer_id = $currentUser.id`.
  - `/organizer/events/:id` (GET/POST) verifica `organizer_id === currentUser.id`; se não existir ou for de outro organizador, responde `404` com página genérica `"Evento não encontrado"` — **sem nenhum dado do evento** no HTML/headers.
- **Slots de extensão na página de gestão (`/organizer/events/:id`)**:
  - `ManagementPanelExtension[]` permite que `F05` (check-in), `F06` (cancelamento) e `F07` (painel) renderizem suas seções sem alterar a lógica central de `F02`.
- **Vitrine pública**:
  - `GET /`: lista apenas `status = 'published'`, com nome, data, local, preço (`R$ XX,XX`) e vagas disponíveis.
  - `GET /events/:id`: exibe detalhe de evento `published` (404 para rascunho/cancelado/inexistente) e slot de compra para `F03`.
