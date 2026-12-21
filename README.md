# Catraca

MVP de venda e gestão de ingressos para eventos pequenos, construído em modo agente com SDD (Spec-Driven Development), harness automatizado, wave paralela via PRs e avaliação independente.

## Como rodar

### Pré-requisitos
- Linux ou macOS (no Windows, use WSL2 / Git Bash com Docker Desktop)
- Docker + Docker Compose v2
- Git
- Node.js LTS (opcional na máquina host — aplicação, migrations, seed e gates rodam em containers)

### Comandos principais

```bash
# Subir ambiente completo a partir de um clone limpo (build, Postgres, migrations, seed e healthcheck)
./scripts/up.sh

# Rodar os gates do projeto (typecheck, build e testes automatizados)
./scripts/gates.sh

# Executar a seed idempotente manualmente (opcional; up.sh já executa)
./scripts/seed.sh

# Derrubar tudo que a subida iniciou (containers, volumes e portas do projeto)
./scripts/down.sh
```

> Nenhuma chave real de pagamento é necessária. O modo padrão usa o gateway simulado fiel ao brief (`0001` aprovado 2–5s, `0002` recusado 2–5s, `0003` aprovado 30–40s, `0004` recusado 30–40s, outros finais recusado 2–5s).

## Endereços

- **Produto (`$WEB`)**: `http://localhost:3000`
- **API de parceiros (`$API`)**: `http://localhost:3000`
- **Healthcheck**: `http://localhost:3000/health`

## Credenciais (seed)

| Perfil | E-mail / Header | Senha / Valor |
|---|---|---|
| Organizador A | `org-a@catraca.local` | `CatracaOrgA!2026` |
| Organizador B | `org-b@catraca.local` | `CatracaOrgB!2026` |
| Participante | `participante@catraca.local` | `CatracaPart!2026` |
| Chave de parceiro (`$KEY`) | Header `X-Api-Key` | `catraca-partner-dev-key-2026` |

## Mapa dos artefatos

- **Guia para agentes**: [AGENTS.md](AGENTS.md) (e [CLAUDE.md](CLAUDE.md) apontando para ele)
- **PRD**: [docs/PRD.md](docs/PRD.md)
- **Estado do projeto**: [docs/project-state.json](docs/project-state.json)
- **Features** (`spec.md`, `plan.md`, `contract.md` e `evaluations/`):
  - F01 — Foundation, Auth & Accounts: [docs/features/F01-auth/](docs/features/F01-auth/)
  - F02 — Events & Organizer Management: [docs/features/F02-events/](docs/features/F02-events/)
  - F03 — Ticketing, Concurrency & Async Gateway: [docs/features/F03-ticketing/](docs/features/F03-ticketing/)
  - F04 — Partner API: [docs/features/F04-partner-api/](docs/features/F04-partner-api/)
  - F05 — Check-in: [docs/features/F05-checkin/](docs/features/F05-checkin/)
  - F06 — Event Cancellation: [docs/features/F06-cancellation/](docs/features/F06-cancellation/)
  - F07 — Organizer Dashboard: [docs/features/F07-dashboard/](docs/features/F07-dashboard/)

### PRs (Waves 1–5)

Todas as features foram implementadas em branches e integradas na `main` via Pull Requests com avaliação independente aprovada (`APPROVED`):

| Feature | Branch | PR | Avaliação independente |
|---|---|---|---|
| F01 — Foundation, Auth & Accounts | `feat/f01-auth` | [#1](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/1) | [eval-01](docs/features/F01-auth/evaluations/2026-12-18-eval-01.md) |
| F02 — Events & Organizer Management | `feat/f02-events` | [#2](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/2) | [eval-01](docs/features/F02-events/evaluations/2026-12-18-eval-01.md) |
| F03 — Ticketing, Concurrency & Async Gateway | `feat/f03-ticketing` | [#3](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/3) | [eval-01](docs/features/F03-ticketing/evaluations/2026-12-18-eval-01.md) |
| F04 — Partner API | `feat/f04-partner-api` | [#4](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/4) | [eval-01](docs/features/F04-partner-api/evaluations/2026-12-18-eval-01.md) |
| F05 — Check-in | `feat/f05-checkin` | [#5](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/5) | [eval-01](docs/features/F05-checkin/evaluations/2026-12-18-eval-01.md) |
| F06 — Event Cancellation | `feat/f06-cancellation` | [#6](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/6) | [eval-01](docs/features/F06-cancellation/evaluations/2026-12-18-eval-01.md) |
| F07 — Organizer Dashboard | `feat/f07-dashboard` | [#7](https://github.com/thaiscarolyne/desafio-catraca-do-brief-ao-produto/pull/7) | [eval-01](docs/features/F07-dashboard/evaluations/2026-12-18-eval-01.md) |

As features da Wave 4 (`feat/f04-partner-api`, `feat/f05-checkin`, `feat/f06-cancellation`) foram desenvolvidas em branches paralelas e integradas por PRs independentes; a F07 (`feat/f07-dashboard`) seguiu o mesmo fluxo na Wave 5.

> Os relatórios de avaliação citam os commits originais avaliados em 2026-12-18. Após a reorganização do histórico para refletir a integração via PRs, esses commits permanecem acessíveis na tag `archive/pre-pr-history`; o conteúdo de código e dos relatórios não foi alterado.

## Decisões

- **Stack**: Node.js 20 LTS, TypeScript, Fastify (servidor único para `$WEB` e `$API`), HTML SSR minimalista (sem cache oculto entre reloads) e PostgreSQL 16 em Docker Compose.
- **Concorrência (R07)**: toda compra (vitrine e API de parceiros) executa em transação PostgreSQL com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`, serializando compras, alterações de lotação/preço e cancelamentos do mesmo evento. A contagem de vagas ocupadas (`pending + confirmed`) acontece dentro do lock antes da inserção do ingresso.
- **Gateway assíncrono e cancelamento (R08, R11)**: tabela de outbox `payment_jobs` persistida na mesma transação da compra; um worker em processo consome jobs vencidos e aplica o resultado via `UPDATE tickets ... FROM events ... WHERE t.id = $2 AND t.event_id = e.id AND t.status = 'pending' AND e.status = 'published'`. No cancelamento, evento e ingressos (`confirmed -> refunded`, `pending -> cancelled`) mudam na mesma transação, garantindo resposta imediata e imunidade a respostas tardias do gateway.
- **Avaliação independente**: cada feature é implementada em sua branch e avaliada contra o seu `contract.md` por um subagente novo (contexto vazio, separado do implementador). Cada rodada gera um relatório novo em `evaluations/`, nunca editado após o commit.
