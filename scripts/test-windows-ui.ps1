param([switch]$Visible, [switch]$Release)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'rust-env.ps1')
Use-FocusedRustEnv -RepoRoot $root

Push-Location (Join-Path $root 'src-rust')
try {
  $options = @('test', '--bin', 'focused')
  if ($Release) { $options += '--release' }

  # A renamed or unignored test must not silently disappear from Windows CI.
  $tests = cargo @options window_smoke -- --ignored --list
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $required = @(
    'platform::windows::window_smoke::hide_after_external_restore_and_toggle_without_focus'
    'window_smoke::desktop_workflows'
  )
  foreach ($test in $required) {
    if ($tests -notcontains ($test + ': test')) { throw "Missing ignored window test $test" }
  }
  if (!$Visible) { return }

  # Tao expects one event loop per process. Keep the native tests sequential.
  foreach ($line in $tests) {
    if ($line -match '^(.+): test$') {
      $name = $Matches[1]
      cargo @options $name -- --ignored --exact --nocapture
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
  }
} finally {
  Pop-Location
}
