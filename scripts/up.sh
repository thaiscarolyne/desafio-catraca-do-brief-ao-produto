#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Subindo ambiente Catraca (PostgreSQL + App + Migrations + Seed)..."
docker compose up -d --build --wait

# Executa seed explicitamente para reforçar idempotência em subidas subsequentes
docker compose exec -T app node dist/db/seed.js

APP_PORT="${APP_PORT:-3000}"
echo "==> Verificando /health em http://localhost:${APP_PORT}/health ..."
for i in $(seq 1 30); do
  if curl -fsS "http://localhost:${APP_PORT}/health" >/dev/null 2>&1; then
    echo "==> Catraca pronta!"
    echo "    WEB: http://localhost:${APP_PORT}"
    echo "    API: http://localhost:${APP_PORT}"
    exit 0
  fi
  sleep 1
done

echo "ERRO: Aplicação não respondeu em /health dentro do tempo esperado." >&2
docker compose logs app >&2
exit 1
