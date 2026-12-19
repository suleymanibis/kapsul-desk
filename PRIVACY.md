# Privacy Policy — Kapsül

**Last Updated:** December 19, 2026  
**Developer:** Süleyman İbiş  
**Website:** https://suleymanibis.dev/apps/kapsul  
**Source Code:** https://github.com/suleymanibis/kapsul-desk  
**Contact:** suleymanibis1091@gmail.com

---

## English

### 1. Summary
**Kapsül** is a free, open-source (MIT) Windows 10/11 desktop utility designed **local-first with zero telemetry**. **Kapsül does not collect, sell, rent, transmit, or share any personal data, usage analytics, crash reports, advertising identifiers, or files.** No user account or login is required.

### 2. Local Data Processing
All core features of Kapsül run locally on your Windows device. To provide its functionality, Kapsül reads local system information solely on your machine:
- **Installed Apps & Uninstaller:** Reads Windows Registry (`Uninstall` keys), Start Menu shortcuts, Microsoft Store (UWP) package listings, and Steam/Epic/Riot local manifests to display your installed programs and launch their native uninstallers.
- **Desktop & Folder Organizer:** Reads files, folders, desktop icon positions (via Windows `IFolderView2` COM API), and your current wallpaper to organize items or align desktop zones with 1-click Undo/Restore backups.
- **Cleaner & Disk Analyzer:** Scans temporary folders (`%TEMP%`, `C:\Windows\Temp`), browser and desktop app disk caches (never cookies, saved passwords, or sessions), Recycle Bin, thumbnail cache, crash dumps, stale installers, empty folders, and optional Advanced SQLite `VACUUM` targets (off by default), and only acts on items you explicitly confirm.
- **Startup Applications Manager:** Reads and updates Windows startup entries (`Run`, `StartupApproved`, and Startup folders) when you toggle or add entries.
- **App Usage & Resource Monitor:** Samples active foreground window duration, RAM, CPU %, WDDM GPU %, and local app install directory sizes to display statistics directly to you.
- **Diagnostics Export (Opt-In, Local File):** **About → Export Diagnostics** saves a local JSON file containing app/runtime versions, OS build, monitor DPI metadata, and anonymous counts (no usernames, personal file paths, password hashes, or app lists) for optional manual attachment to bug reports. Nothing is uploaded automatically.

### 3. Local Storage & Data Deletion
Preferences, category overrides, undo history, desktop zone snapshots, and usage statistics are stored locally on your device in `%APPDATA%\kapsul-desk\kapsul-state` (`state.json`, `usage-stats.json`, and generated zone wallpapers). You can view, reset, or permanently delete this folder at any time from **Settings → Open Settings & Backup Folder** or by uninstalling Kapsül.

### 4. Optional Network Access
Only three optional features perform outbound network requests:
- **Update Checks (Opt-In on First Run):** Startup update checks are **off by default** until you explicitly opt in during the first-run setup wizard or in **Settings → Updates**. When enabled (or checked manually), Kapsül performs read-only HTTPS GET requests to GitHub Releases API (`https://api.github.com/repos/suleymanibis/kapsul-desk/releases/latest`, plus release binary & `SHA256SUMS.txt` on user-confirmed download) and, in Microsoft Store builds only, Microsoft Store DisplayCatalog API (`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...`). Microsoft Store builds are strictly notify-only (never download or self-install outside Microsoft Store, per Store Policy 10.2.5). No personal data, hardware ID, or telemetry payload is sent.
- **Weather Widget (Opt-In, Manual City Default):** Only active if you explicitly add the Weather desktop widget. Defaults to **manual city selection** (`https://geocoding-api.open-meteo.com/v1/search` and `https://api.open-meteo.com/v1/forecast`), which never sends your IP to geolocation services. Automatic IP geolocation (`https://ipwho.is/`, fallback `https://get.geojs.io/v1/ip/geo.json`) is **off by default** and requires your explicit consent inside the widget settings.
- **WinGet Package Updates (Manual Only):** When you click **Check Updates** or **Upgrade** in the Apps tab, Kapsül invokes your local Windows `winget.exe` CLI, which contacts Microsoft's configured WinGet package sources. Never runs automatically.
- External links (such as GitHub or `suleymanibis.dev`) only open in your default browser when you explicitly click them.

### 5. Children's Privacy
Kapsül does not knowingly collect personal information from anyone, including children under 13 (or the applicable age in your jurisdiction).

### 6. Changes to This Policy
Updates to this Privacy Policy will be published in this file with an updated revision date.

### 7. Contact
For privacy questions or support, contact **Süleyman İbiş** at **suleymanibis1091@gmail.com** or open an issue at https://github.com/suleymanibis/kapsul-desk/issues.

---

## Türkçe

### 1. Özet
**Kapsül**, ücretsiz ve açık kaynaklı (MIT) bir Windows 10/11 masaüstü aracıdır ve **yerel öncelikli, sıfır telemetri** ilkesiyle çalışır. **Kapsül hiçbir kişisel veriyi, kullanım analitiğini, çökme raporunu, reklam kimliğini veya dosyalarınızı toplamaz, satmaz, paylaşmaz ve cihaz dışına göndermez.** Hesap veya giriş gerektirmez.

### 2. Yerel Veri İşleme
Kapsül'ün tüm çekirdek özellikleri bilgisayarınızda yerel olarak çalışır. Yüklü uygulamalar, başlangıç girdileri, masaüstü ikon koordinatları, seçtiğiniz klasörler, gereksiz dosya/önbellek taraması (çerez, oturum ve parolalara dokunulmaz), varsayılan kapalı Gelişmiş SQLite `VACUUM` işlemi ve uygulama kullanım/RAM/CPU/GPU ölçümleri yalnızca kendi cihazınızda işlenir. **Hakkında → Teşhis Bilgilerini Dışa Aktar** düğmesi kullanıcı adı, kişisel dosya yolu veya parola özeti içermeyen yerel bir JSON raporu kaydeder; otomatik gönderim yapmaz.

### 3. Yerel Depolama ve Veri Silme
Ayarlar, geri alma (Undo) geçmişi, masaüstü bölge yedekleri ve kullanım istatistikleri yalnızca cihazınızda `%APPDATA%\kapsul-desk\kapsul-state` klasöründe saklanır. Bu verileri **Ayarlar** ekranından sıfırlayabilir veya klasörü doğrudan silebilirsiniz.

### 4. İsteğe Bağlı Ağ Erişimi
Yalnızca üç isteğe bağlı özellik ağ erişimi kullanır:
- **Güncelleme Kontrolü (İlk Çalıştırmada Tercihe Bağlı):** Başlangıçta güncelleme kontrolü **varsayılan olarak kapalıdır**; ilk kurulum sihirbazında veya **Ayarlar → Güncellemeler** bölümünde açıkça etkinleştirirseniz çalışır. Etkinleştirildiğinde (veya manuel kontrol edildiğinde) herkese açık GitHub Releases API'sine (`api.github.com/repos/suleymanibis/kapsul-desk/releases/latest`, kullanıcı onaylı indirmede kurulum paketi ve `SHA256SUMS.txt`) ve yalnızca Microsoft Store sürümlerinde Microsoft Store DisplayCatalog API'sine (`displaycatalog.mp.microsoft.com`) salt okunur HTTPS isteği gönderir. Store sürümü yalnızca bildirim gösterir, Store dışından asla indirmez/kurmaz (Store Politikası 10.2.5). Kişisel veri veya telemetri iletmez.
- **Hava Durumu Widget'ı (İsteğe Bağlı, Manuel Şehir Varsayılan):** Yalnızca Hava Durumu widget'ı eklendiyse çalışır ve **varsayılan olarak manuel şehir seçimi** kullanır (`geocoding-api.open-meteo.com` ve `api.open-meteo.com`; IP konum servislerine istek göndermez). IP ile otomatik konum (`ipwho.is`, yedek `get.geojs.io`) varsayılan olarak kapalıdır ve yalnızca widget ayarlarında açık onay verdiğinizde etkinleşir.
- **WinGet Uygulama Güncellemeleri (Manuel):** Yalnızca Uygulamalar sekmesinde **Güncellemeleri Denetle / Güncelle** butonuna tıkladığınızda sisteminizdeki `winget.exe` aracını çalıştırır; arka planda otomatik çalışmaz.

### 5. İletişim
Gizlilik soruları veya destek için: **suleymanibis1091@gmail.com** · https://suleymanibis.dev/apps/kapsul · https://github.com/suleymanibis/kapsul-desk/issues
