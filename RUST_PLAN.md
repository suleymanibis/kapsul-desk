# RUST_PLAN.md — Kapsül Rust Geçiş Özeti (Tamamlandı)

> **Durum:** **Tamamlandı (`v2.1.2` kararlı sürüm yayında).** Faz 0–8 geçişi `feat/rust-migration` dalında tamamlanıp `main` dalına birleştirildi; Electron tamamen kaldırıldı.  
> **Yedek:** Eski Electron geçmişi (22 tag ve Store varlıkları dahil) `suleymanibis/kapsul-desk-backup` özel reposunda korunur.

## Neden Tauri v2 + Native Rust?
- **UI %100 korundu:** 27 React 19 bileşeni, monokrom Dark/Light tema ve 6 dil (`en`, `tr`, `de`, `es`, `fr`, `pt`) sıfır görsel yeniden yazımla taşındı.
- **Sıfır dış süreç:** Eski Electron/Node servisleri, PowerShell 5.1, `reg.exe`, `tasklist` ve runtime C# DLL yardımcıları (`kapsul-fg-v1.dll`, `DesktopWindowBridge`) tamamen saf Rust (`windows` crate) ile değiştirildi.
- **Kaynak kazancı:** Portable `.exe` ~110 MB → **~9.7 MB** (`v2.1.2`), Store `.appx` → **~4.2 MB** (`2.1.2.0`), `--autostart` boşta RAM **3.24 MB** PrivWS (`0` WebView2; Overlay aktif **82.35 MB**, Ana Pencere **120.12 MB**, Ana Pencere + Overlay **177.86 MB** PrivWS, tüm `msedgewebview2.exe` alt süreçleri dahil).
- **WebView2 modu:** Evergreen Bootstrapper (`downloadBootstrapper`).

## Korunan Sözleşmeler
- **Veri ve şifreleme:** Atomik `state.json` (`camelCase`), `desktop-vault/` kasa düzeni, Node `scrypt` ile çift yönlü uyumlu hash'ler, `KPS-XXXX-XXXX-XXXX` kurtarma anahtarı, özel `cleaners/*.json` ve taşınabilir JSON yedekler.
- **Köprü:** `src/bridge/kapsulBridge.ts` tüm 25 `window.kapsul` ad alanını (`shared/kapsulApi.ts`) Tauri v2 `invoke`/`listen` komutlarına bağlar (`139` komut).
- **Gizlilik ve Store 10.2.5:** Sıfır telemetri, varsayılan kapalı `autoCheckUpdates` / `autoLocationConsent`, Store kimliği (`SuleymanIbis.Kapsl`) ve salt DisplayCatalog bildirim modu korundu.
- **AUMID ve sınırlar:** Dev `com.kapsul.desk.dev`, kurulu `com.kapsul.desk`, MSIX kimliğine dokunulmaz. Sınırlar: 5 dosya grubu, 1 Yapılacaklar, 1 Hava Durumu, 2 Klasör Oto-Gözcüsü.

## Katman Eşlemesi
| Eski (Electron) | Yeni (Rust / Tauri v2) |
| :--- | :--- |
| Masaüstü/Overlay (`desktopWindowBridge`, `desktopZoneEngine`, `wallpaperService`, `systemDesktopIcons`, `desktopContextMenu`, `desktopGroupManager`, `antiScrambleGuard`) | `kapsul-core::{groups,group_layout}` + `kapsul-win32::{overlay_bridge,desktop_icons,wallpaper,system_icons,context_menu}` + `src-tauri::services::{desktop_watcher,anti_scramble,weather}` |
| Uygulama & Sistem (`appScanner`, `iconService`, `windowIconService`, `appUninstaller`, `leftoverScanner`, `wingetUpdater`, `startupManager`, `usageTracker`, `pcHealthService`, `systemInfo`, `uptimeNotifier`) | `kapsul-core::{apps,leftover_scanner,winget,health,usage,uptime}` + `kapsul-win32::{app_scanner,icon_extractor,shell_links,app_uninstaller,startup,usage_monitor,power_events,system_info,window_activator,notifications}` + `src-tauri::services::{winget,usage_service,uptime_service}` |
| Dosya & Temizlik (`junkCleaner`, `cleaner/*`, `diskAnalyzer`, `folderOrganizer`, `subfolderManager`, `folderWatcher`, `moveExecutor`, `categorizer`, `shortcutResolver`) | `kapsul-core::{cleaner/*,disk_analyzer,folder_organizer,move_executor,categories,safety}` + `kapsul-win32::{file_ops,registry_cleaner,process_list,shell_links}` + `src-tauri::services::folder_watcher` |
| Çekirdek (`storageService`, `backupService`, `diagnosticsService`, `undoRedoManager`, `appUpdater`, `windowsPaths`) | `kapsul-core::{storage,backup,diagnostics,undo_redo,updater}` + `kapsul-win32::{paths,store_identity}` + `src-tauri::services::updater` |

## Tamamlanan Fazlar (Faz 0 → Faz 8)
- **Faz 0 (Spike — GO):** Cargo workspace, şeffaf `#overlay` (`SetWindowRgn` + `GetDpiForWindow` + `HWND_BOTTOM`), STA COM `IFolderView2` (`--spike` 125% DPI doğrulamalı).
- **Faz 1 (Çekirdek & Köprü):** `types`, atomik `storage`, Node-uyumlu `scrypt`, `backup`, `diagnostics`, `undo_redo`, `kapsulBridge.ts`, AUMID, 6 dilli Tray, `--autostart` ve 30 sn idle WebView2 yok etme.
- **Faz 2 (Dosya Sistemi):** `safety`, `categories`, `move_executor` (2 aşamalı undo/redo), `folder_organizer`, COM `IShellLinkW`, `notify` tabanlı maks 2 klasör oto-gözcü.
- **Faz 3 (Temizlik & Disk):** 14 kategori, 7 komut (`rusqlite` `VACUUM`, `OsRng` Shred, `json-prune`, `ini-prune`, `winreg-delete`, `empty-recycle-bin`, `truncate`), `CreateToolhelp32Snapshot`, HKCU MRU allowlist, Rayon 3 aşamalı SHA-256 disk analizi.
- **Faz 4 (Uygulama & Sistem):** Registry/Start Menu/UWP/oyun tarayıcı, PNG ikon + 600 LRU, WinGet streaming, `startup`, `usage` (10s/20s/45s, PDH GPU, `WM_POWERBROADCAST`/WTS), `health`, `uptime`.
- **Faz 5 (Masaüstü & Gruplar):** `desktop-vault/`, 5/1/1 sınırları, 14 görünüm alanı, 24 px ızgara, profiller/şablonlar, duvar kağıdı/Acrylic, 6 dilli sağ tık menüsü, `DisplayChangeListener`.
- **Faz 6 (Güncelleyici & Paketleme):** `SHA256SUMS.txt` + PE + `Range` resume + 60 sn stall, Store Policy 10.2.5, COM `Kapsul.lnk` AUMID, 6 dilli NSIS + `build-msix.ps1` + `build-release.ps1` + CI.
- **Faz 7 (Doğrulama & Benchmark — `v2.0.0-alpha`):** `clippy -D warnings` 0 uyarı, 64 Rust testi, 0 PowerShell/`reg.exe`/`tasklist`/C# DLL, Portable `9.42 MB`, APPX `4.10 MB`.
- **Faz 8 (Electron Temizliği & Cutover):** `electron/`, `tsconfig.electron.json`, `Kapsul-Baslat.bat`, Electron bağımlılıkları silindi; CI/Release/Store workflow'ları ve tüm belgeler Rust/Tauri v2'ye geçirildi (`v2.0.1` ile kararlı yayına alındı).

## `v2.1.2` Son Doğrulama Rakamları
- **Testler:** **118/118** (`106` Rust: 85 `kapsul-core` [incl. `proptest` fuzzing, rollback, `v1.9.18` scrypt vault, Ed25519 E2E, gruplar arası DnD, `pull_system_icons`, traversal/root-escape, kanonik kasa ve `usage` geçmiş koruması] + 19 `kapsul-win32` + 2 `kapsul-desk`; `12` Vitest: 9 `core.test.ts` + 3 `bridge.test.ts`).
- **Paketler:** `Kapsul-Setup-2.1.2.exe` (NSIS) · `Kapsul-2.1.2-Portable.exe` · `Kapsul-2.1.2-Store.appx` (`2.1.2.0`) · `SHA256SUMS.txt` · `SHA256SUMS.txt.sig`.
- **Öne çıkanlar (`v2.1.2` + bakım sertleştirmesi):** Tauri `#14643` `#overlay` `.visible(true)` WebView2 OLE `IDropTarget` kesin çözümü, `pull_system_icons` + `SHCNE_UPDATEDIR`, `computeGroupSurfaceVisuals` bütüncül renklendirme ve 6 dilli yenilenmiş Grup Özelleştirme UI/UX; ek olarak katalog/üyelik doğrulamalı IPC, debug-only `spike_*`, `move_executor` dosya adı/`root_path` koruması, kasa symlink/rollback/yetim koruması, atomik güncelleyici kilidi + `%LOCALAPPDATA%` önbelleği, `DesktopWatchSuspendGuard` RAII, `WS_POPUP` `PowerEventListener`, COM `SHOpenFolderAndSelectItems`, `REG_EXPAND_SZ` + `SEE_MASK_DOENVSUBST`, Win32 aygıt yolu/COM/PDH/`Condvar`/`DWMWA_CLOAKED` sertleştirmeleri, Store `StartupTaskState` düzeltmesi, minimal Tauri capability ACL, SHA sabitli CI ve build hızlandırmaları (`windows 0.62`, `reqwest 0.13`).
