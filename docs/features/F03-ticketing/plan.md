# Plan — F03: Ticketing, Concurrency & Async Gateway

1. Criar `migrations/003_ticketing.sql` (`tickets`, `payment_jobs`, índices).
2. Implementar `src/modules/ticketing/gateway.ts` (validação 16 dígitos + regras de delay/outcome).
3. Implementar `src/modules/ticketing/service.ts` (`purchaseTicket`, `getTicketById`, `getTicketByCodeForEvent`, `listTicketsByUser`, `pgSeatOccupancyReader`).
4. Implementar `src/modules/ticketing/worker.ts` (consumer `FOR UPDATE SKIP LOCKED` com dupla trava de status).
5. Implementar rotas/views SSR (`POST /events/:id/purchase`, `GET /my-tickets`, slot de compra em `/events/:id`).
6. Registrar `pgSeatOccupancyReader` e iniciar/parar o worker no ciclo de vida de `src/app.ts` / `src/server.ts`.
7. Criar testes unitários (gateway/códigos), integração (R03, R05, R06, R08, R09, CF-02, CF-03) e concorrência (`tests/concurrency/r07-oversell.test.ts` rodando múltiplas rajadas de 30 compras simultâneas em lotação 5).
8. Executar `./scripts/gates.sh` e acionar avaliador independente.
