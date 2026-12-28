<#
.SYNOPSIS
  03 - Create an ISOLATED synthetic DEMO hospital. Never use for production patient records.
.DESCRIPTION
  Honors SLOTLY_DB_PATH and .env.local through the Node helper. An existing
  database is preserved without opening it. No raw copy of a live WAL database,
  implicit reset, settings overwrite or destructive reseed is performed.
  Force/KeepSettings parameters remain accepted for compatibility but never
  authorize destruction. This wizard explicitly opts into synthetic demo data only.
  For a real hospital database, use `npm run hms:provision` with a NEW SLOTLY_DB_PATH.
#>
param(
    [switch]$NoPause,
    [string]$Path,
    [switch]$Force,
    [switch]$KeepSettings
)
. "$PSScriptRoot\_common.ps1"
Write-Banner "AYBEK HOSPITAL - STEP 3: SYNTHETIC DEMO ONLY"
$root = Get-HmsRoot -Override $Path
Set-Location -LiteralPath $root
Assert-Node -MinimumMajor 22 | Out-Null
if ($Force -or $KeepSettings) {
    Write-Warn "Existing records are always preserved. Force/KeepSettings do not reset or replace a database."
}
 $env:AYBEK_ENABLE_DEMO_SEED = "1"
& node scripts/init-next-demo.mjs
Remove-Item Env:AYBEK_ENABLE_DEMO_SEED -ErrorAction SilentlyContinue
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "Safe demo initialization failed." "Check the configured path and permissions. No existing hospital was reset."
}
Write-Ok "Synthetic demo setup completed; any existing database was preserved."
Write-Warn "DEMO ONLY: this database contains synthetic staff and patient records plus published demo credentials. Never enter real patient information. Use npm run hms:provision on a NEW path for a real installation."
Write-Info "Next: step 4 - start the hospital"
if (-not $NoPause) { Read-Host "Press Enter to close" | Out-Null }
