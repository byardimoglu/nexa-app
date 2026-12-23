param(
  [ValidateSet('prod', 'dev')]
  [string]$Mode = 'prod',

  [string]$BaseUrl = 'http://localhost:3000',

  [string]$SyncKey = $env:VEHICLE_PRICE_SYNC_KEY,

  [int]$TimeoutSec = 600,

  [string]$LogDir = (Join-Path $PSScriptRoot 'logs')
)

$ErrorActionPreference = 'Stop'

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$startScript = Join-Path $root 'scripts\start-local.ps1'
$statusFile = Join-Path $LogDir 'vehicle-price-sync-status.json'
$lockFile = Join-Path $LogDir 'vehicle-price-sync.lock'

if (-not (Test-Path $startScript)) {
  throw "Missing script: $startScript"
}

if (-not (Test-Path $LogDir)) {
  New-Item -ItemType Directory -Path $LogDir | Out-Null
}

$logFile = Join-Path $LogDir 'vehicle-price-sync.log'

function Write-Log([string]$Message) {
  $line = "[$(Get-Date -Format o)] $Message"
  Add-Content -LiteralPath $logFile -Value $line
  Write-Host $Message
}

function Write-Status([string]$Status, [string]$PriceDate = '', [string]$Message = '') {
  $payload = [ordered]@{
    status = $Status
    priceDate = $PriceDate
    updatedAt = (Get-Date).ToString('o')
    message = $Message
  }
  $payload | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statusFile -Encoding UTF8
}

try {
  Set-Location $root

  Set-Content -LiteralPath $lockFile -Value ($PID.ToString()) -Encoding UTF8
  Write-Status -Status 'running' -Message 'Vehicle price sync started.'

  Write-Log "Ensuring local app is running (mode=$Mode)..."
  & $startScript -Mode $Mode -SkipDailyVehiclePriceSync
  if ($LASTEXITCODE -ne 0) {
    throw "start-local.ps1 failed with exit code $LASTEXITCODE"
  }

  $url = "$($BaseUrl.TrimEnd('/'))/api/vehicle-prices/sync"
  $headers = @{}
  if ($SyncKey) {
    $headers['x-sync-key'] = $SyncKey
  }

  $body = @{
    carryForwardMissing = $true
  } | ConvertTo-Json -Compress

  Write-Log "Calling sync endpoint: $url"
  $response = Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $body -TimeoutSec $TimeoutSec

  if (-not $response) {
    throw 'Sync endpoint returned empty response'
  }

  if (-not $response.ok) {
    $message = if ($response.error) { [string]$response.error } else { 'Unknown sync error' }
    throw $message
  }

  $summaryJson = if ($response.summary) {
    $response.summary | ConvertTo-Json -Compress -Depth 6
  } else {
    '{}'
  }

  Write-Log "Vehicle price sync completed successfully. priceDate=$($response.priceDate)"
  Write-Log "Summary: $summaryJson"
  Write-Status -Status 'success' -PriceDate ([string]$response.priceDate) -Message 'Vehicle price sync completed successfully.'

  # Missing model photos, from the model cards on sifiraracal.com brand pages. A failure here
  # is logged but does not turn the price sync into a failure.
  try {
    $photoUrl = "$($BaseUrl.TrimEnd('/'))/api/vehicle-images/fill"
    Write-Log "Filling missing vehicle photos: $photoUrl"
    $photos = Invoke-RestMethod -Method Post -Uri $photoUrl -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec $TimeoutSec
    if ($photos -and $photos.ok) {
      $s = $photos.summary
      Write-Log ("Vehicle photos: models={0} alreadyHad={1} downloaded={2} notOnSite={3} errors={4}" -f $s.models, $s.alreadyHad, @($s.downloaded).Count, @($s.notOnSite).Count, @($s.errors).Count)
      if (@($s.downloaded).Count) { Write-Log ("Downloaded photos: " + (@($s.downloaded) -join ', ')) }
      if (@($s.errors).Count) { Write-Log ("Photo errors: " + ($s.errors | ConvertTo-Json -Compress -Depth 4)) }
    } else {
      $photoError = if ($photos -and $photos.error) { [string]$photos.error } else { 'empty response' }
      Write-Log "Vehicle photo fill failed: $photoError"
    }
  } catch {
    Write-Log "Vehicle photo fill failed: $($_.Exception.Message)"
  }

  # Empty engine volume and power, from the package name and the sifiraracal.com model page.
  # Only empty fields are written; a failure here does not fail the price sync either.
  try {
    $specsUrl = "$($BaseUrl.TrimEnd('/'))/api/vehicles/fill-specs"
    Write-Log "Filling missing engine volume/power: $specsUrl"
    $specs = Invoke-RestMethod -Method Post -Uri $specsUrl -Headers $headers -ContentType 'application/json' -Body '{}' -TimeoutSec $TimeoutSec
    if ($specs -and $specs.ok) {
      $s = $specs.summary
      Write-Log ("Vehicle specs: volumeMissing {0}->{1} powerMissing {2}->{3} changes={4} errors={5}" -f $s.missingBefore.engine_volume, $s.missingAfter.engine_volume, $s.missingBefore.engine_power, $s.missingAfter.engine_power, @($s.changes).Count, @($s.errors).Count)
      foreach ($c in @($s.changes)) { Write-Log ("  {0} {1}={2} ({3}) id={4}" -f $c.vehicle, $c.field, $c.value, $c.source, $c.id) }
      foreach ($c in @($s.conflicts)) { Write-Log ("  NOT WRITTEN {0}: site says {1}, our rows with the same engine {2} id={3}" -f $c.vehicle, $c.siteValue, ($c.ourRows | ConvertTo-Json -Compress), $c.id) }
      if (@($s.errors).Count) { Write-Log ("Spec errors: " + ($s.errors | ConvertTo-Json -Compress -Depth 4)) }
    } else {
      $specsError = if ($specs -and $specs.error) { [string]$specs.error } else { 'empty response' }
      Write-Log "Vehicle spec fill failed: $specsError"
    }
  } catch {
    Write-Log "Vehicle spec fill failed: $($_.Exception.Message)"
  }

  exit 0
} catch {
  $message = $_.Exception.Message
  # Invoke-RestMethod keeps the endpoint's JSON body in ErrorDetails. Without it an
  # HTTP 500 is logged as a bare status line and the actual cause is lost.
  if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
    $detail = [string]$_.ErrorDetails.Message
    try {
      $parsed = $detail | ConvertFrom-Json
      if ($parsed.error) { $detail = [string]$parsed.error }
    } catch {}
    $message = "$message $detail"
  }
  Write-Log "Vehicle price sync failed: $message"
  Write-Status -Status 'error' -Message $message
  throw
} finally {
  Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue
}
