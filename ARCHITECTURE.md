# ARCHITECTURE.md — Kapsül Mimari Haritası

## Klasör Ağacı
```text
kapsul-desk/
├─ Cargo.toml                 # Rust workspace kökü (v2.0.1, thin-LTO / opt-level="s" / strip)
├─ crates/
│  ├─ kapsul-core/            # OS-bağımsız çekirdek: types.rs (1:1 shared/types.ts + DPI scaling), storage.rs (metadata-doğrulamalı önbellekli atomik state.json + .corrupt yedekleme), crypto.rs (Node scrypt uyumlu), backup.rs (JSON yedek doğrulama), diagnostics.rs (PII-free, UTF-8 güvenli), undo_redo.rs (global Ctrl+Z/Y yığını), safety.rs (OnceLock korumalı yol + reparse/symlink + CompiledWhitelist + HKCU MRU allowlist + linear-time regex), categories.rs, move_executor.rs (2 aşamalı undo/redo + EXDEV/ENOSPC/kilit kurtarma), folder_organizer.rs (5 modlu düzenleyici + korumalı alt klasör + 2 klasör sınırı), cleaner/{types,actions,definitions,worker} (14 kategori, 7 komut, rusqlite VACUUM, Shred, özel cleaners/*.json), disk_analyzer.rs (Rayon 3 aşamalı SHA-256 + O(N) top-150 örnekleme + clean_analyzed_files trash/permanent + stale node_modules), apps.rs (icon_path/core-token/UserAssist/running-process eşleştirme), leftover_scanner.rs, winget.rs, health.rs (60+ gün yanlış pozitif korumalı sağlık özeti), usage.rs, uptime.rs, group_layout.rs, groups.rs, updater.rs (Semver + ön sürüm kanalı + 4 parçalı APPX eşleme + Store 10.2.5 + PE/SHA256SUMS doğrulama)
│  └─ kapsul-win32/           # Saf Win32/COM/WinRT katmanı (0 PowerShell/C#/reg.exe/tasklist): overlay_bridge.rs (kilitlenmesiz SWP_ASYNCWINDOWPOS/ShowWindowAsync + zero-COM get_primary_monitor_work_area + coalescing repin worker), desktop_icons.rs (STA COM IFolderView2 + 5sn timeout), notifications.rs (Shell_NotifyIconW NIF_INFO native Windows 10/11 bildirimleri), paths.rs (OnceLock SHGetKnownFolderPath), shell_links.rs (COM IShellLinkW/IPersistFile toplu çözümleyici + Start Menu AUMID), store_identity.rs (birleşik kurulum modu + MSIX + ShellExecuteW + PID bekleme), system_info.rs, file_ops.rs, registry_cleaner.rs, process_list.rs, app_scanner.rs, icon_extractor.rs (toplu .lnk + Fast PNG + 600 LRU), app_uninstaller.rs, startup.rs (traversal korumalı + açılışta reconcile_auto_launch_on_startup_win32), window_activator.rs, usage_monitor.rs (UWP CoreWindow PID + UserAssist okuyucu + running process listesi + PDH GPU), power_events.rs (WM_POWERBROADCAST + WTS + WM_DISPLAYCHANGE/WM_DPICHANGED/SPI_SETWORKAREA + GlobalHotkeyListener Alt+Space + install_frameless_sysmenu_guard), wallpaper.rs, system_icons.rs, context_menu.rs
├─ src-tauri/                 # Tauri v2 host (strict CSP, Evergreen Bootstrapper, saf Rust --apply-portable-update, single-instance + sağ tık CLI bayrakları, 6-dilli Tray, 30sn idle WebView2 yok etme, --autostart, --spike, always-on DisplayChangeListener, ActiveJobGuard, Condvar DesktopAutoWatcher, services/*, 25 IPC ad alanı)
├─ shared/                    # types.ts, kapsulApi.ts, categories.ts, groupAppearance.ts, groupLayoutEngine.ts,
│                             # groupTemplates.ts, zonePatterns.ts, appHelpers.ts, wingetMatch.ts
├─ src/
│  ├─ App.tsx                 # Lazy-loaded sekme/modal yönlendirme, groups:open-customize, global Ctrl+Z/Y, toast, tur
│  ├─ bridge/kapsulBridge.ts  # Tauri v2 window.kapsul köprüsü (25 ad alanı + native tauri://drag-drop)
│  ├─ components/             # 27 React bileşeni (SystemIconGlyph, HomeHub, TitleBar, FloatingDock, DiskRail,
│  │                          # DesktopView, DesktopGroupsStudio, DesktopOverlayApp,
│  │                          # DesktopGroupWidgets, GroupHeaderIconGlyph, LiveDesktopPreview,
│  │                          # AppsView, CleanerView, StartupView, UsageView, FolderOrganizerView,
│  │                          # SubfolderManagerPanel, SettingsView, AboutView, CommandPalette,
│  │                          # FirstRunSetupModal, OnboardingTour, ConfirmModal...)
│  ├─ i18n/                   # index.tsx, localeTag.ts, types.ts, locales/{de,es,fr,pt}.ts
│  ├─ styles/index.css        # Tek merkezli Dark/Light monokrom tasarım sistemi
│  └─ utils/format.ts         # Boyut, süre, tarih ve Türkçe güvenli arama
├─ build/                     # icon.ico, icon.png, installer.nsh, appx/appxmanifest.xml, store-assets/
├─ .ai/                       # GEMINI.md, STATE.md, skills/ (yapay zekâ çalışma dosyaları)
├─ scripts/                   # store-publish.mjs, build-msix.ps1 (MakeAppx), build-release.ps1 (Portable + NSIS + Store APPX + SHA256SUMS)
└─ tests/                     # core.test.ts + bridge.test.ts (9 Vitest) + 70 Rust workspace testi (toplam 79)
```

## Veri Modelleri (`state.json` + `shared/types.ts` + `kapsul-core::types`)
- `PersistedUserData` (`%APPDATA%\kapsul-desk\kapsul-state\state.json`, atomik yazım):
  - `settings: AppSettings` — dil (`en|tr|de|es|fr|pt`, varsayılan `en`), tema (`dark|light|system`), oto-izleyiciler, anti-scramble, grup ayarları, PC çalışma süresi bildirimleri, `onboardingCompleted`, `updateCheckPrompted`, `autoCheckUpdates` (varsayılan `false`, ilk açılışta sorulur).
  - `desktopGroups: DesktopGroupWindow[]` — konum/boyut, tür (`files|todo|weather`), renk/opaklık/bulanıklık ve gelişmiş görünüm ayarları (`surfaceTheme`, `blurStrength`, `cornerRadius`, `borderStyle`, `shadowStyle`, `headerStyle`, `titleAlign`, `headerIcon`, `showItemCount`, `viewMode`, `iconSize`, `labelLines`, `sortOrder`), öğeler (`DesktopGroupItem[]`), görevler (`DesktopTodoItem[]`), hava yapılandırması, `scrypt` şifre + kurtarma hash'leri (renderer'a asla gönderilmez).
  - `savedGroupProfiles: NamedDesktopGroupProfile[]` & `savedZoneProfiles: NamedZoneProfile[]`
  - `customFolderRules: CustomFolderRule[]` — uzantı, glob/regex ad kalıbı, yaş (gün), boyut (MB).
  - `categoryOverrides`, `favoriteAppIds`, `palettePinnedApps`, `history: HistoryTransaction[]`, `zoneSnapshots: DesktopZoneSnapshot[]`.

## Temel IPC Kanalları (`window.kapsul` → Tauri v2 `#[tauri::command]`)
- **Pencere & Sistem:** `window:{minimize,maximize,close,isMaximized}` · `system:{getTelemetry,openExternal}` · `about:{getInfo,exportDiagnostics}`
- **Uygulamalar & WinGet:** `apps:{scan,getIcons,launch,openFolder,setCategory,toggleFavorite,uninstall,scanLeftovers,cleanLeftovers}` · `winget:{availability,check,upgrade,upgradeAll,cancel}` (+ `winget:progress` event)
- **Masaüstü Grupları & Widget:** `groups:{getState,create,update,applyStyleToAll,delete,refresh,addItems,addSystemIcons,removeItem,dropOutToDesktop,moveItem,restoreAll,setPassword,recoverPassword,emergencyResetLegacy,removePassword,unlock,lock,applyTemplate,listProfiles,saveProfile,deleteProfile,applyProfile,todoAdd,todoToggle,todoDelete,weatherUpdateConfig,weatherFetch,weatherSearchCities,getWallpaper,getWallpaperInfo,openItem,showItemInFolder,openCustomize,takePendingCustomize,pickFiles}` · fire-and-forget: `groups:{syncRegions,setInteractiveMode,setFocusable,sendToBottom}` · events: `groups:{changed,open-customize,wallpaper-changed,wallpaper-info-changed}`
- **Bölgeler & Masaüstü:** `zones:{readState,plan,apply,snapshots,getActiveProfile,listProfiles,saveProfile,deleteProfile,applyProfile,restore,pickImage}` · `desktop:{analyze,plan,apply}`
- **Klasör & Geçmiş:** `folder:{pick,stats,plan,apply,getRules,saveRules,openPath}` · `subfolder:{list,previewBulkRename,renameBatch,create,move,autoGroupPlan}` · `history:{list,undo,redo}` · `actions:{status,undo,redo}`
- **Temizlik & Disk:** `junk:{scan,cancel,clean}` (`trash|permanent|shred`, whitelist, reboot erteleme + `junk:progress` event) · `disk:{analyze,trashFiles,scanNodeModules,cleanNodeModules}`
- **Başlangıç, Sağlık & Ayarlar:** `startup:{list,toggle,add,remove,pickExe}` · `usage:{snapshot,sampleNow,reset}` · `health:getSummary` · `palette:{getPinnedApps,savePinnedApps}` · `settings:{get,update,getAutoLaunchStatus,openDataDir,resetOverrides,clearHistory}` · `uptime:{status,test}` · `backup:{exportJson,importJson}` · `updater:{getState,check,download,cancel,install,skip}`

## Dış HTTP Uç Noktaları & Ağ Erişimi (İsteğe Bağlı, Varsayılan Kapalı, Telemetri Yok)
- **GitHub Releases (İlk kurulumda kullanıcı onayına bağlı, varsayılan kapalı):** `GET https://api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ kullanıcı onaylı kurulum indirmesi & `SHA256SUMS.txt` doğrulama)
- **Microsoft Store DisplayCatalog (Yalnızca Store sürümünde, bildirim-odaklı / Policy 10.2.5 uyumlu):** `GET https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...` (asla Store dışından indirmez/kurmaz)
- **Hava Durumu Widget (Yalnızca widget ekliyse; varsayılan manuel şehir):** `GET https://geocoding-api.open-meteo.com/v1/search`, `GET https://api.open-meteo.com/v1/forecast`; `GET https://ipwho.is/` (yedek `https://get.geojs.io/v1/ip/geo.json`) yalnızca kullanıcı açıkça IP konumu onayı (`autoLocationConsent: true`) verirse çağrılır.
- **WinGet CLI (Yalnızca Uygulamalar sekmesinde kullanıcı tıklayınca):** Yerel `winget.exe` Microsoft WinGet paket kaynaklarına bağlanır.
