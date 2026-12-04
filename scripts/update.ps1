# Update calm-twittuh from a permanent git clone.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
function Get-Ver { (Get-Content (Join-Path $Root 'manifest.json') -Raw | ConvertFrom-Json).version }
$Old = Get-Ver
git pull --ff-only
if ($LASTEXITCODE -ne 0) { throw 'git pull failed' }
$New = Get-Ver
if ($Old -eq $New) { Write-Host "Version: $New (no version change)" }
else { Write-Host "Updated: $Old -> $New" }
Write-Host 'Now click Reload on the extension in chrome://extensions, or use the Reload button in the Calm panel.'
