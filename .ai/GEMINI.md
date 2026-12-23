# GEMINI.md — Kapsül (`kapsul-desk`) Proje Kuralları

## Proje Özeti & Teknoloji Yığını
- **Uygulama:** Kapsül (`kapsul-desk`) — Windows 10/11 açık kaynak (MIT) masaüstü düzenleyici, uygulama yöneticisi, başlangıç yöneticisi ve disk temizleyici.
- **Yığın:** Rust + Tauri v2 (Evergreen Bootstrapper WebView2, `windows` Win32/COM/WinRT), React 19, TypeScript 5, Vite 6, Vitest 5, `lucide-react`.
- **İletişim:** En az yetkili Tauri v2 capability ACL (`src-tauri/capabilities/`), tek köprü `window.kapsul` (`src/bridge/kapsulBridge.ts` + `shared/kapsulApi.ts`).
- **Tasarım Dili:** Sıkı monokrom tema — Dark `#070708` / `#FFFFFF`, Light karşılığı; neon parıltı yok, rubber-band scroll yok, parantez içi gereksiz karmaşa yok.
- **Diller:** 6 dil tam destekli (`tr`, `en`, `de`, `es`, `fr`, `pt`) — `src/i18n/index.tsx` + `src/i18n/locales/{de,es,fr,pt}.ts`.

## Klasör Yapısı (Özet)
- `crates/kapsul-core/` — OS-bağımsız çekirdek iş mantığı (depolama, `scrypt`, güvenlik, temizleyici, disk analizörü, klasör/grup düzenleyici, güncelleyici).
- `crates/kapsul-win32/` — Sıfır PowerShell / sıfır C# DLL saf Win32/COM/WinRT katmanı (`overlay_bridge`, `desktop_icons`, `app_scanner`, `wallpaper`, `startup`, `usage_monitor`, `power_events`, `file_ops`, `registry_cleaner`, `shell_links`, `store_identity`).
- `src-tauri/` — Tauri v2 host uygulaması (`main.rs`, `windows.rs`, `tray.rs`, `ipc/`, `services/`, `tauri.conf.json`).
- `shared/` — Ortak TS tipleri (`types.ts`, `kapsulApi.ts`), şablonlar, kategori/layout motoru.
- `src/` — React UI (`bridge/kapsulBridge.ts`, `components/`, `i18n/`, `styles/index.css`, `utils/format.ts`).
- `build/` — İkonlar (`icon.ico`, `icon.png`), NSIS dil kaynağı (`installer.nsh`) ve Store manifest (`appx/appxmanifest.xml`).
- `tests/` — Vitest frontend/shared/bridge paketi (`core.test.ts` + `bridge.test.ts`) ve Cargo workspace testleri (`64` test).
- `.ai/` — Yapay zekâ çalışma dosyaları (`GEMINI.md`, `STATE.md`, `skills/`).

## Token Tasarrufu & Çalışma Kuralları
- **Gereksiz dosya okuma:** Önce `ARCHITECTURE.md` ve `.ai/STATE.md` dosyalarına bak; büyük dosyaların tamamı yerine `Select-String` / satır aralığı (`StartLine`/`EndLine`) ile sadece ilgili bölümü oku.
- **Sadece değişen satırları düzenle:** Mevcut dosyaları baştan yazma; hedef odaklı `edit_file` kullan.
- **Kısa ve net yanıt ver:** Uzun anlatım, tekrar özet, süslü tablo ve gereksiz araç anlatımı yapma.
- **Windows PowerShell 5.1:** Komut birleştirmede `&&` / `||` kullanma; `;` ve `$LASTEXITCODE` kullan.
- **Doğrulama kapısı:** Her anlamlı değişiklik sonrası `npm run typecheck`, `npm test`, `npm run build` ve Rust değişikliklerinde ek olarak `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` çalıştır.
- **Paketleme & Test Komutları:**
  - `npm run dist:release` (`scripts/build-release.ps1`) → Portable `.exe` + NSIS Setup + Store `.appx` + `SHA256SUMS.txt`
  - `npm run dist:msix` (`scripts/build-msix.ps1`) → Microsoft Store `.appx` (`MakeAppx.exe`)
  - Smoke test: `$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk`
  - Win32 Overlay/COM spike: `cargo run -p kapsul-desk -- --spike`
- **Sürüm Yayınlama Politikası:** Çok sık GitHub Release oluşturma; olağan geliştirmeleri yalnızca ilgili dala commit et, yeni tag/Release sadece kullanıcı açıkça istediğinde oluştur.

## Yerel Windows Ortam Notları
- **Yerel MSVC Bağlayıcı Notu (Windows):** Bu makinede VS 18 Community `14.52` dizininde `msvcrt.lib` eksik olduğundan `rustc` varsayılan linklemede `LNK1104` verebilir. Cargo komutlarından önce `VS BuildTools 14.51.36231` + `Windows Kits 10.0.26100.0` yollarını `PATH`/`LIB`/`INCLUDE` içine ekle (`.cargo/config.toml` içine sabit makine yolu yazma; CI bozulmasın).
- **Test Sandbox Notu (Windows):** `ShellWindows` COM (`desktop_icons`) ve NTFS `symlink`/junction testleri standart sandbox içinde `E_ACCESSDENIED`/`EPERM` verebilir; tam Windows entegrasyon doğrulaması için bu hedefleri sandbox dışında koş (güncel crate'ler indirildikten sonra `cargo clippy --offline` / `cargo test --offline` sandbox içinde çalışır).
