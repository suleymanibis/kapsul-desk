# STATE.md — Kapsül Mevcut Durum

**Son Sürüm:** `v1.9.8` (GitHub Release + NSIS/Portable + Store `.appx`)
**Repo:** `https://github.com/suleymanibis/kapsul-desk`
**Microsoft Store ID:** `9NHKP673L85Z` (`SuleymanIbis.Kapsl`)
**WinGet PR:** `microsoft/winget-pkgs#503465`
**Test Durumu:** `npm run typecheck` 0 hata · `npm test` 77/77 geçti · Electron smoke OK

## Tamamlananlar (v1.0 → v1.9.8)
- **Masaüstü Grup Pencereleri (Fences modu):** Tek katmanlı şeffaf overlay (`#overlay`), çift yönlü sürükle-bırak, 24px ızgara hizalama, çakışma önleme / elastik kaydırma, Windows sistem ikonları, 5 dosya grubu sınırı.
- **Widget Grupları & Sağ Tık:** Yapılacaklar (Bugün/Yarın/İleri) ve Hava Durumu (otomatik IP + manuel şehir, °C/°F, 3 gün tahmin) widgetları (her biri maks 1 örnek); tek `Kapsül` sağ tık alt menüsü.
- **Arka Plan & Buzlu Cam Bulanıklık:** Resim, Slayt, Spotlight ve Düz Renk (Solid Color) tespiti (`wallpaperService.ts`), canlı değişim izleyici, düz renklerde parlaklığa uyumlu Acrylic buzlu cam, Masaüstü önizlemesinde anlık duvar kağıdı.
- **Gizli Gruplar & Profiller:** `scrypt` şifreleme, tek seferlik kurtarma anahtarı (`KPS-XXXX-XXXX-XXXX`) + güvenlik sorusu ile "Şifremi unuttum?", özel grup ve bölge profilleri + Tray geçişi + JSON yedekleme.
- **Klasör & Masaüstü Otomasyonu:** Masaüstü Oto-İzleyici, 2 klasöre kadar Klasör Oto-Gözcüsü (yarım indirmeleri atlar), Anti-Scramble çözünürlük kilidi, zengin dosya kuralları (glob/regex/yaş/boyut), global `Ctrl+Z`/`Ctrl+Y`.
- **Uygulamalar, Başlangıç, Temizlik & Sağlık:** WinGet güncelleyici, Kaldırma sonrası Artık Tarayıcı, 3 aşamalı SHA-256 çift/büyük dosya analizi, eski `node_modules` ve geliştirici/oyuncu paketleri, yenilenmiş Başlangıç (anahtar, etki tahmini, detay modalı) ve Temizlik (varsayılan Geri Dönüşüm Kutusu, tekil dosya seçimi, tam sonuç raporu) arayüzleri, PC Çalışma Süresi bildirimleri, 9 adımlı ilk açılış turu, Komut Paleti (`Ctrl+K` / `Alt+Space`).
- **Çoklu Dil & Görev Çubuğu İkonu:** 6 dil (`TR`, `EN`, `DE`, `ES`, `FR`, `PT`), hibrit DIB+PNG `icon.ico`, Windows 11 MSIX unplated görev çubuğu ikonları, Win32 `WM_SETICON` + `SHGetPropertyStoreForWindow` (`windowIconService.ts`) ile dev/prod görev çubuğu sabitlemesi.
- **v1.9.8 İyileştirmeleri:** Kaldırma sonrası otomatik liste yenileme (arka plan yoklama + pencere odağı), geliştirilmiş sistem bileşeni filtresi (`System32` trailing-slash düzeltmesi, Start Menu sistem klasörleri, sürücü/SDK/UWP ayrımı), Komut Paletine Kapsül grup profilleri ve Sistem Sağlığı grafiğinde tıklayarak/oklarla gezinme.

## Veri Saklama & IPC Özeti
- **Yerel Depolama (DB yok):** `%APPDATA%\kapsul-desk\kapsul-state\state.json` (atomik yazım, makine dışı taşınabilir JSON yedekleme destekli) + masaüstü kasa dizini (`vault/`).
- **IPC Köprüsü:** `window.kapsul` altında 24 ad alanı (`window`, `system`, `apps`, `winget`, `desktop`, `zones`, `groups`, `folder`, `subfolder`, `history`, `actions`, `junk`, `disk`, `startup`, `usage`, `health`, `palette`, `settings`, `autowatch`, `folderwatch`, `antiscramble`, `uptime`, `backup`, `about`, `updater`).

## Sıradaki Yapılacaklar
- Kullanıcı tarafından belirtilecek.
