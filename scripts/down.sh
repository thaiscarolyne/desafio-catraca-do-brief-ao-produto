#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Derrubando ambiente Catraca..."
docker compose down -v --remove-orphans

echo "==> Verificando se restaram containers do projeto..."
if docker ps --filter "label=com.docker.compose.project=catraca" -q | grep -q .; then
  echo "ERRO: ainda existem containers do projeto catraca rodando." >&2
  docker ps --filter "label=com.docker.compose.project=catraca" >&2
  exit 1
fi

echo "==> Ambiente Catraca encerrado."
