# Changelog

All notable changes to **Kapsül** are documented here. Follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.1.3] - 2027-01-01

Comprehensive security hardening, Win32 FFI reliability, vault/service resilience, modular architecture, and toolchain speedup release (`APPX 2.1.3.0`).

### Security
- **IPC Catalog & Path Validation (`apps.rs`, `desktop.rs`, `groups.rs`, `leftover_scanner.rs`, `move_executor.rs`):**
  - `apps_clean_leftovers` now restricts `allowed_install_location` to paths recorded by `apps_scan` / `apps_uninstall` (tracked in `AppState::verified_install_locations`) or present in the live app catalog, and `is_safe_install_location_leftover` rejects UNC, `\0`, `.git`, and critical OS top-level directories (`Boot`, `Recovery`, `EFI`, `System Volume Information`, `$Recycle.Bin`, `PerfLogs`).
  - `apps_launch` and `apps_open_folder` validate targets against the live/cached catalog or strict local executable/URI/AUMID rules (blocking UNC, invalid schemes, and non-existent or relative binaries).
  - `groups_open_item` and `groups_show_item_in_folder` canonicalize paths (`fs::canonicalize` + `normalize_for_protection_check` in `DesktopGroupManager`), block locked-vault slash/`..`/`\\?\` bypasses, and require non-`system://` items to belong to an unlocked group (`has_unlocked_item_path`).
  - `move_executor` rejects multi-segment, separator, or traversal `PlannedMove.file_name` payloads, validates `final_target` against `is_protected_path`, and enforces `root_path` containment on `target_dir` (and `source_path` for `HistoryTransactionKind::Folder`).
- **Updater Concurrency Lock & Private Cache (`src-tauri/src/services/updater.rs`):** Atomically claims `UpdateStatus::Installing` under lock (with error rollback) to prevent concurrent install races, canonicalizes both `cache_dir` and target installer path before `starts_with`, and moves the update download cache from `%TEMP%\kapsul-updates` to `%LOCALAPPDATA%\kapsul-desk\updates`.
- **Win32 Device/Volume Path Guard (`crates/kapsul-core/src/safety.rs`):** Blocks `\\?\Volume{...}`, `\\?\GlobalRoot\...`, and `\\.\` device namespace paths in `is_protected_path`.
- **Minimal Tauri Capability ACL (`src-tauri/capabilities/default.json`):** Removed unused frontend `opener:default` and `dialog:default` permissions so webviews cannot bypass Rust external URL or locked-vault guards.
- **Fail-Closed Vault Password Checks (`crates/kapsul-core/src/groups.rs`):** Missing `password_hash`/`password_salt` on a `passwordProtected` group now fails closed in `unlock`, `set_password`, and `remove_password`.
- **Debug-Only Updater Version Spoof (`src-tauri/src/services/updater.rs`):** Gated `KAPSUL_SIMULATE_VERSION` behind `cfg!(debug_assertions)`.
- **Debug-Only Spike IPC Commands (`src-tauri/src/lib.rs`, `src-tauri/src/ipc/mod.rs`):** Gated the 6 `spike_*` commands behind `#[cfg(debug_assertions)]` so release builds expose only the 133 production commands while preserving `--spike` CLI verification.
- **CI Workflow Supply-Chain & Input Hardening (`.github/workflows/ci.yml`, `release.yml`, `store-sync.yml`):** Pinned all GitHub Actions to immutable commit SHAs, pinned `tauri-cli` to exact `=2.13.1`, moved all `${{ inputs.* }}` references into step `env:` variables, and scoped `contents: write` strictly to `build-and-release`.
- **Release Notes Markdown ReDoS Fix (`src/components/MarkdownNotes.tsx`):** Replaced nested-quantifier link regex with a linear-time pattern and added a Vitest regression guard.

### Fixed
- **Vault File Resilience (`crates/kapsul-core/src/groups.rs`):** Blocked symlinks/reparse points during recursive vault copy and desktop vaulting, added partial-copy/delete rollback in `move_entry_safely`, added `state.json` persistence failure rollback in `add_items` and `move_item` (aborting cross-group metadata moves if the physical move fails), and preserved un-restorable vaulted records in `emergency_reset_legacy` so locked files are never orphaned.
- **Overlay Sorted-Group Drag Reordering (`src/components/DesktopOverlayApp.tsx`):** Converted visual drop indices in non-manual sort modes (`sortOrder !== 'manual'`) to accurate storage indices via visual anchor lookup before switching to manual order.
- **Background Service Resilience (`folder_watcher.rs`, `winget.rs`, `usage.rs`, `wallpaper.rs`, `ipc/desktop.rs`):** Replaced panicking `.expect()` mutex locks in `FolderAutoWatcher` with poison-safe recovery and added post-`spawn_blocking` generation checks; serialized `WingetService::upgrade_batch` and stopped caching transient negative availability; protected 365-day `UsageTrackerStore` history against corrupt-JSON backups and transient read-error overwrites; switched `WallpaperWatcher` from 3 s `sleep` to instant-wakeup `Condvar` with saturating zone rect bounds; moved blocking `zones_*` / `antiscramble_restore_now` calls into `spawn_blocking` with `CustomImage` wallpaper support.
- **Win32 Secondary Reliability (`desktop_icons.rs`, `icon_extractor.rs`, `notifications.rs`, `usage_monitor.rs`, `window_activator.rs`, `file_ops.rs`, `power_events.rs`):** Added STA message pumping, bounded 2 s `Drop`, monitor-aware metrics, and non-colliding display-name matching in `DesktopIconService`; added COM init, DC null guards, 1-bpp monochrome icon support, and normalized cache eviction in `icon_extractor`; ensured `NIM_DELETE` runs before `DestroyWindow` with `SetTimer` fallback in `notifications`; added PDH `CStatus` checks and bounded `PDH_MORE_DATA` retries in `usage_monitor`; filtered `DWMWA_CLOAKED` windows and checked `SetForegroundWindow` return status in `window_activator`; added symlink/relative guards to `schedule_delete_on_reboot_win32` and COM init to `empty_recycle_bin_win32`; enforced owning-thread check in `install_frameless_sysmenu_guard`.
- **Store Prerelease Alignment & Dead Asset Cleanup (`store-sync.yml`, `store-publish.mjs`, `build/`, `shared/`, `src/i18n/`):** Added `deriveAppx4PartVersion` to `scripts/store-publish.mjs` and aligned `store-sync.yml` prerelease APPX version derivation/verification; removed unused legacy `build/installer.nsh`, `build/icon.ico`, `build/icon.png` and unreferenced frontend `shared/zonePatterns.ts` / `i18n` `zonePatterns` (preserving backend `zones` schema for `state.json` compatibility).
- **Cleaner & Palette Reliability (`actions.rs`, `windows.rs`, `ipc/mod.rs`, `App.tsx`, `SystemIconGlyph.tsx`, `kapsulBridge.ts`):** Opened SQLite `VACUUM` connections with `SQLITE_OPEN_READ_WRITE` (never creating 0-byte DB files), restored original path/readonly attributes if `.kshred-*.tmp` unlink fails, replaced the 350 ms `palette:open` startup timer race with `palette_take_pending_open`, removed dead `getPathForFile`, renamed `RuntimeAboutInfo` fields from legacy Electron/Node/Chrome names to `runtimeEngine`/`backendEngine`/`webviewEngine`, and expanded `detectSystemIconId` fallback matching to all 6 languages.
- **Desktop Auto-Watcher RAII Guard (`desktop_watcher.rs`, `ipc/desktop.rs`):** Replaced 14 manual `suspend()`/`resume()` pairs with scoped `DesktopWatchSuspendGuard` so early returns or panics cannot leave the desktop watcher permanently paused.
- **Win32 Power Broadcasts & Atomic Listener Shutdown (`crates/kapsul-win32/src/power_events.rs`):** Switched `PowerEventListener` from `HWND_MESSAGE` to a hidden top-level `WS_POPUP | WS_EX_TOOLWINDOW` so Windows delivers `WM_POWERBROADCAST` suspend/resume events; converted listener HWNDs to `AtomicIsize` with joined thread handles so `stop()` cannot post `WM_CLOSE` to recycled HWNDs.
- **Native COM File Reveal (`crates/kapsul-win32/src/system_icons.rs`, `app_uninstaller.rs`):** Replaced `explorer.exe /select,...` command-line spawning with native COM `ILCreateFromPathW` + `SHOpenFolderAndSelectItems`, eliminating comma/quote parsing bugs and propagating real failures.
- **Registry `REG_EXPAND_SZ` & Buffer Slicing (`paths.rs`, `app_scanner.rs`, `startup.rs`, `wallpaper.rs`, `app_uninstaller.rs`, `icon_extractor.rs`):** Shared case-insensitive `expand_windows_env_vars` (preserving unpaired `%`), sliced registry buffers to exact returned byte counts, expanded `REG_EXPAND_SZ` values, and enabled `SEE_MASK_DOENVSUBST` on `ShellExecuteExW`.
- **Win32 Core Hardening (`system_icons.rs`, `file_ops.rs`, `overlay_bridge.rs`):** Continued `RegEnumValueW` enumeration past `ERROR_MORE_DATA`, made `trash_paths_batch_win32` return `false` when any path is rejected (relative/protected/symlink), added `OverlayBridge::attach` failure cleanup to break `Arc` cycles/join threads, and cleared `GWL_HWNDPARENT` on `detach()`.
- **MSIX / Store Auto-Launch (`crates/kapsul-win32/src/startup.rs`):** Mapped WinRT `StartupTaskState` ABI discriminants explicitly instead of `format!("{state:?}")`, fixing Store auto-launch always reporting `Unsupported`, and filtered `\0` in `add_startup_app_win32`.
- **Recycle Bin Relative-Path Guard (`crates/kapsul-win32/src/file_ops.rs`):** `prepare_path_for_shell_op` now rejects relative paths so `SHFileOperationW` (`FOF_ALLOWUNDO`) cannot permanently delete files.
- **UTF-8 Char-Boundary Panic Guards (`shell_links.rs`, `icon_extractor.rs`, `wallpaper.rs`, `health.rs`):** Replaced raw byte slicing with `str::get` / `is_ascii` checks.
- **Backend Reliability (`winget.rs`, `cleaner/worker.rs`, `desktop_watcher.rs`):** Added `kill_on_drop(true)` to `winget.exe` subprocesses, invalidated stale `CleanerWorker::last_scan` after cleaning, and made batch `AutoWatchEvent.id` values unique per item.
- **Frontend Reliability & 6-Language Polish (`DesktopOverlayApp.tsx`, `DesktopGroupWidgets.tsx`, `UsageView.tsx`, `App.tsx`):** Fixed `matchMedia` DPR listener leak, added request-ID race guard to `WeatherWidgetBody`, fixed `UsageView` missing icons on rapid range switches, localized `defaultCleanMode` toast across all 6 languages, preserved uninstall polling across language changes with tracked focus timer cleanup, and pointed `tests/core.test.ts` hybrid ICO verification to the shipped `src-tauri/icons/icon.ico`.
- **Packaging Scripts (`scripts/build-msix.ps1`, `scripts/store-publish.mjs`):** Aligned prerelease 4-part APPX version derivation with `build-release.ps1` and prevented boolean CLI flags from consuming following positional arguments.

### Changed
- **Build & CI Pipeline Speedups (`vite.config.ts`, `tsconfig.json`, `Cargo.toml`, `scripts/build-release.ps1`, `.github/workflows/*.yml`):**
  - Added a zero-dependency `lucide-react` direct-icon rewrite plugin in `vite.config.ts`, targeted `es2022`, and disabled redundant build-time gzip reporting — cutting Vite transformed modules from `1,674` to `198` (`-88%`) and `npm run build` wall time from `13.3s` to `2.9s` (`1.95s` Vite internal).
  - Enabled TypeScript `incremental` builds (`node_modules/.cache/tsconfig.tsbuildinfo`), restricted `types: []` for browser-only `src`/`shared`, and removed deprecated `baseUrl` — cutting cold `typecheck` from `28.1s` to `17.8s` and warm `typecheck` to `1.5s`.
  - Tuned Cargo workspace profiles (`[profile.dev]` `line-tables-only`, `[profile.dev.package."*"]` `debug = 0`, `scrypt` `opt-level = 2`, `[profile.release]` `codegen-units = 4` alongside `lto = "thin"`) to cut MSVC PDB generation, link time, and `rust-cache` size.
  - Upgraded `crates/kapsul-win32` from `windows 0.58` to `0.62`, workspace `reqwest` from `0.12` to `0.13`, and workspace `rand` from `0.8` to `0.10` (`SysRng`), removing unused `Win32_System_Ole` & `Win32_UI_Controls` features — cutting `Cargo.lock` from `540` to `517` crates (`41 -> 32` duplicate groups; single `windows 0.62.2`, `reqwest 0.13.5`, and `rand 0.10.5`).
  - Upgraded frontend toolchain to `vite 8.4.6` (Rolldown), `@vitejs/plugin-react 6.4.0`, `typescript 7.1.2`, and `lucide-react 1.98.0` with `"type": "module"` — cutting `node_modules` from `89` to `49` packages (0 vulnerabilities), cold `typecheck` to ~`2.6s`, and Vite production build to `1.21s` (`194` modules).
  - Split monolithic files into cohesive modules without altering public APIs or CSS cascade: `crates/kapsul-core/src/types/` (`mod`, `folder`, `cleaner`, `apps`, `desktop`), `crates/kapsul-core/src/groups/` (`mod`, `helpers`, `security`, `profiles`), `src/styles/` (7 ordered partials imported from `index.css`), and extracted 6-language UI modules (`src/components/{studio/studioI18n.ts,overlay/overlayI18n.ts,apps/appsI18n.ts}`).
  - Parallelized `.github/workflows/ci.yml` into `frontend` (`ubuntu-latest`) and `rust` (`windows-latest`), cached `cargo-tauri.exe` in `release.yml`, and honored `-SkipFrontendBuild` in `scripts/build-release.ps1` (`--config '{"build":{"beforeBuildCommand":""}}'`) to eliminate the duplicate frontend build on every release.
  - Fixed flaky `dot_git_directories_cannot_be_bypassed` proptest strategy in `crates/kapsul-core/tests/security_proptest.rs` that could randomly generate `".."` as a `.git` child segment.

## [2.1.2] - 2026-12-26

Desktop Groups experience & reliability release (`APPX 2.1.2.0`): fixes native external desktop drag-and-drop on WebView2 (Tauri `#14643`), fixes **Pull System Icons Here**, overhauls cohesive group color rendering across all surface themes, and redesigns the 6-language group customization UI/UX.

### Fixed
- **Desktop / Explorer → Capsule Group Drag-and-Drop (`#overlay` WebView2 OLE Drop Target):** Fixed the Windows WebView2 Tauri `#14643` bug where creating `#overlay` with `.visible(false)` prevented `Chrome_RenderWidgetHostHWND` from receiving `OleDropTargetInterface`, causing a 🚫 forbidden cursor on external desktop/Explorer file drops. `#overlay` is now built with `.visible(true)` (while remaining `.focused(false)`, transparent, chromeless, off-taskbar, and immediately clipped with an empty `SetWindowRgn`), added 4 px border-tolerance drop hit-testing, and added a permanent `inspect_overlay_drop_targets` assertion to `--spike`.
- **Pull System Icons Here (`Sistem İkonlarını Buraya Al`):** Fixed the right-click and Studio action that silently returned 0 items whenever Windows system icons were already hidden in `HKCU\...\HideDesktopIcons` or located in another Kapsül group. Added `DesktopGroupManager::pull_system_icons` (collects visible desktop icons from `NewStartPanel`, `ClassicStartMenu`, and live `IFolderView2`; relocates system icons from other *unlocked* groups while never touching password-locked vaults; falls back to standard Windows system icons when all are hidden), strengthened Explorer desktop refresh with `SHCNE_UPDATEDIR` on `FOLDERID_Desktop` PIDL + `SHCNE_ASSOCCHANGED` + `WM_COMMAND 0x7103`, and added individual 5-icon toggle pills in the Studio panel.
- **Studio Inspector Tab Bar Alignment:** Fixed `.desk-inspector-tabs` CSS grid (`repeat(4, ...)` → `repeat(3, ...)`) removing trailing empty space in the 3-tab inspector header.

### Changed
- **Cohesive Group Color Rendering (Header, Surface, Border & Badges):** Unified color/surface rendering into `computeGroupSurfaceVisuals` (`shared/groupAppearance.ts`) shared 1:1 by both the live Windows overlay (`DesktopOverlayApp.tsx`) and Studio preview (`LiveDesktopPreview.tsx`). Selecting any color now cohesively tints the header bar, glass/matte body, border, and item-count pill across **Dark** (dark color-infused glass), **Light** (soft pastel frosted glass), and **Tinted** (full-color panel with automatic WCAG foreground contrast), while Neutral (`#e4e4e7`) preserves classic monochrome glass. Updated `DESKTOP_GROUP_COLORS` to a curated 10-color palette.
- **Redesigned Group Customization UI/UX (6 Languages — `en`, `tr`, `de`, `es`, `fr`, `pt`):**
  - **Studio Appearance Tab:** Live mini-window style preset cards reflecting the selected group's actual color, 10-color swatch grid with active checkmarks + HEX/Neutral pill + custom color wheel, visual Surface Mode cards (`Dark` / `Light` / `Tinted`), and grouped `Glass & Opacity` and `Frame & Corners` cards.
  - **Studio Layout & Content Tabs:** Separated `Header Bar` and `Content Display` cards, upgraded quick placement to a 2D visual Screen Snap Pad with live `W × H` readout, and added a dedicated `Windows System Icons` toggle section (`This PC`, `Recycle Bin`, `Control Panel`, `User's Files`, `Network`) + `Pull All`.
  - **Overlay Quick Style Drawer (`.dg-style-bar`):** Reorganized with clear section labels, blur chip toggle, readable contrast on both light and dark group surfaces, and a direct **All Settings** button to open the full Studio inspector on that group.
- **Regression Tests:** Added Rust tests for `pull_system_icons` relocation & locked-vault isolation (`phase5_desktop_groups.rs`) and Vitest coverage for `computeGroupSurfaceVisuals` (`core.test.ts`; **112/112** total tests).

## [2.1.1] - 2026-12-26

Patch release (`APPX 2.1.1.0`) fixing Desktop-to-group file drag-and-drop and cross-group/in-group item drag-and-drop on Windows WebView2.

### Fixed
- **Desktop / Explorer → Capsule Group Drag-and-Drop:** Switched `window.kapsul.groups.onNativeFileDrop` in `src/bridge/kapsulBridge.ts` from untargeted `event.listen` (`EventTarget::Any`, which Tauri v2's `emit_to(EventTarget::AnyLabel)` drops silently) to window-targeted `WebviewWindow.onDragDropEvent` (with targeted `tauri://drag-enter|over|drop|leave` fallback). Updated `#overlay` hit-testing to use clamped `displayGroups` in reverse Z-order and cache `enter` paths cleanly.
- **Cross-Group & Same-Group Item Drag-and-Drop:** Replaced HTML5 `draggable` (`onDragStart`/`onDrop`, which WebView2 disables when Tauri's native OLE `IDropTarget` is active on Windows) with pointer-event item dragging in `DesktopOverlayApp.tsx` (6 px threshold, pointer capture, chromeless `setInteractiveMode(true)` region unclipping across groups and empty desktop space, row/midpoint slot calculation in grid and list views, floating monochrome drag ghost with 6-language desktop-eject badge, `Escape` cancel, and empty source vault cleanup on cross-group vault moves).
- **Regression Tests:** Added cross-group/same-group `move_item` + desktop `add_items` Rust tests (`phase5_desktop_groups.rs`) and window-targeted `onDragDropEvent` Vitest coverage (`bridge.test.ts`; **110/110** total tests).

## [2.1.0] - 2026-12-25

Security hardening, Junk Cleaner UX/safety upgrades, Ed25519 signed releases, and documentation accuracy release (`APPX 2.1.0.0`).

> **Upgrading from `v1.9.18` (Electron)?** Desktop Zones were removed from the UI, tray, Command Palette, and tour in `v2.0.1` to streamline desktop management around Capsule Groups. Existing `state.json` files, backups, and `scrypt` vault passwords remain fully backward-compatible.

### Security
- **Ed25519 Signed Releases (`SHA256SUMS.txt.sig`):** Added mandatory fail-closed Ed25519 (`verify_strict`, RFC 8032) verification in `kapsul-core::updater` and `src-tauri/src/services/updater.rs` against the embedded release public key (`f378e98d7e508c70a7184c470ff4e27c27eef8ed85acd0c39a41295e87798f86`). The updater refuses unsigned or tampered `SHA256SUMS.txt` manifests before trusting any binary hash. CI now signs every release via zero-dep `scripts/sign-release.mjs` and publishes `SHA256SUMS.txt.sig`.
- **8.3 Short-Path Guard:** Closed Windows 8.3 short-path bypasses (e.g. `C:\PROGRA~1\...`) in `kapsul-core::safety` via native `GetLongPathNameW` FFI with ancestor-prefix expansion for nonexistent descendants and a zero-syscall fast path when no `~` segment is present.
- **Narrowed Windows Walk Allowlist:** Restricted `ALLOWED_WINDOWS_SUBDIRS` strictly to `Temp`, `Logs\CBS`, and `Logs\DISM` (removing the unused `SoftwareDistribution\Download`, `Minidump`, and `Prefetch` allowlist entries).

### Added
- **1-Hour Default Temp Safety Buffer & Opt-In Recent Temp Toggle:** Restored a 1-hour (`min_age_ms`) safety buffer by default for `UserTemp` and `WindowsTemp` to avoid touching active installer/application temp files, paired with an opt-in **Include recent temp files (< 1 hour)** toggle (default OFF) in Cleaner (`JunkScanOptions.includeRecentTemp`) for aggressive cleanup on demand.
- **Recycle Bin Inline Notice for Temp Categories:** Added a monochrome inline notice in Cleaner when `Recycle Bin` mode is selected alongside User/Windows Temp items, offering a one-click switch to Permanent Delete (still guarded by the confirmation modal) to avoid needlessly inflating the Recycle Bin.
- **Expanded Rust Security & Regression Test Suite:** Added `proptest` fuzzing for path guards, registry allowlists, and adversarial custom JSON rules (`security_proptest.rs`), partial-apply/undo rollback & `v1.9.18` Electron `scrypt` vault compatibility fixtures (`move_rollback_and_vault.rs`), real NTFS junction & locked/read-only temp cleaner tests (`phase3_cleaner_disk.rs`), and Ed25519 Node→Rust signing E2E tests (`phase6_updater.rs`).
- **Desktop Overlay Test Matrix:** Added [docs/OVERLAY_TEST_MATRIX.md](docs/OVERLAY_TEST_MATRIX.md) covering Multi-Monitor/Mixed DPI, Win10 vs Win11 DWM, `explorer.exe` restart, `Win+D`/Aero Peek, Virtual Desktops, RDP/Lock/Sleep, and interactive drag/input verification.

### Changed
- **6-Language Cleaner Sync:** Updated `user-temp`, `windows-temp`, `windows-logs`, recent-temp opt-in, and Recycle Bin notice strings across all 6 languages (`en`, `tr`, `de`, `es`, `fr`, `pt`).
- **Honest RAM & Screenshot Docs:** Updated `README.md` with full measured RAM footprints across all 4 states (including `msedgewebview2.exe` subprocesses), WebView2 Evergreen Bootstrapper network disclosure, and `v1.9.18` screenshot capture notes.

## [2.0.2] - 2026-12-25

Patch release (`APPX 2.0.2.0`) fixing overlay frame chrome during desktop drags and hardening Windows temp folder cleanup reliability.

### Fixed
- **Overlay Drag Frame & DWM Chrome:** Stripped `tao` caption/border/thick-frame/sysmenu window styles in favor of strict `WS_POPUP`, added `install_overlay_chrome_guard` (`WM_NCCALCSIZE`, `WM_NCPAINT`, `WM_NCACTIVATE`, `WM_STYLECHANGING`), and suppressed DWM non-client rendering/borders/transitions so dragging desktop group items never flashes an unwanted title bar or window frame.
- **`%TEMP%` & `C:\Windows\Temp` Cleanup Thoroughness:** Removed the 24-hour age cutoff for `UserTemp` and `WindowsTemp`, raised recursive traversal depth to 32, added safe read-only attribute clearing (restored if a file is locked), bottom-up empty subdirectory pruning, Win32 8.3 short-path expansion (`resolve_long_path_win32`), extended-length path handling, and resilient Recycle Bin batch fallback (`trash_items_resilient`) so one locked sibling no longer aborts an entire batch.
- **Safe Windows Temp & Log Root Traversal:** Added `is_allowed_windows_walk_root` so the cleaner can traverse inside `C:\Windows\Temp`, `Logs\CBS`, and `Logs\DISM` while `is_protected_path` continues to forbid deleting or mutating those root directories themselves. *(Note: `SoftwareDistribution\Download`, `Minidump`, and `Prefetch` were included only as allowlist entries—never built-in cleaner rules—and were removed from the allowlist in `2.1.0`.)*
- **Cleaner Descriptions (6 Languages):** Updated `user-temp` and `windows-temp` category descriptions across `en`, `tr`, `de`, `es`, `fr`, and `pt` to accurately reflect immediate cleanup behavior.

## [2.0.1] - 2026-12-24

First stable Rust + Tauri v2 release (`APPX 2.0.1.0`), consolidating all `v2.0.1-alpha` hardening plus desktop overlay stability, usage accuracy, and group UX upgrades.

### Added
- **Group Right-Click → Customize (`Özelleştir`):** Opens Kapsül straight to the target group's customization panel (6 languages, works from silent tray mode).
- **Desktop Groups UX Refresh:** Split the inspector into **Appearance**, **Layout**, and **Items** sub-tabs with preset swatch previews, 5-point Quick Position Snap, Quick Size presets, native multi-file **Add Items**, and **System Icons** import.
- **Native Windows Uptime Notifications:** Win32 `Shell_NotifyIconW` (`NIF_INFO`) notifications (`crates/kapsul-win32/src/notifications.rs`) for uptime reminders and Settings **Test**.

### Changed
- **Zones Removed from UI:** Removed Desktop Zones from the Desktop view, tray, Command Palette, and tour (`DesktopZonesStudio.tsx` deleted; `state.json` and backup fields remain backward-compatible).

### Fixed
- **Overlay `AppHangB1` Deadlock:** Eliminated cross-thread AB-BA deadlock in `overlay_bridge.rs` (`SWP_ASYNCWINDOWPOS`, `ShowWindowAsync`, removed `EVENT_SYSTEM_CAPTURESTART` storm, single coalescing repin worker) and dropped synchronous Explorer COM calls from `groups_update` / `groups_sync_regions`.
- **Unwanted Overlay Window on Drag:** Cleared overlay HWND title, kept `WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE` during drags, and switched `win.show()` calls to Win32 `SW_SHOWNOACTIVATE`.
- **Dynamic DPI & Resolution Tracking:** Added zero-COM `get_primary_monitor_work_area()`, physical-pixel `resize_to_work_area`, and always-on `DisplayChangeListener` (`WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `SPI_SETWORKAREA`).
- **Drag-and-Drop Precision:** Exact cursor-midpoint slot calculation, insertion bars and ghost slots for internal/external drags, and automatic `manual` sort on reorder.
- **Desktop Studio Contrast:** Replaced undefined `--bg-root` / `--bg-subtle` CSS tokens with `--accent-ink` / `--bg-inset`.
- **60+ Days Unused Accuracy:** Fixed UWP `ApplicationFrameWindow` → `CoreWindow` PID resolution, improved `match_app_to_usage`, added read-only `UserAssist` history + running-process check + `< 60d` install/tracking guards.
- **Alt+Space System Menu & Settings:** Added `SetWindowSubclass` guard for `SC_KEYMENU`, fixed default `globalPaletteShortcut` to `false`, extended `defaultCleanMode` to Disk Analyzer (`clean_analyzed_files`), fixed `CleanerView` reset & `.segmented button.active` contrast, added `reconcile_auto_launch_on_startup_win32` + boot-race retries, fixed `watchedDirs` fallback, `backup_import` live sync, and Settings error toasts.

## [2.0.1-alpha] - 2026-12-23 (Pre-release)

Security hardening, updater reliability, UI/DPI polish, and performance pass on Rust + Tauri v2.

- **APPX 4-Part Mapping:** `2.0.1-alpha` → `2.0.0.9001`, `2.0.1` → `2.0.1.0` (`alpha.N` = `9000+N`, `beta.N` = `9100+N`, `rc.N` = `9200+N`).
- **Security & Safety:** Strict CSP (`script-src 'self'; object-src 'none'`); catalog-verified `apps_uninstall`; `url::Url` allowlist for `system_open_external`; UNC/missing-dir block in `folder_open_path`; traversal/reparse blocks in `startup` and `subfolder`; aligned PDH/`VerQueryValueW` buffers; `ERROR_MORE_DATA` and Turkish `'İ'` UTF-8 panic fixes; `GetMessageW` `-1` guard; 5 s COM reply timeouts; poison-safe `undo_redo`; `ActiveJobGuard`; `state.json.corrupt.<ts>` preservation.
- **Updater:** Strict stable/pre-release channel isolation; no cross-mode asset fallback; PE header + 2 MB–256 MB bounds; hop-by-hop HTTPS redirect trust; fail-closed `SHA256SUMS.txt`; HTTP `Range` resume with 60 s stall timeout; pure-Rust `--apply-portable-update` with rollback; Win32 `ShellExecuteW` NSIS launch; Store Policy 10.2.5 wording across all 6 locales.
- **UI & Native Integration:** `TitleBar` drag (`core:window:allow-start-dragging`), native `tauri://drag-*` drop with DIP conversion, Win32 `GlobalHotkeyListener` (`Alt+Space`), `LiveDesktopPreview` DPI fix, CSS token and `FloatingDock` narrow-window fixes.
- **Performance:** Lazy-loaded tabs/modals and decoupled `#overlay` (`App` chunk `591.70 kB → 107.74 kB`, `#overlay` `312.89 kB → 101.97 kB`); `Condvar` `DesktopAutoWatcher` (`--autostart` RAM `8.07 MB → 3.52 MB`); metadata-cached `state.json`; `OnceLock` guards; `O(N)` Disk Analyzer sampling; batched `.lnk` extraction; `spawn_blocking` health junk scan.
- **Build & CI:** Updated `release.yml` to validate all 3 manifests, verify PE/APPX + 4-part version, build Setup + Portable + APPX + `SHA256SUMS.txt`, and block pre-releases from Store auto-submission.

## [2.0.0-alpha] - 2026-12-23 (Pre-release)

Full migration from Electron to native **Rust + Tauri v2** (Phases 0–8):
- Rewrote core (`kapsul-core`), Win32/COM/WinRT layer (`kapsul-win32`), and host (`src-tauri`) with zero `powershell.exe`, `reg.exe`, `tasklist`, or runtime C# helpers.
- Removed `electron/`, `electron-builder`, and Node-side services while keeping `state.json`, `scrypt` hashes, and all 25 `window.kapsul` namespaces compatible.
- Cut portable binary size to ~9.5 MB and Store `.appx` to ~4.1 MB.

## [1.9.18] - 2026-12-19

Final Electron-generation stable release:
- Added 6-language pickers (English default) to NSIS and first-run setup wizards.
- Made Weather IP geolocation and startup update checks explicit opt-in (default off).
- Hardened Microsoft Store Policy 10.2.5 notify-only compliance.
- Added adversarial filesystem, fuzz, lock/`ENOSPC` rollback, and privacy tests.
