<div align="center">

<img src="build/cover.png" alt="Kapsül v1.9.18 — Windows Desktop Organizer" width="100%" />

# Kapsül

**Keep your Windows desktop, folders, apps, and disk clean — all from one local-first, zero-telemetry app.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Download-0078D4?style=for-the-badge&logo=microsoft&labelColor=070708)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=ffffff&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-e4e4e7?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-a1a1aa?style=for-the-badge&labelColor=070708)](LICENSE)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website**](https://suleymanibis.dev/apps/kapsul) · [**Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-Setup-2.0.1.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-2.0.1-Portable.exe) · [**Releases**](https://github.com/suleymanibis/kapsul-desk/releases) · [**Security**](SECURITY.md)

</div>

---

## Quick Demo

<div align="center">
<img src="screenshots/kapsul-demo-v1.9.18.gif" alt="Kapsül v1.9.18 Interactive Walkthrough — Command Center, Desktop Groups, Apps & WinGet, Folder Organizer, Cleaner, System Health, Live Light Mode, and Command Palette" width="100%" />
<sub>Live walkthrough: Command Center &amp; Drives Rail → Desktop Groups → Apps &amp; WinGet → Folder Organizer → Cleaner → System Health → Live Light Mode → Command Palette (<code>Ctrl+K</code>)</sub>
</div>

---

## What Kapsül Does

Kapsül is a free, open-source (MIT) desktop utility for Windows 10 and 11. It is built **local-first** with no accounts, no ads, and zero telemetry — every optional network call is documented transparently below.

- **Organize Your Desktop** — Group desktop shortcuts and folders into translucent floating capsule windows (up to 5 file groups plus To-Do and Weather widgets) with deep visual customization (surface themes, blur intensity, corner radius, borders, headers, grid/list view, live sorting, quick position/size snap, right-click Customize, custom profiles, and `scrypt` password-locked private vaults) or folder-based auto-organization.
- **Sort Folders Automatically** — Clean up Downloads, Documents, or any folder by file type, date, size, glob, or regex rules. Watch up to 2 folders automatically while safely skipping unfinished browser downloads.
- **Manage Installed Apps** — Pin favorite apps to the top, inspect real size and usage history, filter out Windows system components, update apps via WinGet on demand, and scan for leftovers after uninstalling.
- **Declarative Command-Based Cleaner & Disk Analyzer** — Preview before cleaning across 14 categories (temp files, multi-profile browser & desktop app caches, log truncation, Explorer MRU history, developer & gamer caches, plus an **Advanced** section for browser SQLite `VACUUM` disabled by default). Defaults to **Recycle Bin**, with explicit confirmation for **Permanent Delete** and **Secure Shred** (including clear SSD/NVMe wear-leveling & TRIM disclosure), running-app detection, custom JSON cleaner rules, and duplicate/large file or stale `node_modules` analysis.
- **Track System Health, Drives & Startup** — Live collapsible left Drives Rail, compact health overview, startup manager with boot-impact estimates, live RAM/CPU/GPU stats, PC uptime alerts, and hourly/daily app activity.
- **Move Fast with Keyboard Shortcuts** — Open the Command Palette (`Ctrl+K` or `Alt+Space`) to launch apps, switch group profiles, or run quick actions, and undo/redo file and vault operations anytime with `Ctrl+Z` / `Ctrl+Y`.
- **Clean Monochrome Look & 6 Languages** — Strict monochrome Dark and Light themes with full localization in **Turkish, English, German, Spanish, French, and Portuguese**.

---

## Network & Privacy

Kapsül collects **no analytics, crash reports, advertising IDs, or personal telemetry**. Core features (desktop groups, folder organization, cleanup, startup manager, usage monitor, and backup) work entirely offline. Only three **optional** features initiate outbound network traffic:

| Feature | Destination(s) | When It Runs | Data Sent | How to Disable |
| :--- | :--- | :--- | :--- | :--- |
| **App Update Checker** | `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ release installer & `SHA256SUMS.txt` on download); `displaycatalog.mp.microsoft.com` (Store builds only) | **Opt-in on first run** (default off) or manual check; Store builds are notify-only per Microsoft Store Policy 10.2.5 | Standard HTTPS GET headers only (no user/device ID) | Keep off in first-run setup or toggle in **Settings → Updates** |
| **Weather Widget** | `geocoding-api.open-meteo.com`, `api.open-meteo.com`; optional `ipwho.is` (fallback `get.geojs.io/v1/ip/geo.json`) | Only if you explicitly add the Weather widget (defaults to **manual city selection**) | Searched city name & coordinates; public IP is **only** sent after explicit consent in widget settings | Do not add the Weather widget, or stay in manual city mode (default) |
| **WinGet App Updates** | Windows `winget.exe` configured package sources (Microsoft WinGet repo) | Only when you click **Check Updates** or **Upgrade** in Apps | Standard `winget` CLI queries | Never runs automatically; simply do not invoke WinGet checks |

- **Privacy-Safe Bug Reports (No Telemetry):** Go to **About → Export Diagnostics** to save a local JSON report containing app/runtime versions, OS build, monitor resolutions/DPI scale factors, and feature counts — with **no usernames, personal file paths, password hashes, or installed app lists**.
- See [PRIVACY.md](PRIVACY.md) for the full bilingual privacy policy and [SECURITY.md](SECURITY.md) for vulnerability reporting and SHA-256 verification.

---

## Development Transparency & Safety

- **AI-Assisted Development with Manual Verification:** Kapsül is developed as an open-source student engineering project with AI assistance. Critical destructive modules (Cleaner safety guards, deletion/shredding/truncation actions, Folder Organizer, Subfolder Manager, Move Executor, and Vault Undo/Redo) live in native Rust (`crates/kapsul-core` + `crates/kapsul-win32`), are **manually reviewed line by line**, and are validated on `windows-latest` CI by automated unit, real-filesystem, fuzz, and partial-failure rollback regression tests (`cargo test --workspace` + Vitest `npm test`, **79 passing tests**: 70 Rust + 9 Vitest).
- **Destructive Safety Guardrails:**
  - Protected path checks normalize Windows extended-length/device prefixes (`\\?\`, `\\.\`) and trailing dots/spaces, blocking system directories, user profile roots, and `.git` metadata.
  - Symlinks and Windows NTFS junctions are never followed or mutated across Cleaner, Folder Organizer, Subfolder Manager, and Move Executor.
  - Custom regex/glob/JSON cleaner rules enforce ReDoS guards, absolute path checks, and prototype-pollution filtering.
  - Operations touching application databases (`SQLite VACUUM`) live under an explicit **Advanced** section and stay **off by default**.
  - **Secure Shred on SSD/NVMe:** Overwriting files does not guarantee irreversible physical erasure on SSD/NVMe drives due to wear-leveling and TRIM. Kapsül discloses this directly in the Cleaner UI and confirmation modal and recommends BitLocker full-disk encryption for sensitive data.

---

## Performance & System Footprint

Measured on Windows 10/11 x64 (`v2.0.1-alpha` Rust + Tauri v2 native backend, zero PowerShell/C# helpers):

| Metric / Mode | Measured Footprint | Notes |
| :--- | :--- | :--- |
| **Portable Binary (`.exe`)** | **9.50 MB** (`9,958,912` B) | Single native executable (`lto="thin"`, `opt-level="s"`, `strip=true`, WebView2 Evergreen Bootstrapper). |
| **Microsoft Store (`.appx`)** | **4.15 MB** (`4,354,036` B) | Built with Windows SDK `MakeAppx.exe` (`2.0.0.9001` for `2.0.1-alpha`, `2.0.1.0` for `2.0.1`). |
| **Background (System Tray, `--autostart`)** | **3.52 MB private RAM** (`15.55 MB` WS) | Zero WebView2 window on `--autostart`; `Condvar`-based watchers with zero idle polling; hidden main window reclaimed after 30 s. |
| **Frontend Initial Bundles** | **107.74 kB** main (`32.87 kB` gzip) · **101.97 kB** `#overlay` (`30.83 kB` gzip) | Lazy-loaded non-Home tabs/modals (`-81.8%` main chunk) and decoupled `#overlay` entry (`-67.4%` bundle). |
| **Startup Smoke (`KAPSUL_SMOKE_TEST=1`)** | **33 ms** (release) | `--spike` live Win32 overlay + DPI check completes in **668 ms** (`exit 0`). |

---

## Screenshots

> Screenshots automatically match your GitHub theme (**Dark** / **Light**). Expand the toggle under any view to preview the opposite theme.

### Command Center
A clean starting screen with quick tiles, live collapsible Drives Rail, system stats, and your most used apps.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/01-command-deck.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/01-command-deck.png" />
  <img src="screenshots/dark/01-command-deck.png" alt="Kapsül Command Center" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/01-command-deck.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/01-command-deck.png" />
    <img src="screenshots/light/01-command-deck.png" alt="Kapsül Command Center — Alternate Theme" width="100%" />
  </picture>
</details>

### Desktop Organizer
Create up to 5 floating group windows plus To-Do and Weather widgets on your desktop with drag-and-drop, grid snapping, surface themes, roll-up headers, custom presets, and optional password protection.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/02-desktop-zones.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/02-desktop-zones.png" />
  <img src="screenshots/dark/02-desktop-zones.png" alt="Kapsül Desktop Organizer" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/02-desktop-zones.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/02-desktop-zones.png" />
    <img src="screenshots/light/02-desktop-zones.png" alt="Kapsül Desktop Organizer — Alternate Theme" width="100%" />
  </picture>
</details>

### Applications
Keep pinned apps at the top, sort by usage, size, or name, update via WinGet on demand, double-click to launch, and keep system tools out of the way.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/01-apps-catalog.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/01-apps-catalog.png" />
  <img src="screenshots/dark/01-apps-catalog.png" alt="Kapsül Applications" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/01-apps-catalog.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/01-apps-catalog.png" />
    <img src="screenshots/light/01-apps-catalog.png" alt="Kapsül Applications — Alternate Theme" width="100%" />
  </picture>
</details>

### Folder Organizer
Preview file changes before applying, build custom glob/regex/age/size rules, manage subfolders in bulk, and keep Downloads organized automatically.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/03-folder-organizer.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/03-folder-organizer.png" />
  <img src="screenshots/dark/03-folder-organizer.png" alt="Kapsül Folder Organizer" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/03-folder-organizer.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/03-folder-organizer.png" />
    <img src="screenshots/light/03-folder-organizer.png" alt="Kapsül Folder Organizer — Alternate Theme" width="100%" />
  </picture>
</details>

### Cleaner & Disk Analysis
Preview and clean 14 structured categories with Recycle Bin default, SSD-aware Secure Shred warnings, Advanced SQLite `VACUUM` (off by default), duplicate/large file analysis, and optional developer or gamer caches.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/04-junk-cleaner.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/04-junk-cleaner.png" />
  <img src="screenshots/dark/04-junk-cleaner.png" alt="Kapsül Cleaner" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/04-junk-cleaner.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/04-junk-cleaner.png" />
    <img src="screenshots/light/04-junk-cleaner.png" alt="Kapsül Cleaner — Alternate Theme" width="100%" />
  </picture>
</details>

### System Health
View space-saving suggestions on one expandable line, check live RAM/CPU/GPU separately from period stats, and navigate hourly or daily usage charts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/05-system-health.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/05-system-health.png" />
  <img src="screenshots/dark/05-system-health.png" alt="Kapsül System Health" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/05-system-health.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/05-system-health.png" />
    <img src="screenshots/light/05-system-health.png" alt="Kapsül System Health — Alternate Theme" width="100%" />
  </picture>
</details>

### Command Palette (`Ctrl+K`)
Search and open any app, switch desktop profiles, or run quick actions without leaving your keyboard.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/06-command-palette.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/06-command-palette.png" />
  <img src="screenshots/dark/06-command-palette.png" alt="Kapsül Command Palette" width="100%" />
</picture>

<details>
  <summary>Toggle Light / Dark preview</summary>
  <br />
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/light/06-command-palette.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/dark/06-command-palette.png" />
    <img src="screenshots/light/06-command-palette.png" alt="Kapsül Command Palette — Alternate Theme" width="100%" />
  </picture>
</details>

---

## Download (v1.9.18)

| Option | Best For | Link |
| :--- | :--- | :--- |
| **Microsoft Store** | Automatic updates via Windows Store | [Install from Store](https://apps.microsoft.com/detail/9NHKP673L85Z) |
| **Windows Installer** | Standard desktop setup | [Kapsul-Setup-1.9.18.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.18/Kapsul-Setup-1.9.18.exe) |
| **Portable** | Run directly without installing | [Kapsul-1.9.18-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.18/Kapsul-1.9.18-Portable.exe) |
| **Checksums** | SHA-256 verification | [SHA256SUMS.txt](https://github.com/suleymanibis/kapsul-desk/releases/download/v1.9.18/SHA256SUMS.txt) |

Or install using **WinGet**:

```powershell
winget install 9NHKP673L85Z
```

> **Preview the next-generation Rust / Tauri v2 build:** Download the [`v2.0.1-alpha` pre-release](https://github.com/suleymanibis/kapsul-desk/releases/tag/v2.0.1-alpha) (NSIS Setup, Portable `.exe`, Store `.appx`, and `SHA256SUMS.txt`). See [CHANGELOG.md](CHANGELOG.md) for details.

---

## Tech Stack & Prerequisites

- **Backend & Native OS Layer:** Rust (Cargo workspace: `kapsul-core`, `kapsul-win32`, `src-tauri`), Tauri v2 (WebView2 Evergreen Bootstrapper), `windows` crate (Win32/COM/WinRT), `rayon`, `rusqlite`, `notify`, `reqwest`
- **Frontend UI:** React 19, TypeScript 5, Vite 6, `lucide-react`
- **Testing & Packaging:** `cargo test` + `cargo clippy`, Vitest 5, Tauri NSIS, Portable `.exe`, Microsoft Store `.appx` (`MakeAppx.exe`)
- **Prerequisites:** Windows 10/11 (x64), **Node.js 22+**, and **Rust stable** (MSVC toolchain)

## Build From Source

```powershell
git clone https://github.com/suleymanibis/kapsul-desk.git
cd kapsul-desk
npm install
npm run build
npm start
```

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev:tauri` | Start Vite dev server and Tauri v2 desktop app in development mode |
| `npm run typecheck` | Run TypeScript checks for renderer and shared contracts |
| `npm test` | Run Vitest frontend, shared, i18n & Tauri bridge tests |
| `npm run build` | Build production Vite frontend bundle (`dist/`) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Lint all Rust crates with zero warnings |
| `cargo test --workspace` | Run Rust core, Win32, cleaner, disk & updater tests (`70` tests) |
| `npm run dist:release` | Build Portable `.exe`, NSIS Setup (if `cargo-tauri` present), Store `.appx` & `SHA256SUMS.txt` |
| `npm run dist:msix` | Build unsigned Microsoft Store `.appx` package via `MakeAppx.exe` |

Run a headless smoke test after building:

```powershell
$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk
```

See [CHANGELOG.md](CHANGELOG.md) for release history, [ARCHITECTURE.md](ARCHITECTURE.md) for the folder map, data schema, and IPC surface, [DECISIONS.md](DECISIONS.md) for architectural guardrails, and [SECURITY.md](SECURITY.md) for vulnerability reporting.

---

## License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · Open source under the **[MIT License](LICENSE)** · [Privacy Policy](PRIVACY.md) · [Security Policy](SECURITY.md)
