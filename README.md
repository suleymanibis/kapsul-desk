# Kapsül — Windows Masaüstü Komuta Merkezi / Desktop Command Center

Windows 10/11 için yerel Electron + React + TypeScript masaüstü uygulaması. Tam **Türkçe & İngilizce (TR / EN)** dil destekli.

## Özellikler / Features

- **Otomatik Uygulama & Oyun Kataloğu (App & Game Catalog):** Windows Registry, Başlat Menüsü `.lnk`, Steam (`libraryfolders.vdf` + `appmanifest_*.acf`), Epic Games, Riot Games ve Microsoft Store (UWP) uygulamalarını otomatik tarar. Yerel Windows ikonlarını çeker; Geliştirme & IDE (VS Code, IntelliJ, Docker, Terminal), Tarayıcılar (Chrome, Firefox, Edge), Oyunlar, Tasarım & Medya, İletişim, Ofis & Verimlilik, Güvenlik ve Sistem Araçları olarak ayırır.
- **Görsel Masaüstü Bölgeleri + Canlı Otomatik İzleyici (Visual Desktop Zones + Live Auto-Watch):** 5 hazır şablonla (*Komuta Izgarası*, *Geliştirici Stüdyo*, *Minimalist Kenar Şeridi*, *Oyuncu Kokpiti*, *6 Bölgeli Tam Ayrım*) mevcut duvar kağıdın veya özel temalar üstüne etiketli şeffaf bölgeler çizer ve tüm ikonları yerel Windows `IFolderView2` API ile hizalar. **Otomatik Bölge İzleyici** açıldığında masaüstüne yeni düşen dosya veya kısayolları otomatik algılayıp kendi bölgesindeki ilk boş yuvaya yerleştirir. Tek tıkla **Eski Masaüstüne Dön** destekler.
- **Klasörleme ile Masaüstü Düzeni:** 6 varsayılan klasörleme patterni, canlı şema önizlemesi ve tam **Geri Al (Undo)** geçmişi.
- **Klasör Kategorileyici & Alt Klasör Yönetimi:** Dosyaları kategori, uzantı, tarih, boyut veya özel kurallara göre ayırır; alt klasörleri satır içi veya toplu yeniden adlandırma, başka klasöre taşıma, yeni klasör oluşturma ve içeriğe göre akıllı gruplama sunar (tüm işlemler geri alınabilir).
- **Gereksiz Dosya Temizleyici (Junk Cleaner):** `%TEMP%`, `C:\Windows\Temp`, tarayıcı disk önbellekleri (çerez ve oturumlar korunur), Geri Dönüşüm Kutusu, küçük resim önbelleği, çökme dökümleri, 30 günden eski kurulumlar ve boş klasörleri güvenle temizler.
- **Tam TR / EN Dil, Ayarlar, Sistem Tepsisi & Başlangıç:** Tek tıkla tam Türkçe/İngilizce geçişi, sistem tepsisine küçültme, Windows başlangıcında açılma ve Hakkında sayfası.

## Kurulum & Çalıştırma

Hazır Windows `.exe` dosyalarını [Releases](https://github.com/suleymanibis/kapsul-desk/releases) sayfasından indirebilir veya kaynak koddan çalıştırabilirsin:

```powershell
npm install
npm start
```

Windows `.exe` (Portable + Setup) üretmek için:

```powershell
npm run dist:exe
```

## Geliştirme & Test

```powershell
npm run dev       # Vite + Electron geliştirme modu
npm test          # Birim ve entegrasyon testleri (Vitest)
npm run typecheck # TypeScript doğrulaması
npm run build     # Üretim derlemesi
```
