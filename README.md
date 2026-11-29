<div align="center">

<img src="build/cover.png" alt="Kapsül — Windows Desktop Command Center" width="100%" />

# Kapsül

**Windows 10 / 11 için yerel Masaüstü Komuta Merkezi — All-in-One Open-Source Windows Desktop Command Center**

[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=f59e0b&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-38bdf8?style=for-the-badge&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Languages](https://img.shields.io/badge/Languages-TR%20%7C%20EN-34d399?style=for-the-badge&labelColor=12141a)](#-features--özellikler)
[![License](https://img.shields.io/badge/License-MIT-a3a8b8?style=for-the-badge&labelColor=12141a)](https://github.com/suleymanibis/kapsul-desk)

[**Website & Download**](https://suleymanibis.dev/apps/kapsul) · [**Setup Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.3.0/Kapsul-Setup-1.3.0.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.3.0/Kapsul-1.3.0-Portable.exe) · [**All Releases**](https://github.com/suleymanibis/kapsul-desk/releases)

</div>

---

## Preview / Öngösterim

### 1. Installed Apps & Games Catalog
Automatically scans Windows Registry, Start Menu `.lnk`, Steam (`libraryfolders.vdf` + `appmanifest_*.acf`), Epic Games, Riot Games, and Microsoft Store (UWP). Keeps IDEs (`VS Code`, `IntelliJ`, `Docker`, `Terminal`) strictly separated from Browsers (`Chrome`, `Firefox`, `Edge`) and Games, with native extracted icons, 1-click launch, favorites, and custom overrides.

<img src="screenshots/01-apps-catalog.png" alt="Kapsül Installed Apps & Games Catalog" width="100%" />

### 2. Visual Desktop Zones + Live Auto-Watch
Instead of running a heavy floating overlay daemon, Kapsül composites translucent labeled zone panels directly onto your existing Windows wallpaper (DPI & taskbar-aware) and places real desktop icons into their zones using Windows' official `IFolderView2::SelectAndPositionItems` COM API. Once applied, close the app for **0 MB background RAM**, restore your exact original wallpaper & icon positions in 1 click, or turn on **Live Auto-Watch** to drop newly downloaded desktop items straight into the first open slot in their zone.

<img src="screenshots/02-desktop-zones.png" alt="Kapsül Visual Desktop Zones Studio" width="100%" />

### 3. Folder Categorizer & Subfolder Manager
Analyze any folder (`Downloads`, `Documents`, or any directory on disk) and organize loose files by Smart Category, Extension, Date, Size, or Custom Rules. Switch to **Subfolder Manager** to inline-rename, bulk-rename (prefix, suffix, find/replace, case/slug, numbering), move subfolders into new or existing directories, or auto-group subfolders by their contents — all with full **Undo** history.

<img src="screenshots/03-folder-organizer.png" alt="Kapsül Folder Categorizer & Subfolder Manager" width="100%" />

### 4. Safe Junk File Cleaner
Scans `%TEMP%`, `C:\Windows\Temp`, browser disk caches (never touches cookies, logins, or bookmarks), Recycle Bin, thumbnail cache, crash dumps, stale 30+ day installers, and empty folders. Defaults to **Recycle Bin (Safe)** mode with protected system-path guardrails.

<img src="screenshots/04-junk-cleaner.png" alt="Kapsül Junk File Cleaner" width="100%" />

### 5. Full EN / TR Language, Settings & System Tray
Instant full English & Turkish switch from the titlebar or Settings, Live Desktop Auto-Watch delay & activity log, Minimize to System Tray, Windows Startup integration, and 1-click reset controls.

<img src="screenshots/05-settings-autowatch.png" alt="Kapsül Settings & Live Auto-Watch" width="100%" />

---

## Features / Özellikler

- **Smart App & Game Catalog:** Registry + Start Menu + Steam + Epic + Riot + UWP discovery, native Windows icons, instant search (`Ctrl+K`), favorites, and persistent category overrides.
- **Visual Desktop Zones (5 Built-in Patterns):** *Command Quad*, *Developer Workbench*, *Minimalist Edge Rails*, *Gamer Arena*, and *6-Zone Full Split* — plus classic *Organize Into Folders* (6 patterns) and full 1-click snapshot restore.
- **Live Desktop Auto-Watch:** Optional real-time desktop watcher (`fs.watch` + free-slot collision check) that automatically routes newly created desktop files and shortcuts into their matching zone.
- **Folder & Subfolder Organizer:** File categorization (5 modes + custom extension rules) plus full subfolder inline/bulk renaming, moving, creation, and content-based auto-grouping — 100% reversible via Undo.
- **Junk File Cleaner:** Transparent file preview before cleanup, Recycle Bin or permanent delete mode, strict system directory blocklist.
- **Bilingual (TR / EN) + System Tray:** Complete Turkish & English localization, minimize to tray, launch on Windows startup.

---

## Download / İndirme (v1.3.0)

| Package | Description | Download |
| :--- | :--- | :--- |
| **Windows Installer** | Standard setup wizard (Start Menu & Desktop shortcuts) | [Kapsul-Setup-1.3.0.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.3.0/Kapsul-Setup-1.3.0.exe) |
| **Windows Portable** | Single standalone executable, no installation required | [Kapsul-1.3.0-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.3.0/Kapsul-1.3.0-Portable.exe) |

> Project showcase & release notes: **[suleymanibis.dev/apps/kapsul](https://suleymanibis.dev/apps/kapsul)**

---

## Tech Stack

- **Desktop Runtime:** Electron 35 + Node.js
- **Frontend:** React 19 + TypeScript + Vite 6 + Lucide Icons
- **Windows Integration:** Native Win32 Shell `IFolderView2` / `IShellWindows` COM interop + GDI+ wallpaper compositor + `app.getFileIcon` + `shell.trashItem`
- **Tests:** Vitest (17 unit & integration tests covering categorizer, zone layout/free-slot math, folder/subfolder undo, and safety guardrails)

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

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · Released under the **MIT License**.
