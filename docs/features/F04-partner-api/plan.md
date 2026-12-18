# Plan — F04: Partner API

1. Criar `src/modules/partner-api/routes.ts` com hook de `X-Api-Key` e as 3 rotas do contrato fixo.
2. Registrar tratamento de JSON inválido na rota de compra para retornar `422 {"error":"invalid_request"}` após validação da API key.
3. Registrar o plugin `partnerApiRoutes` em `src/app.ts`.
4. Criar testes em `tests/integration/f04-partner-api.test.ts` e `tests/concurrency/f04-partner-load.test.ts`.
5. Rodar `./scripts/gates.sh` e acionar avaliador independente na branch `feat/f04-partner-api`.
