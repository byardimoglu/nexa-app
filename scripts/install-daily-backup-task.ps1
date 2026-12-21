param(
  [string]$Time = '02:00',
  [string]$TaskName = 'Nexa App Daily Backup'
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$scriptPath = Join-Path $root 'scripts\backup.ps1'

if (-not (Test-Path $scriptPath)) {
  throw "Missing script: $scriptPath"
}

# Parse HH:mm time string
if ($Time -notmatch '^[0-2]?[0-9]:[0-5][0-9]$') {
  throw "Time must be in HH:mm format (e.g. 02:00)"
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
  "`"$scriptPath`""
)

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ($argList -join ' ') -WorkingDirectory $root

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

Write-Host "Installed Scheduled Task: $TaskName"
Write-Host "It will run daily at $Time and execute: $scriptPath"