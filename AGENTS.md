# AGENTS.md — Catraca

Porta de entrada para todos os agentes (implementadores e avaliadores) que trabalham neste repositório.

## Comandos do harness

```bash
# Subir ambiente completo a partir de um clone limpo (Postgres + App + Migrations + Seed)
./scripts/up.sh

# Derrubar tudo que a subida iniciou (containers, volumes e portas do projeto)
./scripts/down.sh

# Executar seed idempotente (2 organizadores + 1 participante)
./scripts/seed.sh

# Rodar gates (typecheck + build + testes unitários, de integração e de concorrência)
./scripts/gates.sh
```

> Em Windows sem WSL Bash, execute via Git Bash ou WSL (`bash ./scripts/up.sh`). A aplicação e os gates rodam 100% em containers Docker.

## Credenciais padrão (seed) e endpoints

- `$WEB`: `http://localhost:3000`
- `$API`: `http://localhost:3000`
- `X-Api-Key`: `catraca-partner-dev-key-2026` (env `PARTNER_API_KEY`)
- Organizador A: `org-a@catraca.local` / `CatracaOrgA!2026`
- Organizador B: `org-b@catraca.local` / `CatracaOrgB!2026`
- Participante: `participante@catraca.local` / `CatracaPart!2026`

## Regras inegociáveis do projeto

1. **Regras de negócio R01–R13** definidas em [docs/PRD.md](docs/PRD.md) devem valer quando as features operam juntas.
2. **R07 (concorrência)**: toda compra (vitrine ou API de parceiros) usa `purchaseTicket()` em transação PostgreSQL com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`. Nunca faça `COUNT` fora do lock.
3. **R03 / R12 (preço histórico)**: grave `price_cents` no ticket no momento da compra; receita do painel soma apenas tickets `confirmed`.
4. **R11 (cancelamento e resposta tardia do gateway)**: cancelamento transita `confirmed -> refunded` e `pending -> cancelled` na mesma transação do evento. O worker do gateway sempre usa `UPDATE` condicional exigindo `t.status = 'pending' AND e.status = 'published'`.
5. **R10 (check-in)**: respeite a ordem exata das mensagens:
   1. `Ingresso inválido para este evento`
   2. `Evento cancelado`
   3. `Ingresso não confirmado`
   4. `Ingresso já utilizado`
   5. `Entrada liberada`
6. **R13 (acesso)**: organizador só vê e opera seus próprios eventos (lista e URL direta); participante e visitante não acessam a área de organizador.
7. **Gateway padrão**: modo simulado sem nenhuma chave real (`0001`: ok 2–5s; `0002`: recusa 2–5s; `0003`: ok 30–40s; `0004`: recusa 30–40s; outros: recusa 2–5s). Só encurte atrasos em testes automatizados via env vars em `docker-compose.gates.yml`.
8. **Avaliação independente**: quem implementou **não** avalia. O avaliador atua em contexto limpo contra `contract.md`, gera um **novo** arquivo em `docs/features/<feature>/evaluations/YYYY-MM-DD-eval-XX.md` com data, commit, ferramenta/modelo e evidência por item.
9. **Imutabilidade de relatórios**: **nunca** edite um relatório de avaliação depois de commitado. Se houver reprovação, corrija em novo commit e gere um novo arquivo (`eval-02.md`, etc.).
10. **Shell scripts**: mantenha `LF` (`.gitattributes`) e bit executável no Git (`chmod +x` / `git update-index --chmod=+x`).

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, dependências, waves, R01–R13, cross-feature, fora de escopo) | [docs/PRD.md](docs/PRD.md) |
| Estado do projeto (status + relatório mais recente por feature) | [docs/project-state.json](docs/project-state.json) |
| F01 — Foundation, Auth & Accounts | [docs/features/F01-auth/](docs/features/F01-auth/) |
| F02 — Events & Organizer Management | [docs/features/F02-events/](docs/features/F02-events/) |
| F03 — Ticketing, Concurrency & Async Gateway | [docs/features/F03-ticketing/](docs/features/F03-ticketing/) |
| F04 — Partner API | [docs/features/F04-partner-api/](docs/features/F04-partner-api/) |
| F05 — Check-in | [docs/features/F05-checkin/](docs/features/F05-checkin/) |
| F06 — Event Cancellation | [docs/features/F06-cancellation/](docs/features/F06-cancellation/) |
| F07 — Organizer Dashboard | [docs/features/F07-dashboard/](docs/features/F07-dashboard/) |
| Scripts de harness | [scripts/](scripts/) |
| Migrations SQL | [migrations/](migrations/) |
| Código-fonte | [src/](src/) |
| Testes automatizados | [tests/](tests/) |
| CI (Linux clone limpo) | [.github/workflows/ci.yml](.github/workflows/ci.yml) |

## Fluxo de trabalho por feature

1. Leia `docs/features/<feature>/spec.md`, `plan.md` e `contract.md`.
2. Implemente na branch da feature respeitando as fronteiras do módulo em `src/modules/<feature>/`.
3. Rode `./scripts/gates.sh` e commite na branch.
4. Acione um agente **avaliador independente** (contexto vazio) para executar cada item de `contract.md` e commitar o relatório em `docs/features/<feature>/evaluations/`.
5. Se houver item `FAIL`, corrija em novo commit e rode nova avaliação em um **novo** arquivo de relatório.
6. Após todos os itens `PASS`, abra/mergeie o PR na `main` e atualize `docs/project-state.json`.
