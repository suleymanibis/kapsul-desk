---
name: ms-store-publisher
description: Microsoft Partner Center üzerinde Kapsül (.appx/.msix) paketini yükler, 6 dildeki Store listings (Description, Features, What's new, Screenshots) eksiklerini tamamlar ve "Submit for certification" onayına hazırlar.
---

# Microsoft Store Publisher (`kapsul-desk`)

## Ne Zaman Kullanılır
- Yeni üretilen `release/Kapsul-X.Y.Z-Store.appx` paketini Microsoft Store'da (`9NHKP673L85Z` / `SuleymanIbis.Kapsl`) yayınlarken.
- Partner Center gönderiminde `Store listings` altında `Incomplete` görünen dilleri veya yeni sürüm notlarını (`What's new in this version`) güncellerken.

## Proje Sabitleri
- **Store App ID:** `9NHKP673L85Z` (`SuleymanIbis.Kapsl`)
- **Partner Center URL:** `https://partner.microsoft.com/en-us/dashboard/products/9NHKP673L85Z/overview`
- **Paket yolu:** `release/Kapsul-X.Y.Z-Store.appx` (yoksa önce `npm run dist:msix` çalıştır)
- **Sürüm notu kaynağı:** `release/notes.md` (ve `package.json` `"version"`)
- **Hedef diller (`package.json` → `build.appx.languages`):** `tr-tr`, `en-us`, `de-de`, `es-es`, `fr-fr`, `pt-br`
- **Store görselleri:** `build/store-assets/v1.9.0/*.png` (veya en güncel sürüm klasörü) + `build/store-assets/StoreLogo-300x300.png`

## Yayın Yolu Seçimi
1. **Önce API kimlik bilgilerini kontrol et:**
   - Ortamda `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` tanımlıysa doğrudan `npm run store:dry-run` → `npm run store:publish` (`scripts/store-publish.mjs`) kullan.
2. **Varsayılan (Yerleşik `browser` Alt Ajanı — Sıfır Kurulum):**
   - Azure AD env değişkenleri boşsa harici Chrome CDP (`--remote-debugging-port=9222`) veya Python Playwright kurmakla uğraşma; doğrudan yerleşik `browser` alt ajanını (`Model: "flash"`) başlat.

## Adım Adım Yürütme Protokolü (`browser` Alt Ajanı)

### Adım 1: Oturum ve Taslak Gönderimi Aç
- `browser` alt ajanıyla `https://partner.microsoft.com/en-us/dashboard/products/9NHKP673L85Z/overview` sayfasını aç.
- **`login.microsoftonline.com` engeli (`BLOCKED / AUTH_REQUIRED`):**
  - Alt ajanı öldürme (`kill` etme); boşta beklet.
  - Kullanıcıdan tarayıcı panelinden Microsoft Partner Center girişini yapmasını iste.
  - Kullanıcı "giriş yaptım / devam" deyince **aynı `conversationId`** üzerinden `send_message` ile devam et.
- Mevcut taslak gönderim (`Update in draft` / `Submission N`) varsa aç; yoksa **Update** butonuna tıklayarak yeni taslak oluştur.

### Adım 2: Paket Yükleme (`Packages` — Önce Paket!)
- **Neden önce paket:** Yeni `.appx` manifestinde yeni diller eklendiyse Partner Center ilgili dilleri `Store listings` altına ancak paket doğrulandıktan sonra otomatik ekler.
- **50 MiB Sandbox Sınırı Kuralı:**
  - `release/Kapsul-X.Y.Z-Store.appx` boyutunu kontrol et.
  - **Dosya `> 50 MiB` ise** (Electron `.appx` ~160 MiB): Tarayıcı alt ajanı `setInputFiles` / `fileChooser.setFiles` çağrısı 50 MiB sandbox sınırında reddedilir. Deneyip zaman kaybetme; alt ajanı doğrudan **Packages** sekmesinde aç, kullanıcıya `release/Kapsul-X.Y.Z-Store.appx` tam yolunu tıklanabilir linkle ver ve **"browse your files."** üzerinden seçip doğrulama bitince **Save** etmesini iste.
  - **Dosya `<= 50 MiB` ise:** Dosyayı `<Artifact Directory Path>/browser_sandbox/uploads/` altına kopyala ve alt ajana yalın dosya adıyla yüklet.

### Adım 3: Tüm `Store listings` Dillerini Güncelle & `Incomplete` Kapat
- Paket kaydedildikten sonra Submission özetine dön ve **Store listings** altındaki tüm dilleri listele.
- `release/notes.md` içeriğinden her aktif dil için doğal, mağaza standartlarına uygun ve **1500 karakteri aşmayan** `"What's new in this version"` metinleri hazırla.
- **Mevcut `Complete` / `Updated` diller:**
  - Yalnızca **"What's new in this version"** alanını güncelle ve **Save** et. Mevcut ekran görüntülerine dokunma.
- **Yeni eklenen / `Incomplete` diller:**
  - Eksik tüm metin alanlarını ilgili dilde eksiksiz doldur:
    - **Description**
    - **Short description** (varsa)
    - **What's new in this version**
    - **Product features** (6 madde)
  - **Ekran görüntüsü yükleme (Onay yorgunluğu koruması):**
    - Host güvenlik katmanı her yüklenen dosya için ayrı izin sorabilir; kullanıcı bir dosyayı reddederse hemen dur ve reddedilen isteği bildir.
    - Birden fazla `Incomplete` dilde çoklu ekran görüntüsü (örn. 6 PNG × 3 dil = 18 onay) gerekiyorsa: kullanıcıya `build/store-assets/<sürüm>/` klasöründeki görselleri tarayıcı panelinden toplu sürüklemesini öner; görseller yüklenince alt ajan görsellere dokunmadan yalnızca tüm metin alanlarını doldurup **Save** etsin.

### Adım 4: Görsel Doğrulama ve Kullanıcı Onayı (Kritik Kural)
- Submission özet sayfasına dön ve son ekran görüntüsünü `read_file` ile görsel olarak doğrula:
  - **Packages:** `Updated` ve `Kapsul-X.Y.Z-Store.appx` `Validated`
  - **Store listings:** `Updated` ve **0 `Incomplete`** (tüm diller `Complete`)
  - **"Submit for certification" / "Submit to the Store"** butonu aktif (`enabled`).
- **ASLA "Submit for certification" veya "Submit to the Store" butonuna otomatik basma!**
- Kullanıcıya kısa özet rapor sun (paket sürümü, güncellenen/tamamlanan diller, korunan görseller) ve son onayı kullanıcıya bırak.
