$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
docker compose up -d --build --scale worker=2
if ($LASTEXITCODE -ne 0) { throw 'Container startup failed' }
New-Item -ItemType Directory -Force artifacts/public-preflight | Out-Null
docker compose exec --index 1 -T worker sh scripts/boot.sh ./node_modules/.bin/tsx scripts/public-preflight.ts
$diagnosticExit = $LASTEXITCODE
docker compose cp --index 1 worker:/tmp/apparel-public-preflight/. artifacts/public-preflight
if ($LASTEXITCODE -ne 0) { throw 'Could not copy diagnostic evidence' }
if ($diagnosticExit -ne 0) { throw 'A public-site check failed. Inspect artifacts/public-preflight/results.json before crawling.' }
Write-Host 'Public-site extraction checks passed. This does not certify sample counts or redistribution permissions.'
