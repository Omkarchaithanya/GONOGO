$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$env:UV_CACHE_DIR = Join-Path (Get-Location) '.cache\uv'
if (-not (Test-Path -LiteralPath '.env')) {
    uv run python scripts/setup.py
    if ($LASTEXITCODE -ne 0) { throw 'Local setup failed.' }
}
if (-not (Test-Path -LiteralPath 'frontend/dist/index.html')) {
    Push-Location frontend
    try {
        npm ci --cache .npm-cache
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    } finally { Pop-Location }
}
uv run uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1

