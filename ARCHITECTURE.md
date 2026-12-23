# ARCHITECTURE.md — Kapsül Mimari Haritası

## Klasör Ağacı
```text
kapsul-desk/
├─ electron/
│  ├─ main.ts                 # Pencere yaşam döngüsü, Tray, IPC kayıtları, AUMID
│  ├─ preload.ts              # contextBridge -> window.kapsul API tanımı
│  └─ services/               # 43 modül:
│     ├─ Masaüstü & Gruplar: desktopGroupManager, desktopWindowBridge, desktopContextMenu,
│     │                      desktopZoneEngine, desktopOrganizer, desktopWatcher, zonePlanner,
│     │                      wallpaperService, systemDesktopIcons, antiScrambleGuard, weatherService
│     ├─ Uygulama & Sistem:  appScanner, appUninstaller, leftoverScanner, wingetUpdater,
│     │                      startupManager, usageTracker, pcHealthService, systemInfo,
│     │                      autoLaunchService, windowActivator, windowIconService, iconService, uptimeNotifier
│     ├─ Dosya & Temizlik:   folderOrganizer, folderWatcher, subfolderManager, moveExecutor,
│     │                      junkCleaner (facade), cleaner/{cleanerTypes, cleanerSafety, cleanerActions,
│     │                      cleanerDefinitions, cleanerWorker}, diskAnalyzer, categorizer, shortcutResolver
│     └─ Çekirdek:           storageService, backupService, diagnosticsService, undoRedoManager,
│                            appUpdater, windowsPaths
├─ shared/                    # types.ts, categories.ts, groupAppearance.ts, groupLayoutEngine.ts,
│                             # groupTemplates.ts, zonePatterns.ts, appHelpers.ts, wingetMatch.ts
├─ src/
│  ├─ App.tsx                 # Ana sekme yönlendirme, global Ctrl+Z/Y, toast, tur
│  ├─ bridge/kapsulBridge.ts  # Tauri v2 window.kapsul adaptörü (25 ad alanı, sıfır bileşen değişikliği)
│  ├─ components/             # 27 React bileşeni (HomeHub, TitleBar, FloatingDock, DiskRail,
│  │                          # DesktopView, DesktopGroupsStudio, DesktopOverlayApp,
│  │                          # DesktopGroupWidgets, GroupHeaderIconGlyph, DesktopZonesStudio,
│  │                          # LiveDesktopPreview, AppsView, CleanerView, StartupView, UsageView,
│  │                          # FolderOrganizerView, SubfolderManagerPanel, SettingsView, AboutView,
│  │                          # CommandPalette, FirstRunSetupModal, OnboardingTour, ConfirmModal...)
│  ├─ i18n/                   # index.tsx, types.ts, locales/{de,es,fr,pt}.ts
│  ├─ styles/index.css        # Tek merkezli Dark/Light monokrom tasarım sistemi
│  └─ utils/format.ts         # Boyut, süre, tarih ve Türkçe güvenli arama
├─ build/                     # icon.ico, icon.png, installer.nsh, appx/appxmanifest.xml, store-assets/
├─ Cargo.toml                 # [feat/rust-migration] Rust workspace kökü (v2.0.0-alpha)
├─ crates/
│  ├─ kapsul-core/            # OS-bağımsız çekirdek: types.rs (1:1 shared/types.ts + DPI scaling), storage.rs (atomik state.json), crypto.rs (Node scrypt golden-compat), backup.rs (JSON yedek doğrulama), diagnostics.rs (PII-free), undo_redo.rs (global Ctrl+Z/Y yığını)
│  └─ kapsul-win32/           # Saf Win32/COM katmanı (0 PowerShell/C#): overlay_bridge.rs (SetWindowRgn/WinEventHook/HWND_BOTTOM), desktop_icons.rs (STA COM IFolderView2), paths.rs (SHGetKnownFolderPath), store_identity.rs (MSIX GetCurrentPackageFullName + AUMID), system_info.rs (15sn önbellekli GetDiskFreeSpaceExW/RAM/ekranlar)
├─ src-tauri/                 # Tauri v2 host (Evergreen Bootstrapper, AUMID, single-instance, 6-dilli Tray, 30sn idle WebView2 yok etme, --autostart, --spike, Faz 1 IPC: window/system/settings/palette/actions/backup/about)
├─ .ai/                       # GEMINI.md, STATE.md, skills/ (yapay zekâ çalışma dosyaları)
├─ scripts/store-publish.mjs  # Partner Center paket yayınlama yardımcısı
└─ tests/                     # core.test.ts (87) + destructive.fs.test.ts (6) + adversarial.test.ts (6) + bridge.test.ts (2) = 101 Vitest + 20 Rust test
```

## Veri Modelleri (`state.json` + `shared/types.ts`)
- `PersistedUserData` (`%APPDATA%\kapsul-desk\kapsul-state\state.json`, atomik yazım):
  - `settings: AppSettings` — dil (`en|tr|de|es|fr|pt`, varsayılan `en`), tema (`dark|light|system`), oto-izleyiciler, anti-scramble, grup ayarları, PC çalışma süresi bildirimleri, `onboardingCompleted`, `updateCheckPrompted`, `autoCheckUpdates` (varsayılan `false`, ilk açılışta sorulur).
  - `desktopGroups: DesktopGroupWindow[]` — konum/boyut, tür (`files|todo|weather`), renk/opaklık/bulanıklık ve gelişmiş görünüm ayarları (`surfaceTheme`, `blurStrength`, `cornerRadius`, `borderStyle`, `shadowStyle`, `headerStyle`, `titleAlign`, `headerIcon`, `showItemCount`, `viewMode`, `iconSize`, `labelLines`, `sortOrder`), öğeler (`DesktopGroupItem[]`), görevler (`DesktopTodoItem[]`), hava yapılandırması, `scrypt` şifre + kurtarma hash'leri (renderer'a asla gönderilmez).
  - `savedGroupProfiles: NamedDesktopGroupProfile[]` & `savedZoneProfiles: NamedZoneProfile[]`
  - `customFolderRules: CustomFolderRule[]` — uzantı, glob/regex ad kalıbı, yaş (gün), boyut (MB).
  - `categoryOverrides`, `favoriteAppIds`, `palettePinnedApps`, `history: HistoryTransaction[]`, `zoneSnapshots: DesktopZoneSnapshot[]`.

## Temel IPC Kanalları (`window.kapsul`)
- **Pencere & Sistem:** `window:{minimize,maximize,close,isMaximized}` · `system:{getTelemetry,openExternal}` · `about:{getInfo,exportDiagnostics}`
- **Uygulamalar & WinGet:** `apps:{scan,getIcons,launch,openFolder,setCategory,toggleFavorite,uninstall,scanLeftovers,cleanLeftovers}` · `winget:{availability,check,upgrade,upgradeAll,cancel}` (+ `winget:progress` event)
- **Masaüstü Grupları & Widget:** `groups:{getState,create,update,applyStyleToAll,delete,refresh,addItems,addSystemIcons,removeItem,dropOutToDesktop,moveItem,restoreAll,setPassword,recoverPassword,emergencyResetLegacy,removePassword,unlock,lock,applyTemplate,listProfiles,saveProfile,deleteProfile,applyProfile,todoAdd,todoToggle,todoDelete,weatherUpdateConfig,weatherFetch,weatherSearchCities,getWallpaper,getWallpaperInfo,openItem,showItemInFolder}` · send: `groups:{syncRegions,setInteractiveMode,setFocusable,sendToBottom}` · events: `groups:{changed,wallpaper-changed,wallpaper-info-changed}`
- **Bölgeler & Masaüstü:** `zones:{readState,plan,apply,snapshots,getActiveProfile,listProfiles,saveProfile,deleteProfile,applyProfile,restore,pickImage}` · `desktop:{analyze,plan,apply}`
- **Klasör & Geçmiş:** `folder:{pick,stats,plan,apply,getRules,saveRules,openPath}` · `subfolder:{list,previewBulkRename,renameBatch,create,move,autoGroupPlan}` · `history:{list,undo,redo}` · `actions:{status,undo,redo}`
- **Temizlik & Disk:** `junk:{scan,cancel,clean}` (`trash|permanent|shred`, whitelist, reboot erteleme + `junk:progress` event) · `disk:{analyze,trashFiles,scanNodeModules,cleanNodeModules}`
- **Başlangıç, Sağlık & Ayarlar:** `startup:{list,toggle,add,remove,pickExe}` · `usage:{snapshot,sampleNow,reset}` · `health:getSummary` · `palette:{getPinnedApps,savePinnedApps}` · `settings:{get,update,getAutoLaunchStatus,openDataDir,resetOverrides,clearHistory}` · `uptime:{status,test}` · `backup:{exportJson,importJson}` · `updater:{getState,check,download,cancel,install,skip}`

## Dış HTTP Uç Noktaları & Ağ Erişimi (İsteğe Bağlı, Varsayılan Kapalı, Telemetri Yok)
- **GitHub Releases (İlk kurulumda kullanıcı onayına bağlı, varsayılan kapalı):** `GET https://api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ kullanıcı onaylı kurulum indirmesi & `SHA256SUMS.txt` doğrulama)
- **Microsoft Store DisplayCatalog (Yalnızca Store sürümünde, bildirim-odaklı / Policy 10.2.5 uyumlu):** `GET https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...` (asla Store dışından indirmez/kurmaz)
- **Hava Durumu Widget (Yalnızca widget ekliyse; varsayılan manuel şehir):** `GET https://geocoding-api.open-meteo.com/v1/search`, `GET https://api.open-meteo.com/v1/forecast`; `GET https://ipwho.is/` (yedek `https://get.geojs.io/v1/ip/geo.json`) yalnızca kullanıcı açıkça IP konumu onayı (`autoLocationConsent: true`) verirse çağrılır.
- **WinGet CLI (Yalnızca Uygulamalar sekmesinde kullanıcı tıklayınca):** Yerel `winget.exe` Microsoft WinGet paket kaynaklarına bağlanır.
