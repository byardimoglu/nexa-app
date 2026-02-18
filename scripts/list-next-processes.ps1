$procs = Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'next\s+dev' } |
  Select-Object ProcessId, CommandLine

if (-not $procs) {
  Write-Output 'NO_NEXT_DEV_PROCESSES'
  exit 0
}

$procs | Format-List | Out-String -Width 400 | Write-Output
