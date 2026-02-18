param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [int]$Port = 3000,

  [switch]$OpenBrowser,

  [string]$TaskName = 'Nexa App Localhost (3000)'
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$scriptPath = Join-Path $root 'scripts\startup-local.ps1'

if (-not (Test-Path $scriptPath)) {
  throw "Missing script: $scriptPath"
}

$argList = @(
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

if ($OpenBrowser) {
  $argList += '-OpenBrowser'
}

# Dev mode is more likely to hit cache locks; clean proactively.
if ($Mode -eq 'dev') {
  $argList += '-CleanCache'
}

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ($argList -join ' ') -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

Write-Host "Installed Scheduled Task: $TaskName"
Write-Host "It will start: http://localhost:$Port (mode=$Mode)"
Write-Host "To test now: powershell.exe -ExecutionPolicy Bypass -File scripts\\startup-local.ps1 -Mode $Mode -Port $Port"