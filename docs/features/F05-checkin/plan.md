# Plan — F05: Check-in

1. Implementar `src/modules/checkin/service.ts` com lock de linha e ordem exata de R10.
2. Implementar `src/modules/checkin/routes.ts` com `POST /organizer/events/:id/check-in` e extensão visual para a página de gestão `/organizer/events/:id`.
3. Registrar o plugin `checkinRoutes` e sua extensão de painel em `src/app.ts`.
4. Criar testes em `tests/integration/f05-checkin.test.ts` cobrindo todas as 5 mensagens, precedência exata, concorrência de double check-in e isolamento R13.
5. Rodar `./scripts/gates.sh` e acionar avaliador independente na branch `feat/f05-checkin`.
