$conn = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq 'Listen' } |
  Select-Object -First 1

if (-not $conn) {
  Write-Host 'NOT_LISTENING_3000'
  exit 0
}

$proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
$pname = if ($proc) { $proc.ProcessName } else { 'unknown' }
Write-Host "LISTENING_3000 pid=$($conn.OwningProcess) process=$pname"
