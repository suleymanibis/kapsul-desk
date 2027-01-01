# Unified Rust / Tauri v2 release packager for Kapsul
# Produces:
#   - release/Kapsul-<version>-Portable.exe  (standalone single-file native Rust binary)
#   - release/Kapsul-Setup-<version>.exe     (NSIS installer via cargo-tauri)
#   - release/Kapsul-<version>-Store.appx    (unsigned Microsoft Store package via MakeAppx)
#   - release/SHA256SUMS.txt
param(
  [string]$Version = "",
  [string]$StoreVersion = "",
  [switch]$SkipFrontendBuild,
  [switch]$RequireNsis
)

$ErrorActionPreference = "Stop"

function Resolve-AppxFourPartVersion([string]$Semver) {
  $clean = $Semver.Trim() -replace '^[vV]', ''
  if ($clean -match '^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$') {
    $maj = [int]$Matches[1]
    $min = [int]$Matches[2]
    $pat = [int]$Matches[3]
    $pre = $Matches[4]
    if ([string]::IsNullOrEmpty($pre)) {
      return "$maj.$min.$pat.0"
    }
    $lower = $pre.ToLowerInvariant()
    $baseOffset = 9000
    $numPart = $lower -replace '^alpha', ''
    if ($lower.StartsWith('rc')) {
      $baseOffset = 9200
      $numPart = $lower -replace '^rc', ''
    } elseif ($lower.StartsWith('beta')) {
      $baseOffset = 9100
      $numPart = $lower -replace '^beta', ''
    }
    $iter = 1
    $numClean = $numPart.TrimStart('.', '-')
    if ($numClean -match '^\d+$') {
      $iter = [Math]::Min(99, [Math]::Max(1, [int]$numClean))
    }
    $rev = $baseOffset + $iter
    if ($pat -gt 0) {
      return "$maj.$min.$($pat - 1).$rev"
    } elseif ($min -gt 0) {
      return "$maj.$($min - 1).999.$rev"
    } elseif ($maj -gt 0) {
      return "$($maj - 1).999.999.$rev"
    }
  }
  throw "Cannot derive 4-part APPX version from '$Semver'."
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
  $pkg = Get-Content -Raw "package.json" | ConvertFrom-Json
  if ([string]::IsNullOrWhiteSpace($Version)) {
    $Version = $pkg.version
  }
  if ([string]::IsNullOrWhiteSpace($StoreVersion)) {
    $StoreVersion = Resolve-AppxFourPartVersion $Version
  }
  Write-Host "Packaging Kapsul version=$Version (APPX 4-part=$StoreVersion)"

  $tauriCli = Get-Command cargo-tauri -ErrorAction SilentlyContinue
  $builtViaTauri = $false

  if ($tauriCli) {
    # Clean stale NSIS artifacts so cached target/ never picks an older installer
    $nsisDir = "target\release\bundle\nsis"
    if (Test-Path $nsisDir) {
      Get-ChildItem "$nsisDir\*.exe" -ErrorAction SilentlyContinue | Remove-Item -Force
    }
    if ($SkipFrontendBuild) {
      if (-not (Test-Path "dist\index.html")) {
        throw "-SkipFrontendBuild was set, but dist\index.html is missing."
      }
      # Avoid running beforeBuildCommand ("npm run build") a second time when dist/ is already built
      cargo tauri build --bundles nsis --config '{"build":{"beforeBuildCommand":""}}'
    } else {
      # cargo tauri build invokes beforeBuildCommand ("npm run build") and embeds dist/
      cargo tauri build --bundles nsis
    }
    if ($LASTEXITCODE -ne 0) {
      throw "cargo tauri build --bundles nsis failed with exit code $LASTEXITCODE"
    }
    $builtViaTauri = $true
  } elseif ($RequireNsis) {
    throw "cargo-tauri CLI is required when -RequireNsis is set."
  } else {
    if (-not $SkipFrontendBuild) {
      npm run build
      if ($LASTEXITCODE -ne 0) { throw "Frontend build failed." }
    }
    # Build release binary with bundled frontendDist (tauri/custom-protocol embeds ../dist)
    cargo build --release -p kapsul-desk --features custom-protocol
    if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed." }
  }

  $releaseBin = "target\release\kapsul-desk.exe"
  if (-not (Test-Path $releaseBin)) { throw "Missing release binary: $releaseBin" }

  if (-not (Test-Path "release")) {
    New-Item -ItemType Directory -Path "release" -Force | Out-Null
  }

  $portableOut = "release\Kapsul-$Version-Portable.exe"
  Copy-Item $releaseBin $portableOut -Force

  $mz = [System.IO.File]::ReadAllBytes((Resolve-Path $portableOut).Path)[0..1]
  if ($mz[0] -ne 0x4D -or $mz[1] -ne 0x5A) {
    throw "Invalid MZ header on $portableOut"
  }

  $artifacts = @($portableOut)

  if ($builtViaTauri) {
    $nsisExe = Get-ChildItem "target\release\bundle\nsis\Kapsul_${Version}_*.exe" -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending |
      Select-Object -First 1
    if (-not $nsisExe) {
      $nsisExe = Get-ChildItem "target\release\bundle\nsis\*.exe" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    }
    if (-not $nsisExe) {
      throw "Expected NSIS setup binary not found under target\release\bundle\nsis"
    }
    $setupOut = "release\Kapsul-Setup-$Version.exe"
    Copy-Item $nsisExe.FullName $setupOut -Force
    $artifacts += $setupOut
  }

  # Build Microsoft Store APPX via MakeAppx
  $appxOut = "release\Kapsul-$Version-Store.appx"
  & (Join-Path $PSScriptRoot "build-msix.ps1") -Version $StoreVersion -ExePath $releaseBin -OutPath $appxOut
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $appxOut)) {
    throw "Microsoft Store APPX build failed."
  }
  $artifacts += $appxOut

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
