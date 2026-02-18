param(
  [string]$ZipPath = "",
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")),
  [string]$BackupsDir = "",
  [switch]$InPlace
)

$ErrorActionPreference = "Stop"

$projectName = Split-Path -Leaf $ProjectRoot
$parent = Split-Path -Parent $ProjectRoot

if (-not $BackupsDir) {
  $BackupsDir = Join-Path $parent "nexa-backups"
}

if (-not $ZipPath) {
  if (-not (Test-Path $BackupsDir)) {
    throw "Backups directory not found: $BackupsDir"
  }
  $latest = Get-ChildItem -Path $BackupsDir -Filter "*.zip" -File |
    Sort-Object -Property LastWriteTime -Descending |
    Select-Object -First 1

  if (-not $latest) {
    throw "No .zip backups found in: $BackupsDir"
  }

  $ZipPath = $latest.FullName
}

if (-not (Test-Path $ZipPath)) {
  throw "Zip not found: $ZipPath"
}

$stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"

Write-Host "Zip:         $ZipPath"
Write-Host "ProjectRoot: $ProjectRoot"
Write-Host "InPlace:     $InPlace"

if ($InPlace) {
  $brokenPath = "$ProjectRoot.broken.$stamp"
  Write-Host "Renaming current project to: $brokenPath"
  Move-Item -LiteralPath $ProjectRoot -Destination $brokenPath

  New-Item -ItemType Directory -Force -Path $ProjectRoot | Out-Null
  Expand-Archive -LiteralPath $ZipPath -DestinationPath $ProjectRoot -Force

  Write-Host "Restore complete."
  Write-Host "Old project kept at: $brokenPath"
  Write-Host "If needed, run: npm install"
  exit 0
}

$dest = Join-Path $parent ("{0}_restored_{1}" -f $projectName, $stamp)
New-Item -ItemType Directory -Force -Path $dest | Out-Null

Expand-Archive -LiteralPath $ZipPath -DestinationPath $dest -Force

Write-Host "Restore extracted to: $dest"
Write-Host "Open that folder in VS Code to use it."
Write-Host "If needed, run: npm install"
