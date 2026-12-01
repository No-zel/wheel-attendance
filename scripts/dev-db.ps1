param(
  [ValidateSet('start','stop','status')][string]$Action = 'start',
  [string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin'
)
$ErrorActionPreference = 'Stop'
$workspacePath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dataPath = Join-Path $workspacePath '.local\postgres'
$passwordPath = Join-Path $workspacePath '.local\db-password.txt'
Set-Location -LiteralPath $workspacePath
if (!(Test-Path -LiteralPath (Join-Path $PgBin 'pg_ctl.exe'))) { throw 'PostgreSQL 17 binaries not found. Pass -PgBin.' }
if ($Action -eq 'stop') {
  & "$PgBin\pg_ctl.exe" -D $dataPath stop -m fast
  if ($LASTEXITCODE -ne 0) { throw 'Could not stop the local cluster.' }
  exit
}
if ($Action -eq 'status') { & "$PgBin\pg_ctl.exe" -D $dataPath status; exit $LASTEXITCODE }
node scripts/create-local-env.cjs
if ($LASTEXITCODE -ne 0) { throw 'Environment setup failed.' }
if (!(Test-Path -LiteralPath (Join-Path $dataPath 'PG_VERSION'))) {
  if (!(Test-Path -LiteralPath $passwordPath)) { throw 'No generated local database password exists. Configure PostgreSQL manually using README.md.' }
  & "$PgBin\initdb.exe" -D $dataPath -U wheel "--pwfile=$passwordPath" --auth=scram-sha-256 --encoding=UTF8 --locale=C
  if ($LASTEXITCODE -ne 0) { throw 'Database initialization failed.' }
}
& "$PgBin\pg_ctl.exe" -D $dataPath status *> $null
if ($LASTEXITCODE -ne 0) {
  & "$PgBin\pg_ctl.exe" -D $dataPath -l (Join-Path $workspacePath '.local\postgres.log') -o '-h 127.0.0.1 -p 55432' -w start
  if ($LASTEXITCODE -ne 0) { throw 'Local cluster start failed; check .local/postgres.log.' }
}
node scripts/create-databases.mjs
if ($LASTEXITCODE -ne 0) { throw 'Database creation failed.' }
