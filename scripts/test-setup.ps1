# Exercise the actual release file on a disposable Windows runner.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$setup = Join-Path $root 'release\FocusedSetup.exe'
$expectedHash = (Get-FileHash -LiteralPath (Join-Path $root 'src-rust\target\release\focused.exe')).Hash
$dir = Join-Path $env:USERPROFILE 'Focused'
$app = Join-Path $dir 'Focused.exe'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Focused.lnk'
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Focused.Desktop.App_is1'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or (Test-Path $dir) -or (Test-Path $link) -or (Test-Path $registration)) {
  throw 'Installer tests require a clean GitHub-hosted runner'
}

function Invoke-FocusedSetup([string]$File, [switch]$ExpectBlocked) {
  $process = Start-Process -FilePath $File -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru -WindowStyle Hidden
  if ($ExpectBlocked) {
    if ($process.ExitCode -eq 0) { throw 'Setup ignored a running Focused session' }
    return
  }
  if ($process.ExitCode -ne 0) { throw "$File exited with $($process.ExitCode)" }
}

function Assert-FocusedInstallation {
  if ((Get-FileHash -LiteralPath $app).Hash -ne $expectedHash) {
    throw 'Installed app differs from the release build'
  }
  $shell = New-Object -ComObject WScript.Shell
  if (!(Test-Path $link) -or $shell.CreateShortcut($link).TargetPath -ne $app) {
    throw 'Missing or incorrect Start menu shortcut'
  }
  if (!(Test-Path $registration)) { throw 'Missing per-user uninstall entry' }
  if (Get-Process -Name Focused -ErrorAction SilentlyContinue) { throw 'Silent install launched Focused' }
}

Write-Host 'Testing clean installation'
Invoke-FocusedSetup $setup
Assert-FocusedInstallation

Write-Host 'Testing in-place upgrade and preservation of existing files'
$marker = Join-Path $dir 'lockin-data.json'
Set-Content -LiteralPath $marker -Value '{"tasks":[]}' -Encoding ascii
$original = (Get-FileHash -LiteralPath $marker).Hash
Set-Content -LiteralPath $app -Value 'old build' -Encoding ascii
$mutex = [Threading.Mutex]::new($false, 'Local\LockInNativeRustSingleInstance')
try {
  Invoke-FocusedSetup $setup -ExpectBlocked
  if ((Get-Content -LiteralPath $app -Raw).Trim() -ne 'old build') { throw 'Setup replaced a running app' }
} finally {
  $mutex.Dispose()
}
Invoke-FocusedSetup $setup
Assert-FocusedInstallation
if ((Get-FileHash -LiteralPath $marker).Hash -ne $original) { throw 'Upgrade changed user data' }

Write-Host 'Testing removal'
Invoke-FocusedSetup (Join-Path $dir 'unins000.exe')
if ((Test-Path $link) -or (Test-Path $app) -or (Test-Path $registration)) {
  throw 'Uninstall left the app, shortcut or registration behind'
}
if ((Get-FileHash -LiteralPath $marker).Hash -ne $original) { throw 'Uninstall changed user data' }
