<div align="center">

<img src="build/cover.png" alt="Kapsül — Windows Desktop Command Center" width="100%" />

# Kapsül

**Windows masaüstünü ve İndirilenler'i düzenle, gerekirse geri al — Organize your Windows desktop and Downloads, undo anytime.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Available-0078D4?style=for-the-badge&logo=microsoft&labelColor=12141a)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![CI](https://img.shields.io/github/actions/workflow/status/suleymanibis/kapsul-desk/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=f59e0b&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-38bdf8?style=for-the-badge&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Languages](https://img.shields.io/badge/Languages-TR%20%7C%20EN-34d399?style=for-the-badge&labelColor=12141a)](#-features--özellikler)
[![License](https://img.shields.io/badge/License-MIT-a3a8b8?style=for-the-badge&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website & Download**](https://suleymanibis.dev/apps/kapsul) · [**Promo Video (1080p)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/kapsul-v1.7.0-promo.mp4) · [**Setup Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/Kapsul-Setup-1.7.0.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/Kapsul-1.7.0-Portable.exe) · [**All Releases**](https://github.com/suleymanibis/kapsul-desk/releases)

</div>

---

## Promo Video / Tanıtım Videosu (v1.7.0 · 1080p)

<div align="center">

[![Watch Kapsül v1.7.0 Promo Video (1080p MP4)](https://img.shields.io/badge/▶%20Watch%20Promo%20Video-v1.7.0%20Full%20HD%201080p-f59e0b?style=for-the-badge&labelColor=0f172a)](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/kapsul-v1.7.0-promo.mp4)

[Direct 1080p MP4 (`kapsul-v1.7.0-promo.mp4` — 28s, Full HD + ambient audio)](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/kapsul-v1.7.0-promo.mp4)

</div>

---

## Showcase / Vitrin

### 1. Floating Desktop Group Windows (v1.7.0) + Wallpaper Zones
Create up to **5 translucent glass group windows** directly on your Windows desktop via classic right-click (**Add New Kapsül Group**) or 5 curated templates. Powered by a single native Win32 `SetWindowRgn` + `HWND_BOTTOM` layer, groups stay pinned beneath every app (never cover active windows on `Alt+Tab`, survive `Win+D`) and work seamlessly over animated wallpapers. Supports **bidirectional drag-and-drop** (vault items into slot #1 or drag right back out to the desktop), roll-up collapse, position lock, custom color/opacity, and native Windows System Icons (*This PC*, *Control Panel*, *Recycle Bin*). Prefer 0 MB background RAM? Switch to **Wallpaper Zones** mode anytime with **Named Profiles** and **Anti-Scramble Lock**.

<img src="screenshots/02-desktop-zones.png" alt="Kapsül v1.7.0 Floating Desktop Group Windows Studio" width="100%" />

### 2. Installed Apps & Games Catalog + Safe Uninstaller
Automatically scans Windows Registry, Start Menu `.lnk`, Steam (`libraryfolders.vdf` + `appmanifest_*.acf`), Epic Games, Riot Games, and Microsoft Store (UWP). Keeps IDEs (`VS Code`, `IntelliJ`, `Docker`, `Terminal`) strictly separated from Browsers (`Chrome`, `Firefox`, `Edge`) and Games, with native icons, 1-click launch, favorites, custom overrides, and a **Safe Uninstaller** that flags system-critical drivers, Windows core components, and security software with mandatory risk warnings.

<img src="screenshots/01-apps-catalog.png" alt="Kapsül Installed Apps & Games Catalog" width="100%" />

### 3. Folder Categorizer, Subfolder Manager & Downloads Auto-Watch
Analyze any folder (`Downloads`, `Documents`, or any directory on disk) and organize loose files by Smart Category, Extension, Date, Size, or Custom Rules. Enable **Downloads Auto-Watch** to sort newly downloaded files automatically while safely skipping incomplete `.crdownload` / `.part` / `.tmp` downloads until finished. Switch to **Subfolder Manager** to inline-rename, bulk-rename, move, or auto-group subfolders by content — all with 100% transactional **Undo** history.

<img src="screenshots/03-folder-organizer.png" alt="Kapsül Folder Categorizer & Downloads Auto-Watch" width="100%" />

### 4. High-Speed 48x Parallel Junk Cleaner (Live Progress)
Scans `%TEMP%`, `C:\Windows\Temp`, browser disk caches (never touches cookies, logins, or bookmarks), Recycle Bin, thumbnail cache, crash dumps, stale 30+ day installers, and empty folders. Powered by a **48-thread parallel deletion engine** (Permanent mode) and **batched Win32 `SHFileOperationW`** (Recycle Bin mode) with a real-time progress bar, freed MB readout, files/sec speed, and Cancel button.

<img src="screenshots/04-junk-cleaner.png" alt="Kapsül 48x Parallel Junk File Cleaner" width="100%" />

### 5. Startup Manager, Live Resource Telemetry, Tray Profiles & JSON Backup
Manage Windows boot items (synced with Task Manager's `StartupApproved` registry keys — enable/disable, add any installed app or `.exe`, remove), track real per-app **active usage time, average/peak RAM, CPU %, WDDM GPU %, and disk storage**, switch **Work ↔ Gaming** desktop profiles from the System Tray, back up portable rules/profiles as schema-validated JSON, and toggle **Turkish & English (TR / EN)** anytime.

<img src="screenshots/05-settings-autowatch.png" alt="Kapsül Command Center, Telemetry & JSON Backup" width="100%" />

---

## Features / Özellikler

- **Smart App & Game Catalog + Uninstaller:** Registry + Start Menu + Steam + Epic + Riot + UWP discovery, native Windows icons, instant search (`Ctrl+K`), favorites, category overrides, and safe uninstall with **critical system/driver protection warnings**.
- **Startup Applications Manager:** View all Registry & Startup Folder entries, toggle ON/OFF without losing entries (synced with Windows Task Manager), add installed apps or `.exe` files to startup, and see boot impact badges.
- **App Usage & Resource Telemetry:** Tracks active foreground time, open session duration, rolling average & peak **RAM**, **CPU %**, **WDDM GPU %**, and **disk storage** across `Today`, `Last 7 Days`, and `All Time`.
- **Floating Desktop Group Windows (New Fences-Style Mode) + 5 Templates:** Add up to 5 translucent, smooth-animated, collapsible (roll-up), lockable, color/opacity-customizable group windows directly on your desktop via a single lightweight Win32 `SetWindowRgn` + `HWND_BOTTOM` overlay layer (never covers any app, survives `Win+D`). Supports bidirectional drag-and-drop (drop desktop apps/folders into slot #1 with single-icon vaulting, or drag items right back out onto the desktop), Windows system icons (*This PC*, *Control Panel*, *Recycle Bin*), classic Windows Desktop right-click (**Add New Kapsül Group**), and group right-click actions (*Refresh*, *Rename*, *Pull System Icons*, *Lock*, *Collapse*, *Remove & Restore*).
- **Visual Desktop Zones (Wallpaper Mode), Named Profiles, Anti-Scramble Lock & Live Auto-Watch:** Keep the 0 MB-when-closed wallpaper zones mode alongside Window Groups — *Command Quad*, *Developer Workbench*, *Minimalist Edge Rails*, *Gamer Arena*, *6-Zone Full Split* — save multiple named desktop profiles (*Work*, *Gaming*, *Focus*, *Presentation*) and switch in 1 click from the **System Tray**, enable **Icon Anti-Scramble Lock** to automatically snap icons back after fullscreen games/RDP/monitor changes, plus classic *Organize Into Folders* (6 patterns), 1-click snapshot restore, and live desktop watcher.
- **Folder & Subfolder Organizer + Downloads Auto-Watch:** File categorization (5 modes + custom extension rules), live **Downloads / Folder Auto-Watch** (skips incomplete `.crdownload` / `.part` / `.tmp` / `.opdownload` files until finished and logs every move for Undo), plus subfolder inline/bulk renaming, moving, creation, and content-based auto-grouping — 100% reversible via Undo.
- **Fast Parallel Junk Cleaner:** Real-time progress deck (%, speed, freed MB, cancel), 48-way concurrent permanent delete, batched Win32 Recycle Bin mover, strict system directory blocklist.
- **Portable JSON Profile Backup (Export / Import):** Export and import settings, custom folder rules, app category overrides, favorites, and desktop profiles as schema-validated portable JSON (machine-specific paths and history excluded).
- **Optional In-App Auto-Updater:** Quietly checks GitHub Releases (and Microsoft Store DisplayCatalog in Store builds) on launch; shows a non-blocking update pill & banner with release notes, live download progress, SHA-256 + MZ binary verification, and 1-click **Restart & Install** for both **Setup** and **Portable** builds. Users can click **Later**, **Skip This Version**, or keep using an older release indefinitely.
- **Full EN / TR Localization, System Tray & About:** Instant bilingual toggle, minimize to tray, launch on Windows startup.
- **Automated CI/CD & Store Sync Pipeline (GitHub Actions):** Every push/PR runs Windows `typecheck`, `vitest`, and production `build` (`.github/workflows/ci.yml`), version tags (`v*.*.*`) automatically build, verify, hash (`SHA256SUMS.txt`), and publish Windows Setup + Portable releases (`.github/workflows/release.yml`), and a scheduled reconciliation job tracks Microsoft Store parity (`.github/workflows/store-sync.yml`).

---

## Download / İndirme (v1.7.0)

| Package | Description | Download |
| :--- | :--- | :--- |
| **Microsoft Store** | Official Microsoft-signed MSIX package with automatic Store updates | [Microsoft Store (9NHKP673L85Z)](https://apps.microsoft.com/detail/9NHKP673L85Z) |
| **Windows Installer** | Standard setup wizard (Start Menu & Desktop shortcuts) | [Kapsul-Setup-1.7.0.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/Kapsul-Setup-1.7.0.exe) |
| **Windows Portable** | Single standalone executable, no installation required | [Kapsul-1.7.0-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.7.0/Kapsul-1.7.0-Portable.exe) |

Or install directly via **WinGet** (Windows 10/11):
```powershell
winget install 9NHKP673L85Z
```

> Project showcase & release notes: **[suleymanibis.dev/apps/kapsul](https://suleymanibis.dev/apps/kapsul)**

---

## Tech Stack

- **Desktop Runtime:** Electron 35 + Node.js
- **Frontend:** React 19 + TypeScript + Vite 6 + Lucide Icons
- **Windows Integration:** Native Win32 Shell `IFolderView2` / `IShellWindows` COM interop, `SHFileOperationW` batched Recycle Bin, `StartupApproved` Registry API, Windows WDDM GPU & Process counters, GDI+ wallpaper compositor
- **Tests & CI/CD:** Vitest (50 unit & integration tests covering categorizer, uninstaller criticality, startup parser/validation, usage normalization, auto-updater semver/SHA-256/Store catalog reconciliation/scripts, dynamic Store publish engine, Floating Desktop Group Windows vaulting/drag-out/system icons/templates/Win32 regions/context menu, Downloads/Folder Auto-Watch stability + partial-download guard, Anti-Scramble icon lock, Named Desktop Profiles, portable JSON backup validation, atomic storage concurrency, active zone profile persistence, chained/case-only rename undo, zone layout/free-slot math, folder/subfolder undo, and safety guardrails) + GitHub Actions CI, Release & Store Sync pipelines

---

## Build From Source

```powershell
git clone https://github.com/suleymanibis/kapsul-desk.git
cd kapsul-desk
npm install
npm start
```

Development, tests, and Windows `.exe` packaging:

```powershell
npm run dev        # Vite + Electron dev mode
npm test           # Run Vitest suite
npm run typecheck  # Strict TypeScript check
npm run dist:exe   # Build Portable + Setup .exe
```

---

## Author & License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · Released under the **MIT License** · [Privacy Policy](PRIVACY.md).
