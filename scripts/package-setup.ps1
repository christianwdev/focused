$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a stable version' }
if ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -ne "v$version") { throw 'Tag and package version disagree' }
$compiler = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
  $compiler = (Get-Command ISCC.exe -ErrorAction Stop).Source
}
# Embed Microsoft's signed Evergreen bootstrapper. Only clients without
# WebView2 need a network connection when running the resulting installer.
$tools = Join-Path $root 'src-rust\target\setup-tools'
New-Item -ItemType Directory -Force -Path $tools | Out-Null
$bootstrapper = Join-Path $tools 'MicrosoftEdgeWebview2Setup.exe'
Invoke-WebRequest -UseBasicParsing -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper
$signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.GetNameInfo('SimpleName', $false) -ne 'Microsoft Corporation') {
  throw 'WebView2 bootstrapper is missing a valid Microsoft signature'
}

& $compiler "/DFocusedVersion=$version" (Join-Path $PSScriptRoot 'focused.iss')
if ($LASTEXITCODE -ne 0) { throw 'Installer build failed' }
