param(
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")),
  [string]$OutDir = "",
  [switch]$IncludeNodeModules
)

$ErrorActionPreference = "Stop"

if (-not $OutDir) {
  $parent = Split-Path -Parent $ProjectRoot
  $OutDir = Join-Path $parent "nexa-backups"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$zipName = "nexa-app_backup_$stamp.zip"
$zipPath = Join-Path $OutDir $zipName

Write-Host "ProjectRoot: $ProjectRoot"
Write-Host "OutDir:      $OutDir"
Write-Host "Zip:         $zipPath"

$excludeRegex = if ($IncludeNodeModules) {
  '\\.next\\|\\.git\\'
} else {
  '\\.next\\|\\.git\\|\\node_modules\\'
}

Push-Location $ProjectRoot
try {
  $files = Get-ChildItem -Recurse -File -Force |
    Where-Object { $_.FullName -notmatch $excludeRegex }

  if (-not $files -or $files.Count -eq 0) {
    throw "No files found to archive (check exclusions)."
  }

  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  if (Test-Path $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
  }

  $zip = [System.IO.Compression.ZipFile]::Open(
    $zipPath,
    [System.IO.Compression.ZipArchiveMode]::Create
  )

  try {
    foreach ($f in $files) {
      $rel = (Resolve-Path -LiteralPath $f.FullName -Relative)
      $rel = $rel -replace '^[.][\\/]', ''
      $rel = $rel -replace '\\', '/'

      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $f.FullName,
        $rel,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }
} finally {
  Pop-Location
}

Write-Host "Backup created: $zipPath"
