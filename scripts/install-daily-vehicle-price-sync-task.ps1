param(
  [string]$Time = '10:00',
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',
  [string]$TaskName = 'Nexa App Daily Vehicle Price Sync'
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$scriptPath = Join-Path $root 'scripts\run-daily-vehicle-price-sync.ps1'

if (-not (Test-Path $scriptPath)) {
  throw "Missing script: $scriptPath"
}

if ($Time -notmatch '^[0-2]?[0-9]:[0-5][0-9]$') {
  throw 'Time must be in HH:mm format (e.g. 10:00)'
}

$timeParts = $Time.Split(':')
$hour = [int]$timeParts[0]
$minute = [int]$timeParts[1]

$trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::Today.AddHours($hour).AddMinutes($minute))

$argList = @(
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  "`"$scriptPath`"",
  '-Mode',
  $Mode
)

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ($argList -join ' ') -WorkingDirectory $root
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

Write-Host "Installed Scheduled Task: $TaskName"
Write-Host "It will run daily at $Time and sync vehicle list prices (mode=$Mode)."
Write-Host "Script: $scriptPath"
