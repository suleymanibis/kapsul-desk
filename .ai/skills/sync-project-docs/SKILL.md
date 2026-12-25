---
name: sync-project-docs
description: Update .ai/GEMINI.md, .ai/STATE.md, ARCHITECTURE.md, and DECISIONS.md to match current Rust/Tauri v2 codebase state, commits, architecture, and decisions.
---

# Sync Project Docs (`kapsul-desk`)

## Hedef Dosyalar
- `.ai/GEMINI.md`
- `.ai/STATE.md`
- `ARCHITECTURE.md`
- `DECISIONS.md`

## Güncelleme Kapsamı
- **`GEMINI.md`**: Teknoloji sürümleri (`package.json`, `Cargo.toml`, `src-tauri/tauri.conf.json`), klasör yapısı, test/paketleme komutları ve çalışma kuralları.
- **`STATE.md`**: Son sürüm/commit (`git log -n 5 --oneline`), test sayıları (`npm test` + `cargo test --workspace`), güncel özellikler, paket boyutları ve sıradaki işler.
- **`ARCHITECTURE.md`**: `crates/kapsul-core/`, `crates/kapsul-win32/`, `src-tauri/`, `shared/`, `src/components/`, `state.json` şeması, `window.kapsul` (`shared/kapsulApi.ts` + `src/bridge/kapsulBridge.ts`) ve dış HTTP uç noktaları.
- **`DECISIONS.md`**: Yeni mimari kararlar, bilinçli yapılmayanlar ve değiştirilmemesi gereken kırmızı çizgiler.

## Güncelleme Adımları
1. `git status --short` ve `git log -n 10 --oneline` ile son değişiklikleri tespit et; yalnızca etkilenen dosyaları kontrol et.
2. Değişen maddeleri `edit_file` ile güncelle; çözülmüş "Sıradaki Yapılacaklar" maddelerini temizle.
3. Kısa, madde işaretli ve birbiriyle tutarlı yaz (sürüm, dosya yolu ve test sayısını gerçek çıktıdan al).
