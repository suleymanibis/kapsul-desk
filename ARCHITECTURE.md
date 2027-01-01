# ARCHITECTURE.md — Kapsül Mimari Haritası

## Klasör Yapısı (`v2.1.3`)
```text
kapsul-desk/
├─ Cargo.toml              # Rust workspace kökü (dev: line-tables-only + dep debug=0 + scrypt opt=2; release: thin-LTO, cgu=4, opt-level="s", strip)
├─ crates/
│  ├─ kapsul-core/         # OS-bağımsız çekirdek (21 modül + cleaner/)
│  └─ kapsul-win32/        # Saf Win32/COM/WinRT katmanı (21 modül; 0 PowerShell/C#/reg.exe/tasklist)
├─ src-tauri/              # Tauri v2 host (strict CSP, minimal capability ACL, 134 üretim + 6 debug-only spike IPC komutu, 6 ipc/ + 9 services/)
├─ shared/                 # Ortak TS tipleri ve yardımcılar (8 dosya)
├─ src/                    # React 19 UI (27 bileşen + apps/overlay/studio i18n, bridge/, i18n/, 7 parçalı styles/, utils/)
├─ build/                  # cover.png, appx/ (Store manifest & logolar)
├─ docs/                   # OVERLAY_TEST_MATRIX.md
├─ scripts/                # build-release.ps1, build-msix.ps1, sign-release.mjs, store-publish.mjs
├─ tests/                  # Vitest (core.test.ts, bridge.test.ts — 12 test)
└─ .ai/                    # GEMINI.md, STATE.md, skills/
```

## Katman Özeti
- **`crates/kapsul-core/src/`:**
  - Çekirdek: `types/{mod,folder,cleaner,apps,desktop}.rs` (`shared/types.ts` 1:1 `camelCase`), `storage.rs` (önbellekli atomik `state.json` + `.corrupt.<ts>` yedekleme), `crypto.rs` (Node `scrypt` uyumlu, `rand 0.10` `SysRng`), `backup.rs`, `diagnostics.rs` (PII-free), `undo_redo.rs` (global `Ctrl+Z`/`Ctrl+Y`).
  - Güvenlik ve dosya: `safety.rs` (`OnceLock` korumalı yol, `\\?\Volume`/`\\?\GlobalRoot`/`\\.\` aygıt yolu engeli, `GetLongPathNameW` + üst dizin genişletmeli 8.3 kısa yol koruması, yalnızca `Windows\Temp`/`Logs\CBS`/`Logs\DISM` ile sınırlı `is_allowed_windows_walk_root`, reparse/symlink, lineer `regex`, özel JSON kural anahtar temizliği, HKCU MRU allowlist), `categories.rs`, `move_executor.rs` (tek segment dosya adı + `root_path` kapsama + hedef korumalı yol doğrulaması, 2 aşamalı undo/redo, `EXDEV`/`ENOSPC`/kilit kurtarma), `folder_organizer.rs` (5 mod, korumalı alt klasör, maks 2 gözcü).
  - Temizlik ve disk: `cleaner/{mod,types,actions,definitions,worker}.rs` (14 kategori, 7 komut, `UserTemp`/`WindowsTemp` için varsayılan 1 saat tampon + opt-in `includeRecentTemp`, `trash_items_resilient` kilitli kardeş dayanıklı geri dönüşüm, derin/salt-okunur `%TEMP%` + boş alt klasör temizliği, `rusqlite` `VACUUM`, Shred, özel `cleaners/*.json`), `disk_analyzer.rs` (Rayon 3 aşamalı SHA-256, `clean_analyzed_files`, eski `node_modules`).
  - Uygulama ve sistem: `apps.rs` (`UserAssist`/çalışan süreç/`iconPath` eşleştirme), `leftover_scanner.rs` (`Boot`/`Recovery`/`EFI`/`.git`/UNC engelli kurulum dizini doğrulaması), `winget.rs`, `health.rs` (60+ gün yanlış pozitif korumalı), `usage.rs`, `uptime.rs`.
  - Masaüstü ve güncelleme: `group_layout.rs`, `groups/{mod,helpers,security,profiles}.rs` (`desktop-vault/`, 5 dosya / 1 todo / 1 weather, fail-closed parola doğrulaması, kanonik yol anahtarı + kilitsiz öğe üyelik kontrolü), `updater.rs` (SemVer kanal ayrımı, 4 parçalı APPX, fail-closed Ed25519 `SHA256SUMS.txt.sig` doğrulaması + PE + `SHA256SUMS.txt`, Store 10.2.5).
- **`crates/kapsul-win32/src/`:**
  - Overlay ve masaüstü: `overlay_bridge.rs` (`WS_POPUP`, `install_overlay_chrome_guard`, DWM kenarlık/geçiş bastırma, `SWP_ASYNCWINDOWPOS`/`ShowWindowAsync`, zero-COM work-area, coalescing repin worker, attach hata temizliği + detach owner sıfırlama), `desktop_icons.rs` (STA COM `IFolderView2`, 5 sn timeout), `wallpaper.rs`, `system_icons.rs` (`SHOpenFolderAndSelectItems` COM gösterim, `ERROR_MORE_DATA` dayanıklı okuma), `context_menu.rs`.
  - Uygulama ve kullanım: `app_scanner.rs`, `icon_extractor.rs` (Fast PNG, 600 LRU), `app_uninstaller.rs` (`SEE_MASK_DOENVSUBST`), `startup.rs` (`REG_EXPAND_SZ` açılımı + traversal korumalı + `reconcile_auto_launch_on_startup_win32`), `window_activator.rs`, `usage_monitor.rs` (UWP `CoreWindow` PID, `UserAssist`, PDH GPU), `power_events.rs` (gizli üst seviye `WS_POPUP` ile `WM_POWERBROADCAST`, `WTS`, `WM_DISPLAYCHANGE`/`WM_DPICHANGED`/`SPI_SETWORKAREA`, `GlobalHotkeyListener` `Alt+Space`, atomik HWND + thread join kapanışı, `install_frameless_sysmenu_guard`).
  - Sistem ve dosya: `notifications.rs` (`Shell_NotifyIconW` `NIF_INFO`), `paths.rs` (paylaşımlı `expand_windows_env_vars`), `shell_links.rs` (COM `IShellLinkW`, AUMID), `store_identity.rs` (MSIX, `ShellExecuteW`), `system_info.rs`, `file_ops.rs` (`resolve_long_path_win32`, `SHFileOperationW` reddetme raporlu, `MoveFileExW`), `registry_cleaner.rs`, `process_list.rs`.
- **`src-tauri/src/`:** `main.rs`, `lib.rs`, `state.rs` (`ActiveJobGuard`, `verified_install_locations`), `tray.rs` (6 dilli tepsi), `windows.rs` (30 sn idle WebView2 yok etme, `--autostart`, `--spike`, `--apply-portable-update`), `ipc/{apps,cleaner,desktop,folder,updater}.rs` (katalog/üyelik doğrulamalı IPC), `services/{anti_scramble,desktop_watcher,folder_watcher,updater,uptime_service,usage_service,weather,winget}.rs` (`DesktopWatchSuspendGuard` RAII, atomik `Installing` kilidi + `%LOCALAPPDATA%\kapsul-desk\updates` önbelleği).
- **`shared/`:** `types.ts`, `kapsulApi.ts`, `categories.ts`, `groupAppearance.ts`, `groupLayoutEngine.ts`, `groupTemplates.ts`, `appHelpers.ts`, `wingetMatch.ts`.
- **`src/`:** `App.tsx` (lazy-loaded sekmeler/modallar), `bridge/kapsulBridge.ts` (`window.kapsul`, 25 ad alanı + pencere hedefli `onDragDropEvent`), 27 bileşen (`src/components/`), `i18n/` (`en`, `tr`, `de`, `es`, `fr`, `pt`), `styles/index.css`, `utils/format.ts`.
- **Testler:** `118` test (`106` Rust: 85 `kapsul-core` [incl. `proptest` fuzzing, rollback, `v1.9.18` scrypt vault, Ed25519 E2E, gruplar arası DnD, `pull_system_icons`, traversal/root-escape, kanonik kasa ve `usage` geçmiş koruması] + 19 `kapsul-win32` + 2 `kapsul-desk`; `12` Vitest: 9 `core.test.ts` + 3 `bridge.test.ts`).

## Veri Modeli (`%APPDATA%\kapsul-desk\kapsul-state\state.json`)
- `settings: AppSettings` — dil (varsayılan `en`), tema (`dark|light|system`), izleyiciler, anti-scramble, grup ve uptime ayarları, `autoCheckUpdates` (varsayılan `false`), `updateCheckPrompted`, `onboardingCompleted`.
- `desktopGroups: DesktopGroupWindow[]` — tür (`files|todo|weather`), konum/boyut, görünüm alanları, öğeler, görevler, hava ayarı, `scrypt` parola/kurtarma hash'leri (renderer'a gönderilmez).
- `savedGroupProfiles`, `customFolderRules`, `categoryOverrides`, `favoriteAppIds`, `palettePinnedApps`, `history: HistoryTransaction[]`.
- `savedZoneProfiles` & `zoneSnapshots` — **Bölgeler (Zones)** arayüz, tepsi, komut paleti ve turdan kaldırıldı; eski `state.json`/yedek uyumluluğu için şema ve backend uçları korundu.

## IPC Yüzeyi (`window.kapsul` — 25 Ad Alanı, 134 Üretim Komutu)
- **Pencere, Sistem & Hakkında:** `window` (`minimize`, `maximize`, `close`, `isMaximized`), `system` (`getTelemetry`, `openExternal`), `about` (`getInfo`, `exportDiagnostics`).
- **Uygulamalar & Sistem İzleme:** `apps` (9 komut), `winget` (5 + `winget:progress`), `startup` (5), `usage` (3), `health` (`getSummary`), `uptime` (2 + `onNotify`).
- **Masaüstü & Gruplar:** `groups` (31+ komut, fire-and-forget `syncRegions`/`setInteractiveMode`/`setFocusable`/`sendToBottom`, `openCustomize`/`takePendingCustomize`/`pickFiles`, events `changed`/`open-customize`/`wallpaper-changed`/`wallpaper-info-changed`), `desktop` (3), `zones` (geriye uyumlu 11 komut), `autowatch` (1), `antiscramble` (2).
- **Klasör, Geçmiş & Temizlik:** `folder` (7), `subfolder` (6), `history` (3), `actions` (3), `junk` (3 + `junk:progress`), `disk` (4).
- **Ayarlar, Yedek & Güncelleyici:** `palette` (3), `settings` (6), `folderwatch` (1), `backup` (`exportJson`, `importJson`), `updater` (6 + `updater:state`).

## Dış HTTP Uç Noktaları (İsteğe Bağlı, Telemetri Yok)
- **GitHub Releases (varsayılan kapalı):** `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ onaylı indirme, `SHA256SUMS.txt` ve Ed25519 `SHA256SUMS.txt.sig`).
- **Store DisplayCatalog (yalnızca Store sürümü, Policy 10.2.5):** `displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...`.
- **Hava Durumu (yalnızca widget ekliyse, manuel şehir varsayılan):** `geocoding-api.open-meteo.com`, `api.open-meteo.com`; `ipwho.is` / `get.geojs.io` yalnızca `autoLocationConsent: true` iken.
- **WinGet CLI (yalnızca kullanıcı tıklayınca):** yerel `winget.exe` kaynakları.
