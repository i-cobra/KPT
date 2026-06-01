# KPT Chat - Install Ollama and download gemma4:e4b
$ErrorActionPreference = "Stop"

Write-Host "=== KPT Chat - Ollama + gemma4:e4b setup ===" -ForegroundColor Cyan

function Test-OllamaInstalled {
    $cmd = Get-Command ollama -ErrorAction SilentlyContinue
    return $null -ne $cmd
}

if (-not (Test-OllamaInstalled)) {
    Write-Host "Ollama not found. Downloading installer..." -ForegroundColor Yellow
    $installer = Join-Path $env:TEMP "OllamaSetup.exe"
    Invoke-WebRequest -Uri "https://ollama.com/download/OllamaSetup.exe" -OutFile $installer -UseBasicParsing
    Write-Host "Running Ollama installer (follow the wizard)..." -ForegroundColor Yellow
    Start-Process -FilePath $installer -Wait
    Remove-Item $installer -Force -ErrorAction SilentlyContinue

    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("Path", "User")
}

if (-not (Test-OllamaInstalled)) {
    Write-Host "Ollama still not in PATH. Restart your terminal and run: ollama pull gemma4:e4b" -ForegroundColor Red
    exit 1
}

$version = & ollama --version 2>&1
Write-Host "Ollama: $version" -ForegroundColor Green

function Ensure-OllamaServer {
    try {
        Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null
        return
    } catch {
        Write-Host "Starting Ollama server..." -ForegroundColor Yellow
        $ollamaExe = (Get-Command ollama).Source
        Start-Process -FilePath $ollamaExe -ArgumentList "serve" -WindowStyle Hidden
        for ($i = 0; $i - 30; $i++) {
            Start-Sleep -Seconds 2
            try {
                Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null
                Write-Host "Ollama server is running." -ForegroundColor Green
                return
            } catch { }
        }
        throw "Ollama server did not start. Open the Ollama app from the Start menu, then retry."
    }
}

Ensure-OllamaServer

Write-Host "Pulling gemma4:e2b (fast, ~7 GB)..." -ForegroundColor Cyan
& ollama pull gemma4:e2b
if ($LASTEXITCODE -ne 0) {
    Write-Host "e2b pull failed, trying e4b..." -ForegroundColor Yellow
    & ollama pull gemma4:e4b
}
if ($LASTEXITCODE -ne 0) {
    Write-Host "Pull failed. Ensure Ollama v0.20+ is installed: https://ollama.com/download" -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host "Verifying model..." -ForegroundColor Cyan
& ollama list

Write-Host "`nDone! Start the app with: npm run dev" -ForegroundColor Green
