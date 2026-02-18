param(
  [string]$ShortcutName = 'Nexa App (localhost 3000).lnk'
)

$ErrorActionPreference = 'Stop'

$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
$shortcutPath = Join-Path $startupDir $ShortcutName

if (-not (Test-Path $shortcutPath)) {
  Write-Host "Startup shortcut not found: $shortcutPath"
  exit 0
}

Remove-Item -Force $shortcutPath
Write-Host "Removed Startup shortcut: $shortcutPath"