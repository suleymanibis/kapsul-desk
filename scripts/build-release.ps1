# Unified Rust / Tauri v2 release packager for Kapsul
# Produces:
#   - release/Kapsul-<version>-Portable.exe  (standalone single-file native Rust binary)
#   - release/Kapsul-Setup-<version>.exe     (NSIS installer if makensis/tauri-cli available)
#   - release/Kapsul-<version>-Store.appx    (unsigned Microsoft Store package via MakeAppx)
#   - release/SHA256SUMS.txt
param(
  [string]$Version = "2.0.0-alpha",
  [string]$StoreVersion = "2.0.0.0",
  [switch]$SkipFrontendBuild
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
  if (-not $SkipFrontendBuild) {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
  }

  # Build release binary with bundled frontendDist (tauri/custom-protocol embeds ../dist)
  cargo build --release -p kapsul-desk --features custom-protocol
  if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed." }

  $releaseBin = "target\release\kapsul-desk.exe"
  if (-not (Test-Path $releaseBin)) { throw "Missing release binary: $releaseBin" }

  if (-not (Test-Path "release")) {
    New-Item -ItemType Directory -Path "release" -Force | Out-Null
  }

  $portableOut = "release\Kapsul-$Version-Portable.exe"
  Copy-Item $releaseBin $portableOut -Force

  # Verify MZ header
  $mz = [System.IO.File]::ReadAllBytes((Resolve-Path $portableOut).Path)[0..1]
  if ($mz[0] -ne 0x4D -or $mz[1] -ne 0x5A) {
    throw "Invalid MZ header on $portableOut"
  }

  $artifacts = @($portableOut)

  # Build NSIS setup if tauri CLI is available
  $tauriCli = Get-Command cargo-tauri -ErrorAction SilentlyContinue
  if ($tauriCli) {
    cargo tauri build --bundles nsis
    if ($LASTEXITCODE -eq 0) {
      $nsisExe = Get-ChildItem "target\release\bundle\nsis\*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($nsisExe) {
        $setupOut = "release\Kapsul-Setup-$Version.exe"
        Copy-Item $nsisExe.FullName $setupOut -Force
        $artifacts += $setupOut
      }
    }
  }

  # Build Microsoft Store APPX via MakeAppx
  $appxOut = "release\Kapsul-$Version-Store.appx"
  & (Join-Path $PSScriptRoot "build-msix.ps1") -Version $StoreVersion -ExePath $releaseBin -OutPath $appxOut
  if ($LASTEXITCODE -eq 0 -and (Test-Path $appxOut)) {
    $artifacts += $appxOut
  }

  # Generate SHA256SUMS.txt
  $hashes = foreach ($art in $artifacts) {
    $h = Get-FileHash -Path $art -Algorithm SHA256
    "$($h.Hash.ToLowerInvariant())  $(Split-Path $art -Leaf)"
  }
  $sumsPath = "release\SHA256SUMS.txt"
  [System.IO.File]::WriteAllLines((Join-Path $repoRoot $sumsPath), $hashes, [System.Text.ASCIIEncoding]::new())

  Write-Host "Release artifacts built:"
  Get-Content $sumsPath | ForEach-Object { Write-Host "  $_" }
} finally {
  Pop-Location
}
