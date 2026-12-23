# RUST_PLAN.md — Kapsül (`kapsul-desk`) Rust Geçiş Planı

> **Hedef:** Mevcut `kapsul-desk` (`v1.9.18`, Electron 45 + React 19) projesinin **arayüzünü, tasarım dilini, 6 dil desteğini, kullanıcı verisini (`state.json` / `vault/`) ve tüm özelliklerini %100 koruyarak** arka uç ve sistem katmanını tamamen **Rust + Tauri v2 + Native Win32** mimarisine geçirmek.
> **Güvenlik Ağı:** Tam geçmiş (tüm branch + 22 tag + gitignored Store varlıkları) private `suleymanibis/kapsul-desk-backup` reposunda yedeklidir.

---

## 1. Stratejik Mimari Karar: Neden Tauri v2 + Native Rust?

### Seçenek Karşılaştırması

| Kriter | **Seçilen: Tauri v2 (Rust + WebView2) + Mevcut React 19 UI** | Saf Rust UI (`egui` / `iced` / `Slint` / `GPUI`) |
| --- | --- | --- |
| **Arayüz & Tasarım Dili** | 27 React bileşeni, `src/styles/index.css` monokrom tema, 6 dil i18n, `DesktopOverlayApp`, `OnboardingTour`, `CommandPalette` **birebir korunur** | Tüm 27 ekran, buzlu cam önizleme, sürükle-bırak ızgarası, klavye erişilebilirliği ve 6 dil UI sıfırdan yazılır |
| **Windows Sistem Katmanı** | 43 Electron/Node servisi + tüm PowerShell 5.1 ve runtime C# DLL çağrıları **%100 native Rust (`windows` crate)** olur | Aynı native Rust katmanı |
| **Paket Boyutu** | ~90–120 MB (Electron) → **~6–12 MB** (WebView2 Windows 10/11'de yerleşik) | ~4–8 MB |
| **Boşta RAM** | ~51–200 MB → **~15–35 MB** (tepsi modunda WebView2 serbest bırakılınca **~5–10 MB**) | ~8–20 MB |
| **Soğuk Açılış** | ~1.0 sn → **<300 ms** | ~150 ms |
| **AV / Defender SmartScreen** | Runtime `powershell.exe` + dinamik C# derleme (`kapsul-fg-v1.dll`) kalktığı için yanlış pozitifler ciddi biçimde azalır | Aynı avantaj |
| **Geçiş Riski & Süre** | Düşük-Orta; Strangler Fig modeliyle adım adım doğrulanabilir | Çok yüksek; UI regresyon riski ve aylar süren yeniden yazım |

**Karar:** Frontend (`src/`, `shared/` tipleri ve `src/styles/index.css`) **sıfır görsel değişiklikle** korunur. Tüm `electron/` katmanı (main process, preload, 43 servis, PowerShell/C# yardımcıları) **Cargo workspace içindeki native Rust crate'lerine** taşınır ve **Tauri v2** üzerinden mevcut `window.kapsul` sözleşmesiyle bağlanır.

---

## 2. Kırmızı Çizgiler & Korunacak Sözleşmeler (`DECISIONS.md` Uyumu)

Geçiş boyunca aşağıdaki kurallar tartışmasız olarak korunur:

1. **Tasarım & UX:**
   - Monokrom Dark (`#070708` / `#FFFFFF`) ve karşılığı Light tema korunur; neon parıltı ve rubber-band overscroll eklenmez.
   - Ana menü (kare simgeli deck) + alt `FloatingDock` + sol daraltılabilir `DiskRail` düzeni değişmez.
   - Tüm 6 dil (`en`, `tr`, `de`, `es`, `fr`, `pt`, varsayılan `en`) ve `getLocaleTag(lang)` yerel sıralama/biçimlendirme korunur.
2. **Kullanıcı Verisi %100 Geriye Dönük Uyumluluk:**
   - `%APPDATA%\kapsul-desk\kapsul-state\state.json` atomik yazım (`state.json.tmp` → `fsync` → rename) ve şema alan adları (`camelCase`) birebir aynı kalır.
   - `vault/` masaüstü kasa dizini ve `originalPath` geri yükleme mantığı değişmez.
   - Gizli grupların `scrypt` parola hash'leri, tuz formatı, tek seferlik kurtarma anahtarı (`KPS-XXXX-XXXX-XXXX`) ve güvenlik sorusu hash'leri mevcut Electron sürümleriyle **çift yönlü uyumlu** olur; hash'ler asla frontend'e gönderilmez.
   - Özel grup/bölge profilleri, özel temizleyici kuralları (`%APPDATA%\kapsul-desk\cleaners\*.json`) ve taşınabilir JSON yedekleri sorunsuz içe/dışa aktarılır.
3. **Sınırlar & Performans Disiplini:**
   - Dosya grubu maks `5`, Yapılacaklar widgetı maks `1`, Hava Durumu widgetı maks `1`, Klasör Oto-Gözcüsü maks `2`.
   - `--autostart` ile tepside açılışta ana pencere WebView2 hiç oluşturulmaz.
   - Ana pencere tepsiye kapatıldığında aktif temizlik/WinGet işi yoksa 30 sn sonra WebView2 penceresi yok edilerek RAM ~5–10 MB seviyesine indirilir; açıldığında anında yeniden yaratılır.
   - `usageTracker` arka planda GPU sayacı çalıştırmaz (yalnızca Kullanım sekmesi açıkken), uyku/kilit olaylarında (`WM_POWERBROADCAST` + `WTSRegisterSessionNotification`) tamamen duraklar.
4. **Güvenlik, Gizlilik & Store Politikası 10.2.5:**
   - Sıfır telemetri, hesap yok, reklam yok.
   - Başlangıç güncelleme kontrolü varsayılan kapalı (`autoCheckUpdates: false`); Hava Durumu varsayılan manuel şehir (`autoLocationConsent: false`).
   - Microsoft Store kimliği (`SuleymanIbis.Kapsl`, `CN=05ADAFF0-D3E1-4A6B-8530-E6143C840426`, `runFullTrust`) ve Politika 10.2.5 (bildirim-odaklı DisplayCatalog, asla GitHub fallback veya Store dışı indirme yok) korunur.
   - Temizleyici varsayılan modu daima `Geri Dönüşüm Kutusu`; `sqlite-vacuum` Gelişmiş bölümünde varsayılan kapalı; SSD Shred TRIM/wear-leveling uyarısı korunur; `isProtectedPath` / `isProtectedRegistryPath` / symlink-junction korumaları aynen (daha da sertleştirilerek) taşınır.
5. **Windows Görev Çubuğu İkonu & AUMID:**
   - Dev: `com.kapsul.desk.dev`, Kurulu: `com.kapsul.desk`, Store MSIX (`GetCurrentPackageFullName` tespitli): dokunulmaz.
   - Cross-process `WM_SETICON` kullanılmaz; in-process `build/icon.ico` + COM `IShellLinkW` & `IPropertyStore` ile Start Menu `Kapsul.lnk` AUMID eşitlemesi yapılır.

---

## 3. Hedef Klasör & Cargo Workspace Mimarisi

```text
kapsul-desk/
├─ Cargo.toml                     # Cargo Workspace kökü
├─ crates/
│  ├─ kapsul-core/                # Saf iş mantığı (OS-bağımsız, yüksek test kapsamı)
│  │  └─ src/
│  │     ├─ types.rs              # shared/types.ts ile 1:1 Serde (camelCase) modeller
│  │     ├─ storage.rs            # Atomik state.json, yedekleme, şema göçü
│  │     ├─ crypto.rs             # scrypt parola/kurtarma (Node crypto.scrypt uyumlu)
│  │     ├─ categories.rs         # Dosya/uygulama kategorizasyon & glob/regex kuralları
│  │     ├─ group_layout.rs       # 24px ızgara, elastik kaydırma, şablonlar, görünüm
│  │     ├─ undo_redo.rs          # Global işlem yığını + 2 aşamalı moveExecutor planlayıcı
│  │     ├─ cleaner/              # Deklaratif temizlik motoru (safety, defs, actions, worker)
│  │     ├─ disk_analyzer.rs      # Rayon 3 aşamalı SHA-256 çift/büyük dosya + node_modules
│  │     ├─ folder_organizer.rs   # Klasör düzenleme + alt klasör toplu yeniden adlandırma
│  │     └─ diagnostics.rs        # PII içermeyen teşhis JSON üretici
│  └─ kapsul-win32/               # Sıfır PowerShell, sıfır runtime C# — saf Win32/COM katmanı
│     └─ src/
│        ├─ overlay_bridge.rs     # HWND_BOTTOM, SetWindowRgn (CreateRoundRectRgn), Z-order, DPI
│        ├─ desktop_icons.rs      # Dedicated STA COM IFolderView2 (ikon okuma/yerleştirme)
│        ├─ wallpaper.rs          # TranscodedWallpaper / Registry / Solid Color + canlı izleyici
│        ├─ shell_links.rs        # COM IShellLinkW + .lnk çözümleyici + Start Menu AUMID
│        ├─ context_menu.rs       # HKCU DesktopBackground\Shell\KapsulMenu
│        ├─ system_icons.rs       # Masaüstü sistem ikonları (Bu Bilgisayar, Çöp Kutusu vb.)
│        ├─ app_scanner.rs        # Uninstall Registry + Start Menu + UWP/Appx + 30sn önbellek
│        ├─ icon_extractor.rs     # SHGetFileInfoW / IImageList -> bellek içi PNG + LRU cache
│        ├─ startup.rs            # HKCU/HKLM Run, StartupApproved, Startup klasörü, Görev Zamanlayıcı
│        ├─ usage_monitor.rs      # GetForegroundWindow + GetWindowThreadProcessId + isteğe bağlı PDH GPU
│        ├─ power_events.rs       # WM_POWERBROADCAST + WTSRegisterSessionNotification
│        ├─ system_info.rs        # GetDiskFreeSpaceExW, GlobalMemoryStatusEx, GetTickCount64
│        ├─ file_ops.rs           # IFileOperation (Trash), MoveFileExW (Reboot), Reparse/Junction
│        ├─ registry_cleaner.rs   # Varsayılan-red HKCU MRU izin listeli Registry temizleyici
│        ├─ window_activator.rs   # Mevcut pencereyi öne getirme / odaklama
│        └─ store_identity.rs     # GetCurrentPackageFullName (MSIX algılama)
├─ src-tauri/                     # Tauri v2 host uygulaması
│  ├─ Cargo.toml
│  ├─ tauri.conf.json             # Ana pencere + #overlay yapılandırması, bundle, CSP
│  ├─ capabilities/               # En az yetkili Tauri v2 ACL izinleri
│  └─ src/
│     ├─ main.rs                  # AUMID atama, --autostart, single-instance, Tray, lifecycle
│     ├─ windows.rs               # Ana pencere 30sn idle destroy + #overlay pencere yaşam döngüsü
│     ├─ tray.rs                  # Sistem tepsisi menüsü, profil geçişleri, 6 dil etiketleri
│     ├─ ipc/                     # 24 ad alanına karşılık gelen Tauri #[tauri::command] modülleri
│     └─ services/                # weather, updater (GitHub/Store), winget runner, watchers, uptime
├─ src/                           # MEVCUT React 19 UI (görsel değişiklik YOK)
│  ├─ bridge/kapsulBridge.ts      # Tek adaptör: window.kapsul -> Tauri invoke/listen
│  ├─ components/                 # 27 bileşen aynen korunur
│  ├─ i18n/                       # 6 dil aynen korunur
│  └─ styles/index.css            # Monokrom tasarım sistemi aynen korunur
├─ shared/                        # TS tipleri (geçiş boyunca tek referans kontrat)
└─ build/                         # icon.ico, icon.png, installer.nsh, appx/appxmanifest.xml
```

### Temel Rust Bağımlılıkları (Crate Haritası)

| İhtiyaç | Rust Crate | Kaldırdığı Eski Bağımlılık |
| --- | --- | --- |
| Uygulama kabuğu & IPC | `tauri` v2, `tauri-plugin-single-instance`, `tauri-plugin-dialog`, `tauri-plugin-opener` | `electron` (45), `electron-builder` |
| Win32 / COM / Registry / Shell | `windows` (Microsoft resmi crate) | PowerShell 5.1, `reg.exe`, `tasklist`, `kapsul-fg-v1.dll`, C# `DesktopWindowBridge` |
| Serileştirme & Şema | `serde`, `serde_json` | JS JSON + el yazımı doğrulama |
| Async & İptal Kontrolü | `tokio`, `tokio-util` (`CancellationToken`) | Node event loop + AbortController |
| Paralel CPU/Disk Tarama | `rayon` | Node tek iş parçacıklı walker / worker_threads |
| SQLite `VACUUM` | `rusqlite` (`bundled`) | `node:sqlite` |
| Kriptografi & Hash | `scrypt`, `sha2`, `rand`, `subtle` | Node `crypto` |
| Dosya Sistemi İzleyici | `notify`, `notify-debouncer-mini` | `fs.watch` + polling |
| Desen Eşleştirme (ReDoS-Safe) | `regex` (garantili $O(n)$), `globset` | JS `RegExp` + `isSafeRegexPattern` riski |
| Opt-In HTTP İstemci | `reqwest` (`rustls-tls`, OpenSSL yok) | Node `fetch` / `https` stream |
| Görüntü & İkon İşleme | `image` | `nativeImage` + PowerShell bitmap |
| Geri Dönüşüm Kutusu | Win32 `IFileOperation` (veya `trash`) | Electron `shell.trashItem` |
| INI / JSON Budama | `serde_json`, özel sıralama koruyucu INI parser | JS `cleanerActions` |

---

## 4. 43 Electron Servisinin Birebir Rust Eşleme Matrisi

### A. Masaüstü & Gruplar (12 Modül)

| Electron Servisi | Hedef Rust Modülü | Uygulama Tekniği & İyileştirme | Risk |
| --- | --- | --- | --- |
| `desktopWindowBridge` | `kapsul-win32::overlay_bridge` | Native Win32 `SetWindowRgn` (`CreateRoundRectRgn` + `CombineRgn`), `SetWindowPos(HWND_BOTTOM)`, `WS_EX_TOOLWINDOW`/`WS_EX_NOACTIVATE`; C# DLL tamamen silinir | **Yüksek** |
| `desktopGroupManager` | `kapsul-core` + `src-tauri::ipc::groups` | `vault/` yönetimi, `scrypt` parola/kurtarma, 5 dosya/1 todo/1 weather sınırı, profiller, şablonlar, `Ctrl+Z`/`Ctrl+Y` | **Yüksek** |
| `desktopZoneEngine` | `kapsul-win32::desktop_icons` | Dedicated STA thread üzerinde COM `IShellWindows` → `IFolderView2` (ikon okuma/konumlandırma); 0 PowerShell | **Yüksek** |
| `zonePlanner` | `kapsul-core::group_layout` | Saf deterministik bölge yerleşim matematiği | Düşük |
| `desktopOrganizer` | `kapsul-core::folder_organizer` | Masaüstü dosya analiz/plan/uygulama + `moveExecutor` | Düşük |
| `desktopWatcher` | `src-tauri::services::watchers` | `notify` + ref-counted `suspend()`/`resume()` | Orta |
| `antiScrambleGuard` | `src-tauri::services::anti_scramble` | `WM_DISPLAYCHANGE` / monitör çözünürlük değişimi izleme + `IFolderView2` anlık geri yükleme | Orta |
| `wallpaperService` | `kapsul-win32::wallpaper` | `TranscodedWallpaper` / `HKCU\Control Panel\Desktop\WallPaper` / `Background` (Solid Color) + `RegNotifyChangeKeyValue` olay-tabanlı izleme (polling neredeyse sıfır) | Orta |
| `systemDesktopIcons` | `kapsul-win32::system_icons` | `HideDesktopIcons\NewStartPanel` GUID okuma/yazma + `SHChangeNotify` | Orta |
| `desktopContextMenu` | `kapsul-win32::context_menu` | `HKCU\Software\Classes\DesktopBackground\Shell\KapsulMenu` native Win32 Registry API | Düşük |
| `weatherService` | `src-tauri::services::weather` | `reqwest` (Open-Meteo + yalnızca `autoLocationConsent: true` iken `ipwho.is`/`geojs.io`) | Düşük |

### B. Uygulama & Sistem (13 Modül)

| Electron Servisi | Hedef Rust Modülü | Uygulama Tekniği & İyileştirme | Risk |
| --- | --- | --- | --- |
| `appScanner` | `kapsul-win32::app_scanner` | HKLM/HKCU Uninstall (32+64-bit), Start Menu `.lnk`, WinRT `PackageManager` (UWP/Appx), sistem bileşeni filtresi, 30sn önbellek | Orta |
| `iconService` / `windowIconService` | `kapsul-win32::icon_extractor` + `shell_links` | `SHGetFileInfoW`/`IImageList` ile yerel ikon çıkarımı; COM `IShellLinkW` + 24-byte `PROPVARIANT` `IPropertyStore` ile `Kapsul.lnk` AUMID eşitleme | Orta |
| `appUninstaller` | `src-tauri::ipc::apps` | `UninstallString`/`QuietUninstallString` + `msiexec` ayrıştırma + süreç bitiş bekleyici (`WaitForSingleObject`) + otomatik liste yenileme | Orta |
| `leftoverScanner` | `kapsul-core` + `kapsul-win32` | `%APPDATA%`, `%LOCALAPPDATA%`, `ProgramData`, `HKCU\Software` salt-okunur tarama (asla otomatik silmez) | Düşük |
| `wingetUpdater` | `src-tauri::services::winget` | `tokio::process::Command("winget.exe")` streaming stdout + `winget:progress` event + `CancellationToken` iptali | Orta |
| `startupManager` | `kapsul-win32::startup` | Registry Run/RunOnce + `StartupApproved` binary bayt toggle + Startup klasörü + etki tahmini | Orta |
| `usageTracker` | `kapsul-win32::usage_monitor` + `power_events` | Uyarlanabilir aralık (`10s/20s/45s`), native `GetForegroundWindow`, yalnızca Kullanım sekmesinde PDH/GPU, `WM_POWERBROADCAST` + oturum kilidi duraklatma; `kapsul-fg-v1.dll` silinir | Orta |
| `pcHealthService` | `src-tauri::ipc::health` | Başlangıçta temizlik taraması yapmadan anlık sistem sağlığı özeti | Düşük |
| `systemInfo` | `kapsul-win32::system_info` | Sıfır alt-süreçli `GetDiskFreeSpaceExW` (15sn önbellek), CPU/RAM/süre | Düşük |
| `autoLaunchService` | `kapsul-win32::startup` | `HKCU\...\Run` (`--autostart`) veya MSIX `StartupTask` | Düşük |
| `windowActivator` | `kapsul-win32::window_activator` | `ShowWindow` + `SetForegroundWindow` | Düşük |
| `uptimeNotifier` | `src-tauri::services::uptime` | `GetTickCount64` + WinRT Toast bildirimi (AUMID uyumlu) | Düşük |

### C. Dosya & Temizlik (13 Modül)

| Electron Servisi | Hedef Rust Modülü | Uygulama Tekniği & İyileştirme | Risk |
| --- | --- | --- | --- |
| `junkCleaner` + `cleaner/{Types,Safety,Actions,Definitions,Worker}` | `kapsul-core::cleaner` + `kapsul-win32::{file_ops,registry_cleaner}` | Dry-run / yürütme ayrımı, 7 komut (`delete`, `truncate`, `sqlite-vacuum` via `rusqlite`, `json-prune`, `ini-prune`, `winreg-delete`, `empty-recycle-bin`), 14 kategori, kriptografik Shred (`rand` + zero + `sync_all` + gizli ad), `MoveFileExW` reboot kuyruğu, native `CreateToolhelp32Snapshot` açık uygulama uyarısı (`tasklist` kalkar), `%APPDATA%\kapsul-desk\cleaners\*.json` | **Yüksek** |
| `diskAnalyzer` | `kapsul-core::disk_analyzer` | `rayon` + `walkdir` (symlink takip etmez) ile 3 aşamalı boyut→ilk 4KB→tam SHA-256 + `node_modules` tarama/temizleme | Orta |
| `folderOrganizer` | `kapsul-core::folder_organizer` | Özel kurallar (uzantı, glob/regex, yaş, boyut) + plan/önizleme/uygulama | Düşük |
| `folderWatcher` | `src-tauri::services::watchers` | Maks 2 klasör `notify` izleyici + `.crdownload`/`.part`/`.tmp` yarım indirme atlama | Orta |
| `subfolderManager` | `kapsul-core::folder_organizer` | Alt klasör listeleme, toplu yeniden adlandırma önizleme/uygulama, `create` (`Ctrl+Z` bağlı), taşıma, oto-gruplama | Düşük |
| `moveExecutor` | `kapsul-core::undo_redo` | 2 aşamalı geçici hazırlamalı döngüsel/zincirli ad değişimi, noktalı klasör çakışma koruması, `ENOSPC`/kilit yarım-durum geri alma | **Yüksek** |
| `categorizer` | `kapsul-core::categories` | Uzantı/kalıp sınıflandırma + Türkçe güvenli normalizasyon | Düşük |
| `shortcutResolver` | `kapsul-win32::shell_links` | Native COM `IShellLinkW` ile `.lnk` hedef/ikon çözümleme (kırık kısayol desteği dahil) | Orta |

### D. Çekirdek (5 Modül)

| Electron Servisi | Hedef Rust Modülü | Uygulama Tekniği & İyileştirme | Risk |
| --- | --- | --- | --- |
| `storageService` | `kapsul-core::storage` | Atomik `state.json` okuma/yazma + `RwLock`/`Mutex` eşzamanlılık güvenliği | Orta |
| `backupService` | `kapsul-core::storage` | Taşınabilir JSON yedek dışa/içe aktarma + şema doğrulama + prototype/inject güvenliği | Düşük |
| `diagnosticsService` | `kapsul-core::diagnostics` | PII içermeyen teşhis JSON raporu | Düşük |
| `undoRedoManager` | `kapsul-core::undo_redo` | Global `Ctrl+Z`/`Ctrl+Y` yığını (klasör, alt klasör, kasa, grup stili) | Orta |
| `appUpdater` | `src-tauri::services::updater` | GitHub Releases + `SHA256SUMS.txt` doğrulama + `Range` kaldığı yerden devam + 60sn stall timeout; Store'da salt DisplayCatalog (Politika 10.2.5) | Orta |
| `windowsPaths` | `kapsul-win32::paths` | `SHGetKnownFolderPath` (`FOLDERID_Desktop`, `FOLDERID_Downloads`, `FOLDERID_RoamingAppData` vb.) — OneDrive yönlendirmeli masaüstünü %100 doğru bulur | Düşük |

---

## 5. Sıfır-Kırılmalı `window.kapsul` Köprü Stratejisi

React bileşenlerinin (`src/components/*`) **hiçbirinde** doğrudan Tauri import'u yapılmaz. Bunun yerine:

1. `src/bridge/kapsulBridge.ts` modülü eklenir ve `src/main.tsx` başlangıcında `window.kapsul` yoksa (yani Tauri WebView2 ortamındayken) `window.kapsul` nesnesini mevcut TypeScript arayüzüne (`KapsulApi`) **%100 uyumlu** şekilde enjekte eder.
2. **Eşleme kuralları:**
   - **Request/Response (`ipcRenderer.invoke`):** `invoke('groups_get_state', payload)` şeklinde snake_case Tauri komutlarına yönlendirilir. Tüm 24 ad alanı (`window`, `system`, `apps`, `winget`, `desktop`, `zones`, `groups`, `folder`, `subfolder`, `history`, `actions`, `junk`, `disk`, `startup`, `usage`, `health`, `palette`, `settings`, `autowatch`, `folderwatch`, `antiscramble`, `uptime`, `backup`, `about`, `updater`) tek tek bağlanır.
   - **Fire-and-forget (`ipcRenderer.send`):** `groups:syncRegions`, `groups:setInteractiveMode`, `groups:setFocusable`, `groups:sendToBottom` yüksek frekanslı çağrılar için hafif async `invoke` (veya Tauri Channel) ile sıfır blokajlı çalışır.
   - **Events (`ipcRenderer.on`):** `groups:changed`, `groups:wallpaper-changed`, `groups:wallpaper-info-changed`, `junk:progress`, `winget:progress`, `updater:state` Tauri `listen(...)` ile bağlanır ve React `useEffect` cleanup'larına uygun `() => void` unsubscribe fonksiyonu döndürür.
3. **Paralel Çalışma (Strangler Fig):** Geçiş fazları boyunca `npm run dev` (Electron) ile `cargo tauri dev` (Rust) aynı `src/` üzerinden çalışabilir; özellikler faz faz doğrulanır, tüm fazlar geçince Electron kaldırılır.

---

## 6. En Kritik 6 Teknik Risk & Mühendislik Çözümü

### Risk 1: Masaüstü Overlay (`#overlay`) + `SetWindowRgn` + WebView2 Şeffaflık & DPI
- **Sorun:** Şeffaf Tauri/WebView2 tam ekran penceresinin tıklamaları boş alanlardan masaüstüne geçirmesi, `cornerRadius` değerine göre Win32 `CreateRoundRectRgn` + `CombineRgn` bölge kırpması yapması, `HWND_BOTTOM` ile hiçbir uygulamanın önüne geçmemesi ve sürükle-bırak sırasında (`setInteractiveMode` / `setFocusable`) doğru etkileşmesi gerekir.
- **Çözüm:**
  - `tauri::WebviewWindowBuilder` ile `transparent(true)`, `decorations(false)`, `skip_taskbar(true)`, `shadow(false)` penceresi oluşturulur; `raw-window-handle` üzerinden doğrudan Win32 `HWND` alınır.
  - `SetWindowSubclass` ile `WM_WINDOWPOSCHANGING` yakalanıp `hwndInsertAfter = HWND_BOTTOM` zorlanır (`SWP_NOACTIVATE`).
  - `groups:syncRegions` DIP koordinatlarını alır, `GetDpiForWindow(hwnd)` (DPI scale) ile fiziksel piksele çevirip `CreateRoundRectRgn` + `CombineRgn(..., RGN_OR)` → `SetWindowRgn(hwnd, combined, TRUE)` uygular.
  - **Önlem:** Faz 0'da ilk iş olarak bu mekanizmanın PoC'u Windows 10/11'de %100/%125/%150 DPI ile test edilir (**Go/No-Go kapısı**).

### Risk 2: COM `IFolderView2` (Masaüstü İkon Koordinatları) Thread Güvenliği
- **Sorun:** `IShellWindows` / `IFolderView2` COM nesneleri STA (Single-Threaded Apartment) gerektirir; Tokio multi-threaded worker üzerinde çağrılırsa `RPC_E_CHANGED_MODE` veya kilitlenme olur.
- **Çözüm:** `kapsul-win32::desktop_icons` içinde dedicated bir OS thread (`std::thread::spawn`) başlatılır, başında `CoInitializeEx(None, COINIT_APARTMENTTHREADED)` çağrılır ve Tokio'dan `mpsc` + `oneshot` kanalıyla komut alır.

### Risk 3: `scrypt` Parola & Kurtarma Hash Uyumluluğu
- **Sorun:** Mevcut kullanıcıların `state.json` dosyalarındaki şifreli gruplar Node.js `crypto.scryptSync` ile üretilmiş hash'lere sahiptir; parametre veya format uyuşmazsa kullanıcı şifresini açamaz.
- **Çözüm:** Faz 1'de mevcut `desktopGroupManager.ts` içindeki tam `scrypt` parametreleri (`N`, `r`, `p`, `keylen`, tuz/hash ayırıcı ve encoding) okunup birebir `kapsul-core::crypto` içine aktarılır; Electron ile üretilmiş gerçek hash fixture'ları üzerinde Rust **golden test** koşulur.

### Risk 4: Yıkıcı İşlemler & Dosya Sistemi Güvenliği
- **Sorun:** Temizleyici ve `moveExecutor` yanlış pozitif, symlink/junction kaçışı, kilitli dosya veya `ENOSPC` durumunda veri kaybına yol açmamalı.
- **Çözüm:**
  - `is_protected_path`: `\\?\`, `\\.\`, UNC/device yolları, sondaki nokta/boşluk, `C:\Windows`, `C:\Users`, `.git` varsayılan-red; tüm işlemlerde `symlink_metadata()` + `FILE_ATTRIBUTE_REPARSE_POINT` kontrolü.
  - Rust `regex` crate'i garantili lineer zamanlı ($O(n)$) olduğundan ReDoS yapısal olarak imkansızdır; yine de boyut/karmaşıklık limiti uygulanır.
  - Mevcut `tests/destructive.fs.test.ts` ve `tests/adversarial.test.ts` senaryolarının tamamı (exclusive file lock, NTFS junction, >260 karakter uzun yol, ENOSPC/güç kesintisi yarım durum rollback, bozuk glob/regex/JSON fuzz) Rust entegrasyon testlerine taşınır.

### Risk 5: Görev Çubuğu İkonu, AUMID, NSIS & Microsoft Store `.msix`/`.appx`
- **Sorun:** Tauri v2'nin varsayılan paketleyicisi NSIS destekler ancak 6-dilli özel `installer.nsh`, Portable tek `.exe` ve Microsoft Store imzasız `.appx`/`.msix` (`SuleymanIbis.Kapsl` + `runFullTrust` + unplated Win11 ikonları) ek özen gerektirir.
- **Çözüm:**
  - `main.rs` en üst satırında (`tauri::Builder` başlamadan önce) `GetCurrentPackageFullName` ile MSIX değilse `SetCurrentProcessExplicitAppUserModelID` atanır.
  - NSIS: Tauri `bundle.windows.nsis` + mevcut `build/installer.nsh` uyarlaması (`displayLanguageSelector`, 6 dil, varsayılan English).
  - Portable: Tauri release binary + gömülü kaynaklar (tek `.exe` — `%APPDATA%` veya portable bayrak desteği).
  - Microsoft Store: Windows SDK `MakeAppx.exe` + mevcut `build/appx/appxmanifest.xml` ve `build/store-assets/` kullanan otomasyon scripti (`scripts/build-msix.ps1`) + WebView2 `EnsureWebView2` kontrolü.

### Risk 6: Boşta Bellek (RAM) & WebView2 Yaşam Döngüsü
- **Sorun:** WebView2 açık kaldığı sürece ~60–90 MB RAM tutabilir.
- **Çözüm:** Electron v1.9.16'daki kanıtlanmış politika aynen uygulanır: `--autostart` ana WebView2'yi yaratmaz; ana pencere tepsiye küçültüldüğünde aktif iş yoksa 30 sn sonra `main_window.destroy()` çağrılır, ikon/duvar kağıdı önbellekleri temizlenir. Rust çekirdek + Tray ~5–10 MB RAM'de bekler.

---

## 7. Aşamalı Uygulama Yol Haritası (Faz 0 → Faz 8)

> **Dal Stratejisi:** Tüm geçiş `feat/rust-migration` dalında yürütülür; `main` dalı Faz 7 doğrulanana kadar kararlı `v1.9.18` Electron sürümünde kalır.

### Faz 0 — Teknik Fizibilite Spike (Go/No-Go Kapısı) — ✅ TAMAMLANDI (GO)
- **Kapsam:**
  1. `Cargo.toml` workspace (`crates/kapsul-core`, `crates/kapsul-win32`, `src-tauri`) + Tauri v2 iskeleti (Evergreen Bootstrapper, `2.0.0-alpha`); mevcut Vite/React `dist/` build'ini açma.
  2. `#overlay` penceresi PoC (`crates/kapsul-win32/src/overlay_bridge.rs`): şeffaf WebView2 + native Win32 `SetWindowRgn` (`CreateRoundRectRgn` + `CombineRgn`) + `GetDpiForWindow` + `Progman`/`WorkerW` owner + 5 `SetWinEventHook` + `HWND_BOTTOM` + tıklama geçirgenliği + etkileşimli/odaklanabilir geçiş.
  3. `IFolderView2` STA thread PoC (`crates/kapsul-win32/src/desktop_icons.rs`): dedicated `COINIT_APARTMENTTHREADED` thread üzerinde `IShellWindows` → `IFolderView2` masaüstü ikon okuma ve `SelectAndPositionItems` konumlandırma.
- **Doğrulama Sonucu:** `cargo clippy --workspace --all-targets -- -D warnings` (0 uyarı), `cargo test --workspace` (3/3), `kapsul-desk.exe --spike` canlı koşu OK (`dpi=120`, `1920x1080`, `work=1920x1020`, `rgn=(60,60,850,335)` — 125% DPI piksel doğruluğu, 0 PowerShell, 0 C# DLL). **Sıradaki adım: Faz 1.**

### Faz 1 — Çekirdek (`kapsul-core`) & `window.kapsul` Adaptörü — ✅ TAMAMLANDI
- **Kapsam:**
  - `types.rs` (`shared/types.ts` ile tam Serde eşlemesi), `storage.rs` (atomik `state.json`), `crypto.rs` (`scrypt` cross-compat), `backup`, `diagnostics`, `undo_redo`.
  - `kapsul-win32::{paths, store_identity, system_info}` (`SHGetKnownFolderPath`, `GetCurrentPackageFullName` + AUMID, 15sn önbellekli native disk/RAM/ekran telemetrisi).
  - `src/bridge/kapsulBridge.ts` (tüm ad alanları) + `window`, `system`, `settings`, `palette`, `actions`, `backup`, `about` komutları.
  - `src-tauri`: AUMID, single-instance, 6 dilli Tray, `--autostart` ve 30sn idle WebView2 kapanma mekanizması.
- **Doğrulama Sonucu:** `npm run typecheck` (0 hata), `npm test` (101/101), `npm run build` (OK), `cargo clippy --workspace --all-targets -- -D warnings` (0 uyarı), `cargo test --workspace` (20/20 — 4 Node `scrypt` golden vektörü + gerçek Electron `v1.9.18` `state.json` fixture dahil), `kapsul-desk.exe --spike` (`KAPSUL_SPIKE_OK`, exit 0) ve `KAPSUL_SMOKE_TEST=1` (`SMOKE_EXIT_OK`, exit 0). **Sıradaki adım: Faz 2.**

### Faz 2 — Dosya Sistemi, Klasör Düzenleyici & Oto-Gözcü — ✅ TAMAMLANDI
- **Kapsam:**
  - `windowsPaths` (Faz 1'den hazır), `categorizer` (`kapsul-core::categories`), `shortcutResolver` (`kapsul-win32::shell_links`, COM `IShellLinkW` + `IPersistFile`), `moveExecutor` (`kapsul-core::move_executor`, 2 aşamalı undo/redo + noktalı klasör + `EXDEV`/`ENOSPC`/kilit kurtarma), `safety.rs` (`is_protected_path` + reparse/junction + linear-time regex).
  - `folderOrganizer`, `subfolderManager` (`kapsul-core::folder_organizer`), `folderWatcher` (`src-tauri::services::folder_watcher`, `notify` v6.1.1 maks 2 klasör, yarım indirme atlama).
  - IPC: `folder:*`, `subfolder:*`, `history:*`, `folderwatch:status` (+ `actions:*` geçmiş eşitlemesi, `settings_update` ve `backup_import` canlı izleyici senkronu).
- **Doğrulama Sonucu:** `npm run typecheck` (0 hata), `npm run build` (OK), `npm test` (101/101), `cargo clippy --offline --workspace --all-targets -- -D warnings` (0 uyarı), `cargo test` (35/35 — 28 `kapsul-core` + 6 `kapsul-win32` + 1 `kapsul-desk` gerçek `notify` testi). **Sıradaki adım: Faz 3.**

### Faz 3 — Deklaratif Temizlik Motoru & Disk Analizörü — ✅ TAMAMLANDI
- **Kapsam:**
  - `kapsul-core::cleaner`: tüm 14 kategori (`sqlite-vacuum` `advanced` ve varsayılan kapalı), 7 komut (`delete`, `truncate`, `sqlite-vacuum` via `rusqlite`, `json-prune`, `ini-prune`, `winreg-delete`, `empty-recycle-bin`), kriptografik `OsRng` Shred + ad gizleme, `MoveFileExW` reboot kuyruğu, lineer zamanlı glob whitelist, özel `cleaners/*.json` yükleyici, `CreateToolhelp32Snapshot` açık uygulama uyarısı (`kapsul-win32::process_list`), varsayılan-red HKCU Explorer MRU kayıt defteri izin listesi (`kapsul-win32::registry_cleaner`), `SHFileOperationW` toplu Trash & COM Recycle Bin (`kapsul-win32::file_ops`).
  - `kapsul-core::disk_analyzer`: Rayon paralel 3 aşamalı (boyut → baş/son 64KB SHA-256 → tam SHA-256) çift/büyük dosya + eski `node_modules` tarama/temizleme.
  - IPC: `junk:*` (`junk:progress` 90ms throttle + cancel + `active_jobs`), `disk:*`.
- **Doğrulama Sonucu:** `crates/kapsul-core/tests/phase3_cleaner_disk.rs` 8/8 geçti (SQLite VACUUM, JSON/INI prune, truncate, Shred, korumalı yol & HKCU MRU allowlist, exclusive file lock + reboot erteleme, >260 karakter yol, ReDoS/glob fuzz, 3 aşamalı duplicate + `node_modules`); 0 PowerShell / 0 `reg.exe` / 0 `tasklist`.

### Faz 4 — Uygulamalar, WinGet, Başlangıç, Kullanım & Sağlık — ✅ TAMAMLANDI
- **Kapsam:**
  - `appScanner` (`kapsul-win32::app_scanner`: Registry 64/32/HKCU + Start Menu `.lnk` + COM `FOLDERID_AppsFolder` UWP + Steam/Epic/Riot + 30sn önbellek + Node SHA-1 ID uyumu), `icon_extractor` (`SHGetFileInfoW`/`GetDIBits` PNG + 600 LRU önbellek + idle temizlik), `appUninstaller` (`ShellExecuteExW` + WinRT `PackageManager`), `leftoverScanner` (`kapsul-core::leftover_scanner`, salt-okunur tarama + kara liste/symlink korumalı temizlik).
  - `wingetUpdater` (`src-tauri::services::winget` + `kapsul-core::winget`: `CREATE_NO_WINDOW` streaming `winget:progress` + `CancellationToken` iptali + EN/TR ayrıştırıcı).
  - `startupManager` & `autoLaunchService` (`kapsul-win32::startup`: Run/StartupApproved/Startup klasörü + `GetFileVersionInfoW` + WinRT `StartupTask`), `usageTracker` (`kapsul-core::usage` + `kapsul-win32::{usage_monitor,power_events}` + `src-tauri::services::usage_service`: 10s/20s/45s uyarlanabilir aralık, yalnızca Kullanım sekmesinde PDH GPU, `WM_POWERBROADCAST` + `WTSRegisterSessionNotification` uyku/kilit duraklatma), `pcHealthService` (`kapsul-core::health`), `windowActivator` (`kapsul-win32::window_activator`), `uptimeNotifier` (`kapsul-core::uptime` + `src-tauri::services::uptime_service`, 6 dil).
  - IPC: `apps:*`, `winget:*`, `startup:*`, `usage:*`, `health:getSummary`, `uptime:*` (23 komut) + `settings_get_auto_launch_status`/`settings_update` bağlantısı.
- **Doğrulama Sonucu:** 0 PowerShell / 0 C# DLL · `npm run typecheck` (0 hata), `npm test` (101/101), `npm run build` (OK), `cargo clippy --offline --workspace --all-targets -- -D warnings` (0 uyarı), `cargo test --offline --workspace` (51/51 — 42 `kapsul-core` + 8 `kapsul-win32` + 1 `kapsul-desk`). **Sıradaki adım: Faz 5.**

### Faz 5 — Masaüstü Grupları (Fences), Widget'lar, Duvar Kağıdı & Bölgeler — ✅ TAMAMLANDI
- **Kapsam:**
  - `kapsul-core::{group_layout,groups}`: tüm 14 görünüm alanı, 24px ızgara, elastik kaydırma, sürükle/boyutlandır, `desktop-vault/` yönetimi, 5 dosya / 1 todo / 1 weather sınırı, `scrypt` parola/kurtarma anahtarı rotasyonu/güvenlik sorusu/eski sıfırlama, `applyStyleToAll` + `restoreStylesBatch`, 5 şablon, 5 bölge düzeni, 6 masaüstü planı, özel profiller (`pinnedItemKeys` + özel kasa koruma), Todo & Weather widgetları (katı `autoLocationConsent`).
  - `kapsul-win32::{wallpaper,system_icons,context_menu,power_events}`: Registry/`TranscodedImageCache`/Solid SVG + saf Rust `png` bölge duvar kağıdı üretici + canlı izleyici, `HideDesktopIcons` + `SHChangeNotify` + `SHELLDLL_DefView` yenileme, 6 dilli `KapsulMenu`, `DisplayChangeListener` (`WM_DISPLAYCHANGE`).
  - `src-tauri`: `services/{weather,desktop_watcher,anti_scramble}.rs`, `ipc/desktop.rs` (48 IPC komutu + global `Ctrl+Z`/`Ctrl+Y`), `windows.rs` (`sync_overlay_visibility`), `tray.rs` (6 dilli Grup & Bölge profil geçişi), sağ tık CLI bayrakları.
- **Doğrulama Sonucu:** `crates/kapsul-core/tests/phase5_desktop_groups.rs` (7/7) ve `crates/kapsul-win32/tests/phase5_win32.rs` (2/2) geçti; tüm 25 `window.kapsul` ad alanı Rust/Tauri tarafında tamamlandı.

### Faz 6 — Güncelleyici, AUMID/İkon & Dağıtım Paketleme — ✅ TAMAMLANDI
- **Kapsam:**
  - `kapsul-core::updater` + `src-tauri::services::updater` + `src-tauri::ipc::updater`: GitHub Releases + `SHA256SUMS.txt` + `MZ` doğrulama + `Range` resume + 60sn stall timeout + güvenilir HTTPS alan filtresi; Store (`GetCurrentPackageFullName`) için salt DisplayCatalog Politika 10.2.5 modu (GitHub fallback/indirme/kurulum kapalı).
  - `kapsul-win32::shell_links`: Start Menu `Kapsul.lnk` COM `IShellLinkW` + `IPropertyStore` (`PKEY_AppUserModel_ID`) AUMID/ikon eşitleme ve bayat `electron.exe` kısayol temizliği.
  - Paketleme hatları: `src-tauri/tauri.conf.json` (6 dilli NSIS), `scripts/build-msix.ps1` (`MakeAppx.exe` manifest doğrulamalı), `scripts/build-release.ps1` (Portable `.exe` + opsiyonel NSIS + Store `.appx` + `SHA256SUMS.txt`), `.github/workflows/ci.yml` (Rust clippy + `cargo test`).
- **Doğrulama Sonucu:** `crates/kapsul-core/tests/phase6_updater.rs` (4/4) geçti; `Kapsul-2.0.0-alpha-Portable.exe` (9.42 MB) ve `Kapsul-2.0.0-alpha-Store.appx` (4.10 MB, `MakeAppx` doğrulamalı) + `SHA256SUMS.txt` temiz üretildi.

### Faz 7 — Kapsamlı Doğrulama, Güvenlik Denetimi & Benchmark — ✅ TAMAMLANDI (`v2.0.0-alpha`)
- **Test Kapısı Sonuçları:**
  - `cargo clippy --workspace --all-targets -- -D warnings` → **0 uyarı**
  - `cargo test --workspace` → **64/64 geçti** (53 `kapsul-core` + 10 `kapsul-win32` + 1 `kapsul-desk`)
  - `npm run typecheck && npm test && npm run build` → **0 hata, 101/101 Vitest geçti, Vite dist/ OK**
  - Canlı doğrulama: `Kapsul-2.0.0-alpha-Portable.exe --spike` (`KAPSUL_SPIKE_OK`, `dpi=120`, exit 0) · `KAPSUL_SMOKE_TEST=1` (exit 0)
  - Güvenlik denetimi: `crates/` ve `src-tauri/src/` genelinde **0** `powershell.exe`, **0** `reg.exe`, **0** `tasklist`, **0** `Add-Type` / runtime C# çağrısı; Store modunda GitHub erişimi kapalı.
- **Ölçülen Benchmark Sonuçları (`v2.0.0-alpha`, `lto="thin"`, `opt-level="s"`, `strip=true`):**
  - Portable tek `.exe`: **9.42 MB** (hedef <15 MB — Electron ~110 MB'a göre %91.4 küçülme)
  - Store `.appx`: **4.10 MB** (Electron ~110 MB'a göre %96.3 küçülme)
  - `--autostart` boşta özel bellek: **8.07 MB** (working set 40.64 MB)
  - Harici `powershell.exe` / C# derleme çağrısı: **0**
- **Kalan Manuel VM Matrisi (Alpha Testi):** Temiz Windows 10/11 `%100/%125/%150` DPI + çift monitör ve `v1.9.18` → `v2.0.0-alpha` yerinde yükseltme kullanıcı doğrulaması.

### Faz 8 — Electron Temizliği & Cutover — ✅ TAMAMLANDI
- **Kapsam:**
  - `electron/`, `tsconfig.electron.json`, `Kapsul-Baslat.bat`, `electron` / `electron-builder` bağımlılıkları ve eski geçici `kapsulBridge.ts` fallback dalları temizlendi; `KapsulApi` `shared/kapsulApi.ts` içine taşındı ve `AboutView.tsx` runtime satırı Tauri/WebView2/Rust biçimine geçirildi.
  - `tests/core.test.ts` ve `tests/bridge.test.ts` saf frontend/shared/i18n/varlık/CI/bridge regresyon paketine (`9` Vitest) sadeleştirildi; `.github/workflows/{ci,release,store-sync}.yml` tamamen Rust/Tauri v2 hattına geçirildi.
  - `ARCHITECTURE.md`, `DECISIONS.md`, `.ai/GEMINI.md`, `.ai/STATE.md`, `README.md`, `SECURITY.md` ve `RUST_PLAN.md` güncellendi.
  - `feat/rust-migration` → `main` birleştirmesi tamamlandı (yeni GitHub Release oluşturulmadı).

---

## 8. Bağımlılık Grafiği & Paralelleştirme

```text
[Faz 0: Tauri + Overlay + IFolderView2 Spike]  <-- Go/No-Go Kapısı
                    │
        [Faz 1: Core + state.json + Bridge]
          ┌─────────┼─────────┐
          ▼         ▼         ▼
      [Faz 2:    [Faz 3:   [Faz 4:
       Klasör &  Temizlik  Uygulamalar,
       MoveEx]   & Disk]   WinGet, Kullanım]
          └─────────┼─────────┘
                    ▼
     [Faz 5: Masaüstü Grupları, Overlay & Bölgeler]
                    │
     [Faz 6: Updater, AUMID, NSIS/Portable/MSIX]
                    │
     [Faz 7: Test, Güvenlik, DPI & Benchmark]
                    │
     [Faz 8: Electron Temizliği & Cutover]
```

> Faz 2, Faz 3 ve Faz 4 birbirinden bağımsızdır; `kapsul-core` sözleşmesi Faz 1'de sabitlendikten sonra paralel yürütülebilir.

---

## 9. Onaylanan Başlangıç Kararları (Kilitli)

1. **Sürüm Numarası:** `v2.0.0-alpha` (aynı `kapsul-desk` reposu; tüm fazlar tamamlanınca test için GitHub Release olarak yayınlanacak, ara fazlarda release yok).
2. **WebView2 Dağıtım Modu:** **Evergreen Bootstrapper** (`downloadBootstrapper` — `src-tauri/tauri.conf.json`).
3. **Çalışma Dalı:** `feat/rust-migration` → `main` cutover tamamlandı (`v1.9.18` geçmişi git tag'lerinde ve `suleymanibis/kapsul-desk-backup` reposunda korunur).
4. **Faz Süreci:** Faz 0 (GO) → Faz 8'in tamamı bitti; Electron tamamen kaldırıldı ve `main` dalı Rust + Tauri v2 mimarisine geçti. Yeni GitHub Release yalnızca kullanıcı açıkça istediğinde kesilir.
