# DECISIONS.md — Kritik Mimari Kararlar & Kırmızı Çizgiler

## Temel Mimari Kararlar
- **Tek Electron Katmanı (`#overlay`) + Win32 `SetWindowRgn`:** Çoklu pencere yerine tek tam ekran şeffaf katman + bölgesel tıklama geçirgenliği kullanıldı; RAM düşük kalır (~200 MB altı), estetik korunur ve gruplar `HWND_BOTTOM` ile hiçbir uygulamanın önüne geçmez.
- **Gerçek Fences Kasa Modeli:** Gruba sürüklenen masaüstü öğeleri tek ikon mantığıyla `vault/` altına alınır, silinince veya dışarı sürüklenince orijinal masaüstü konumuna sıfır kayıpla döner.
- **Sınırlar (Performans & Kararlılık):** Dosya grubu maks `5`, Yapılacaklar widgetı maks `1`, Hava Durumu widgetı maks `1`, Klasör Oto-Gözcüsü maks `2` klasör.
- **Arka Plan & Buzlu Cam Motoru:** Windows'ta şeffaf Electron penceresinde tek başına CSS `backdrop-filter` masaüstü duvar kağıdını bulanıklaştırmaz. Bu yüzden `wallpaperService.ts` aktif duvar kağıdını (`TranscodedWallpaper` / `WallPaper` / `Solid Color`) okur; resimlerde tam ekran koordinatına hizalı kırpılmış bulanık katman, düz renklerde parlaklığa uyumlu Acrylic buzlu cam uygulanır.
- **Temizlik Güvenliği:** Varsayılan silme modu daima `Geri Dönüşüm Kutusu`dur; kalıcı silme asla ön-seçili gelmez ve açık kategori/boyut onay modalı gerektirir. `isProtectedPath` sistem dizinlerini ve `.git` klasörlerini engeller; Artık Tarayıcı asla otomatik silmez.
- **Şifre & Kurtarma:** Gizli gruplar `scrypt` ile tuzlanmış hash saklar; hash'ler renderer'a gönderilmez. Şifre kurulumunda tek seferlik `KPS-XXXX-XXXX-XXXX` kurtarma anahtarı + isteğe bağlı güvenlik sorusu üretilir.
- **Klasik Windows Sağ Tık Menüsü:** İmzalama gerektirmediği için `HKCU\Software\Classes\DesktopBackground\Shell\KapsulMenu` altında tek basamaklı `Kapsül` alt menüsü kullanılır (yönetici izni gerekmez).

## Neyi Neden Yapmadık / Değiştirmemeliyiz
- **Monokrom Temayı Bozma:** Dark `#070708` / `#FFFFFF` ve karşılığı Light tema sabit kalmalı; neon parıltı veya yapay renk geçişi ekleme.
- **Rubber-Band Overscroll Ekleme:** Kullanıcı isteğiyle bilinçli olarak kaldırıldı; geri getirme.
- **Sol Navigasyon Çubuğu Ekleme (Yalnızca Disk Paneli):** Ana menü (kare simgeli deck) + alt `FloatingDock` navigasyon düzenini koru; sol kenarda yalnızca tüm sekmelerde görünen daraltılabilir, sade `DiskRail` (canlı disk durum paneli) bulunur.
- **`AppUserModelId` Değiştirme / Dev ile Karıştırma:** `electron/main.ts` üst satırında (hazır olmadan önce) dev için `com.kapsul.desk.dev`, kurulu sürüm için `com.kapsul.desk` atanır; Store MSIX (`process.windowsStore`) için dokunulmaz. Bunu bozmak Windows 11 görev çubuğunda Electron atom ikonuna geri döndürür.
- **Cross-Process `WM_SETICON` Kullanma:** Dış prosesten (`powershell.exe`) `LoadImageW` ile yaratılan `HICON` süreç kapanınca ölür (`WM_BIG=copyfail`). Pencere ikonu in-process Electron `icon`/`setIcon` + hibrit 32-bit DIB+PNG `build/icon.ico` ile atanır; `windowIconService.ts` yalnızca COM `IShellLinkW` + 24-byte `PROPVARIANT` `IPropertyStore` ile Start Menu `Kapsul.lnk` AUMID eşitlemesi ve bayat `Electron.lnk` temizliği yapar.
- **Güncelleyici WriteStream Güvenliği (`appUpdater.ts`):** `createWriteStream` oluşturulduğu an kalıcı `error` listener eklenir ve abort/stall anında `safelyDestroyWriteStream` ile `close` beklenir; aksi halde aktif `fs.write` callback'i `ERR_STREAM_DESTROYED` uncaught exception fırlatır.
- **Microsoft Store Kısıtları (`build/appx/appxmanifest.xml`):**
  - `identityName`: `SuleymanIbis.Kapsl`, `publisher`: `CN=05ADAFF0-D3E1-4A6B-8530-E6143C840426` sabit kalmalı.
  - `runFullTrust` zorunlu (Win32 `IFolderView2`, kayıt defteri, temizlik); Partner Center gönderimlerinde gerekçe metni kısa ve net tutulmalı.
  - Store `.appx` paketi imzasız üretilir (`CSC_IDENTITY_AUTO_DISCOVERY=false`), imzalamayı Microsoft Store yapar.
- **Sürümleme:** SemVer `X.Y.Z` (3 parça) kullan; Store 4. parça `.0` otomatik eklenir.
- **6 Dil Zorunluluğu (`tr|en|de|es|fr|pt`):** Bileşenlerde ve servislerde 2-dilli `isEn` / `lang !== 'tr'` / `lang === 'en'` ternaries kullanma; tüm yeni metinleri `src/i18n/locales/*.ts` veya strict `Record<AppLanguage, ...>` sözlükleriyle 6 dilde yaz ve sıralama/tarih/büyük harf işlemlerinde `getLocaleTag(lang)` kullan.
- **Grup Profili & İzleyici Güvenliği:** `DesktopGroupsState.workArea` her zaman Electron DIP biriminde paylaşılır (Win32 fiziksel piksellerle karıştırılmaz). Profil/şablon geçişleri ve toplu geri yüklemeler `desktopAutoWatcher.suspend()`/`resume()` ile sarmalanır; profil/şablon uygularken tüm `passwordProtected` (kilitli veya açık) gizli gruplar korunur.
- **Kapsül Görünüm & Sıralama Tutarlılığı (`shared/groupAppearance.ts`):** Köşe yuvarlaklığı (`cornerRadius`) hem CSS hem Win32 `SetWindowRgn` (`CreateRoundRectRgn`) ile birebir senkronlanır; öğe sıralama (`sortOrder`) kayıtlı sırayı bozmadan görüntü aşamasında uygulanır ve kullanıcı grup içinde sürükleyip yeniden sıraladığında otomatik `manual` moduna döner; `applyStyleToAll` ortak yüzey/düzen ayarlarını kopyalarken her grubun kendi `title`, `color` ve `headerIcon` kimliğini korur.
- **Gizlilik / Telemetri:** Hesap, reklam veya kullanım telemetrisi ekleme; tüm analizler yerel çalışır.
