param(
  [string]$ShortcutName = 'Nexa Local.lnk',

  [string]$IconPath = 'dist\nexa-icon.ico',

  [switch]$Dev
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$exePath = Join-Path $root 'dist\nexa-local.exe'
$resolvedIconPath = Join-Path $root $IconPath

if (-not (Test-Path $exePath)) {
  throw "Missing launcher EXE: $exePath. Build it with: npm run launcher:exe"
}

if (-not (Test-Path $resolvedIconPath)) {
  $iconScript = Join-Path $root 'scripts\build-shortcut-icon.mjs'
  if (Test-Path $iconScript) {
    Write-Host "Icon not found, generating: $IconPath"
    node $iconScript | Out-Host
  }
}

$desktopDir = [Environment]::GetFolderPath('DesktopDirectory')
if (-not $desktopDir -or -not (Test-Path $desktopDir)) {
  throw "Desktop folder not found: $desktopDir"
}

$shortcutPath = Join-Path $desktopDir $ShortcutName

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = $exePath
$sc.WorkingDirectory = $root.Path
$sc.WindowStyle = 1  # Normal
$sc.Description = 'Start Nexa App locally and open the browser'
if (Test-Path $resolvedIconPath) {
  $sc.IconLocation = $resolvedIconPath
} else {
  $sc.IconLocation = $exePath
}

if ($Dev) {
  $sc.Arguments = '--dev'
}

$sc.Save()

Write-Host "Installed Desktop shortcut: $shortcutPath"
Write-Host 'Target: dist\\nexa-local.exe'
if (Test-Path $resolvedIconPath) { Write-Host "Icon: $resolvedIconPath" }
if ($Dev) { Write-Host 'Mode: dev' } else { Write-Host 'Mode: prod (fallback dev)' }
