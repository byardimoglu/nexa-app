param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [string]$BaseUrl = 'http://localhost:3000',

  [string]$LogDir = (Join-Path $PSScriptRoot 'logs')
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$runnerScript = Join-Path $root 'scripts\run-daily-vehicle-price-sync.ps1'
$statusFile = Join-Path $LogDir 'vehicle-price-sync-status.json'
$lockFile = Join-Path $LogDir 'vehicle-price-sync.lock'

if (-not (Test-Path $runnerScript)) {
  throw "Missing script: $runnerScript"
}

if (-not (Test-Path $LogDir)) {
  New-Item -ItemType Directory -Path $LogDir | Out-Null
}

$now = Get-Date
$today = $now.ToString('yyyy-MM-dd')
$targetTime = Get-Date -Hour 10 -Minute 0 -Second 0

if ($now -lt $targetTime) {
  Write-Host 'Daily vehicle price sync not triggered: before 10:00.'
  exit 0
}

if (Test-Path $lockFile) {
  Write-Host 'Daily vehicle price sync already running.'
  exit 0
}

if (Test-Path $statusFile) {
  try {
    $status = Get-Content -LiteralPath $statusFile -Raw | ConvertFrom-Json
    if ($status -and $status.priceDate -eq $today -and $status.status -eq 'success') {
      Write-Host "Daily vehicle price sync already completed for $today."
      exit 0
    }
  } catch {
    # ignore invalid status file; try to run again
  }
}

$argList = @(
  '-NoProfile',
  '-ExecutionPolicy',
  'Bypass',
  '-File',
  "`"$runnerScript`"",
  '-Mode',
  $Mode,
  '-BaseUrl',
  $BaseUrl
)

Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList $argList -WorkingDirectory $root | Out-Null
Write-Host "Triggered daily vehicle price sync in background for $today."
