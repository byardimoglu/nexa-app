$ErrorActionPreference = 'Stop'

Invoke-RestMethod -Method Get -Uri 'http://localhost:3000/api/vehicles?limit=1' -TimeoutSec 30 |
  ConvertTo-Json -Depth 20 |
  Write-Output
