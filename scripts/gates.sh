#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="docker-compose.gates.yml"
PROJECT_NAME="catraca-gates"

cleanup() {
  docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" down -v --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "==> Subindo banco de testes isolado..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" up -d --wait test-db

echo "==> Executando gates (typecheck, build e testes automatizados)..."
docker compose -p "$PROJECT_NAME" -f "$COMPOSE_FILE" run --rm gates

echo "==> Todos os gates passaram!"
