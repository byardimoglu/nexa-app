param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [switch]$SkipDailyVehiclePriceSync
)

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $root
$syncTriggerScript = Join-Path $root 'scripts\maybe-trigger-daily-vehicle-price-sync.ps1'

function Invoke-MaybeDailyVehiclePriceSync {
  if ($SkipDailyVehiclePriceSync) { return }
  if (-not (Test-Path $syncTriggerScript)) { return }
  try {
    & $syncTriggerScript -Mode $Mode | Out-Null
  } catch {
    Write-Host "Daily vehicle sync trigger skipped: $($_.Exception.Message)"
  }
}

function Get-LatestSourceWriteTimeUtc {
  $paths = @(
    (Join-Path $root 'app'),
    (Join-Path $root 'lib'),
    (Join-Path $root 'public'),
    (Join-Path $root 'scripts'),
    (Join-Path $root 'package.json'),
    (Join-Path $root 'tsconfig.json'),
    (Join-Path $root 'next.config.js'),
    (Join-Path $root 'next.config.ts'),
    (Join-Path $root 'middleware.ts')
  )

  $latest = [DateTime]::MinValue

  foreach ($p in $paths) {
    if (-not (Test-Path $p)) { continue }

    $item = Get-Item $p -ErrorAction SilentlyContinue
    if (-not $item) { continue }

    if ($item.PSIsContainer) {
      $file = Get-ChildItem -Path $p -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object {
          $_.Extension -in @('.ts', '.tsx', '.js', '.mjs', '.json', '.css', '.md')
        } |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1
      if ($file -and $file.LastWriteTimeUtc -gt $latest) { $latest = $file.LastWriteTimeUtc }
    } else {
      if ($item.LastWriteTimeUtc -gt $latest) { $latest = $item.LastWriteTimeUtc }
    }
  }

  return $latest
}

function Test-NeedsProdBuild {
  $buildMarker = Join-Path $root '.next\BUILD_ID'
  if (-not (Test-Path $buildMarker)) { return $true }
  $buildTime = (Get-Item $buildMarker).LastWriteTimeUtc
  $srcTime = Get-LatestSourceWriteTimeUtc
  return $srcTime -gt $buildTime
}

function Get-ProcessCommandLine([int]$ProcessId) {
  try {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop
    return [string]$p.CommandLine
  } catch {
    return ''
  }
}

function Test-IsProjectNextProcess([int]$ProcessId) {
  $cmd = (Get-ProcessCommandLine -ProcessId $ProcessId)
  if (-not $cmd) { return $false }
  $rootStr = [string]$root
  # npm launches it as `"node" "...\next\dist\bin\next" start`: a quote sits between next and start.
  return ($cmd -match 'next"?\s+(dev|start)') -and ($cmd -like "*$rootStr*")
}

$conn = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq 'Listen' } |
  Select-Object -First 1

if ($conn) {
  $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
  $pname = if ($proc) { $proc.ProcessName } else { 'unknown' }
  if ($Mode -eq 'prod' -and $pname -eq 'node' -and (Test-IsProjectNextProcess -ProcessId $conn.OwningProcess) -and (Test-NeedsProdBuild)) {
    Write-Host "Stale build detected; restarting server (pid=$($conn.OwningProcess))..."
    try {
      Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 1
    } catch {
      # ignore
    }
  } else {
    Write-Host "Already listening on http://localhost:3000 (pid=$($conn.OwningProcess), process=$pname)"
    Invoke-MaybeDailyVehiclePriceSync
    exit 0
  }
}

if ($Mode -eq 'prod') {
  if (Test-NeedsProdBuild) {
    Write-Host 'Building (first time / after changes)...'
    npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  Write-Host 'Starting production server on http://localhost:3000 ...'
  Start-Process -FilePath 'powershell.exe' -WindowStyle Minimized -ArgumentList @(
    '-NoExit',
    '-Command',
    "cd `"$root`"; npm run start"
  ) | Out-Null

  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    $ready = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
      Where-Object { $_.State -eq 'Listen' } |
      Select-Object -First 1
    if ($ready) {
      Write-Host 'Ready: http://localhost:3000'
      Invoke-MaybeDailyVehiclePriceSync
      exit 0
    }
  }

  Write-Host 'Started, but not listening yet. If it still does not open, re-run status-local.ps1.'

  exit 0
}

Write-Host 'Starting dev server on http://localhost:3000 ...'
Start-Process -FilePath 'powershell.exe' -WindowStyle Minimized -ArgumentList @(
  '-NoExit',
  '-Command',
  "cd `"$root`"; npm run dev"
) | Out-Null

for ($i = 0; $i -lt 20; $i++) {
  Start-Sleep -Seconds 1
  $ready = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
    Where-Object { $_.State -eq 'Listen' } |
    Select-Object -First 1
  if ($ready) {
    Write-Host 'Ready: http://localhost:3000'
    Invoke-MaybeDailyVehiclePriceSync
    exit 0
  }
}

Write-Host 'Started, but not listening yet. If it still does not open, re-run status-local.ps1.'
