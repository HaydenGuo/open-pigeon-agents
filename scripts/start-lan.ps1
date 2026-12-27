param(
  [switch]$Rebuild,
  [int]$Port = 3000
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

if ($Rebuild -or -not (Test-Path "dist/index.html")) {
  Write-Host "Building Open Pigeon Agents..." -ForegroundColor Cyan
  pnpm run build
}

$env:PORT = "$Port"
Write-Host "Starting server on 0.0.0.0:$Port (Ctrl+C to stop)..." -ForegroundColor Green
pnpm run start
