# Repair corrupted Electron binaries (fixes ICU U_INVALID_FORMAT_ERROR)
$ErrorActionPreference = "Stop"

Write-Host "Stopping Electron processes..." -ForegroundColor Cyan
Get-Process electron -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

Write-Host "Removing node_modules\electron..." -ForegroundColor Cyan
Remove-Item -Recurse -Force "node_modules\electron" -ErrorAction SilentlyContinue

Write-Host "Reinstalling Electron..." -ForegroundColor Cyan
npm install electron@35.2.1 --save-dev

Write-Host "Verifying..." -ForegroundColor Cyan
& ".\node_modules\electron\dist\electron.exe" --version
Write-Host "Done. Run: npm run dev" -ForegroundColor Green
