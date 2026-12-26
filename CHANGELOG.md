# Changelog

All notable changes to **Kapsül** are documented here. Follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
