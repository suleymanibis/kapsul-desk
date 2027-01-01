# Builds unsigned Microsoft Store .appx package for Kapsul (Rust / Tauri v2)
# Uses Windows SDK MakeAppx.exe + existing build/appx/appxmanifest.xml & store icons.
param(
  [string]$Version = "",
  [string]$ExePath = "target\release\kapsul-desk.exe",
  [string]$OutPath = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
  $pkg = Get-Content -Raw "package.json" | ConvertFrom-Json
  if ([string]::IsNullOrWhiteSpace($Version)) {
    $clean = $pkg.version.Trim() -replace '^[vV]', ''
    if ($clean -match '^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$') {
      $maj = [int]$Matches[1]; $min = [int]$Matches[2]; $pat = [int]$Matches[3]; $pre = $Matches[4]
      if ([string]::IsNullOrEmpty($pre)) {
        $Version = "$maj.$min.$pat.0"
      } else {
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
        $Version = if ($pat -gt 0) { "$maj.$min.$($pat - 1).$rev" } elseif ($min -gt 0) { "$maj.$($min - 1).999.$rev" } else { "$($maj - 1).999.999.$rev" }
      }
    } else {
      throw "Unsupported package.json version '$($pkg.version)'"
    }
  }
  if ([string]::IsNullOrWhiteSpace($OutPath)) {
    $OutPath = "release\Kapsul-$($pkg.version)-Store.appx"
  }

  $resolvedExe = Resolve-Path $ExePath -ErrorAction Stop
  $makeAppx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\MakeAppx.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
  if (-not $makeAppx) {
    throw "MakeAppx.exe not found under Windows Kits 10 SDK."
  }

  $staging = Join-Path $env:TEMP ("kapsul-msix-stage-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
  $assetsDir = Join-Path $staging "assets"
  New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null

  try {
    Copy-Item $resolvedExe.Path (Join-Path $staging "Kapsul.exe") -Force
    Get-ChildItem "build\appx\*.png" | ForEach-Object {
      Copy-Item $_.FullName (Join-Path $assetsDir $_.Name) -Force
    }

    $template = Get-Content -Raw -Encoding UTF8 "build\appx\appxmanifest.xml"
    $langs = @(
      '<Resource Language="en-US" />',
      '<Resource Language="tr-TR" />',
      '<Resource Language="de-DE" />',
      '<Resource Language="es-ES" />',
      '<Resource Language="fr-FR" />',
      '<Resource Language="pt-BR" />'
    ) -join "`r`n    "

    $caps = @(
      '<Capabilities>',
      '    <rescap:Capability Name="runFullTrust" />',
      '  </Capabilities>'
    ) -join "`r`n"

    $defaultTile = '<uap:DefaultTile Wide310x150Logo="assets\Wide310x150Logo.png" />'

    $manifest = $template.
      Replace('${identityName}', 'SuleymanIbis.Kapsl').
      Replace('${arch}', 'x64').
      Replace('${publisher}', 'CN=05ADAFF0-D3E1-4A6B-8530-E6143C840426').
      Replace('${version}', $Version).
      Replace('${displayName}', 'Kapsül').
      Replace('${publisherDisplayName}', 'Suleyman Ibis').
      Replace('${description}', 'Kapsül — Windows Desktop Organizer, App Manager, Startup Manager and Cleaner').
      Replace('${logo}', 'assets\StoreLogo.png').
      Replace('${resourceLanguages}', $langs).
      Replace('${minVersion}', '10.0.17763.0').
      Replace('${maxVersionTested}', '10.0.26100.0').
      Replace('${capabilities}', $caps).
      Replace('${applicationId}', 'Kapsul').
      Replace('${executable}', 'Kapsul.exe').
      Replace('${backgroundColor}', '#070708').
      Replace('${square150x150Logo}', 'assets\Square150x150Logo.png').
      Replace('${square44x44Logo}', 'assets\Square44x44Logo.png').
      Replace('${lockScreen}', '').
      Replace('${defaultTile}', $defaultTile).
      Replace('${splashScreen}', '')

    $manifestPath = Join-Path $staging "AppxManifest.xml"
    [System.IO.File]::WriteAllText($manifestPath, $manifest, [System.Text.UTF8Encoding]::new($false))

    $outDir = Split-Path -Parent $OutPath
    if ($outDir -and -not (Test-Path $outDir)) {
      New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    }
    if (Test-Path $OutPath) {
      Remove-Item $OutPath -Force
    }

    & $makeAppx pack /d $staging /p $OutPath /o
    if ($LASTEXITCODE -ne 0) {
      throw "MakeAppx failed with exit code $LASTEXITCODE"
    }

    $item = Get-Item $OutPath
    Write-Host ("Built Store APPX: {0} ({1:N2} MB, version={2})" -f $item.FullName, ($item.Length / 1MB), $Version)
  } finally {
    if (Test-Path $staging) {
      Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
} finally {
  Pop-Location
}
