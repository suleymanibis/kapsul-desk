<div align="center">

<img src="build/cover.png" alt="Kapsül v1.9.16 — Windows Desktop Organizer" width="100%" />

# Kapsül

**Keep your Windows desktop, folders, apps, and disk clean — all from one simple, private app.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Download-0078D4?style=for-the-badge&logo=microsoft&labelColor=070708)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=ffffff&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-e4e4e7?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-a1a1aa?style=for-the-badge&labelColor=070708)](LICENSE)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website**](https://suleymanibis.dev/apps/kapsul) · [**Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.16/Kapsul-Setup-1.9.16.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.16/Kapsul-1.9.16-Portable.exe) · [**Releases**](https://github.com/suleymanibis/kapsul-desk/releases)

</div>

---

## What Kapsül Does

Kapsül is a free, open-source desktop utility for Windows 10 and 11. It works **100% locally** with no accounts, no ads, and no telemetry.

- **Organize Your Desktop** — Group desktop shortcuts and folders into translucent floating capsule windows (up to 5 file groups plus To-Do and Weather widgets) with deep visual customization (surface themes, blur intensity, corner radius, borders, headers, grid/list view, live sorting, custom profiles, and `scrypt` password-locked private vaults) or wallpaper zones.
- **Sort Folders Automatically** — Clean up Downloads, Documents, or any folder by file type, date, size, glob, or regex rules. Watch up to 2 folders automatically while safely skipping unfinished browser downloads.
- **Manage Installed Apps** — Pin favorite apps to the top, inspect real size and usage history, filter out Windows system components, update apps via WinGet, and scan for leftovers after uninstalling.
- **Declarative Command-Based Cleaner & Disk Analyzer** — Preview before cleaning across 14 categories (temp files, multi-profile browser & desktop app caches, log truncation, lossless SQLite `VACUUM` compaction, Explorer MRU history, developer & gamer caches), choose between **Recycle Bin** (safe default), **Permanent Delete**, or **Secure Shred**, detect running apps before cleaning, add custom JSON cleaner rules, and find duplicate/large files or stale `node_modules`.
- **Track System Health, Drives & Startup** — Live collapsible left Drives Rail, compact health overview, startup manager with boot-impact estimates, live RAM/CPU/GPU stats, PC uptime alerts, and hourly/daily app activity.
- **Move Fast with Keyboard Shortcuts** — Open the Command Palette (`Ctrl+K` or `Alt+Space`) to launch apps, switch group/zone profiles, or run quick actions, and undo/redo anytime with `Ctrl+Z` / `Ctrl+Y`.
- **Clean Monochrome Look & 6 Languages** — Strict monochrome Dark and Light themes with full localization in **Turkish, English, German, Spanish, French, and Portuguese**.

---

## Performance & System Footprint

Kapsül is tuned to stay out of the way whether it is open on screen or sitting quietly in the Windows system tray (measured on Windows 10/11 x64, Task Manager Private Working Set):

| Mode | Typical RAM (Private WS) | Idle CPU | Notes |
| :--- | :--- | :--- | :--- |
| **Background (System Tray)** | **~50–70 MB** | **~0.1%** | Zero renderer window on `--autostart`; hidden window automatically reclaimed after 30 s in tray. |
| **Background + Desktop Groups** | **~160–175 MB** | **~1%** | Single shared transparent `#overlay` layer + event-driven Win32 `SetWinEventHook` bridge (no polling loops). |
| **Active Window (Foreground)** | **~150–180 MB** | **< 1%** | ~1.0 s cold launch to first window; native `fs.statfs` drive checks and cached app scans. |

How Kapsül keeps background overhead minimal:
- **Zero idle renderer in tray** — Starting with `--autostart` skips creating the main window until opened, and closing to tray reclaims renderer and icon caches after 30 s (unless a clean or WinGet upgrade is active).
- **Adaptive telemetry & sleep awareness** — Background usage sampling runs every 45 s without heavy GPU counters (switching to 20 s when open and 10 s with GPU stats only while viewing Usage), uses a pre-compiled native helper DLL to avoid repeated `csc.exe` spawns, and pauses completely on Windows sleep or lock screen (`powerMonitor`).
- **On-demand watchers & zero startup disk crawls** — Wallpaper registry checks stop completely when the window is hidden and Desktop Groups are off, drive space refreshes use zero-spawn native `fs.statfs`, and disk/junk scans only run when requested.

---

## Screenshots

### Command Deck
A clean starting screen with quick tiles, live system stats, and your most used apps.

<img src="screenshots/01-command-deck.png" alt="Kapsül Command Deck" width="100%" />

### Desktop Organizer
Create up to 5 floating group windows on your desktop with drag-and-drop, grid snapping, roll-up headers, custom colors, and optional password protection.

<img src="screenshots/02-desktop-zones.png" alt="Kapsül Desktop Organizer" width="100%" />

### Applications
Keep pinned apps at the top, sort by usage, size, or name, double-click to launch, and keep system tools out of the way.

<img src="screenshots/01-apps-catalog.png" alt="Kapsül Applications" width="100%" />

### Folder Organizer
Preview file changes before applying, build simple custom rules, and keep Downloads organized automatically.

<img src="screenshots/03-folder-organizer.png" alt="Kapsül Folder Organizer" width="100%" />

### Cleaner & Disk Analysis
Preview and clean 14 structured categories including browser/app caches, log truncation, lossless SQLite `VACUUM`, Explorer MRU traces, Secure Shred mode, duplicate/large file analysis, and optional developer or gamer caches.

<img src="screenshots/04-junk-cleaner.png" alt="Kapsül Cleaner" width="100%" />

### System Health
View space-saving suggestions on one expandable line, check live RAM/CPU/GPU separately from period stats, and see hourly or daily usage charts.

<img src="screenshots/05-system-health.png" alt="Kapsül System Health" width="100%" />

### Command Palette (`Ctrl+K`)
Search and open any app, switch desktop profiles, or run quick actions without leaving your keyboard.

<img src="screenshots/06-command-palette.png" alt="Kapsül Command Palette" width="100%" />

---

## Download (v1.9.16)

| Option | Best For | Link |
| :--- | :--- | :--- |
| **Microsoft Store** | Automatic updates via Windows Store | [Install from Store](https://apps.microsoft.com/detail/9NHKP673L85Z) |
| **Windows Installer** | Standard desktop setup | [Kapsul-Setup-1.9.16.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.16/Kapsul-Setup-1.9.16.exe) |
| **Portable** | Run directly without installing | [Kapsul-1.9.16-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.16/Kapsul-1.9.16-Portable.exe) |

Or install using **WinGet**:

```powershell
winget install 9NHKP673L85Z
```

---

## Build From Source

Requires **Node.js 22+** on Windows 10/11 (Electron 45, React 19, TypeScript 5, Vite 6).

```powershell
git clone https://github.com/suleymanibis/kapsul-desk.git
cd kapsul-desk
npm install
npm start
```

Useful scripts:

```powershell
npm run dev        # Run in development mode (Vite + Electron)
npm test           # Run unit and regression suite (87 tests)
npm run typecheck  # Check renderer and main process TypeScript types
npm run build      # Compile Electron TypeScript and Vite production bundle
npm run dist:exe   # Build NSIS Installer and Portable .exe
npm run dist:msix  # Build Microsoft Store .appx package
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full folder map, data schema, and IPC surface, and [DECISIONS.md](DECISIONS.md) for architectural guardrails.

---

## License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · Open source under the **[MIT License](LICENSE)** · [Privacy Policy](PRIVACY.md)
