# Plan — F01: Foundation, Auth & Accounts

1. Criar `migrations/001_init.sql` (`users`, `sessions`).
2. Criar `src/config.ts`, `src/db/pool.ts`, `src/db/migrate.ts` e `src/db/seed.ts`.
3. Criar helpers em `src/shared/` (`html.ts`, `format.ts`, `ids.ts`, `validation.ts`).
4. Criar módulo `src/modules/auth/` (`password.ts`, `service.ts`, `middleware.ts`, `routes.ts`).
5. Criar `src/app.ts` e `src/server.ts` com `/health`, graceful shutdown e `AppContext` extensível.
6. Criar testes unitários e de integração em `tests/unit/auth.test.ts` e `tests/integration/f01-auth.test.ts`.
7. Executar `./scripts/gates.sh` e acionar avaliador independente.
