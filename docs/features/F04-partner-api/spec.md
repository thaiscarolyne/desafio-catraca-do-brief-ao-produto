# Spec — F04: Partner API

## Objetivo
Expor as 3 rotas REST de contrato fixo para parceiros externos, autenticadas por `X-Api-Key`, reutilizando integralmente os serviços de `F02` e `F03`.

## Decisões Técnicas
- **Auth (`preHandler`)**: compara header `x-api-key` com `config.partnerApiKey` usando comparação segura (`timingSafeEqual` quando tamanhos batem). Ausente ou inválida → `401 {"error":"unauthorized"}` em todas as 3 rotas.
- **`GET /api/partner/events`**:
  - Chama `listPublishedEvents()` de `F02` (que já usa `SeatOccupancyReader` de `F03`).
  - Retorna `200` com array JSON:
    `[{ id, name, startsAt, priceCents, availableSeats }]` (`startsAt` em ISO-8601 com offset `-03:00` ou timezone configurado).
- **`POST /api/partner/events/:eventId/purchases`**:
  - Ordem estrita de verificação após auth:
    1. Corpo inválido (JSON ausente/não-objeto, `buyerEmail` ausente ou mal formado, `cardNumber` não-string ou fora de `/^\d{16}$/`) → `422 {"error":"invalid_request"}`.
    2. Chama `purchaseTicket({ eventId, buyerEmail, cardNumber, channel: 'partner', userId: null })`.
       - `event_not_available` → `404 {"error":"event_not_available"}`
       - `sold_out` → `409 {"error":"sold_out"}`
    3. Sucesso → `202 {"ticketId":"...","code":"...","status":"pending"}`.
- **`GET /api/partner/tickets/:ticketId`**:
  - Chama `getTicketById(ticketId)` (independente do canal: `web` ou `partner`).
  - Não encontrado → `404 {"error":"ticket_not_found"}`.
  - Sucesso → `200 {"ticketId":"...","code":"...","eventId":"...","status":"...","checkedIn":false}`.
- **Validação segura**: mesmo em corpo malformado JSON, o parser Fastify/error handler garante `422 {"error":"invalid_request"}` na rota de compra (e não `400` genérico do framework) quando a API key for válida.
