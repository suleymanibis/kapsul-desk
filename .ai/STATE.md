# STATE.md — Kapsül Mevcut Durum

**Son Sürüm:** `v2.0.1` (kararlı, Rust/Tauri v2, APPX `2.0.1.0`, son commit `7aa2d4b`)  
**Repo:** `https://github.com/suleymanibis/kapsul-desk`  
**Microsoft Store ID:** `9NHKP673L85Z` (`SuleymanIbis.Kapsl`) · **WinGet PR:** `microsoft/winget-pkgs#503465`  
**Testler:** **80/80** (`9/9` Vitest + `71/71` Rust: 58 `kapsul-core` + 12 `kapsul-win32` + 1 `kapsul-desk`)  
**Paketler (`v2.0.1`):** `Kapsul-2.0.1-Portable.exe` **9.59 MB** · `Kapsul-2.0.1-Store.appx` **4.18 MB** · `SHA256SUMS.txt`  
**Ölçümler (`v2.0.1-alpha`):** `--autostart` **3.52 MB** özel RAM (`15.55 MB` WS) · `App` chunk **107.74 kB** (`32.87 kB` gzip) · `#overlay` **101.97 kB** (`30.83 kB` gzip) · smoke **33 ms** · `--spike` **668 ms**

## Aktif Özellikler & Mimari (`v2.0.1`)
- **Masaüstü Kapsül Grupları (Fences):** Tek şeffaf `#overlay` (`SWP_ASYNCWINDOWPOS`/`ShowWindowAsync`, zero-COM work-area, coalescing repin worker, `DisplayChangeListener`), 24 px ızgara, elastik kaydırma, kesin orta-nokta sürükle-bırak + hayalet slot önizlemesi, maks 5 dosya grubu + 1 Yapılacaklar + 1 Hava Durumu widgetı (manuel şehir varsayılan, IP konumu onaya bağlı). 3 alt sekmeli (`Görünüm`, `Düzen`, `İçerik`) özelleştirme paneli, görsel preset noktaları, 5 noktalı hizalama, hızlı boyut, `+ Öğe Ekle` dosya seçici, Sistem İkonlarını Al ve sağ tık → **Özelleştir** (`groups_open_customize`).
- **Gizli Gruplar, Profiller & Sağ Tık:** `desktop-vault/`, Node-uyumlu `scrypt` parola + `KPS-XXXX-XXXX-XXXX` kurtarma anahtarı + güvenlik sorusu, özel profiller, 6 dilli tek `Kapsül` sağ tık alt menüsü.
- **Klasör Düzenleyici & Oto-Gözcü:** 5 mod, glob/regex/yaş/boyut kuralları, alt klasör toplu araçları, `notify` tabanlı maks 2 klasör oto-gözcü (yarım indirme atlama), 2 aşamalı undo/redo (`EXDEV`/`ENOSPC`/kilit kurtarma).
- **Uygulamalar, WinGet, Başlangıç, Kullanım & Sağlık:** Registry/Start Menu/UWP/oyun tarayıcı, sistem bileşeni filtresi, on-demand WinGet güncelleyici, Artık Tarayıcı (salt okunur), Başlangıç yöneticisi (`reconcile_auto_launch_on_startup_win32`), uyarlanabilir `usage` (10s/20s/45s, UWP `CoreWindow` PID, PDH GPU yalnızca Kullanım sekmesinde, `WM_POWERBROADCAST`/WTS), `UserAssist` + çalışan süreç destekli 60+ gün yanlış pozitif koruması, native Win32 `Shell_NotifyIconW` (`NIF_INFO`) çalışma süresi bildirimleri.
- **Temizlik & Disk Analizi:** 14 kategori (`sqlite-vacuum` **Gelişmiş** altında varsayılan kapalı), 7 komut (`delete`, `truncate`, `sqlite-vacuum`, `json-prune`, `ini-prune`, `winreg-delete`, `empty-recycle-bin`), varsayılan Geri Dönüşüm Kutusu, Disk Analizi `defaultCleanMode` desteği (`clean_analyzed_files`), SSD TRIM/wear-leveling uyarılı Shred, `MoveFileExW` reboot kuyruğu, HKCU MRU allowlist, özel `cleaners/*.json`, Rayon 3 aşamalı SHA-256 çift/büyük dosya + eski `node_modules`.
- **Arayüz, Kısayollar & Güvenlik:** Strict monokrom Dark/Light tema, 6 dil (`en` varsayılan, `tr`, `de`, `es`, `fr`, `pt`), sol daraltılabilir `DiskRail`, `FloatingDock`, `CommandPalette` (`Ctrl+K` / `Alt+Space`), `SetWindowSubclass` çerçevesiz `Alt+Space` sistem menüsü koruması, strict CSP, `PII-free` teşhis JSON dışa aktarma, Store Policy 10.2.5 uyumu (`autoCheckUpdates` varsayılan `false`).
- **Depolama & IPC:** `%APPDATA%\kapsul-desk\kapsul-state\state.json` (önbellekli atomik + `.corrupt.<ts>` yedekleme) · `window.kapsul` altında **25 ad alanı / 139 komut**.

## Sürüm Geçmişi Özeti
- **`v1.0` → `v1.9.18` (Electron dönemi, yedek: `suleymanibis/kapsul-desk-backup`):** Masaüstü grupları/widgetlar, 6 dil, `DiskRail`, deklaratif temizlik motoru, RAM/açılış optimizasyonu, güvenlik sertleştirmesi, Store 10.2.5 ve opt-in onaylar tamamlandı.
- **`v2.0.0-alpha` (Faz 0–8):** Rust + Tauri v2 geçişi bitti; `electron/` ve tüm PowerShell/`reg.exe`/`tasklist`/runtime C# yardımcıları kaldırıldı.
- **`v2.0.1-alpha` (`7acb41a` → `51f7221`):** CSP/IPC/Win32 güvenlik sertleştirmesi, fail-closed/rollback güncelleyici, lazy-loading & `Condvar` bellek düşürme, `Shell_NotifyIconW` bildirimleri, `Alt+Space` sistem menüsü koruması, `defaultCleanMode` Disk Analizi desteği ve `launchAtStartup` onarımı.
- **`v2.0.1` (`7aa2d4b`):** Overlay `AppHangB1` deadlock/DPI/DnD düzeltmeleri, 60+ gün `UserAssist`/UWP doğruluğu, Bölgeler (Zones) arayüz/tepsi/palet/tur kaldırılması (şema geriye uyumlu) ve 3 alt sekmeli Grup UX yenilemesi.

## Sıradaki Yapılacaklar
- `v2.0.1` yayın sonrası kullanıcı geri bildirimleri, Microsoft Store (`2.0.1.0`) ve WinGet paket güncellemesi takibi.
