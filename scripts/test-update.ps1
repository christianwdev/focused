# Offline Windows smoke test. A disposable GUI-subsystem executable stands in
# for both the installed app and installer. No windows, registry or live account.
$ErrorActionPreference = 'Stop'
$root = Join-Path ([IO.Path]::GetTempPath()) ('Focused update test ' + [guid]::NewGuid().ToString('N'))
$dir = Join-Path $root 'Focused'
New-Item -Path $dir -ItemType Directory | Out-Null
$app = Join-Path $dir 'Focused.exe'
$setup = Join-Path $root 'fixture.exe'
$done = Join-Path $dir 'restarted'
$script = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '..\src-rust\src\update.ps1')
$source = @'
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
[assembly:System.Reflection.AssemblyFileVersion("9.8.7.0")]
class Fixture {
    static int Main(string[] args) {
        var me = Process.GetCurrentProcess().MainModule.FileName;
        if (Path.GetFileName(me) == "FocusedSetup.exe") {
            if (args.Length != 4 || args[0] != "/VERYSILENT" || args[1] != "/SUPPRESSMSGBOXES"
                || args[2] != "/NORESTART" || !args[3].StartsWith("/DIR=")) return 1;
            var target = args[3].Substring(5);
            File.Copy(me, Path.Combine(target, "Focused.exe"), true);
            File.WriteAllText(Path.Combine(target, "installed"), me);
        } else if (args.Length == 1 && args[0] == "wait") {
            for (int i = 0; i < 600 && !File.Exists("close"); i++) Thread.Sleep(100);
        } else {
            File.WriteAllText("restarted", me);
        }
        return 0;
    }
}
'@

# Stub only the network boundary. All metadata, hashing, process waiting,
# silent install flags and relaunch behavior use the embedded helper.
$fixture = @'
function Get-ReleaseBytes([uri]$Uri, [int]$Limit, [switch]$Asset) {
  if ($Asset) {
    if ($Uri.AbsoluteUri -cne 'https://github.com/christianwdev/focused/releases/download/v9.8.7/FocusedSetup.exe') { throw 'Unexpected URL' }
    return ,([IO.File]::ReadAllBytes($env:FIXTURE))
  }
  return ,([Text.Encoding]::UTF8.GetBytes($env:METADATA))
}
'@
$script = $script.Replace('$stage = $null', $fixture + [char]10 + '$stage = $null')
if (!$script.Contains('$env:FIXTURE')) { throw 'Failed to substitute test transport' }
$script = $script.Replace('[void][Windows.Forms.MessageBox]::Show', 'throw ')

function Invoke-UpdateTest([string]$Expected, [string]$Approval) {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  $start.Arguments = '-NoProfile -NonInteractive -Command "' + $script.Replace('"', '\"') + '"'
  $start.EnvironmentVariables['FOCUSED_UPDATE_TAG'] = 'v9.8.7'
  $start.EnvironmentVariables['FOCUSED_UPDATE_PID'] = [string]$owner.Id
  $start.EnvironmentVariables['USERPROFILE'] = $root
  $start.EnvironmentVariables['TEMP'] = $root
  $start.EnvironmentVariables['FIXTURE'] = $setup
  $start.EnvironmentVariables['METADATA'] = ($release | ConvertTo-Json -Depth 5 -Compress)
  # .NET Framework creates an auto-flushing stdin writer during Start.
  # Its default console encoding can emit a BOM before we even write to it.
  $encoding = [Console]::InputEncoding
  try {
    if ($encoding.GetPreamble().Length) {
      [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
    }
    $helper = [Diagnostics.Process]::Start($start)
  } finally {
    if ($encoding.GetPreamble().Length) { [Console]::InputEncoding = $encoding }
  }
  $reply = $helper.StandardOutput.ReadLine()
  if ($reply -ne $Expected) { throw "Expected $Expected, got $reply" }
  # Use the same ASCII bytes and single LF as the desktop's approval pipe.
  $pipe = $helper.StandardInput.BaseStream
  if ($Approval) {
    $bytes = [Text.Encoding]::ASCII.GetBytes($Approval + [char]10)
    $pipe.Write($bytes, 0, $bytes.Length)
  }
  $pipe.Close()
  if ($Approval -eq 'INSTALL') {
    if ($helper.WaitForExit(300)) { throw "Helper exited before the app closed (exit $($helper.ExitCode))" }
    if (Test-Path $done) { throw 'Restarted before the app closed' }
    New-Item -Path (Join-Path $dir 'close') -ItemType File | Out-Null
  }
  if (!$helper.WaitForExit(15000)) { throw 'Update helper timed out' }
  if ($helper.ExitCode -ne 0) { throw 'Update helper failed' }
  if (Get-ChildItem $root -Filter 'Focused-*' -Directory) { throw 'Staging directory leaked' }
}

try {
  Add-Type -TypeDefinition $source -OutputType WindowsApplication -OutputAssembly $setup
  Copy-Item -LiteralPath $setup -Destination $app
  $owner = Start-Process -FilePath $app -WorkingDirectory $dir -WindowStyle Hidden -ArgumentList wait -PassThru
  $asset = @{name='FocusedSetup.exe';state='uploaded';size=(Get-Item $setup).Length;digest=('sha256:' + ('0' * 64))}
  $release = @{tag_name='v9.8.6';draft=$false;prerelease=$false;assets=@($asset)}
  Invoke-UpdateTest 'CHANGED' ''
  $release.tag_name = 'v9.8.7'
  Invoke-UpdateTest 'VERIFY' ''
  $asset.digest = 'sha256:' + (Get-FileHash $setup).Hash.ToLowerInvariant()
  $asset.size++
  Invoke-UpdateTest 'VERIFY' ''
  $asset.size--
  $release.prerelease = $true
  Invoke-UpdateTest 'VERIFY' ''
  $release.prerelease = $false
  Invoke-UpdateTest 'READY' ''
  Invoke-UpdateTest 'READY' 'INVALID'
  if ((Test-Path $done) -or $owner.HasExited) { throw 'Cancelled update interrupted the app' }
  Invoke-UpdateTest 'READY' 'INSTALL'
  for ($i=0; $i -lt 50 -and !(Test-Path $done); $i++) { Start-Sleep -Milliseconds 100 }
  if (!(Test-Path (Join-Path $dir 'installed'))) { throw 'Silent installer did not run' }
  if ((Get-Content -LiteralPath $done -Raw) -ne $app) { throw 'Wrong app restarted' }
  Write-Host 'Passed release change, hash mismatch, cancellation, install and restart tests'
} finally {
  if ($owner -and !$owner.HasExited) {
    New-Item -Force -Path (Join-Path $dir 'close') -ItemType File | Out-Null
    [void]$owner.WaitForExit(3000)
  }
  if ((Split-Path $root -Parent) -eq ([IO.Path]::GetTempPath()).TrimEnd('\') -and (Split-Path $root -Leaf) -match '^Focused update test [a-f0-9]{32}$') {
    Remove-Item -LiteralPath $root -Recurse -Force
  }
}
