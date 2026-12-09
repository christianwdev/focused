param(
  [switch]$Deploy
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
  Write-Host '==> Type-checking TypeScript...' -ForegroundColor Cyan
  & bun run typecheck
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Building Vite renderer...' -ForegroundColor Cyan
  & bun run build:renderer
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Building native Rust release binary...' -ForegroundColor Cyan
  $tcBin = Join-Path $env:USERPROFILE '.rustup\toolchains\stable-x86_64-pc-windows-gnu\bin'
  $binDir = Join-Path $env:USERPROFILE '.rustup\toolchains\stable-x86_64-pc-windows-gnu\lib\rustlib\x86_64-pc-windows-gnu\bin'
  $gccLd = Join-Path $binDir 'gcc-ld'
  $env:PATH = "$tcBin;$binDir;$gccLd;$env:PATH"
  $dlltool = Join-Path $root 'src-rust\llvm-dlltool.exe'
  $env:RUSTFLAGS = "-C link-arg=-fuse-ld=lld -C dlltool=$dlltool"

  Push-Location (Join-Path $root 'src-rust')
  try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }

  $builtExe = Join-Path $root 'src-rust\target\release\focused.exe'
  if ($Deploy) {
    Write-Host '==> Deploying Focused.exe...' -ForegroundColor Cyan
    Stop-Process -Name 'Focused' -Force -ErrorAction SilentlyContinue
    Stop-Process -Name 'LockIn' -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 300
    Copy-Item $builtExe (Join-Path $root 'Focused.exe') -Force
    $installDir = Join-Path $env:USERPROFILE 'Focused'
    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
    Copy-Item $builtExe (Join-Path $installDir 'Focused.exe') -Force
    $loader = Join-Path $root 'WebView2Loader.dll'
    if (Test-Path $loader) {
      Copy-Item $loader (Join-Path $installDir 'WebView2Loader.dll') -Force
    }
    Get-Item (Join-Path $installDir 'Focused.exe') | Select-Object FullName, Length, LastWriteTime
  } else {
    Get-Item $builtExe | Select-Object FullName, Length, LastWriteTime
  }
} finally {
  Pop-Location
}
