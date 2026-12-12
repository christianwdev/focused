# Configures the Rust toolchain environment portably on Windows.
# Uses MSVC when link.exe is available (e.g. Visual Studio Build Tools or GitHub Actions),
# otherwise falls back cleanly to the stable GNU toolchain + lld if installed.
function Use-FocusedRustEnv {
  param(
    [Parameter(Mandatory = $true)]
    [string]$RepoRoot
  )

  if (Get-Command 'link.exe' -ErrorAction SilentlyContinue) {
    return
  }

  # Rust can discover Visual Studio without a Developer PowerShell. Avoid
  # silently switching a working MSVC installation to the GNU linker.
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  if ((Test-Path $vswhere) -and ((rustc -vV) -match 'host: .*windows-msvc')) {
    $msvc = & $vswhere -all -products '*' -prerelease -find 'VC\Tools\MSVC\**\bin\Hostx64\x64\link.exe'
    if ($msvc) { return }
  }

  $gnuToolchain = Join-Path $env:USERPROFILE '.rustup\toolchains\stable-x86_64-pc-windows-gnu'
  if (-not (Test-Path $gnuToolchain)) {
    return
  }

  $tcBin = Join-Path $gnuToolchain 'bin'
  $binDir = Join-Path $gnuToolchain 'lib\rustlib\x86_64-pc-windows-gnu\bin'
  $gccLd = Join-Path $binDir 'gcc-ld'
  $env:PATH = "$tcBin;$binDir;$gccLd;$env:PATH"
  $env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-gnu'

  $dlltool = Join-Path $RepoRoot 'src-rust\llvm-dlltool.exe'
  if (Test-Path $dlltool) {
    $env:RUSTFLAGS = "-C link-arg=-fuse-ld=lld -C dlltool=$dlltool"
  } else {
    $env:RUSTFLAGS = '-C link-arg=-fuse-ld=lld'
  }
}
