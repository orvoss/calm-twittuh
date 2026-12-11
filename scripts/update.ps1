# Update calm-twittuh in place to the latest GitHub release.
# - git clone: git pull --ff-only
# - otherwise: download the release ZIP and copy it over this folder (manifest.json last)
# The extension notices the new manifest version and reloads itself within a minute.
# Writes auto-update.json (shown in the panel). Run by the scheduled task from
# scripts\install-auto-update.ps1, or by hand.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = 'orvoss/calm-twittuh'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
function Get-Ver($p = (Join-Path $Root 'manifest.json')) { (Get-Content $p -Raw | ConvertFrom-Json).version }
function Write-Status($result) {
  $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $json = @{ checkedAt = $ms; result = $result; version = (Get-Ver) } | ConvertTo-Json -Compress
  $tmp = Join-Path $Root 'auto-update.json.tmp'
  [IO.File]::WriteAllText($tmp, $json)
  Move-Item -Force $tmp (Join-Path $Root 'auto-update.json')
}

try {
  $Old = Get-Ver
  if (Test-Path (Join-Path $Root '.git')) {
    git pull --ff-only -q
    if ($LASTEXITCODE -ne 0) { throw 'git pull failed' }
  } else {
    $rel = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest" -UseBasicParsing
    $tag = [string]$rel.tag_name
    $latest = $tag -replace '^v', ''
    if (-not $latest) { throw 'Could not read latest release' }
    if ($latest -ne $Old) {
      $tmp = Join-Path ([IO.Path]::GetTempPath()) ("calmx-" + [Guid]::NewGuid())
      New-Item -ItemType Directory $tmp | Out-Null
      try {
        $zip = Join-Path $tmp 'u.zip'
        Invoke-WebRequest "https://github.com/$Repo/releases/download/$tag/calm-twittuh-v$latest.zip" -OutFile $zip -UseBasicParsing
        $x = Join-Path $tmp 'x'
        Expand-Archive $zip $x
        if ((Get-Ver (Join-Path $x 'manifest.json')) -ne $latest) { throw 'ZIP has unexpected contents' }
        Move-Item (Join-Path $x 'manifest.json') (Join-Path $tmp 'manifest.json')
        Copy-Item (Join-Path $x '*') $Root -Recurse -Force
        Copy-Item (Join-Path $tmp 'manifest.json') (Join-Path $Root 'manifest.json') -Force
      } finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    }
  }
  $New = Get-Ver
  if ($Old -eq $New) { Write-Host "Version: $New (up to date)"; Write-Status 'current' }
  else { Write-Host "Updated: $Old -> $New (the extension reloads itself within a minute)"; Write-Status "updated from $Old" }
} catch {
  Write-Status 'error'
  throw
}
