# STATE.md — Kapsül Mevcut Durum

**Son Sürüm:** `v1.9.12` (GitHub Release + NSIS/Portable + Store `.appx`)
**Repo:** `https://github.com/suleymanibis/kapsul-desk`
**Microsoft Store ID:** `9NHKP673L85Z` (`SuleymanIbis.Kapsl`)
**WinGet PR:** `microsoft/winget-pkgs#503465`
**Test Durumu:** `npm run typecheck` 0 hata · `npm test` 80/80 geçti · Electron smoke OK

## Tamamlananlar (v1.0 → v1.9.12)
- **Masaüstü Grup Pencereleri (Fences modu):** Tek katmanlı şeffaf overlay (`#overlay`), çift yönlü sürükle-bırak, 24px ızgara hizalama, çakışma önleme / elastik kaydırma, Windows sistem ikonları, 5 dosya grubu sınırı.
- **Widget Grupları & Sağ Tık:** Yapılacaklar (Bugün/Yarın/İleri) ve Hava Durumu (otomatik IP + manuel şehir, °C/°F, 3 gün tahmin) widgetları (her biri maks 1 örnek); tek `Kapsül` sağ tık alt menüsü.
- **Arka Plan & Buzlu Cam Bulanıklık:** Resim, Slayt, Spotlight ve Düz Renk (Solid Color) tespiti (`wallpaperService.ts`), canlı değişim izleyici, düz renklerde parlaklığa uyumlu Acrylic buzlu cam, Masaüstü önizlemesinde anlık duvar kağıdı.
- **Gizli Gruplar & Profiller:** `scrypt` şifreleme, tek seferlik kurtarma anahtarı (`KPS-XXXX-XXXX-XXXX`) + güvenlik sorusu ile "Şifremi unuttum?", özel grup ve bölge profilleri + Tray geçişi + JSON yedekleme.
- **Klasör & Masaüstü Otomasyonu:** Masaüstü Oto-İzleyici, 2 klasöre kadar Klasör Oto-Gözcüsü (yarım indirmeleri atlar), Anti-Scramble çözünürlük kilidi, zengin dosya kuralları (glob/regex/yaş/boyut), global `Ctrl+Z`/`Ctrl+Y`.
- **Uygulamalar, Başlangıç, Temizlik & Sağlık:** WinGet güncelleyici, Kaldırma sonrası Artık Tarayıcı, 3 aşamalı SHA-256 çift/büyük dosya analizi, eski `node_modules` ve geliştirici/oyuncu paketleri, yenilenmiş Başlangıç (anahtar, etki tahmini, detay modalı) ve Temizlik (varsayılan Geri Dönüşüm Kutusu, tekil dosya seçimi, tam sonuç raporu) arayüzleri, PC Çalışma Süresi bildirimleri, 9 adımlı ilk açılış turu, Komut Paleti (`Ctrl+K` / `Alt+Space`).
- **Çoklu Dil & Görev Çubuğu İkonu:** 6 dil (`TR`, `EN`, `DE`, `ES`, `FR`, `PT`), hibrit 32-bit DIB+PNG `icon.ico`, Windows 11 MSIX unplated görev çubuğu ikonları, in-process `.ico` bağlama ve COM `IShellLinkW` + 24-byte `PROPVARIANT` (`windowIconService.ts`) ile Start Menu `Kapsul.lnk` AUMID eşitlemesi & bayat `Electron.lnk` temizliği.
- **v1.9.8 → v1.9.9 İyileştirmeleri:** Kaldırma sonrası otomatik liste yenileme (arka plan yoklama + pencere odağı), geliştirilmiş sistem bileşeni filtresi (`System32` trailing-slash düzeltmesi, Start Menu sistem klasörleri, sürücü/SDK/UWP ayrımı), Komut Paletine Kapsül grup profilleri, Sistem Sağlığı grafiğinde tıklayarak/oklarla gezinme, görev çubuğu ikon kök düzeltmesi (`shell:AppsFolder` AUMID çakışması + cross-process HICON kaldırımı) ve `appUpdater.ts` `ERR_STREAM_DESTROYED` main-process çökme koruması (kalıcı `error` listener + `safelyDestroyWriteStream` + 60 sn stall timeout).
- **v1.9.10 Çoklu Dil Bakımı (`DE`, `ES`, `FR`, `PT`):** 4 locale dosyasının (`de.ts`, `es.ts`, `fr.ts`, `pt.ts`) baştan sona doğal Windows terminolojisi, gramer, büyük/küçük harf ve anlam düzeltmeleri; 19 React bileşeni, `shared/groupTemplates.ts` ve Electron servislerindeki (`main.ts`, `desktopGroupManager.ts`, `weatherService.ts`) ~786 adet 2-dilli (`isEn` / `lang !== 'tr'` / `lang === 'en'`) ifadenin strict 6-dilli (`Record<AppLanguage, ...>`) sözlüklere ve `getLocaleTag(lang)` yerel sıralama/biçimlendirmesine taşınması.
- **v1.9.11 Masaüstü & Kapsül Grup Sistemi Derin Hata Ayıklama ve Optimizasyonu:** Özel profillerde sabitlenmiş (`locked`), katlanmış (`collapsed`), bulanıklık (`blurEnabled`), hava durumu yapılandırması ve manuel ikon yerleşimlerinin (`pinnedItemKeys`) kayıt/aktarım/yedeklemede korunması; özel profil/şablon uygulamasında tüm masaüstü ikonlarının eksiksiz toplanması (PowerShell 5.1 boşluklu yol UAC kaçışı, noktalı dosya/kırık kısayol desteği, `desktopAutoWatcher` ref-counted `suspend`/`resume`, `originalPath` kasa çakışma düzeltmesi, `WorkerW` altında `SHELLDLL_DefView` masaüstü yenileme); kilidi açık özel kasaların profil geçişinde korunması; `DesktopGroupsState.workArea` ile DPI tutarlılığı; duvar kağıdı `reg.exe` sorgu birleştirme ve çift IPC çağrısının kaldırılması; `DesktopWindowBridge` thread senkronizasyonu ve `DesktopOverlayApp` refactor/temizliği.
- **v1.9.12 Ayarlar ve Klasörler Sekmesi Yenilemesi:** Ayarlar sekmesi 5 temiz kategoriye (`Genel`, `Otomasyon`, `Sistem`, `Güncellemeler`, `Veri & Yedek`), modern anahtarlara (`toggle-switch`) ve Türkçe uyumlu anlık arama motoruna kavuşturuldu. Klasörler sekmesi tek hedef klasör şeridi, 4 odaklı çalışma sekmesi (`Dosyaları Düzenle`, `Alt Klasörler`, `Oto-Gözcü`, `Geçmiş`), tıklanabilir hedef klasör önizleme filtreleri, aranabilir taşıma tablosu ve sadeleştirilmiş Alt Klasör araç çubuğuyla yenilendi (6 dil tam destekli).

## Veri Saklama & IPC Özeti
- **Yerel Depolama (DB yok):** `%APPDATA%\kapsul-desk\kapsul-state\state.json` (atomik yazım, makine dışı taşınabilir JSON yedekleme destekli) + masaüstü kasa dizini (`vault/`).
- **IPC Köprüsü:** `window.kapsul` altında 24 ad alanı (`window`, `system`, `apps`, `winget`, `desktop`, `zones`, `groups`, `folder`, `subfolder`, `history`, `actions`, `junk`, `disk`, `startup`, `usage`, `health`, `palette`, `settings`, `autowatch`, `folderwatch`, `antiscramble`, `uptime`, `backup`, `about`, `updater`).

## Sıradaki Yapılacaklar
- Kullanıcı tarafından belirtilecek.
