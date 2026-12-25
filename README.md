<div align="center">

<img src="build/cover.png" alt="Kapsül — Windows Desktop Organizer" width="100%" />

# Kapsül

**Keep your Windows desktop, folders, apps, and disk clean — one local-first, zero-telemetry native app.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Download-0078D4?style=for-the-badge&logo=microsoft&labelColor=070708)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=ffffff&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-e4e4e7?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-a1a1aa?style=for-the-badge&labelColor=070708)](LICENSE)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website**](https://suleymanibis.dev/apps/kapsul) · [**Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-Setup-2.0.1.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-2.0.1-Portable.exe) · [**Releases**](https://github.com/suleymanibis/kapsul-desk/releases) · [**Security**](SECURITY.md)

</div>

---

## Quick Demo

<div align="center">
<img src="screenshots/kapsul-demo-v1.9.18.gif" alt="Kapsül Interactive Walkthrough" width="100%" />
<sub>Command Center &amp; Drives Rail → Desktop Groups → Apps &amp; WinGet → Folder Organizer → Cleaner → System Health → Light Mode → Command Palette (<code>Ctrl+K</code>)</sub>
</div>

---

## Features

Free, open-source (MIT) Windows 10/11 utility built on **Rust + Tauri v2 + React 19** — local-first, no accounts, no ads, zero telemetry.

- **Desktop Capsule Groups** — Up to 5 translucent floating file groups plus To-Do and Weather widgets (max 1 each). Full appearance controls (surface themes, blur strength, corner radius, borders, headers, grid/list view, icon size, live sorting), quick position/size snap, right-click **Customize**, profiles, and `scrypt` password-locked private vaults.
- **Folder Organizer & Auto-Watcher** — Sort Downloads, Documents, or any folder by type, date, size, glob, or regex rules; bulk subfolder tools; auto-watch up to 2 folders (skips unfinished downloads).
- **Applications & WinGet** — Pin favorites, inspect size/usage, filter system components, run on-demand WinGet updates, and scan post-uninstall leftovers (never auto-deletes).
- **Cleaner & Disk Analyzer** — Preview before cleaning across 14 categories (temp, browser/app caches, logs, Explorer MRU, dev/gamer caches, plus **Advanced** SQLite `VACUUM` off by default). Defaults to **Recycle Bin**; explicit confirmation for Permanent Delete and Secure Shred (with SSD/NVMe TRIM notice). Supports custom JSON rules, running-app warnings, duplicate/large file scans, and stale `node_modules` cleanup.
- **Health, Drives, Startup & Uptime** — Collapsible live Drives Rail, compact health overview (with 60+ day unused accuracy via `UserAssist` and UWP tracking), startup manager, RAM/CPU/GPU monitor, hourly/daily app usage, and native Windows uptime notifications.
- **Shortcuts, Theme & Languages** — Command Palette (`Ctrl+K` / `Alt+Space`), global Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), strict monochrome Dark/Light themes, and 6 languages (**EN, TR, DE, ES, FR, PT**).

---

## Network & Privacy

No analytics, crash reports, advertising IDs, or personal telemetry. Core features work fully offline. Only three **optional** features access the network:

| Feature | Destination(s) | When It Runs | Data Sent | Disable |
| :--- | :--- | :--- | :--- | :--- |
| **Update Checker** | `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ installer & `SHA256SUMS.txt` on download); `displaycatalog.mp.microsoft.com` (Store builds only) | Opt-in on first run (default off) or manual check; Store builds are notify-only (Policy 10.2.5) | Standard HTTPS GET headers | Leave off in setup or **Settings → Updates** |
| **Weather Widget** | `geocoding-api.open-meteo.com`, `api.open-meteo.com`; optional `ipwho.is` (fallback `get.geojs.io/v1/ip/geo.json`) | Only when widget is added (manual city default) | City query/coords; IP only with explicit consent | Omit widget or keep manual city mode |
| **WinGet Updates** | Configured Windows `winget.exe` sources | Only on manual **Check Updates / Upgrade** click | Standard `winget` CLI queries | Do not invoke WinGet checks |

- **Diagnostics (Local Only):** **About → Export Diagnostics** writes a local JSON report (versions, OS build, DPI, anonymous counts — no usernames, file paths, password hashes, or app lists).
- Full details: [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

---

## Development Transparency & Safety

Open-source project built with AI assistance; critical destructive modules (Cleaner, Folder Organizer, Subfolder Manager, Move Executor, Vault Undo/Redo) are native Rust (`crates/kapsul-core`, `crates/kapsul-win32`), manually reviewed, and verified on `windows-latest` CI (**80 passing tests**: 71 Rust + 9 Vitest).

- **Path & Reparse Guards:** Blocks `\\?\`/`\\.\` prefixes, trailing dots/spaces, system roots, `.git`, symlinks, and NTFS junctions.
- **ReDoS & Registry Safety:** Linear-time Rust `regex` engine, prototype-pollution filtering, and default-deny HKCU MRU allowlist.
- **Database & SSD Notices:** `SQLite VACUUM` is under **Advanced** and off by default. Secure Shred cannot guarantee physical erasure on SSD/NVMe due to TRIM/wear-leveling; BitLocker is recommended for sensitive data.

---

## Performance & Footprint (`v2.0.1`, Windows x64)

| Metric | Measured Value | Notes |
| :--- | :--- | :--- |
| **Portable `.exe`** | **9.59 MB** (`10,055,680` B) | Single native binary (`lto="thin"`, `opt-level="s"`, `strip=true`, WebView2 Evergreen Bootstrapper). |
| **Store `.appx`** | **4.18 MB** (`4,386,251` B) | Unsigned `MakeAppx.exe` package (`2.0.1.0`). |
| **Tray Idle (`--autostart`)** | **3.52 MB private RAM** (`15.55 MB` WS) | `v2.0.1-alpha` benchmark; zero WebView2 on autostart, `Condvar` watchers, 30 s hidden-window reclaim. |
| **Frontend Bundles** | **107.74 kB** main (`32.87 kB` gzip) · **101.97 kB** `#overlay` (`30.83 kB` gzip) | `v2.0.1-alpha` build; lazy-loaded tabs/modals and decoupled overlay entry. |
| **Startup Smoke / Spike** | **33 ms** smoke · **668 ms** `--spike` | `v2.0.1-alpha` release benchmark (`KAPSUL_SMOKE_TEST=1`, Win32 overlay + DPI check). |

---

## Screenshots

Screenshots adapt to your GitHub theme (Dark/Light). Toggle the preview under each view for the opposite theme.

### Command Center
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/01-command-deck.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/01-command-deck.png" />
  <img src="screenshots/dark/01-command-deck.png" alt="Kapsül Command Center" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/01-command-deck.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/01-command-deck.png" /><img src="screenshots/light/01-command-deck.png" alt="Kapsül Command Center — Alternate Theme" width="100%" /></picture></details>

### Desktop Organizer
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/02-desktop-zones.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/02-desktop-zones.png" />
  <img src="screenshots/dark/02-desktop-zones.png" alt="Kapsül Desktop Organizer" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/02-desktop-zones.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/02-desktop-zones.png" /><img src="screenshots/light/02-desktop-zones.png" alt="Kapsül Desktop Organizer — Alternate Theme" width="100%" /></picture></details>

### Applications
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/01-apps-catalog.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/01-apps-catalog.png" />
  <img src="screenshots/dark/01-apps-catalog.png" alt="Kapsül Applications" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/01-apps-catalog.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/01-apps-catalog.png" /><img src="screenshots/light/01-apps-catalog.png" alt="Kapsül Applications — Alternate Theme" width="100%" /></picture></details>

### Folder Organizer
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/03-folder-organizer.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/03-folder-organizer.png" />
  <img src="screenshots/dark/03-folder-organizer.png" alt="Kapsül Folder Organizer" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/03-folder-organizer.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/03-folder-organizer.png" /><img src="screenshots/light/03-folder-organizer.png" alt="Kapsül Folder Organizer — Alternate Theme" width="100%" /></picture></details>

### Cleaner & Disk Analysis
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/04-junk-cleaner.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/04-junk-cleaner.png" />
  <img src="screenshots/dark/04-junk-cleaner.png" alt="Kapsül Cleaner" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/04-junk-cleaner.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/04-junk-cleaner.png" /><img src="screenshots/light/04-junk-cleaner.png" alt="Kapsül Cleaner — Alternate Theme" width="100%" /></picture></details>

### System Health
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/05-system-health.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/05-system-health.png" />
  <img src="screenshots/dark/05-system-health.png" alt="Kapsül System Health" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/05-system-health.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/05-system-health.png" /><img src="screenshots/light/05-system-health.png" alt="Kapsül System Health — Alternate Theme" width="100%" /></picture></details>

### Command Palette (`Ctrl+K`)
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/dark/06-command-palette.png" />
  <source media="(prefers-color-scheme: light)" srcset="screenshots/light/06-command-palette.png" />
  <img src="screenshots/dark/06-command-palette.png" alt="Kapsül Command Palette" width="100%" />
</picture>
<details><summary>Alternate theme</summary><picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/light/06-command-palette.png" /><source media="(prefers-color-scheme: light)" srcset="screenshots/dark/06-command-palette.png" /><img src="screenshots/light/06-command-palette.png" alt="Kapsül Command Palette — Alternate Theme" width="100%" /></picture></details>

---

## Download (`v2.0.1`)

| Option | Link |
| :--- | :--- |
| **Microsoft Store** | [Install from Store](https://apps.microsoft.com/detail/9NHKP673L85Z) (`winget install 9NHKP673L85Z`) |
| **Windows Installer** | [Kapsul-Setup-2.0.1.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-Setup-2.0.1.exe) |
| **Portable** | [Kapsul-2.0.1-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/Kapsul-2.0.1-Portable.exe) |
| **Checksums** | [SHA256SUMS.txt](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1/SHA256SUMS.txt) |

---

## Tech Stack & Build From Source

- **Stack:** Rust (`kapsul-core`, `kapsul-win32`, `src-tauri`), Tauri v2 (WebView2 Evergreen Bootstrapper), `windows` (Win32/COM/WinRT), `rayon`, `rusqlite`, `notify`, `reqwest`; React 19, TypeScript 5, Vite 6, `lucide-react`, Vitest 5.
- **Prerequisites:** Windows 10/11 (x64), **Node.js 22+**, **Rust stable** (MSVC).

```powershell
git clone https://github.com/suleymanibis/kapsul-desk.git
cd kapsul-desk
npm install
npm run build
npm start
```

| Command | Description |
| :--- | :--- |
| `npm run dev:tauri` | Dev mode (Vite + Tauri v2) |
| `npm run typecheck` | TypeScript check |
| `npm test` | Vitest tests (`9`) |
| `npm run build` | Production frontend bundle (`dist/`) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Rust lint (0 warnings) |
| `cargo test --workspace` | Rust tests (`71`) |
| `npm run dist:release` | Portable `.exe`, NSIS Setup (if `cargo-tauri` installed), Store `.appx`, `SHA256SUMS.txt` |
| `npm run dist:msix` | Unsigned Store `.appx` via `MakeAppx.exe` |

Smoke test: `$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk`

Docs: [CHANGELOG.md](CHANGELOG.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DECISIONS.md](DECISIONS.md) · [RUST_PLAN.md](RUST_PLAN.md) · [SECURITY.md](SECURITY.md) · [PRIVACY.md](PRIVACY.md)

---

## License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · **[MIT License](LICENSE)**
