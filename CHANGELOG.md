# Changelog

All notable changes to **Kapsül** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.1] - 2026-12-24

First stable Rust + Tauri v2 release (`APPX 2.0.1.0`), consolidating all `v2.0.1-alpha` security/updater/performance hardening plus desktop capsule group stability, usage accuracy, and UX upgrades.

### Added
- **Desktop Capsule Right-Click → Customize (`Özelleştir`):** Right-clicking any desktop capsule group now shows a **Customize** option (6 languages) that brings Kapsül straight to that group's customization panel (even when waking from silent tray mode).
- **Desktop Groups Customization UX Refresh:** Reorganized the Desktop → Groups inspector into 3 crisp sub-tabs (**Appearance**, **Layout**, **Items**) with visual preset swatch previews, **Quick Position Snap** (5 screen anchors), **Quick Size** presets (Compact / Standard / Wide), and one-click **Add Items** (native multi-file picker) + **System Icons** actions.
- **Native Windows Uptime Notifications:** Implemented native Win32 `Shell_NotifyIconW` (`NIF_INFO`) desktop notifications in `crates/kapsul-win32/src/notifications.rs` for scheduled PC uptime reminders and Settings **Test**.

### Changed
- **Desktop Zones Removed from UI, Tray & Command Palette:** Focused the Desktop workspace on Desktop Capsule Groups and Folder Organizer (`DesktopZonesStudio` removed; existing `state.json` and JSON backup fields remain backward-compatible).

### Fixed
- **Desktop Overlay `AppHangB1` Deadlock & Crash Fix:** Eliminated the cross-thread AB-BA deadlock in `overlay_bridge.rs` (switched WinEventHook/repin calls to non-blocking `SWP_ASYNCWINDOWPOS` + `ShowWindowAsync`, removed `EVENT_SYSTEM_CAPTURESTART` storm, replaced per-event thread spawning with a single coalescing worker) and removed synchronous Explorer COM `IFolderView2` calls from `groups_update` / `groups_sync_regions`.
- **Unwanted "Kapsul Desktop Overlay" Window/Layer on Drag:** Cleared the overlay HWND title, enforced `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` across interactive drag transitions, and replaced activating Tauri `win.show()` calls with Win32 `SW_SHOWNOACTIVATE`.
- **Dynamic Resolution, DPI & Work-Area Tracking:** Added fast zero-COM `get_primary_monitor_work_area()` (`MonitorFromPoint` + `GetMonitorInfoW` + `GetDpiForMonitor`), physical-pixel `resize_to_work_area`, and an always-on `DisplayChangeListener` (`WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `SPI_SETWORKAREA`) synced to `DesktopOverlayApp` so groups can always be dragged across the full screen after resolution or DPI changes.
- **Drag-and-Drop Mechanics & Visual Placement Preview:** Added exact cursor-midpoint slot calculation (supporting insertion before/after items and end-of-group drops), bright insertion bars + ghost drop-slot cards for internal and external OS drags, and automatic switch to `manual` sort on manual reorder.
- **Desktop Studio Button Contrast:** Replaced undefined `--bg-root` / `--bg-subtle` CSS tokens with `--accent-ink` / `--bg-inset` across `.desk-preset-chip`, `.desk-seg-group`, `.desk-subtab-bar`, and `.desk-icon-pick-btn` for crisp Dark and Light readability.
- **60+ Days Unused Apps Accuracy:** Fixed UWP foreground/window tracking (`ApplicationFrameWindow` → child `CoreWindow` PID), enriched `match_app_to_usage` (`iconPath`, install-dir prefixes, edition/year token stripping, expanded friendly process map), integrated read-only Windows `HKCU\...\UserAssist` launch history + live running process checks + `install_date < 60d` guard, and prevented false "60+ days unused" reports before 60 days of tracking history exist.
- **Alt+Space Legacy System Menu Guard:** Subclassed the frameless main window via Win32 `SetWindowSubclass` (`WM_SYSCOMMAND` / `SC_KEYMENU` on Space) plus renderer `keydown` prevention; fixed default `globalPaletteShortcut` fallback to `false`.
- **Default Delete Mode (`defaultCleanMode`):** Extended Disk Analyzer to honor `defaultCleanMode` with Recycle Bin / Permanent toggle and confirmation modal (`clean_analyzed_files`), fixed `CleanerView` mode reset, and improved `.segmented button.active` contrast.
- **Windows Auto-Launch (`launchAtStartup`) & Settings Audit:** Added startup path reconciliation (`reconcile_auto_launch_on_startup_win32`), `--autostart` boot-race retry loops, `watchedDirs` fallback fix, `backup_import` live service sync, and Settings error toast handling.

## [2.0.1-alpha] - 2026-12-23 (Pre-release)

Comprehensive maintenance, security hardening, updater reliability, UI/DPI polish, and performance pass on the Rust + Tauri v2 codebase ahead of `v2.0.1`.

### APPX 4-Part Version Mapping
Microsoft Store / MSIX packages require a 4-part numeric version (`Major.Minor.Build.Revision`) and reject collisions between pre-releases and final builds. Kapsül maps SemVer versions monotonically as:
- `2.0.1-alpha` → `2.0.0.9001` (`alpha.N` → `2.0.0.9000+N`, `beta.N` → `2.0.0.9100+N`, `rc.N` → `2.0.0.9200+N`)
- `2.0.1` (final) → `2.0.1.0`
- Upgrade chain: `1.9.18.0 < 2.0.0.0 < 2.0.0.9001 < 2.0.1.0`

### Fixed

#### Security & Safety
- **Tauri CSP Hardening:** Replaced `csp: null` in `src-tauri/tauri.conf.json` with a strict Content Security Policy (`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`).
- **IPC Input Validation:**
  - Verified `apps_uninstall` targets against the live scanned app catalog before invoking `ShellExecuteExW` / WinRT `PackageManager`.
  - Restricted `system_open_external` via `url::Url::parse` to `https:`, `ms-windows-store:`, and exact `ms-settings:startupapps`.
  - Blocked UNC network paths and non-existent directories in `folder_open_path`.
  - Blocked path traversal (`..`), symlinks/reparse points, and protected paths in `remove_startup_app_win32`, `rename_subfolders_batch`, and `create_subfolder`.
- **Win32 Memory & Panic Safety:**
  - Fixed misaligned buffer pointer casts in PDH GPU sampling (`usage_monitor.rs`) and `VerQueryValueW` (`startup.rs`) using properly aligned `Vec<u64>` / `Vec<u32>` storage and checked bounds.
  - Fixed `ERROR_MORE_DATA` slice out-of-bounds panics in `registry_cleaner.rs` and `startup.rs`.
  - Fixed UTF-8 character-boundary panics on Turkish `'İ'` / multi-byte case folding in `diagnostics.rs`, `move_executor.rs`, and `apps.rs`.
  - Fixed `GetMessageW` `-1` infinite spin loop in `power_events.rs` and added `IsWindow` / `WTSUnRegisterSessionNotification` cleanup.
  - Added 5-second `recv_timeout` guards on STA COM reply channels in `desktop_icons.rs` and forced Win32 message queue creation via `PeekMessageW` in `overlay_bridge.rs`.
  - Replaced `.lock().expect(...)` panics in `undo_redo.rs` with poison recovery, added RAII `ActiveJobGuard` in `state.rs`, and prevented atomic underflow in `desktop_watcher.rs::resume()`.
  - Preserved corrupt `state.json` files as `state.json.corrupt.<timestamp>` instead of silently discarding them, with antivirus-lock retry on atomic rename.

#### Update System
- **Strict Channel Isolation & SemVer:** Stable-channel users never receive pre-release builds; non-SemVer tags are rejected, and pre-release users do not see older stable releases advertised as newer.
- **Asset & Integrity Verification:**
  - Removed cross-mode fallback that could select a Portable `.exe` for an NSIS Setup install (or vice versa), and excluded `uninstall` assets.
  - Added PE header (`e_lfanew` → `PE\0\0` + x64/x86/ARM64 machine check) and 2 MB minimum size validation (`MIN_REAL_EXE_BYTES`), plus a 256 MB download upper cap.
  - Enforced per-hop HTTPS redirect trust validation (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`).
  - Made `SHA256SUMS.txt` verification fail-closed with retry and UTF-8 BOM stripping; rejected malformed hex digests.
- **Download Resilience & Clean Install:**
  - Added `in_flight_check` concurrency guard and atomic `Downloading` transition.
  - Preserved `.part` files on transient network errors and 60-second stalls for HTTP `Range` resume; stopped retrying permanent `404`/`410` responses; fixed session `bytes_per_sec` calculation; added retry on Defender rename locks.
  - Replaced `cmd.exe` portable self-update batch script with a pure-Rust `--apply-portable-update` runner (PID wait, `.kapsul-bak` backup, rollback on failure, relaunch with `--cleanup-portable-bak`) and writability pre-check.
  - Switched NSIS installer launch to Win32 `ShellExecuteW("open")` to handle UAC elevation cleanly without OS error 740, and destroyed the tray icon cleanly before exit.
  - Fixed Store Policy 10.2.5 compliance in `AboutView.tsx`, `SettingsView.tsx`, and all 6 locale bundles (`secUpdatesDescStore` no longer mentions GitHub).

#### UI, UX & Native Desktop Integration
- **Frameless Window Drag & Native Drop:** Added `core:window:allow-start-dragging` capability and `data-tauri-drag-region` to `TitleBar.tsx`; wired native Tauri OS file drag-and-drop (`tauri://drag-over|drop|leave`) into `DesktopOverlayApp.tsx` with `devicePixelRatio` DIP conversion.
- **Global Hotkey (`Alt+Space`):** Implemented native Win32 `GlobalHotkeyListener` (`RegisterHotKey`) synchronized with startup and `settings_update`.
- **DPI, Theme & Layout Fixes:**
  - Fixed DPI scaling mismatch in `LiveDesktopPreview.tsx` (`liveScale = dpi / 96`) and re-synced `#overlay` monitor geometry in `ensure_overlay_window`.
  - Defined missing `--border-subtle` and `--bg-hover` CSS tokens, fixed monochrome active nav/RAM meter contrast, replaced hardcoded dark canvas in `DesktopZonesStudio.tsx`, and improved `FloatingDock` narrow-window responsiveness (`1220px` collapse + horizontal scroll safety).
  - Wired `CleanerView` `defaultMode`, synced `FirstRunSetupModal` state on reopen, guarded background polling against `document.hidden`, and fixed `UpdateBanner` retry behavior.

### Performance
- **Frontend Code Splitting & Overlay Decoupling:** Lazy-loaded all 8 non-Home tabs and 3 modals in `App.tsx`, and extracted `SystemIconGlyph.tsx` and `localeTag.ts` from shared chunks:
  - Main `App` chunk: **591.70 kB → 107.74 kB** raw (**-81.8%**), **157.70 kB → 32.87 kB** gzip (**-79.2%**).
  - `#overlay` bundle: **312.89 kB → 101.97 kB** raw (**-67.4%**), **91.93 kB → 30.83 kB** gzip (**-66.5%**).
- **Idle Memory & Wakeups:** Replaced 450 ms polling loop in `DesktopAutoWatcher` with a `Condvar` (zero idle wakeups) and removed duplicate startup IPC calls in `App.tsx`:
  - `--autostart` idle footprint: **8.07 MB → 3.52 MB** private RAM (**-56.4%**), **40.64 MB → 15.55 MB** working set (**-61.7%**).
- **Backend Hot Paths:**
  - Metadata-validated in-memory cache for `StorageManager::load_user_data()` (`state.json`).
  - `OnceLock` caching for `is_protected_path`, `get_known_windows_paths`, and updater regexes.
  - Pre-compiled `CompiledWhitelist`, single `symlink_metadata()` per directory entry, and `O(N)` `select_nth_unstable_by_key` sampling in Cleaner & Disk Analyzer.
  - Batched COM `.lnk` shortcut resolution and fast PNG compression in `icon_extractor.rs`.
  - Moved `health_get_summary` junk scan off the async executor via `spawn_blocking`.

### Build & CI
- Fixed `release.yml` to run `npm run build` before `cargo clippy` / `cargo test`, validate all three manifests (`package.json`, `Cargo.toml`, `src-tauri/tauri.conf.json`) against the git tag, build **Setup + Portable + Store APPX + `SHA256SUMS.txt`**, and verify APPX 4-part version via `store-publish.mjs --dry-run --expected-version`.
- Blocked pre-release versions from automatic Microsoft Store submission in `store-sync.yml` and `release.yml`.

---

## [2.0.0-alpha] - 2026-12-23 (Pre-release)

Complete migration from Electron to a native **Rust + Tauri v2** architecture (Phases 0–8):
- Rewrote core logic (`kapsul-core`), Win32/COM/WinRT OS integration (`kapsul-win32`), and Tauri v2 host (`src-tauri`) with zero `powershell.exe`, `reg.exe`, `tasklist`, or runtime C# helpers.
- Removed `electron/`, `electron-builder`, and legacy Node-side services while preserving 100% `state.json`, `scrypt` vault hash, and `window.kapsul` 25-namespace compatibility.
- Reduced single-file portable binary size to ~9.5 MB and Store `.appx` to ~4.1 MB.

---

## [1.9.18] - 2026-12-22

Final Electron-generation stable release:
- Added 6-language pickers (English default) to both NSIS setup and first-run onboarding wizards.
- Enforced explicit opt-in consent for Weather IP geolocation and startup update checks.
- Hardened Microsoft Store Policy 10.2.5 notify-only update compliance.
- Added adversarial filesystem, fuzz, lock/ENOSPC rollback, and privacy regression tests.
