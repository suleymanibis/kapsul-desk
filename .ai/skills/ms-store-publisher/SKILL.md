---
name: ms-store-publisher
description: Microsoft Partner Center üzerinde Kapsül (.appx) paketini yükler, 6 dildeki Store listings eksiklerini tamamlar ve "Submit for certification" onayına hazırlar.
---

# Microsoft Store Publisher (`kapsul-desk`)

## Sabitler
- **Store App ID:** `9NHKP673L85Z` (`SuleymanIbis.Kapsl`)
- **Partner Center:** `https://partner.microsoft.com/en-us/dashboard/products/9NHKP673L85Z/overview`
- **Paket:** `release/Kapsul-X.Y.Z-Store.appx` (yoksa `npm run dist:msix`; Rust `.appx` ~4.2 MB)
- **Diller (`scripts/build-msix.ps1` / `build/appx/appxmanifest.xml`):** `en-US`, `tr-TR`, `de-DE`, `es-ES`, `fr-FR`, `pt-BR`
- **Görseller:** Store ekran görüntüleri `store-assets/` (gitignored), uygulama paket ikonları `build/appx/*.png`
- **Sürüm notu kaynağı:** `CHANGELOG.md` veya `release/notes.md` (1500 karakter sınırı)

## Yayın Yolu
1. **API (tercih edilen):** `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` varsa `npm run store:dry-run` → `npm run store:publish` (`scripts/store-publish.mjs`).
2. **Yerleşik `browser` alt ajanı (`Model: "flash"`):** Env değişkenleri yoksa harici CDP/Playwright kurma; doğrudan `browser` alt ajanını kullan.

## Adımlar (`browser` Alt Ajanı)
1. **Oturum & Taslak:** Partner Center ürün sayfasını aç. Giriş gerekirse alt ajanı kapatmadan kullanıcıdan giriş iste, ardından aynı `conversationId` ile devam et. Mevcut taslağı aç veya **Update** ile yeni taslak oluştur.
2. **Paket Yükleme (önce paket):** Yeni diller `Store listings` altında paket doğrulandıktan sonra görünür.
   - `<= 50 MiB` (Rust `.appx` ~4.2 MB): Dosyayı `<Artifact Directory Path>/browser_sandbox/uploads/` içine kopyala ve yalın dosya adıyla yüklet.
   - `> 50 MiB` ise kullanıcıdan tarayıcı panelinden manuel seçmesini iste.
3. **Store Listings:**
   - `Complete`/`Updated` dillerde yalnızca **"What's new in this version"** alanını güncelle ve kaydet; mevcut görsellere dokunma.
   - `Incomplete` dillerde Description, Short description (varsa), What's new ve 6 Product features maddesini doldur; çoklu ekran görüntüsü gerekiyorsa kullanıcıdan `store-assets/` klasöründen toplu sürüklemesini iste.
4. **Doğrulama & Onay:** Özet ekran görüntüsünü `read_file` ile kontrol et (`Packages: Validated`, `Store listings: 0 Incomplete`, Submit aktif). **"Submit for certification" / "Submit to the Store" butonuna asla otomatik basma**; kısa özet sunup onayı kullanıcıya bırak.
