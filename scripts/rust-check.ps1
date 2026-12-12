$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'rust-env.ps1')
Use-FocusedRustEnv -RepoRoot $root

Push-Location (Join-Path $root 'src-rust')
try {
  Write-Host '==> Checking Rust formatting (rustfmt)...' -ForegroundColor Cyan
  cargo fmt --check
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Linting Rust (clippy -D warnings)...' -ForegroundColor Cyan
  cargo clippy --all-targets -- -D warnings
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  # Check that both window tests are excluded before starting any test.
  & (Join-Path $PSScriptRoot 'test-windows-ui.ps1')
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Running headless Rust tests...' -ForegroundColor Cyan
  cargo test
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}
