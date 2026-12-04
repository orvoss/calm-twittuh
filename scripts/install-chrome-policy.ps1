<#
Optional one-time helper: let Chrome on Windows install and silently auto-update
calm-twittuh from GitHub Releases (.crx + updates.xml). Run in an elevated PowerShell.

  .\install-chrome-policy.ps1 [-ForceInstall] [-ExtensionId <id>]
  .\install-chrome-policy.ps1 -Uninstall

Always sets ExtensionInstallAllowlist and ExtensionInstallSources.
-ForceInstall also sets ExtensionInstallForcelist (auto install/update, not removable by the user).
Requires a release built with the CRX_PRIVATE_KEY secret (updates.xml present).
#>
param(
  [switch]$ForceInstall,
  [switch]$Uninstall,
  [string]$ExtensionId = 'fbohjdaiodgboajpekklkeabiabdpccb'  # computed from manifest.json "key"
)
$ErrorActionPreference = 'Stop'
$UpdateUrl = 'https://github.com/orvoss/calm-twittuh/releases/latest/download/updates.xml'
$Sources = @('https://github.com/orvoss/calm-twittuh/*', 'https://objects.githubusercontent.com/*')
$Base = 'HKLM:\SOFTWARE\Policies\Google\Chrome'
$Keys = 'ExtensionInstallAllowlist', 'ExtensionInstallSources', 'ExtensionInstallForcelist'

if ($Uninstall) {
  foreach ($k in $Keys) { Remove-Item -Path "$Base\$k" -Recurse -Force -ErrorAction SilentlyContinue }
  Write-Host 'Removed calm-twittuh policies. Restart Chrome.'; return
}

function Set-List($name, $values) {
  $p = "$Base\$name"
  New-Item -Path $p -Force | Out-Null
  $i = 1
  foreach ($v in $values) { New-ItemProperty -Path $p -Name "$i" -Value $v -PropertyType String -Force | Out-Null; $i++ }
}
Set-List 'ExtensionInstallAllowlist' @($ExtensionId)
Set-List 'ExtensionInstallSources' $Sources
if ($ForceInstall) { Set-List 'ExtensionInstallForcelist' @("$ExtensionId;$UpdateUrl") }
Write-Host 'Policies written. Restart Chrome and check chrome://policy.'
