#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export UV_CACHE_DIR="${UV_CACHE_DIR:-$PWD/.cache/uv}"

if [ ! -f .env ]; then
  uv run python scripts/setup.py
fi

if [ ! -f frontend/dist/index.html ]; then
  (
    cd frontend
    npm ci --cache .npm-cache
    npm run build
  )
fi

exec uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1
