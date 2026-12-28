<#
.SYNOPSIS
  04 - Start the hospital and open it in the browser.

.DESCRIPTION
  Starts the Next.js server on loopback on this machine only, waits until it
  answers, then opens the sign-in page. LAN access requires a separately
  reviewed TLS reverse proxy. Press Ctrl+C in this window to stop the server.

.PARAMETER Mode
  dev    - development server, recompiles as files change (default when no
           production build exists)
  prod   - production server (fast; needs step 05 first)

.EXAMPLE
  .\scripts\install\04-start.ps1
  .\scripts\install\04-start.ps1 -Mode prod -Port 3000
#>

param(
    [string]$Path,
    [ValidateSet("auto", "dev", "prod")]
    [string]$Mode = "auto",
    [ValidateRange(1,65535)][int]$Port = 3000,
    [switch]$NoBrowser
)

. "$PSScriptRoot\_common.ps1"

Write-Banner "AYBEK HOSPITAL - STEP 4: START THE SYSTEM"

$root = Get-HmsRoot -Override $Path
Set-Location -LiteralPath $root
Assert-Node -MinimumMajor 22 | Out-Null

if (-not (Test-Path -LiteralPath (Join-Path $root "node_modules\next"))) {
    Stop-WithMessage "The packages are not installed yet." "Run .\scripts\install\02-install.ps1 first."
}
if (-not (Test-Path -LiteralPath (Join-Path $root "data\slotly.db"))) {
    Stop-WithMessage "No initialized hospital database was found." "Run step 3 first to create the initial administrator on a new empty database."
}

$buildId = Join-Path $root ".next\BUILD_ID"
if ($Mode -eq "auto") { $Mode = if (Test-Path -LiteralPath $buildId) { "prod" } else { "dev" } }

if (-not (Test-PortFree -Port $Port)) {
    Stop-WithMessage "Port $Port is already occupied; no second server or unknown page was opened." "Verify the existing process, or choose another free port explicitly with -Port."

}

$env:NODE_OPTIONS = "--max-old-space-size=4096"
$env:PORT = "$Port"

if ($Mode -eq "prod") {
    if (-not (Test-Path -LiteralPath $buildId)) {
        Stop-WithMessage "There is no production build in .next yet." "Run .\scripts\install\05-build.ps1, or start in development mode: .\scripts\install\04-start.ps1 -Mode dev"
    }
    Write-Step "Starting the production server on port $Port"
    $command = "npm run deploy"
} else {
    Write-Step "Starting the development server on port $Port (first page takes ~20 s)"
    $command = "npm run dev -- -p $Port"
}

# Direct LAN binding is disabled in this build. The application is local-only.
Write-Info "This computer : http://127.0.0.1:$Port/hms/login"
Write-Warn "Direct LAN access is disabled. Use a separately reviewed TLS reverse proxy for network access."
Write-Host ""
Write-Host "  Keep this window open while the hospital is in use." -ForegroundColor Yellow
Write-Host "  Press Ctrl+C to stop." -ForegroundColor Yellow
Write-Host ""

# Open the browser as soon as the server answers.
if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($p)
        for ($i = 0; $i -lt 120; $i++) {
            try {
                $r = Invoke-WebRequest -Uri "http://localhost:$p/hms/login" -UseBasicParsing -TimeoutSec 2
                if ($r.StatusCode -eq 200) { Start-Process "http://localhost:$p/hms/login"; break }
            } catch { Start-Sleep -Seconds 1 }
        }
    } -ArgumentList $Port | Out-Null
}

Invoke-Expression $command
