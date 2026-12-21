$ErrorActionPreference = 'Stop'

Invoke-RestMethod -Method Get -Uri 'http://localhost:3000/api/health/supabase' -TimeoutSec 30 |
  ConvertTo-Json -Depth 20 |
  Write-Output
