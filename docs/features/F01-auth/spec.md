# Spec — F01: Foundation, Auth & Accounts

## Objetivo
Fornecer a base técnica da aplicação (PostgreSQL, runner de migrations, seed idempotente, Fastify bootstrap, layout HTML, helpers de formatação e validação) e o sistema de autenticação e autorização para visitantes, participantes e organizadores.

## Decisões Técnicas
- **Banco**: `pg.Pool` configurado por `DATABASE_URL`.
- **Migrations**: `migrations/001_init.sql` cria `schema_migrations`, `users` e `sessions`. Runner em `src/db/migrate.ts` executa cada arquivo `.sql` em ordem alfabética dentro de transação e registra na `schema_migrations`.
- **Seed** (`src/db/seed.ts`): usa `INSERT ... ON CONFLICT (email) DO NOTHING` (idempotente) para:
  - `org-a@catraca.local` (`role = 'organizer'`, `CatracaOrgA!2026`)
  - `org-b@catraca.local` (`role = 'organizer'`, `CatracaOrgB!2026`)
  - `participante@catraca.local` (`role = 'participant'`, `CatracaPart!2026`)
- **Senhas**: `crypto.scryptSync` com salt aleatório de 16 bytes armazenado no formato `salt:hash`, verificado com `crypto.timingSafeEqual`.
- **Sessões**: token aleatório de 32 bytes (`hex`), persistido na tabela `sessions` (`token`, `user_id`, `expires_at`). Cookie `catraca_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`).
- **RBAC**:
  - `getCurrentUser(req)` retorna `{ id, name, email, role } | null`.
  - `requireRole(role)`:
    - Se visitante (sem sessão): para HTML redireciona para `/login`; para JSON retorna `401`.
    - Se logado com papel diferente: retorna `403` com página/JSON de acesso negado (sem vazar dados).
- **Segurança HTML**: helper `escapeHtml()` obrigatório em toda interpolação de dados do usuário.
- **Endpoints**:
  - `GET /health` → `200 { "status": "ok" }`
  - `GET /register` / `POST /register` (cria participante; impede auto-cadastro como organizador)
  - `GET /login` / `POST /login` (redireciona organizador para `/organizer/events`, participante para `/`)
  - `POST /logout` (remove sessão do banco e limpa cookie)
- **Pontos de extensão** (`src/app.ts`): registra plugins modulares de F02–F07 com `AppContext` (`pool`, `config`, `services`).

## Schema (`migrations/001_init.sql`)
- `users (id TEXT PK, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('participant','organizer')), created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
- `sessions (token TEXT PK, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
