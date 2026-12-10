<div align="center">

<img src="build/cover.png" alt="Kapsül v1.9.0 — Windows Desktop Command Center" width="100%" />

# Kapsül

**Windows masaüstü komuta merkezi — Organize your Windows desktop, apps, and disk, undo anytime.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Available-0078D4?style=for-the-badge&logo=microsoft&labelColor=070708)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![CI](https://img.shields.io/github/actions/workflow/status/suleymanibis/kapsul-desk/ci.yml?branch=main&style=for-the-badge&label=CI&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=ffffff&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-e4e4e7?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Languages](https://img.shields.io/badge/Languages-TR%20%7C%20EN-34d399?style=for-the-badge&labelColor=070708)](#-features--özellikler)
[![License](https://img.shields.io/badge/License-MIT-a1a1aa?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website & Download**](https://suleymanibis.dev/apps/kapsul) · [**Setup Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.1/Kapsul-Setup-1.9.1.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.1/Kapsul-1.9.1-Portable.exe) · [**All Releases**](https://github.com/suleymanibis/kapsul-desk/releases)

</div>

---

## Showcase / Vitrin (v1.9.0)

### 1. Monochrome Command Deck, Floating Dock & Dark / Light Theme
A distraction-free monochrome `#070708` / `#FFFFFF` interface built around a **Square-Tile Command Deck**, an elevated **Floating Quick-Switch Dock**, and instant **Dark / Light** and **TR / EN** toggles. Live health, RAM, disk, and auto-watch indicators sit cleanly at the top alongside your pinned frequent apps.

<img src="screenshots/01-command-deck.png" alt="Kapsül v1.9.0 Monochrome Command Deck" width="100%" />

### 2. Floating Desktop Group Windows & Wallpaper Zones
Create up to **5 translucent group windows** directly on your Windows desktop via classic right-click (**Add New Kapsül Group**) or 5 curated templates. Powered by a single native Win32 `SetWindowRgn` + `HWND_BOTTOM` layer, groups stay pinned beneath every app (never cover active windows on `Alt+Tab`, survive `Win+D`) and support **bidirectional drag-and-drop** (vault items into slot #1 or drag right back out to the desktop), roll-up collapse, position lock, custom color/opacity, and native Windows System Icons (*This PC*, *Control Panel*, *Recycle Bin*). Prefer 0 MB background RAM? Switch to **Wallpaper Zones** mode anytime with **Named Profiles** and **Anti-Scramble Lock**.

<img src="screenshots/02-desktop-zones.png" alt="Kapsül v1.9.0 Floating Desktop Group Windows Studio" width="100%" />

### 3. Installed Apps Catalog, WinGet App Updater & Safe Leftover Scanner
Automatically scans Windows Registry, Start Menu `.lnk`, Steam (`libraryfolders.vdf` + `appmanifest_*.acf`), Epic Games, Riot Games, and Microsoft Store (UWP). Scan for updates in one click with the official Windows **WinGet** engine (`Update` per app or `Update All`), protect system-critical drivers with mandatory risk warnings, and run the post-uninstall **Safe Leftover Scanner** to move orphaned `%APPDATA%` / `%LOCALAPPDATA%` / `%ProgramData%` folders to the Recycle Bin only after your approval.

<img src="screenshots/01-apps-catalog.png" alt="Kapsül v1.9.0 Installed Apps & WinGet Updater" width="100%" />

### 4. Folder Organizer, Rich Rules & Downloads Auto-Watch
Analyze `Downloads`, `Documents`, or any folder on disk and organize files by Smart Category, Extension, Date, Size, or **Rich Custom Rules** (filename glob/regex patterns like `Fatura*`, minimum file age in days, and minimum file size in MB). Enable **Downloads Auto-Watch** to sort newly downloaded files automatically while safely skipping incomplete `.crdownload` / `.part` / `.tmp` downloads — 100% reversible via **Undo**.

<img src="screenshots/03-folder-organizer.png" alt="Kapsül v1.9.0 Folder Organizer & Downloads Auto-Watch" width="100%" />

### 5. Parallel Junk Cleaner, 3-Stage Duplicate & Disk Analyzer + Dev/Gamer Packs
Clean `%TEMP%`, browser disk caches, Recycle Bin, thumbnails, and stale installers with a **48-thread parallel engine** and real-time progress bar. Switch to **Disk Analysis** for a high-speed **3-stage Duplicate Finder** (size grouping, 64 KB head+tail SHA-256, full SHA-256 verification) and Large File explorer, or opt into **Developer & Gamer Packs** (`npm`/`pnpm`/`yarn`/`pip`/`NuGet`/`Gradle`/`Cargo` caches, **Stale 30+ day `node_modules` Hunter**, NVIDIA/AMD shader caches, Steam `_CommonRedist`).

<img src="screenshots/04-junk-cleaner.png" alt="Kapsül v1.9.0 Junk Cleaner & Disk Analyzer" width="100%" />

### 6. PC Health Summary, Live Resource Telemetry & Activity Feed
See your PC's health at a glance: **unused heavy apps** (>500 MB and untouched for 60+ days), **high-impact startup items**, and **accumulated temporary files**, paired with a clean 4-column activity feed tracking active time, average/peak RAM, CPU %, WDDM GPU %, and disk usage across `Today`, `Last 7 Days`, and `All Time`.

<img src="screenshots/05-settings-autowatch.png" alt="Kapsül v1.9.0 PC Health Summary & Resource Telemetry" width="100%" />

### 7. Instant Global Command Palette (`Ctrl+K` / `Alt+Space`)
Open the keyboard-first Command Palette from anywhere to launch installed apps & games, manage your pinned **Frequent Apps**, switch **Work / Gaming** desktop profiles, or fire instant actions like *Organize Downloads*, *Clean Temp Files*, or *Open Startup Apps*.

<img src="screenshots/06-command-palette.png" alt="Kapsül v1.9.0 Global Command Palette" width="100%" />

---

## Features / Özellikler

- **Monochrome Command Deck & Dark/Light Mode:** Clean `#070708` / `#FFFFFF` high-contrast design with a square-tile home hub, elevated bottom quick-switch dock, portal-centered modals (always centered regardless of scroll depth), and zero neon clutter.
- **Floating Desktop Group Windows + Private Password Vaults & Wallpaper Zones:** Up to 5 calm, low-glare monochrome desktop group windows via a Win32 `SetWindowRgn` + `GWL_HWNDPARENT` desktop layer (survives **Show Desktop / `Win+D`** and stays strictly beneath normal apps), full custom color picker + `#HEX` input, **password-protected private vault groups** (`scrypt` + hidden contents when locked), bidirectional drag-and-drop, and Windows system icons — alongside 0 MB-when-closed **Wallpaper Zones**, **Named Profiles** in the System Tray, **Desktop Auto-Watch** (compatible with both Groups & Zones), and **Icon Anti-Scramble Lock**.
- **Global Command Palette (`Ctrl+K` / Optional `Alt+Space`) & Smart Window Focus:** Launch any installed app or game (automatically brings already-running app windows to the foreground instead of opening duplicates), pin/edit Frequent Apps, switch desktop profiles, and run quick actions instantaneously.
- **Unified Undo (`Ctrl+Z`) & Redo (`Ctrl+Y`):** Exact step-by-step undo and redo across file/folder organization, subfolder renames/moves, and desktop group edits.
- **Folder & Subfolder Organizer + Rich Rules & Dual-Folder Auto-Watch:** Smart Category, Extension, Date, Size, and Rich Custom Rules (filename pattern, age days, min MB), plus live **Folder Auto-Watch for up to 2 folders simultaneously** (safely waits for incomplete `.crdownload` / `.part` / `.tmp` files) and transactional **Undo / Redo**.
- **48x Parallel Cleaner, 3-Stage Duplicate Finder & Dev/Gamer Packs:** Real-time progress deck with cancel, batched Win32 Recycle Bin mode, 3-stage SHA-256 duplicate & large file analyzer, 30+ day stale `node_modules` hunter, and opt-in Developer/Gamer cache packs.
- **PC Health Summary & Startup Manager:** Actionable health card (unused >500 MB apps, high-impact startup apps, pending junk), Task Manager-synced `StartupApproved` manager, and live RAM/CPU/WDDM GPU telemetry.
- **Portable JSON Profile Backup & In-App Auto-Updater:** Export/import settings, custom rules, overrides, favorites, pinned palette apps, and desktop profiles as schema-validated JSON; non-blocking GitHub Releases & Microsoft Store update checks with SHA-256 + MZ verification.
- **Full TR / EN Localization & Privacy First:** 100% local execution, zero telemetry, zero accounts, MIT open source.

---

## Download / İndirme (v1.9.1)

| Package | Description | Download |
| :--- | :--- | :--- |
| **Microsoft Store** | Official Microsoft-signed MSIX package with automatic Store updates | [Microsoft Store (9NHKP673L85Z)](https://apps.microsoft.com/detail/9NHKP673L85Z) |
| **Windows Installer** | Standard setup wizard (Start Menu & Desktop shortcuts) | [Kapsul-Setup-1.9.1.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.1/Kapsul-Setup-1.9.1.exe) |
| **Windows Portable** | Single standalone executable, no installation required | [Kapsul-1.9.1-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.1/Kapsul-1.9.1-Portable.exe) |

Or install directly via **WinGet** (Windows 10/11):
```powershell
winget install 9NHKP673L85Z
```

> Project showcase & release notes: **[suleymanibis.dev/apps/kapsul](https://suleymanibis.dev/apps/kapsul)**

---

## Tech Stack

- **Desktop Runtime:** Electron 45 + Node.js
- **Frontend:** React 19 + TypeScript + Vite 6 + Lucide Icons
- **Windows Integration:** Native Win32 Shell `IFolderView2` / `IShellWindows` COM interop, `SetWindowRgn` + `HWND_BOTTOM` desktop overlay, `SHFileOperationW` batched Recycle Bin, `StartupApproved` Registry API, Windows `winget` CLI bridge, WDDM GPU & Process counters, GDI+ wallpaper compositor
- **Tests & CI/CD:** Vitest 5 (**63 unit & integration tests** covering categorizer, uninstaller criticality, leftover scanner, WinGet parser, 3-stage duplicate & stale `node_modules` analyzer, PC health summary, rich folder rules, Turkish search normalization, startup parser, Windows Store/Win32 auto-launch, password-protected private desktop groups, unified `Ctrl+Z`/`Ctrl+Y` undo/redo, dual-folder auto-watch, Desktop Groups auto-watch matching, running window focus activator, usage telemetry, auto-updater semver/SHA-256, Anti-Scramble icon lock, Named Profiles, JSON backup validation, and safety guardrails) + GitHub Actions CI, Release & Store Sync pipelines

---

## Build From Source

```powershell
git clone https://github.com/suleymanibis/kapsul-desk.git
cd kapsul-desk
npm install
npm start
```

Development, tests, and Windows `.exe` / `.appx` packaging:

```powershell
npm run dev        # Vite + Electron dev mode
npm test           # Run Vitest 5 suite (59 tests)
npm run typecheck  # Strict TypeScript check
npm run dist:exe   # Build Portable + Setup .exe
npm run dist:msix  # Build Microsoft Store .appx
```

---

## Author & License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · Released under the **MIT License** · [Privacy Policy](PRIVACY.md).
