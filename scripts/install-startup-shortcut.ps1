param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [int]$Port = 3000,

  [switch]$OpenBrowser,

  [string]$ShortcutName = 'Nexa App (localhost 3000).lnk'
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$scriptPath = Join-Path $root 'scripts\startup-local.ps1'

if (-not (Test-Path $scriptPath)) {
  throw "Missing script: $scriptPath"
}

$startupDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
if (-not (Test-Path $startupDir)) {
  throw "Startup folder not found: $startupDir"
}

$shortcutPath = Join-Path $startupDir $ShortcutName

$args = @(
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  "`"$scriptPath`"",
  '-Mode',
  $Mode,
  '-Port',
  $Port
)

if ($Mode -eq 'dev') { $args += '-CleanCache' }
if ($OpenBrowser) { $args += '-OpenBrowser' }

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = 'powershell.exe'
$sc.Arguments = ($args -join ' ')
$sc.WorkingDirectory = $root.Path
$sc.WindowStyle = 7  # Minimized
$sc.Description = "Auto-start Nexa App on login (mode=$Mode, port=$Port)"
$sc.Save()

Write-Host "Installed Startup shortcut: $shortcutPath"
Write-Host "It will start: http://localhost:$Port (mode=$Mode)"