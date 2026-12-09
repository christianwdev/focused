param(
  [switch]$Deploy
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'rust-env.ps1')
Push-Location $root

try {
  Write-Host '==> Type-checking TypeScript...' -ForegroundColor Cyan
  & bun run typecheck
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Building Vite renderer...' -ForegroundColor Cyan
  & bun run build:renderer
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host '==> Building native Rust release binary...' -ForegroundColor Cyan
  Use-FocusedRustEnv -RepoRoot $root

  Push-Location (Join-Path $root 'src-rust')
  try {
    cargo build --release
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }

  $builtExe = Join-Path $root 'src-rust\target\release\focused.exe'

  # Verify the built PE has zero orphaned IAT slots (guards against GNU raw-dylib import collisions).
  Write-Host '==> Verifying PE Import Address Table integrity...' -ForegroundColor Cyan
  $peBytes = [System.IO.File]::ReadAllBytes($builtExe)
  $peOff = [BitConverter]::ToInt32($peBytes, 0x3C)
  $numSec = [BitConverter]::ToUInt16($peBytes, $peOff + 6)
  $optSz = [BitConverter]::ToUInt16($peBytes, $peOff + 20)
  $ddBase = $peOff + 24 + 112
  $impRva = [BitConverter]::ToUInt32($peBytes, $ddBase + 8)
  $iatRva = [BitConverter]::ToUInt32($peBytes, $ddBase + 12 * 8)
  $iatSz = [BitConverter]::ToUInt32($peBytes, $ddBase + 12 * 8 + 4)
  $sections = @()
  $secTable = $peOff + 24 + $optSz
  for ($i = 0; $i -lt $numSec; $i++) {
    $o = $secTable + $i * 40
    $sections += [pscustomobject]@{
      VA = [BitConverter]::ToUInt32($peBytes, $o + 12)
      VSz = [BitConverter]::ToUInt32($peBytes, $o + 8)
      Raw = [BitConverter]::ToUInt32($peBytes, $o + 20)
      RSz = [BitConverter]::ToUInt32($peBytes, $o + 16)
    }
  }
  $rvaToOff = {
    param([uint32]$rva)
    foreach ($s in $sections) {
      if ($s.RSz -gt 0 -and $rva -ge $s.VA -and $rva -lt ($s.VA + $s.VSz)) {
        return [int]($s.Raw + ($rva - $s.VA))
      }
    }
    return -1
  }
  $coveredIat = @{}
  $descOff = & $rvaToOff $impRva
  while ($descOff -ge 0) {
    $origFT = [BitConverter]::ToUInt32($peBytes, $descOff)
    $nameRva = [BitConverter]::ToUInt32($peBytes, $descOff + 12)
    $ft = [BitConverter]::ToUInt32($peBytes, $descOff + 16)
    if ($origFT -eq 0 -and $nameRva -eq 0 -and $ft -eq 0) { break }
    $thunkOff = & $rvaToOff $ft
    $slot = 0
    while ($thunkOff -ge 0) {
      $val = [BitConverter]::ToUInt64($peBytes, $thunkOff + $slot * 8)
      if ($val -eq 0) { break }
      $coveredIat[[uint32]($ft + $slot * 8)] = $true
      $slot++
    }
    $descOff += 20
  }
  $orphanedIat = @()
  if ($iatSz -gt 0) {
    for ($r = $iatRva; $r -lt ($iatRva + $iatSz); $r += 8) {
      $slotOff = & $rvaToOff $r
      if ($slotOff -lt 0) { continue }
      $val = [BitConverter]::ToUInt64($peBytes, $slotOff)
      if ($val -ne 0 -and -not $coveredIat.ContainsKey([uint32]$r)) {
        $orphanedIat += ('0x{0:X}' -f $r)
      }
    }
  }
  if ($orphanedIat.Count -gt 0) {
    throw "PE IAT verification failed: $($orphanedIat.Count) orphaned IAT slot(s) at $($orphanedIat -join ', ')"
  }
  Write-Host "    PE IAT OK ($($coveredIat.Count) resolved import slots, 0 orphaned)" -ForegroundColor Green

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
