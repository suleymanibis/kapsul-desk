# Builds unsigned Microsoft Store .appx package for Kapsul (Rust / Tauri v2)
# Uses Windows SDK MakeAppx.exe + existing build/appx/appxmanifest.xml & store icons.
param(
  [string]$Version = "2.0.0.0",
  [string]$ExePath = "target\release\kapsul-desk.exe",
  [string]$OutPath = "release\Kapsul-2.0.0-alpha-Store.appx"
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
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

    $manifest = $template `
      -replace '\$\{identityName\}', 'SuleymanIbis.Kapsl' `
      -replace '\$\{arch\}', 'x64' `
      -replace '\$\{publisher\}', 'CN=05ADAFF0-D3E1-4A6B-8530-E6143C840426' `
      -replace '\$\{version\}', $Version `
      -replace '\$\{displayName\}', 'Kapsül' `
      -replace '\$\{publisherDisplayName\}', 'Suleyman Ibis' `
      -replace '\$\{description\}', 'Kapsül — Windows Desktop Organizer, App Manager, Startup Manager and Cleaner' `
      -replace '\$\{logo\}', 'assets\StoreLogo.png' `
      -replace '\$\{resourceLanguages\}', $langs `
      -replace '\$\{minVersion\}', '10.0.17763.0' `
      -replace '\$\{maxVersionTested\}', '10.0.26100.0' `
      -replace '\$\{capabilities\}', $caps `
      -replace '\$\{applicationId\}', 'Kapsul' `
      -replace '\$\{executable\}', 'Kapsul.exe' `
      -replace '\$\{backgroundColor\}', '#070708' `
      -replace '\$\{square150x150Logo\}', 'assets\Square150x150Logo.png' `
      -replace '\$\{square44x44Logo\}', 'assets\Square44x44Logo.png' `
      -replace '\$\{lockScreen\}', '' `
      -replace '\$\{defaultTile\}', $defaultTile `
      -replace '\$\{splashScreen\}', ''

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
    Write-Host ("Built Store APPX: {0} ({1:N2} MB)" -f $item.FullName, ($item.Length / 1MB))
  } finally {
    if (Test-Path $staging) {
      Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
} finally {
  Pop-Location
}
