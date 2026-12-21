param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [int]$Port = 3000,

  [switch]$CleanCache,

  [switch]$OpenBrowser,

  [switch]$SkipDailyVehiclePriceSync,

  [string]$LogDir = (Join-Path $PSScriptRoot 'logs')
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$rootPath = $root.Path
$syncTriggerScript = Join-Path $root 'scripts\maybe-trigger-daily-vehicle-price-sync.ps1'
Set-Location $root

if (-not (Test-Path $LogDir)) {
  New-Item -ItemType Directory -Path $LogDir | Out-Null
}

$logOut = Join-Path $LogDir "startup-local-$Mode-out.log"
$logErr = Join-Path $LogDir "startup-local-$Mode-err.log"

function Write-Log([string]$msg) {
  $line = "[$(Get-Date -Format o)] $msg"
  Add-Content -LiteralPath $logOut -Value $line
}

function Invoke-MaybeDailyVehiclePriceSync {
  if ($SkipDailyVehiclePriceSync) { return }
  if (-not (Test-Path $syncTriggerScript)) { return }
  try {
    $result = & $syncTriggerScript -Mode $Mode
    if ($result) { Write-Log $result }
  } catch {
    Write-Log "Daily vehicle sync trigger skipped: $($_.Exception.Message)"
  }
}

Write-Log "Starting startup-local.ps1 (mode=$Mode port=$Port cleanCache=$CleanCache openBrowser=$OpenBrowser)"

try {
  $conn = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
    Where-Object { $_.State -eq 'Listen' } |
    Select-Object -First 1

  if ($conn) {
    Write-Log "Already listening on port $Port (pid=$($conn.OwningProcess))"
    Invoke-MaybeDailyVehiclePriceSync
    if ($OpenBrowser) { Start-Process "http://localhost:$Port" | Out-Null }
    exit 0
  }

  if ($Mode -eq 'dev') {
    if ($CleanCache) {
      try {
        Remove-Item -Recurse -Force .next,.turbo -ErrorAction SilentlyContinue
        Write-Log 'Cleaned .next and .turbo'
      } catch {
        Write-Log "Cache clean failed (ignored): $($_.Exception.Message)"
      }
    }

    $cmd = "cd `"$rootPath`"; npm run dev"
  } else {
    # Ensure build exists (avoid starting a broken prod server).
    if (-not (Test-Path (Join-Path $root '.next\\BUILD_ID'))) {
      Write-Log 'No .next build found; running npm run build...'
      npm run build | Out-Null
      if ($LASTEXITCODE -ne 0) {
        Write-Log "Build failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
      }
    }

    $cmd = "cd `"$rootPath`"; npm run start"
  }

  Write-Log "Launching: $cmd"

  # Run in a new hidden PowerShell, logs to file for debugging.
  $p = Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -PassThru -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    $cmd
  ) -RedirectStandardOutput $logOut -RedirectStandardError $logErr

  Write-Log "Spawned pid=$($p.Id)"

  # Wait briefly for port to open.
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    $ready = Get-NetTCPConnection -LocalPort $Port -ErrorAction SilentlyContinue |
      Where-Object { $_.State -eq 'Listen' } |
      Select-Object -First 1

    if ($ready) {
      Write-Log "Ready on http://localhost:$Port"
      Invoke-MaybeDailyVehiclePriceSync
      if ($OpenBrowser) { Start-Process "http://localhost:$Port" | Out-Null }
      exit 0
    }
  }

  Write-Log "Started but port $Port did not open within timeout. Check logs: $logErr"
  exit 1
} catch {
  # Last resort logging
  try {
    Add-Content -LiteralPath $logErr -Value ("[$(Get-Date -Format o)] " + ($_.Exception.ToString()))
  } catch {}
  throw
}
