# Kapsül — Masaüstü Komuta Merkezi

Windows 10/11 için yerel Electron + React + TypeScript masaüstü uygulaması.

## Özellikler

- **Otomatik Uygulama & Oyun Kataloğu**: Windows Registry, Başlat Menüsü `.lnk`, Steam (`libraryfolders.vdf` + `appmanifest_*.acf`), Epic Games, Riot Games ve Microsoft Store (UWP) uygulamalarını otomatik tarar. Yerel Windows ikonlarını çeker; Geliştirme & IDE (VS Code, IntelliJ, Docker, Terminal), Tarayıcılar (Chrome, Firefox, Edge), Oyunlar, Tasarım & Medya, İletişim, Ofis & Verimlilik, Güvenlik ve Sistem Araçları olarak ayırır. Tek tıkla başlatma, favoriler ve kalıcı manuel kategori değiştirme destekler.
- **Görsel Masaüstü Bölgeleri (Duvar Kağıdı + Yerel `IFolderView2` İkon Yerleşimi)**: Dosyaları klasöre saklamadan masaüstünde 5 hazır düzen şablonuyla (*Komuta Izgarası*, *Geliştirici Stüdyo*, *Minimalist Kenar Şeridi*, *Oyuncu Kokpiti*, *6 Bölgeli Tam Ayrım*) mevcut duvar kağıdın veya özel tema üstüne etiketli şeffaf bölgeler oluşturur ve tüm masaüstü ikonlarını resmi Windows Shell `IFolderView2` API ile kendi başlıklarının altına hizalar. Sıfır arka plan servisi, tek tıkla **Eski Masaüstüne Dön** geri yükleme.
- **Klasörleme ile Masaüstü Düzeni**: 6 varsayılan klasörleme patterni, canlı şema önizlemesi ve tam **Geri Al (Undo)** geçmişi.
- **Klasör Kategorileyici & Alt Klasör Yönetimi**: Seçilen herhangi bir klasördeki dosyaları akıllı kategori, uzantı, tarih, boyut veya özel kurallara göre alt klasörlere ayırır. Aynı zamanda içindeki alt klasörleri satır içi veya toplu yeniden adlandırma (ön ek, son ek, bul-değiştir, yazım düzeni, numaralandırma), başka klasöre taşıma, yeni alt klasör oluşturma ve içeriğe göre akıllı gruplama sunar (tüm işlemler geri alınabilir).
- **Gereksiz Dosya Temizleyici**: `%TEMP%`, `C:\Windows\Temp`, tarayıcı disk önbellekleri (çerez ve oturumlar korunur), Geri Dönüşüm Kutusu, küçük resim önbelleği, çökme dökümleri, 30 günden eski kurulum dosyaları ve boş klasörleri tarar; güvenli Geri Dönüşüm Kutusu veya kalıcı silme modu sunar.

## Kurulum & Çalıştırma

Hazır Windows `.exe` dosyalarını [Releases](../../releases) sayfasından indirebilir veya kaynak koddan çalıştırabilirsin:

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
