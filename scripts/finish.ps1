param([switch]$Public, [switch]$Video)
$ErrorActionPreference = 'Stop'
function CheckExit { if ($LASTEXITCODE -ne 0) { throw "Command failed with exit $LASTEXITCODE" } }
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force artifacts | Out-Null
docker compose up -d --build --scale worker=2
CheckExit
docker compose ps | Set-Content -Encoding utf8 artifacts/startup.txt
CheckExit
foreach ($check in @('test', 'typecheck', 'lint')) {
  docker compose exec -T worker npm run $check 2>&1 | Tee-Object -FilePath "artifacts/check-$check.txt"
  CheckExit
}
py -3 scripts/evidence.py all
CheckExit
if ($Public) {
  py -3 scripts/evidence.py public-crawls
  CheckExit
  py -3 scripts/evidence.py export
  CheckExit
}
py -3 scripts/report.py --pdf
CheckExit
if ($Video) {
  docker compose exec -T api node scripts/capture.mjs
  CheckExit
  New-Item -ItemType Directory -Force artifacts/capture | Out-Null
  docker compose cp api:/tmp/apparel-capture/. artifacts/capture
  CheckExit
  docker compose --profile media run --rm media
  CheckExit
}
