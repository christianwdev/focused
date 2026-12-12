# Embedded in the desktop binary. Only the release tag crosses the UI boundary.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tag = $env:FOCUSED_UPDATE_TAG
$parent = [Diagnostics.Process]::GetProcessById([int]$env:FOCUSED_UPDATE_PID)
$app = $parent.MainModule.FileName
$dir = Split-Path -Parent $app
$registered = Get-ItemPropertyValue -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Focused.Desktop.App_is1' -Name InstallLocation -ErrorAction SilentlyContinue
if ((Split-Path -Leaf $app) -ne 'Focused.exe' -or
    ($dir -ne (Join-Path $env:USERPROFILE 'Focused') -and $dir -ne ([string]$registered).TrimEnd('\'))) {
  [Console]::WriteLine('LOCATION')
  exit 1
}

function Get-ReleaseBytes([uri]$Uri, [int]$Limit, [switch]$Asset) {
  $handler = [Net.Http.HttpClientHandler]::new()
  $handler.AllowAutoRedirect = $false
  $client = [Net.Http.HttpClient]::new($handler)
  try {
    $client.Timeout = [TimeSpan]::FromSeconds(90)
    $client.MaxResponseContentBufferSize = $Limit
    $client.DefaultRequestHeaders.UserAgent.ParseAdd('Focused-Desktop-Updater')
    $response = $client.GetAsync($Uri).GetAwaiter().GetResult()
    if ($Asset -and [int]$response.StatusCode -in 301,302,303,307,308) {
      $cdn = $response.Headers.Location
      if ($cdn.Scheme -ne 'https' -or !$cdn.IsDefaultPort -or
          $cdn.Host -notin 'release-assets.githubusercontent.com','objects.githubusercontent.com') {
        throw 'Unexpected release host'
      }
      $response.Dispose()
      $response = $client.GetAsync($cdn).GetAwaiter().GetResult()
    }
    if ([int]$response.StatusCode -ne 200) { throw 'Download failed' }
    return ,$response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
  } finally {
    if ($response) { $response.Dispose() }
    $client.Dispose()
  }
}

function Get-InstallerAsset($Release, $Tag) {
  if ($Release.tag_name -cne $Tag -or $Release.draft -ne $false -or $Release.prerelease -ne $false) {
    throw 'Release changed'
  }
  $files = @($Release.assets | Where-Object { $_.name -ceq 'FocusedSetup.exe' })
  $asset = $files[0]
  if ($files.Count -ne 1 -or $asset.state -cne 'uploaded' -or
      $asset.size -le 0 -or $asset.size -gt 64MB -or
      $asset.digest -cnotmatch '^sha256:[a-f0-9]{64}$') { throw 'Invalid installer metadata' }
  return $asset
}

function Test-Installer($Stream, $Asset) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $digest = [BitConverter]::ToString($sha.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant()
    return $Stream.Length -eq $Asset.size -and $Asset.digest -ceq ('sha256:' + $digest)
  } finally { $sha.Dispose() }
}

$failure = 'DOWNLOAD'
$stage = $null
$locked = $null
$restart = $false
$installed = $false
try {
  Add-Type -AssemblyName System.Net.Http
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $json = Get-ReleaseBytes 'https://api.github.com/repos/christianwdev/focused/releases/latest' 2MB
  $release = [Text.Encoding]::UTF8.GetString($json) | ConvertFrom-Json
  $failure = 'CHANGED'
  if ($tag -cnotmatch '^v[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$' -or $release.tag_name -cne $tag) {
    throw 'Invalid version'
  }
  $failure = 'VERIFY'
  $asset = Get-InstallerAsset $release $tag
  $failure = 'DOWNLOAD'
  $url = 'https://github.com/christianwdev/focused/releases/download/' + $tag + '/FocusedSetup.exe'
  $bytes = Get-ReleaseBytes $url $asset.size -Asset
  $stage = Join-Path ([IO.Path]::GetTempPath()) ('Focused-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage | Out-Null
  $installer = Join-Path $stage 'FocusedSetup.exe'
  [IO.File]::WriteAllBytes($installer, $bytes)
  # Hold a read-only share from hashing until setup exits, including the handoff.
  $failure = 'VERIFY'
  $locked = [IO.File]::OpenRead($installer)
  if (!(Test-Installer $locked $asset)) { throw 'Installer verification failed' }
  $expectedVersion = $tag.Substring(1) + '.0'
  if ([Diagnostics.FileVersionInfo]::GetVersionInfo($installer).FileVersion.Trim() -ne $expectedVersion) {
    throw 'Installer version does not match the release'
  }
  [Console]::WriteLine('READY')
  if ([Console]::ReadLine() -cne 'INSTALL') { return }
  if (!$parent.WaitForExit(30000)) { return }
  $restart = $true
  $flags = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR="' + $dir + '"'
  $process = Start-Process -FilePath $installer -ArgumentList $flags -WorkingDirectory $stage -WindowStyle Hidden -PassThru -Wait
  $installed = $process.ExitCode -eq 0 -and
    [Diagnostics.FileVersionInfo]::GetVersionInfo($app).FileVersion.Trim() -eq $expectedVersion
} catch {
  if (!$restart) { [Console]::WriteLine($failure) }
} finally {
  if ($locked) { $locked.Dispose() }
  if ($stage -and $installer) {
    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $stage -ErrorAction SilentlyContinue
  }
  if ($restart) {
    $env:FOCUSED_UPDATE_TAG = $null
    $env:FOCUSED_UPDATE_PID = $null
    try {
      Start-Process -FilePath $app -WorkingDirectory $dir
    } catch { $installed = $false }
    if (!$installed) {
      Add-Type -AssemblyName System.Windows.Forms
      [void][Windows.Forms.MessageBox]::Show('Focused could not finish updating. Try again or run the Focused installer manually.', 'Focused update')
    }
  }
}
