# Plan — F06: Event Cancellation

1. Implementar `src/modules/cancellation/service.ts` com transação atômica (`lockEventForUpdate`, evento -> `cancelled`, `confirmed -> refunded`, `pending -> cancelled`).
2. Implementar `src/modules/cancellation/routes.ts` com `POST /organizer/events/:id/cancel` e extensão visual na página de gestão `/organizer/events/:id`.
3. Registrar plugin `cancellationRoutes` e extensão em `src/app.ts`.
4. Garantir que a UI de edição/publicação de `F02` fique bloqueada quando `status === 'cancelled'`.
5. Criar testes em `tests/integration/f06-cancellation.test.ts` (inclusive corrida com cartão lento `0003`/`0004`, ownership R13, tentativa de edição/republicação e saída da vitrine).
6. Rodar `./scripts/gates.sh` e acionar avaliador independente na branch `feat/f06-cancellation`.
