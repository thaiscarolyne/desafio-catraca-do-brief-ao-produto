# Plan — F07: Organizer Dashboard

1. Implementar `src/modules/dashboard/service.ts` com query agregada única de R12.
2. Implementar extensão de painel em `src/modules/dashboard/extension.ts` renderizando os 6 indicadores na página de gestão `/organizer/events/:id`.
3. Registrar a extensão em `src/app.ts`.
4. Criar testes em `tests/integration/f07-dashboard.test.ts` e `tests/integration/f07-e2e-flow.test.ts` (validando `CF-10` a `CF-14`).
5. Executar `./scripts/gates.sh` e acionar avaliador independente.
