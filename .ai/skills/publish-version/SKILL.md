---
name: publish-version
description: Commit, tag, GitHub Release, and Windows artifact (.exe + .appx) publishing procedure for Kapsül (kapsul-desk).
---

# Publish Version (`kapsul-desk`)

> **Not (v1.9.18 sonrası):** Olağan geliştirmeler yalnızca `main` dalına commit + push edilir; yeni GitHub Release yalnızca kullanıcı açıkça yeni sürüm yayınlamak istediğinde kesilir.

## Klasör Yolları

- Proje kökü: `C:\Users\Windows10Pro\.gemini\antigravity\scratch\kapsul-desk`
- Sürüm kaynağı: `package.json` (`"version"`)
- Store manifest: `build/appx/appxmanifest.xml`
- Derleme çıktıları: `release/`
- Checksum dosyası: `release/SHA256SUMS.txt`

## İsimlendirme Kuralları

- SemVer formatı: `X.Y.Z` (3 parçalı; Store APPX otomatik `X.Y.Z.0` olur, 4 parçalı kullanma)
- Git tag: `vX.Y.Z` (ör. `v1.9.8`)
- Commit mesajı: `feat(vX.Y.Z): ...` veya `fix(vX.Y.Z): ...`
- Release başlığı: `Kapsül vX.Y.Z`
- Paket çıktıları (`release/`):
  - `Kapsul-Setup-X.Y.Z.exe` (NSIS kurulum)
  - `Kapsul-X.Y.Z-Portable.exe` (Taşınabilir)
  - `Kapsul-X.Y.Z-Store.appx` (Microsoft Store)
  - `SHA256SUMS.txt` (üstteki 3 dosyanın SHA-256 özeti)

## Temel Yayınlama Şablonu

- **1. Sürüm & Doğrulama**
  - `package.json` içindeki `version` alanını `X.Y.Z` yap.
  - Doğrulama çalıştır: `npm run typecheck; npm test; npm run build`
- **2. Paket Oluşturma (EXE + APPX + SHA-256)**
  - NSIS + Portable üret: `npm run dist:exe`
  - Store APPX üret: `npm run dist:msix`
  - Checksum üret (PowerShell):
    ```powershell
    Get-FileHash release\Kapsul-Setup-X.Y.Z.exe, release\Kapsul-X.Y.Z-Portable.exe, release\Kapsul-X.Y.Z-Store.appx -Algorithm SHA256 |
      ForEach-Object { "$($_.Hash.ToLower())  $(Split-Path $_.Path -Leaf)" } |
      Set-Content -Encoding ascii release\SHA256SUMS.txt
    ```
- **3. Commit, Tag & Push**
  - `git add -A`
  - `git commit -m "feat(vX.Y.Z): <kısa özet>"`
  - `git tag vX.Y.Z`
  - `git push origin main --tags`
- **4. GitHub Release**
  - Release oluştur ve 4 dosyayı ekle:
    ```powershell
    gh release create vX.Y.Z `
      release\Kapsul-Setup-X.Y.Z.exe `
      release\Kapsul-X.Y.Z-Portable.exe `
      release\Kapsul-X.Y.Z-Store.appx `
      release\SHA256SUMS.txt `
      --title "Kapsül vX.Y.Z" `
      --notes-file release\notes.md
    ```
  - Release notu şablonu (`release/notes.md`):
    ```markdown
    ### Yenilikler (TR)
    - **Başlık:** Kısa açıklama.

    ### What's New (EN)
    - **Title:** Short description.
    ```
