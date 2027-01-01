# GEMINI.md — Kapsül (`kapsul-desk`) Proje Kuralları

## Proje Özeti & Yığın
- **Uygulama:** Kapsül (`kapsul-desk`, `v2.1.3`) — Windows 10/11 açık kaynak (MIT) masaüstü düzenleyici, uygulama/başlangıç yöneticisi ve disk temizleyici.
- **Yığın:** Rust + Tauri v2 (WebView2 Evergreen Bootstrapper, `windows 0.62` Win32/COM/WinRT), React 19, TypeScript 7, Vite 8, Vitest 5, `lucide-react`.
- **İletişim:** Strict CSP + minimal Tauri v2 capability ACL (`src-tauri/capabilities/`), tek köprü `window.kapsul` (`src/bridge/kapsulBridge.ts` + `shared/kapsulApi.ts`, 25 ad alanı / 134 üretim komutu).
- **Tasarım:** Sıkı monokrom — Dark `#070708` / `#FFFFFF`, Light karşılığı; neon parıltı yok, rubber-band scroll yok.
- **Diller:** 6 dil (`en`, `tr`, `de`, `es`, `fr`, `pt`, varsayılan `en`) — `src/i18n/index.tsx` + `src/i18n/locales/{de,es,fr,pt}.ts`.

## Klasör Yapısı
- `crates/kapsul-core/` — OS-bağımsız çekirdek (`storage`, `crypto`, `safety`, `move_executor`, `folder_organizer`, `cleaner/*`, `disk_analyzer`, `apps`, `leftover_scanner`, `winget`, `health`, `usage`, `uptime`, `group_layout`, `groups`, `updater`, `diagnostics`, `undo_redo`).
- `crates/kapsul-win32/` — Saf Win32/COM/WinRT (0 PowerShell/C#/`reg.exe`/`tasklist`: `overlay_bridge`, `desktop_icons`, `app_scanner`, `icon_extractor`, `wallpaper`, `startup`, `usage_monitor`, `power_events`, `notifications`, `file_ops`, `registry_cleaner`, `process_list`, `shell_links`, `store_identity`, `system_info`, `system_icons`, `context_menu`, `window_activator`, `app_uninstaller`, `paths`).
- `src-tauri/` — Tauri v2 host (`main.rs`, `lib.rs`, `state.rs`, `windows.rs`, `tray.rs`, `ipc/`, `services/`, `tauri.conf.json`).
- `shared/` — Ortak TS tipleri ve yardımcılar (9 dosya).
- `src/` — React UI (27 bileşen, `bridge/`, `i18n/`, `styles/index.css`, `utils/format.ts`).
- `build/` — İkonlar (`icon.ico`, `icon.png`, `cover.png`), `installer.nsh`, Store `appx/`.
- `docs/` — `OVERLAY_TEST_MATRIX.md` (Win10/Win11 çoklu monitör, DPI, DWM, Explorer restart, RDP doğrulama matrisi).
- `scripts/` — `build-release.ps1`, `build-msix.ps1`, `sign-release.mjs` (Ed25519), `store-publish.mjs`.
- `tests/` — Vitest (`core.test.ts`, `bridge.test.ts`: 11 test) + Rust workspace testleri (101 test; toplam 112).
- `.ai/` — `GEMINI.md`, `STATE.md`, `skills/`.

## Çalışma Kuralları
- **Önce belgeye bak:** Büyük dosyaları okumadan önce `ARCHITECTURE.md` ve `.ai/STATE.md` kontrol et; hedef odaklı satır aralığı ve `edit_file` kullan.
- **PowerShell 5.1:** `&&` / `||` kullanma; `;` ve `$LASTEXITCODE` kullan.
- **Doğrulama kapısı:** Anlamlı değişiklik sonrası `npm run typecheck`, `npm test`, `npm run build`; Rust değişikliğinde ek olarak `cargo clippy --workspace --all-targets -- -D warnings` ve `cargo test --workspace`.
- **Paketleme & Test:**
  - `npm run dist:release` (`scripts/build-release.ps1`) → Portable `.exe`, NSIS Setup, Store `.appx`, `SHA256SUMS.txt`
  - `npm run dist:msix` (`scripts/build-msix.ps1`) → Store `.appx` (`MakeAppx.exe`)
  - Smoke: `$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk`
  - Overlay/COM spike: `cargo run -p kapsul-desk -- --spike`
- **Release politikası:** Olağan geliştirmeleri yalnızca dala commit et; tag/GitHub Release sadece kullanıcı açıkça istediğinde oluştur.

## Yerel Windows Ortam Notları
- **MSVC Bağlayıcı:** Bu makinede VS 18 Community `14.52` içinde `msvcrt.lib` eksik olabilir (`LNK1104`). Cargo öncesi `VS BuildTools 14.51.36231` + `Windows Kits 10.0.26100.0` yollarını `PATH`/`LIB`/`INCLUDE` içine ekle (`.cargo/config.toml` içine sabit makine yolu yazma).
- **Sandbox:** `ShellWindows` COM (`desktop_icons`) ve NTFS symlink/junction testleri sandbox içinde `E_ACCESSDENIED`/`EPERM` verebilir; tam doğrulamayı sandbox dışında çalıştır (`cargo clippy --offline` / `cargo test --offline` bağımlılıklar indirildikten sonra sandbox içinde çalışır).
