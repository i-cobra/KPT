# KPT Chat - Enable Ollama GPU (NVIDIA)
$ErrorActionPreference = "Stop"

Write-Host "=== KPT Chat - GPU setup for Ollama ===" -ForegroundColor Cyan

function Test-NvidiaSmi {
    try {
        $out = & nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader 2>&1
        if ($LASTEXITCODE -eq 0 -and $out -notmatch "lost|not found|No devices") {
            Write-Host "GPU OK: $out" -ForegroundColor Green
            return $true
        }
        Write-Host "nvidia-smi: $out" -ForegroundColor Yellow
        return $false
    } catch {
        return $false
    }
}

Write-Host "`n[1/4] Checking GPU..." -ForegroundColor Cyan
$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match "NVIDIA" } | Select-Object -First 1
if ($gpu) {
    Write-Host "  Found: $($gpu.Name)" -ForegroundColor Green
    Write-Host "  Driver: $($gpu.DriverVersion) ($($gpu.DriverDate))" -ForegroundColor Gray
} else {
    Write-Host "  No NVIDIA GPU detected. Ollama will use CPU only." -ForegroundColor Yellow
    exit 0
}

if (-not (Test-NvidiaSmi)) {
    Write-Host "`n  NVIDIA reports GPU lost or driver not working." -ForegroundColor Red
    Write-Host "  >> REBOOT Windows, then run this script again." -ForegroundColor Yellow
    Write-Host "  If it still fails, reinstall drivers (step 2)." -ForegroundColor Yellow
}

Write-Host "`n[2/4] NVIDIA driver update options..." -ForegroundColor Cyan
Write-Host "  A) GeForce Experience / official installer (recommended):" -ForegroundColor Gray
Write-Host "     https://www.nvidia.com/Download/index.aspx" -ForegroundColor Gray
Write-Host "     Product: GeForce GTX 1050 Ti | Windows 10/11 64-bit" -ForegroundColor Gray
Write-Host "  B) Winget (may install NVIDIA app):" -ForegroundColor Gray
Write-Host "     winget install --id NVIDIA.GeForceExperience -e" -ForegroundColor Gray

$open = Read-Host "`nOpen NVIDIA download page in browser? (y/n)"
if ($open -eq 'y') {
    Start-Process "https://www.nvidia.com/en-us/drivers/"
}

Write-Host "`n[3/4] After reboot + driver update, verify:" -ForegroundColor Cyan
Write-Host "  nvidia-smi" -ForegroundColor Gray
Write-Host "  ollama ps    # should show GPU or CPU/GPU, not 100% CPU only" -ForegroundColor Gray

Write-Host "`n[4/4] Ollama GPU notes (GTX 1050 Ti = 4 GB VRAM):" -ForegroundColor Cyan
Write-Host "  - Use gemma4:e2b (~7 GB) — Ollama offloads layers to GPU + CPU" -ForegroundColor Gray
Write-Host "  - gemma4:e4b may still use mostly CPU (model is ~10 GB)" -ForegroundColor Gray
Write-Host "  - Pull fast model: ollama pull gemma4:e2b" -ForegroundColor Gray
Write-Host "  - Restart Ollama from system tray after driver install" -ForegroundColor Gray

if (Get-Command ollama -ErrorAction SilentlyContinue) {
    Write-Host "`nCurrent Ollama workloads:" -ForegroundColor Cyan
    & ollama ps 2>&1
}

Write-Host "`nDone." -ForegroundColor Green
