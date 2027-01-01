# Privacy Policy — Kapsül

**Last Updated:** January 1, 2027  
**Developer:** Süleyman İbiş  
**Website:** https://suleymanibis.dev/apps/kapsul  
**Source Code:** https://github.com/suleymanibis/kapsul-desk  
**Contact:** suleymanibis1091@gmail.com

---

## English

### 1. Summary
**Kapsül** is a free, open-source (MIT) Windows 10/11 utility built **local-first with zero telemetry**. It does **not** collect, sell, rent, transmit, or share personal data, usage analytics, crash reports, advertising IDs, or files. No account or login is required.

### 2. Local Data Processing
All core features run locally in native Rust / Win32 on your Windows device:
- **Installed Apps & Uninstaller:** Reads Registry `Uninstall` keys, Start Menu shortcuts, Microsoft Store (UWP) packages, and Steam/Epic/Riot manifests to list apps and launch native uninstallers.
- **Desktop & Folder Organizer:** Reads selected files, folders, desktop icon positions (`IFolderView2` COM), and wallpaper to organize items and capsule groups with Undo/Restore backups.
- **Cleaner & Disk Analyzer:** Scans temp folders, browser/app disk caches (never cookies, saved passwords, or sessions), Recycle Bin, thumbnails, crash dumps, stale installers, empty folders, and optional Advanced SQLite `VACUUM` targets (off by default). Only modifies items you explicitly confirm.
- **Startup Manager:** Reads and updates Windows startup entries (`Run`, `StartupApproved`, Startup folders, `StartupTask`) on user action.
- **Usage, Health & Uptime:** Samples foreground window duration (including UWP `CoreWindow` PID), RAM/CPU/GPU, install directory sizes, and read-only `HKCU\...\UserAssist` launch history solely on your device to calculate usage stats and 60+ day unused accuracy. Native uptime notifications run locally via Win32 `Shell_NotifyIconW`.
- **Diagnostics Export (Local, Opt-In):** **About → Export Diagnostics** saves a local JSON file (versions, OS build, monitor DPI, anonymous counts — no usernames, personal paths, password hashes, or app lists). Nothing is uploaded automatically.

### 3. Local Storage & Deletion
Settings, undo history, legacy zone snapshots, and usage statistics live locally in `%APPDATA%\kapsul-desk\kapsul-state` (`state.json`, `usage-stats.json`, generated assets). Reset or delete this folder anytime via **Settings → Open Settings & Backup Folder** or by uninstalling Kapsül.

### 4. Optional Network Access
Only three optional features make outbound requests:
- **Update Checks (Opt-In, Default Off):** Enabled only if chosen during first-run setup, in **Settings → Updates**, or checked manually. Performs read-only HTTPS GET requests to `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (+ confirmed installer, `SHA256SUMS.txt`, and Ed25519 `SHA256SUMS.txt.sig` download). Store builds query only `displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...` and are strictly notify-only per Microsoft Store Policy 10.2.5. No personal or device ID is sent.
- **Weather Widget (Opt-In, Manual City Default):** Active only if you add the Weather widget. Uses `geocoding-api.open-meteo.com` and `api.open-meteo.com`. Automatic IP geolocation (`ipwho.is`, fallback `get.geojs.io/v1/ip/geo.json`) is **off by default** and requires explicit consent in widget settings.
- **WinGet Updates (Manual Only):** Runs local `winget.exe` against Microsoft's configured WinGet sources only when you click **Check Updates** or **Upgrade**.
- **WebView2 Runtime Bootstrapper (First Install Only, If Missing):** Windows 11 includes Microsoft Edge WebView2 Runtime out of the box. On Windows 10 systems where WebView2 Runtime is absent, the NSIS installer's WebView2 Evergreen Bootstrapper downloads the runtime directly from Microsoft during installation.
- External links open in your default browser only when clicked.

### 5. Children's Privacy & Policy Updates
Kapsül does not knowingly collect personal data from anyone, including children under 13. Updates to this policy are published in this file with a new revision date.

### 6. Contact
Questions or support: **suleymanibis1091@gmail.com** or https://github.com/suleymanibis/kapsul-desk/issues.

---

## Türkçe

### 1. Özet
**Kapsül**, ücretsiz ve açık kaynaklı (MIT) bir Windows 10/11 aracıdır; **yerel öncelikli ve sıfır telemetri** ilkesiyle çalışır. Hiçbir kişisel veriyi, kullanım analitiğini, çökme raporunu, reklam kimliğini veya dosyayı toplamaz, satmaz, paylaşmaz ve cihaz dışına göndermez. Hesap gerektirmez.

### 2. Yerel Veri İşleme
Tüm çekirdek özellikler cihazınızda yerel Rust / Win32 ile çalışır: yüklü uygulamalar, başlangıç girdileri, masaüstü ikon koordinatları (`IFolderView2`), seçili klasörler, gereksiz dosya/önbellek taraması (çerez, oturum ve parolalara dokunulmaz), varsayılan kapalı Gelişmiş SQLite `VACUUM`, kullanım/RAM/CPU/GPU ölçümleri, salt okunur `UserAssist` geçmişi (60+ gün doğruluğu için) ve yerel Win32 çalışma süresi bildirimleri yalnızca bilgisayarınızda işlenir. **Hakkında → Teşhis Bilgilerini Dışa Aktar** kullanıcı adı, kişisel yol, parola özeti veya uygulama listesi içermeyen yerel JSON raporu kaydeder; otomatik gönderim yapmaz.

### 3. Yerel Depolama ve Silme
Ayarlar, geri alma geçmişi, eski bölge yedekleri ve kullanım istatistikleri `%APPDATA%\kapsul-desk\kapsul-state` klasöründe saklanır. **Ayarlar** ekranından sıfırlayabilir, klasörü silebilir veya uygulamayı kaldırabilirsiniz.

### 4. İsteğe Bağlı Ağ Erişimi
- **Güncelleme Kontrolü (Varsayılan Kapalı):** Yalnızca ilk kurulumda, **Ayarlar → Güncellemeler** altında etkinleştirirseniz veya manuel kontrol ederseniz çalışır. `api.github.com/repos/suleymanibis/kapsul-desk/releases/latest` (onaylı indirmede paket, `SHA256SUMS.txt` ve Ed25519 `SHA256SUMS.txt.sig`) ve yalnızca Store sürümlerinde `displaycatalog.mp.microsoft.com` uç noktalarına salt okunur HTTPS isteği atar. Store sürümü yalnızca bildirim gösterir, dışarıdan indirmez/kurmaz (Store Politikası 10.2.5).
- **Hava Durumu Widget'ı (Manuel Şehir Varsayılan):** Yalnızca widget eklendiyse çalışır (`geocoding-api.open-meteo.com`, `api.open-meteo.com`). IP ile otomatik konum (`ipwho.is`, yedek `get.geojs.io`) varsayılan kapalıdır ve açık onay ister.
- **WinGet Güncellemeleri (Manuel):** Yalnızca Uygulamalar sekmesinde **Güncellemeleri Denetle / Güncelle** tıklanınca yerel `winget.exe` çalıştırılır.
- **WebView2 Runtime Bootstrapper (Yalnızca Eksikse İlk Kurulumda):** Windows 11'de WebView2 hazırdır; WebView2 bulunmayan eski Windows 10 sistemlerinde NSIS kurucusu çalışma zamanını doğrudan Microsoft'tan indirir.

### 5. İletişim
**suleymanibis1091@gmail.com** · https://suleymanibis.dev/apps/kapsul · https://github.com/suleymanibis/kapsul-desk/issues
