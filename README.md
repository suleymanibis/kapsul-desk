<div align="center">

<img src="build/cover.png" alt="Kapsül — Windows Desktop Organizer" width="100%" />

# Kapsül

**Keep your Windows desktop, folders, apps, and disk clean — one local-first, zero-telemetry native app.**

[![Microsoft Store](https://img.shields.io/badge/Microsoft%20Store-Download-0078D4?style=for-the-badge&logo=microsoft&labelColor=070708)](https://apps.microsoft.com/detail/9NHKP673L85Z)
[![Release](https://img.shields.io/github/v/release/suleymanibis/kapsul-desk?style=for-the-badge&color=ffffff&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-e4e4e7?style=for-the-badge&labelColor=070708)](https://github.com/suleymanibis/kapsul-desk/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-a1a1aa?style=for-the-badge&labelColor=070708)](LICENSE)

[**Microsoft Store**](https://apps.microsoft.com/detail/9NHKP673L85Z) · [**Website**](https://suleymanibis.dev/apps/kapsul) · [**Installer (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/Kapsul-Setup-2.1.3.exe) · [**Portable (.exe)**](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/Kapsul-2.1.3-Portable.exe) · [**Releases**](https://github.com/suleymanibis/kapsul-desk/releases) · [**Security**](SECURITY.md)

</div>

---

## Quick Demo

<div align="center">
<img src="screenshots/kapsul-demo-v1.9.18.gif" alt="Kapsül Interactive Walkthrough" width="100%" />
<sub>Command Center &amp; Drives Rail → Desktop Groups → Apps &amp; WinGet → Folder Organizer → Cleaner → System Health → Light Mode → Command Palette (<code>Ctrl+K</code>)<br /><em>Note: Demo GIF was captured on <code>v1.9.18</code> (prior to Desktop Zones removal in <code>v2.0.1</code> and the Rust/Tauri v2 cutover).</em></sub>
</div>

---

## Features

Free, open-source (MIT) Windows 10/11 utility built on **Rust + Tauri v2 + React 19** — local-first, no accounts, no ads, zero telemetry.

- **Desktop Capsule Groups** — Up to 5 translucent floating file groups plus To-Do and Weather widgets (max 1 each). Supports native Desktop/Explorer drag-and-drop and cross-group/in-group pointer dragging, cohesive full-panel color tinting across header, body, border, and badges (Dark, Light, full-color Tinted with automatic WCAG contrast, or Neutral monochrome), live mini-window preset cards, blur/radius/header/grid/list/sort controls, 2D Screen Snap Pad, one-click Windows System Icons toggles & Pull Here, right-click **Customize**, profiles, and `scrypt` password-locked private vaults.
- **Folder Organizer & Auto-Watcher** — Sort Downloads, Documents, or any folder by type, date, size, glob, or regex rules; bulk subfolder tools; auto-watch up to 2 folders (skips unfinished downloads).
- **Applications & WinGet** — Pin favorites, inspect size/usage, filter system components, run on-demand WinGet updates, and scan post-uninstall leftovers (never auto-deletes).
- **Cleaner & Disk Analyzer** — Preview before cleaning across 14 categories (temp with 1-hour safety buffer + opt-in recent-file toggle, browser/app caches, logs, Explorer MRU, dev/gamer caches, plus **Advanced** SQLite `VACUUM` off by default). Defaults to **Recycle Bin** (with an inline notice for Temp categories); explicit confirmation for Permanent Delete and Secure Shred (with SSD/NVMe TRIM notice). Supports custom JSON rules, running-app warnings, duplicate/large file scans, and stale `node_modules` cleanup.
- **Health, Drives, Startup & Uptime** — Collapsible live Drives Rail, compact health overview (with 60+ day unused accuracy via `UserAssist` and UWP tracking), startup manager, RAM/CPU/GPU monitor, hourly/daily app usage, and native Windows uptime notifications.
- **Shortcuts, Theme & Languages** — Command Palette (`Ctrl+K` / `Alt+Space`), global Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), strict monochrome Dark/Light themes, and 6 languages (**EN, TR, DE, ES, FR, PT**).

---

## Network & Privacy

No analytics, crash reports, advertising IDs, or personal telemetry. Core features work fully offline. Only three **optional** features access the network:

| Feature | Destination(s) | When It Runs | Data Sent | Disable |
| :--- | :--- | :--- | :--- | :--- |
| **Update Checker** | `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ installer, `SHA256SUMS.txt` &amp; Ed25519 `SHA256SUMS.txt.sig` on download); `displaycatalog.mp.microsoft.com` (Store builds only) | Opt-in on first run (default off) or manual check; Store builds are notify-only (Policy 10.2.5) | Standard HTTPS GET headers | Leave off in setup or **Settings → Updates** |
| **Weather Widget** | `geocoding-api.open-meteo.com`, `api.open-meteo.com`; optional `ipwho.is` (fallback `get.geojs.io/v1/ip/geo.json`) | Only when widget is added (manual city default) | City query/coords; IP only with explicit consent | Omit widget or keep manual city mode |
| **WinGet Updates** | Configured Windows `winget.exe` sources | Only on manual **Check Updates / Upgrade** click | Standard `winget` CLI queries | Do not invoke WinGet checks |

- **WebView2 Runtime Bootstrapper:** Windows 11 includes Microsoft Edge WebView2 Runtime out of the box. On older Windows 10 machines where WebView2 Runtime is absent, the installer's **WebView2 Evergreen Bootstrapper** downloads the runtime from Microsoft on first install.
- **Diagnostics (Local Only):** **About → Export Diagnostics** writes a local JSON report (versions, OS build, DPI, anonymous counts — no usernames, file paths, password hashes, or app lists).
- Full details: [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

---

## Development Transparency & Safety

Open-source project built with AI assistance; critical destructive modules (Cleaner, Folder Organizer, Subfolder Manager, Move Executor, Vault Undo/Redo) are native Rust (`crates/kapsul-core`, `crates/kapsul-win32`), manually reviewed, and verified on `windows-latest` CI (**118 passing tests**: 106 Rust + 12 Vitest), including `proptest` security fuzzing, partial-apply/undo rollback suites, real NTFS junction & locked-file tests, and `v1.9.18` Electron `scrypt` vault compatibility fixtures.

- **Signed Updates (`Ed25519`):** Release manifests are signed in CI (`SHA256SUMS.txt.sig`) and verified fail-closed by the built-in updater against the embedded Ed25519 public key before trusting any binary SHA-256 hash, staged in per-user `%LOCALAPPDATA%\kapsul-desk\updates` with atomic install locking.
- **Path, 8.3 & Reparse Guards:** Blocks Win32 device/volume namespace paths (`\\?\Volume{...}`, `\\?\GlobalRoot\...`, `\\.\` devices), `\\?\`/`\\.\` bypasses, 8.3 short-path aliases (`GetLongPathNameW` + ancestor expansion), single-segment filename traversal and `root_path` escape in `move_executor`, relative-path deletion in `SHFileOperationW`, trailing dots/spaces, system roots, `.git`, symlinks, and NTFS junctions. Windows subdirectory traversal is strictly allowlisted to `Temp`, `Logs\CBS`, and `Logs\DISM` only.
- **ReDoS, Isolation & Registry Safety:** Linear-time Rust `regex` engine, linear-time Markdown release-notes parser, minimal Tauri capability ACL (`core:default` + `core:window:allow-start-dragging` only), catalog-verified app launches/uninstalls/leftovers, canonical unlocked-group membership checks, fail-closed vault password verification, custom JSON rule key sanitization, and default-deny HKCU MRU allowlist.
- **Database & SSD Notices:** `SQLite VACUUM` is under **Advanced** and off by default. Secure Shred cannot guarantee physical erasure on SSD/NVMe due to TRIM/wear-leveling; BitLocker is recommended for sensitive data.

---

## Performance & Footprint (`v2.1.0`, Windows 11 Pro x64)

Measured on Windows 11 Pro Build 26300 x64 across the Rust host and **every** descendant `msedgewebview2.exe` subprocess (`WorkingSetPrivate` = Task Manager "Memory", settled at 8–10 s):

| State / Metric | Measured Value | Notes |
| :--- | :--- | :--- |
| **Tray Idle (`--autostart`, Groups off)** | **3.24 MB** Private WS (`4.43 MB` commit / `23.12 MB` WS) | `1` process, **0** WebView2 subprocesses; `Condvar` watchers, 30 s hidden-window reclaim. |
| **Desktop Overlay Only (2 groups)** | **82.35 MB** Private WS (`192.24 MB` commit / `359.05 MB` WS) | `7` processes incl. **6** `msedgewebview2.exe` (`63.57 MB` PrivWS) + wallpaper cache. |
| **Main Window Open (Groups off)** | **120.12 MB** Private WS (`314.14 MB` commit / `447.83 MB` WS) | `7` processes incl. **6** `msedgewebview2.exe` (`91.75 MB` PrivWS); reclaimed 30 s after closing to tray. |
| **Main Window + Overlay (2 groups)** | **177.86 MB** Private WS (`525.27 MB` commit / `587.23 MB` WS) | `8` processes incl. **7** `msedgewebview2.exe` (`147.80 MB` PrivWS, 2 renderers). |
| **Release Binaries** | **~3.3 MB** Setup · **~9.6 MB** Portable · **~4.2 MB** Store `.appx` | Exact CI artifact sizes &amp; hashes published in each release's `SHA256SUMS.txt` (`lto="thin"`, `opt-level="s"`, `strip=true`). |
| **Frontend Bundles** | **103.85 kB** main · **80.70 kB** `#overlay` · **162.45 kB** CSS | `v2.1.3` Vite 8 (Rolldown) build; lazy-loaded tabs/modals and decoupled overlay entry. |

---

## Screenshots

Screenshots adapt to your GitHub theme (Dark/Light). Toggle the preview under each view for the opposite theme.  
*Note: Screenshots below were captured on `v1.9.18` (prior to Desktop Zones removal in `v2.0.1` and the Rust/Tauri v2 cutover).*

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

## Download (`v2.1.3`)

| Option | Link |
| :--- | :--- |
| **Microsoft Store** | [Install from Store](https://apps.microsoft.com/detail/9NHKP673L85Z) (`winget install 9NHKP673L85Z`) |
| **Windows Installer** | [Kapsul-Setup-2.1.3.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/Kapsul-Setup-2.1.3.exe) |
| **Portable** | [Kapsul-2.1.3-Portable.exe](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/Kapsul-2.1.3-Portable.exe) |
| **Store Package (.appx)** | [Kapsul-2.1.3-Store.appx](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/Kapsul-2.1.3-Store.appx) |
| **Checksums &amp; Signature** | [SHA256SUMS.txt](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/SHA256SUMS.txt) · [SHA256SUMS.txt.sig](https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.3/SHA256SUMS.txt.sig) |

---

## Tech Stack & Build From Source

- **Stack:** Rust (`kapsul-core`, `kapsul-win32`, `src-tauri`), Tauri v2 (WebView2 Evergreen Bootstrapper), `windows 0.62` (Win32/COM/WinRT), `rayon`, `rusqlite`, `notify`, `reqwest 0.13`; React 19, TypeScript 7, Vite 8, `lucide-react`, Vitest 5.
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
| `npm test` | Vitest tests (`11`) |
| `npm run build` | Production frontend bundle (`dist/`) |
| `cargo clippy --workspace --all-targets -- -D warnings` | Rust lint (0 warnings) |
| `cargo test --workspace` | Rust tests (`101`) |
| `npm run dist:release` | Portable `.exe`, NSIS Setup (if `cargo-tauri` installed), Store `.appx`, `SHA256SUMS.txt` |
| `npm run dist:msix` | Unsigned Store `.appx` via `MakeAppx.exe` |

Smoke test: `$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk`

Docs: [CHANGELOG.md](CHANGELOG.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DECISIONS.md](DECISIONS.md) · [RUST_PLAN.md](RUST_PLAN.md) · [SECURITY.md](SECURITY.md) · [PRIVACY.md](PRIVACY.md) · [docs/OVERLAY_TEST_MATRIX.md](docs/OVERLAY_TEST_MATRIX.md)

---

## License

Built by **[Süleyman İbiş](https://suleymanibis.dev)** · **[MIT License](LICENSE)**
