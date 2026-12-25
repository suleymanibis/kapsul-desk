---
name: publish-version
description: Commit, tag, GitHub Release, and Windows artifact (.exe + .appx) publishing workflow for Kapsül (kapsul-desk, Rust/Tauri v2).
---

# Publish Version (`kapsul-desk`)

> Olağan geliştirmeler yalnızca `main` dalına commit edilir; yeni tag/GitHub Release yalnızca kullanıcı açıkça istediğinde oluşturulur.

## Sürüm ve Çıktı Kaynakları
- Sürüm manifestleri (3'ü aynı olmalı): `package.json`, `Cargo.toml` (`[workspace.package]`), `src-tauri/tauri.conf.json`
- Store manifest şablonu: `build/appx/appxmanifest.xml` (`scripts/build-msix.ps1`)
- Çıktılar (`release/`): `Kapsul-Setup-X.Y.Z.exe`, `Kapsul-X.Y.Z-Portable.exe`, `Kapsul-X.Y.Z-Store.appx`, `SHA256SUMS.txt`
- APPX 4 parçalı sürüm eşlemesi: `X.Y.Z` → `X.Y.Z.0`; ön sürümler `2.0.1-alpha` → `2.0.0.9001` (`beta` `9100+N`, `rc` `9200+N`).

## Yayınlama Adımları
1. **Sürüm & Doğrulama**
   - 3 manifestte sürümü `X.Y.Z` yap (SemVer, 3 parça).
   - Çalıştır: `npm run typecheck; npm test; npm run build; cargo clippy --workspace --all-targets -- -D warnings; cargo test --workspace`
2. **Commit, Tag & Push**
   - `git add -A; git commit -m "feat(vX.Y.Z): <kısa özet>"`
   - `git tag vX.Y.Z; git push origin main --tags`
   - Not: `.github/workflows/release.yml` tag push'ta NSIS Setup + Portable `.exe` + Store `.appx` + `SHA256SUMS.txt` üretip GitHub Release'i otomatik yayınlar (ön sürüm `-` etiketi içeriyorsa Store'a otomatik gönderilmez).
3. **Yerel Paketleme (isteğe bağlı / manuel doğrulama)**
   - `npm run dist:release` (`scripts/build-release.ps1` — Portable + `cargo-tauri` varsa NSIS + Store `.appx` + `SHA256SUMS.txt`)
   - Yalnızca Store paketi: `npm run dist:msix`
4. **Manuel Release (CI dışı gerekirse)**
   ```powershell
   gh release create vX.Y.Z `
     release\Kapsul-Setup-X.Y.Z.exe `
     release\Kapsul-X.Y.Z-Portable.exe `
     release\Kapsul-X.Y.Z-Store.appx `
     release\SHA256SUMS.txt `
     --title "Kapsül vX.Y.Z" `
     --notes-file release\notes.md
   ```
   (`release/notes.md` şablonu: `### Yenilikler (TR)` ve `### What's New (EN)` kısa maddeleri.)
