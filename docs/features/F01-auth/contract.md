# Contract — F01: Foundation, Auth & Accounts

## Pré-requisitos de ambiente
- Docker + Docker Compose disponíveis.
- `./scripts/up.sh` e `./scripts/gates.sh` executáveis.

## Itens verificáveis
| Item | Verificação | Evidência esperada |
|---|---|---|
| `C-F01-01` | Executar `GET /health` após `./scripts/up.sh` | HTTP `200` com `{"status":"ok"}` |
| `C-F01-02` | Executar `./scripts/seed.sh` duas vezes seguidas | Exit code `0` em ambas; contagem de usuários permanece 3 (2 organizadores + 1 participante) |
| `C-F01-03` | Cadastrar participante via `POST /register`, logar em `POST /login` e deslogar em `POST /logout` | Conta criada com `role = 'participant'`, login gera cookie `catraca_session` (`HttpOnly`), logout invalida sessão no banco |
| `C-F01-04` | Acessar rota protegida de organizador (`/organizer/events` ou rota sentinel de auth) como visitante e como participante | Visitante redirecionado para `/login` (ou `401`); participante recebe `403` |
| `C-F01-05` | Logar com credenciais seed de Organizador A e Organizador B | Sessão criada com `role = 'organizer'` |
| `C-F01-06` | Executar `./scripts/gates.sh` | Exit code `0`, typecheck/build/testes de F01 passam |

## Mapeamento PRD → Contrato
| Critério PRD | Itens do Contrato |
|---|---|
| `AC-F01-01` | `C-F01-01`, `C-F01-06` |
| `AC-F01-02` | `C-F01-02` |
| `AC-F01-03` | `C-F01-03` |
| `AC-F01-04` | `C-F01-04`, `C-F01-05` |
