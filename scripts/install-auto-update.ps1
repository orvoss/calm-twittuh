# One-time setup: run scripts\update.ps1 at logon and every hour, so new releases
# apply automatically. No admin needed.
# Usage: .\scripts\install-auto-update.ps1 [-Uninstall]
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$Name = 'calm-twittuh update'
$Script = Join-Path $PSScriptRoot 'update.ps1'
Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
if ($Uninstall) { Write-Host 'Auto-update removed.'; return }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Script`""
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$hourly = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $Name -Action $action -Trigger $logon, $hourly -Settings $settings -Principal $principal | Out-Null
Start-ScheduledTask -TaskName $Name
Write-Host 'Auto-update installed (Task Scheduler, hourly + at logon).'
