# Plan — F02: Events & Organizer Management

1. Criar `migrations/002_events.sql`.
2. Implementar `src/modules/events/repository.ts`, `service.ts` (`lockEventForUpdate`, `SeatOccupancyReader`, `listPublishedEvents`, `getEventForOrganizer`, `createEvent`, `updateEvent`, `publishEvent`).
3. Implementar rotas e templates SSR em `src/modules/events/routes.ts` e `views.ts` (vitrine `/`, `/events/:id`, `/organizer/events`, `/organizer/events/:id`, edição e publicação).
4. Integrar plugin `events` no `src/app.ts` com registro de slots `managementExtensions` e `eventPurchaseSlot`.
5. Criar testes unitários e de integração (`tests/integration/f02-events.test.ts`).
6. Rodar `./scripts/gates.sh` e acionar avaliador independente.
