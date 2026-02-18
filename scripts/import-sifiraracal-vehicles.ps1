param(
  [string]$BaseUrl = "http://localhost:3000",
  [int]$MaxBrands = 999,
  [int]$MaxModelsPerBrand = 50,
  [int]$MaxVariantsPerModel = 80,
  [int]$DelayMsBetweenVariants = 0,
  [int]$DelayMsBetweenBrands = 200,
  [switch]$DryRun,
  [string]$SyncKey = ""
)

$ErrorActionPreference = "Stop"

function Invoke-ApiJson {
  param(
    [Parameter(Mandatory=$true)][ValidateSet("GET","POST")][string]$Method,
    [Parameter(Mandatory=$true)][string]$Url,
    [object]$Body = $null
  )

  $headers = @{}
  if ($SyncKey) {
    $headers["x-sync-key"] = $SyncKey
  }

  if ($Method -eq "GET") {
    return Invoke-RestMethod -Method Get -Uri $Url -Headers $headers
  }

  $jsonBody = "{}"
  if ($null -ne $Body) {
    $jsonBody = $Body | ConvertTo-Json -Depth 8
  }

  return Invoke-RestMethod -Method Post -Uri $Url -Headers $headers -ContentType "application/json" -Body $jsonBody
}

Write-Host "Fetching brand slugs from $BaseUrl/api/sifiraracal/brands ..."
$brandsRes = Invoke-ApiJson -Method GET -Url "$BaseUrl/api/sifiraracal/brands"
if (-not $brandsRes.ok) {
  throw "Brand list failed: $($brandsRes.error)"
}

$allBrands = @($brandsRes.data)
$brands = ($allBrands | Sort-Object) | Select-Object -First $MaxBrands

Write-Host "Brands: $($brands.Count) / $($allBrands.Count)" 

$totals = [ordered]@{
  brandsProcessed = 0
  modelsProcessed = 0
  variantsTotal = 0
  vehiclesCreated = 0
  pricesInserted = 0
  pricesUpdated = 0
  brandsFailed = 0
}

foreach ($b in $brands) {
  $totals.brandsProcessed++
  $i = $totals.brandsProcessed

  Write-Host "[$i/$($brands.Count)] Importing brand '$b' (DryRun=$DryRun) ..."

  try {
    $res = Invoke-ApiJson -Method POST -Url "$BaseUrl/api/vehicles/import/sifiraracal" -Body @{
      brandSlug = $b
      maxModels = $MaxModelsPerBrand
      maxVariantsPerModel = $MaxVariantsPerModel
      delayMs = $DelayMsBetweenVariants
      dryRun = [bool]$DryRun
    }

    if (-not $res.ok) {
      throw $res.error
    }

    $s = $res.summary
    $totals.modelsProcessed += [int]$s.modelsProcessed
    $totals.variantsTotal += [int]$s.variantsTotal
    $totals.vehiclesCreated += [int]$s.vehiclesCreated
    $totals.pricesInserted += [int]$s.pricesInserted
    $totals.pricesUpdated += [int]$s.pricesUpdated

    Write-Host "  modelsProcessed=$($s.modelsProcessed) variants=$($s.variantsTotal) vehiclesCreated=$($s.vehiclesCreated) pricesInserted=$($s.pricesInserted) pricesUpdated=$($s.pricesUpdated)"

    if ($DelayMsBetweenBrands -gt 0) {
      Start-Sleep -Milliseconds $DelayMsBetweenBrands
    }
  }
  catch {
    $totals.brandsFailed++
    Write-Warning "Brand '$b' failed: $($_.Exception.Message)"
    if ($DelayMsBetweenBrands -gt 0) {
      Start-Sleep -Milliseconds $DelayMsBetweenBrands
    }
  }
}

Write-Host "Done." 
$totals | ConvertTo-Json -Depth 4 | Write-Host
