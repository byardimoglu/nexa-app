param(
  [string]$ShortcutName = 'Nexa Local.lnk'
)

$ErrorActionPreference = 'Stop'

$desktopDir = [Environment]::GetFolderPath('DesktopDirectory')
if (-not $desktopDir -or -not (Test-Path $desktopDir)) {
  throw "Desktop folder not found: $desktopDir"
}

$shortcutPath = Join-Path $desktopDir $ShortcutName

if (Test-Path $shortcutPath) {
  Remove-Item -Force $shortcutPath
  Write-Host "Removed Desktop shortcut: $shortcutPath"
  exit 0
}

Write-Host "Shortcut not found: $shortcutPath"
