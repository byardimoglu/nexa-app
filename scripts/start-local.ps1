param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod'
)

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $root

$conn = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq 'Listen' } |
  Select-Object -First 1

if ($conn) {
  $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
  $pname = if ($proc) { $proc.ProcessName } else { 'unknown' }
  Write-Host "Already listening on http://localhost:3000 (pid=$($conn.OwningProcess), process=$pname)"
  exit 0
}

if ($Mode -eq 'prod') {
  if (-not (Test-Path (Join-Path $root '.next\\BUILD_ID'))) {
    Write-Host 'Building (first time / after clean)...'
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
    exit 0
  }
}

Write-Host 'Started, but not listening yet. If it still does not open, re-run status-local.ps1.'
