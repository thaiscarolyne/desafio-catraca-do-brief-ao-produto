#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Executando seed idempotente..."
docker compose exec -T app node dist/db/seed.js
echo "==> Seed concluída."
