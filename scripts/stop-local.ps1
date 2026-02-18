$conn = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq 'Listen' } |
  Select-Object -First 1

if (-not $conn) {
  Write-Host 'Nothing is listening on port 3000.'
  exit 0
}

$proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
$pname = if ($proc) { $proc.ProcessName } else { 'unknown' }

if ($pname -ne 'node') {
  Write-Host "Port 3000 is used by pid=$($conn.OwningProcess) (process=$pname). Not stopping automatically."
  exit 1
}

Write-Host "Stopping pid=$($conn.OwningProcess) (node) on port 3000..."
Stop-Process -Id $conn.OwningProcess -Force
