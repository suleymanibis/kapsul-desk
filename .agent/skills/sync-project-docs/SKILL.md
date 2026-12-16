---
name: sync-project-docs
description: Update GEMINI.md, STATE.md, ARCHITECTURE.md, and DECISIONS.md to reflect current codebase state, commits, architecture, and decisions.
---

# Sync Project Docs (`kapsul-desk`)

## Hedef Dosyalar (Proje Kökü)

- `C:\Users\Windows10Pro\.gemini\antigravity\scratch\kapsul-desk\GEMINI.md`
- `C:\Users\Windows10Pro\.gemini\antigravity\scratch\kapsul-desk\STATE.md`
- `C:\Users\Windows10Pro\.gemini\antigravity\scratch\kapsul-desk\ARCHITECTURE.md`
- `C:\Users\Windows10Pro\.gemini\antigravity\scratch\kapsul-desk\DECISIONS.md`

## Güncelleme Kapsamı

- **`GEMINI.md`**: Teknoloji sürümleri (`package.json`), klasör yapısı, token tasarrufu ve geliştirme kuralları değiştiyse güncelle.
- **`STATE.md`**: Son sürüm/commit (`git log -n 5 --oneline`), tamamlanan özellikler, test sayısı (`npm test`), sıradaki yapılacaklar listesini güncelle.
- **`ARCHITECTURE.md`**: Yeni/silinen servisler (`electron/services/`), bileşenler (`src/components/`), `state.json` şeması, IPC kanalları (`electron/preload.ts`) ve dış HTTP uç noktalarını güncelle.
- **`DECISIONS.md`**: Yeni kritik mimari kararlar, bilinçli yapılmayanlar ve değiştirilmemesi gereken kısıtları ekle.

## Temel Güncelleme Şablonu

- **1. Değişiklikleri Tespit Et**
  - `git status --short` ve `git log -n 10 --oneline` ile son değişiklikleri oku.
  - Sadece etkilenen dosyaları kontrol et (`package.json`, `electron/preload.ts`, yeni servis/bileşen listesi).
- **2. Seçici Düzenle**
  - Tüm dosyayı baştan yazma; yalnızca değişen maddeleri `edit_file` ile güncelle.
  - Eski/çözülmüş "Yapılacaklar" maddelerini `STATE.md` içinden kaldır veya tamamlananlara taşı.
- **3. Kısa & Tutarlı Tut**
  - Madde işaretli, düşük tokenlı ve net yaz.
  - Kodda olmayan bilgiyi varsayma; sürüm, dosya yolu ve test sayısını gerçek çıktıdan al.
  - 4 dosya birbiriyle çelişmesin (ör. `package.json` sürümü = `STATE.md` sürümü).
