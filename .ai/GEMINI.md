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
- `tests/` — Vitest regresyon paketi (`core.test.ts` + `destructive.fs.test.ts` + `adversarial.test.ts`, 99 test).
- `.ai/` — Yapay zekâ çalışma dosyaları (`GEMINI.md`, `STATE.md`, `skills/`).

## Token Tasarrufu & Çalışma Kuralları
- **Gereksiz dosya okuma:** Önce `ARCHITECTURE.md` ve `.ai/STATE.md` dosyalarına bak; büyük dosyaların tamamı yerine `Select-String` / satır aralığı (`StartLine`/`EndLine`) ile sadece ilgili bölümü oku.
- **Sadece değişen satırları düzenle:** Mevcut dosyaları baştan yazma; hedef odaklı `edit_file` kullan.
- **Kısa ve net yanıt ver:** Uzun anlatım, tekrar özet, süslü tablo ve gereksiz araç anlatımı yapma.
- **Windows PowerShell 5.1:** Komut birleştirmede `&&` / `||` kullanma; `;` ve `$LASTEXITCODE` kullan.
- **Doğrulama kapısı:** Her anlamlı değişiklik sonrası `npm run typecheck`, `npm test`, `npm run build` çalıştır.
- **Paketleme komutları:**
  - `npm run dist:exe` → NSIS Setup + Portable `.exe` (`CSC_IDENTITY_AUTO_DISCOVERY=false`)
  - `npm run dist:msix` → Microsoft Store `.appx`
  - Smoke test: `$env:KAPSUL_SMOKE_TEST="1"; npx electron .`
- **Sürüm Yayınlama Politikası (v1.9.18 sonrası):** Çok sık GitHub Release oluşturma; olağan geliştirmeleri yalnızca `main` dalına commit + push et, yeni tag/Release sadece kullanıcı açıkça istediğinde oluştur.
