# GEMINI.md — Kapsül (`kapsul-desk`) Proje Kuralları

## Proje Özeti & Teknoloji Yığını
- **Uygulama:** Kapsül (`kapsul-desk`) — Windows 10/11 açık kaynak (MIT) masaüstü düzenleyici, uygulama yöneticisi, başlangıç yöneticisi ve disk temizleyici.
- **Yığın:** Electron 45, React 19, TypeScript 5, Vite 6, Vitest 5, `electron-builder` 26 (NSIS, Portable, Microsoft Store `.appx`), `lucide-react`.
- **İletişim:** `contextIsolation: true`, `nodeIntegration: false`, tek köprü `window.kapsul` (`electron/preload.ts`).
- **Tasarım Dili:** Sıkı monokrom tema — Dark `#070708` / `#FFFFFF`, Light karşılığı; neon parıltı yok, rubber-band scroll yok, parantez içi gereksiz karmaşa yok.
- **Diller:** 6 dil tam destekli (`tr`, `en`, `de`, `es`, `fr`, `pt`) — `src/i18n/index.tsx` + `src/i18n/locales/{de,es,fr,pt}.ts`.

## Klasör Yapısı (Özet)
- `electron/` — Main process (`main.ts`), IPC köprüsü (`preload.ts`) ve 43 Windows servis modülü (`services/` + `services/cleaner/`).
- `shared/` — Ortak tipler (`types.ts`), şablonlar, kategori/layout motoru.
- `src/` — React UI (`components/`, `i18n/`, `styles/index.css`, `utils/format.ts`).
- `build/` — İkonlar (`icon.ico`, `icon.png`), NSIS dil seçici (`installer.nsh`) ve Store manifest (`appx/appxmanifest.xml`).
- `tests/` — Vitest regresyon paketi (`core.test.ts` + `destructive.fs.test.ts` + `adversarial.test.ts` + `bridge.test.ts`, 101 test) ve Cargo workspace testleri (64 test).
- `.ai/` — Yapay zekâ çalışma dosyaları (`GEMINI.md`, `STATE.md`, `skills/`).

## Token Tasarrufu & Çalışma Kuralları
- **Gereksiz dosya okuma:** Önce `ARCHITECTURE.md` ve `.ai/STATE.md` dosyalarına bak; büyük dosyaların tamamı yerine `Select-String` / satır aralığı (`StartLine`/`EndLine`) ile sadece ilgili bölümü oku.
- **Sadece değişen satırları düzenle:** Mevcut dosyaları baştan yazma; hedef odaklı `edit_file` kullan.
- **Kısa ve net yanıt ver:** Uzun anlatım, tekrar özet, süslü tablo ve gereksiz araç anlatımı yapma.
- **Windows PowerShell 5.1:** Komut birleştirmede `&&` / `||` kullanma; `;` ve `$LASTEXITCODE` kullan.
- **Doğrulama kapısı:** Her anlamlı değişiklik sonrası `npm run typecheck`, `npm test`, `npm run build` ve Rust değişikliklerinde ek olarak `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` çalıştır.
- **Paketleme komutları:**
  - `npm run dist:exe` → NSIS Setup + Portable `.exe` (`CSC_IDENTITY_AUTO_DISCOVERY=false`)
  - `npm run dist:msix` → Microsoft Store `.appx` (Electron) · `scripts/build-release.ps1` / `scripts/build-msix.ps1` → Rust Portable `.exe` + Store `.appx` + `SHA256SUMS.txt`
  - Smoke test: `$env:KAPSUL_SMOKE_TEST="1"; npx electron .` (Electron) · `$env:KAPSUL_SMOKE_TEST="1"; cargo run -p kapsul-desk` (Tauri)
  - Rust Faz 0+ spike: `cargo run -p kapsul-desk -- --spike`
- **Sürüm Yayınlama Politikası (v1.9.18 sonrası):** Çok sık GitHub Release oluşturma; olağan geliştirmeleri yalnızca ilgili dala commit + push et, yeni tag/Release sadece kullanıcı açıkça istediğinde oluştur.

## Rust Geçişi Kuralları (`feat/rust-migration` → `v2.0.0-alpha`)
- **Sabit Kararlar:** Aynı repo (`kapsul-desk`), çalışma dalı `feat/rust-migration`, hedef sürüm `v2.0.0-alpha`, WebView2 modu **Evergreen Bootstrapper** (`downloadBootstrapper`). Tüm fazlar (Faz 0–8) bitmeden hiçbir sürüm/release yayınlanmaz; bitince test için `v2.0.0-alpha` yayınlanır.
- **Zorunlu Faz Sonu Belge Güncellemesi (Her Sohbette Otomatik):** Her faz ayrı sohbette yürütülür. Her faz tamamlandığında **kullanıcı tekrar istemeden** şu 4 dosya mutlaka güncellenir:
  1. `ARCHITECTURE.md` (yeni Rust crate/modül/IPC haritası)
  2. `.ai/STATE.md` (tamamlanan faz, doğrulama çıktıları, sıradaki faz)
  3. `RUST_PLAN.md` (faz durumu ve kilitli kararlar)
  4. `.ai/GEMINI.md` (yeni çalışma kuralı veya ortam notu varsa)
- **Yerel MSVC Bağlayıcı Notu (Windows):** Bu makinede VS 18 Community `14.52` dizininde `msvcrt.lib` eksik olduğundan `rustc` varsayılan linklemede `LNK1104` verebilir. Cargo komutlarından önce `VS BuildTools 14.51.36231` + `Windows Kits 10.0.26100.0` yollarını `PATH`/`LIB`/`INCLUDE` içine ekle (`.cargo/config.toml` içine sabit makine yolu yazma; CI bozulmasın).
- **Test Sandbox Notu (Windows):** `ShellWindows` COM (`desktop_icons`), NTFS `symlink`/junction (`destructive.fs.test.ts`) ve `tasklist.exe` testleri standart sandbox içinde `E_ACCESSDENIED`/`EPERM` verebilir; tam Windows entegrasyon doğrulaması için bu hedefleri sandbox dışında koş (güncel crate'ler indirildikten sonra `cargo clippy --offline` / `cargo test --offline` sandbox içinde çalışır).
