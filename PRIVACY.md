# Privacy Policy — Kapsül

**Last Updated:** December 9, 2026  
**Developer:** Süleyman İbiş  
**Website:** https://suleymanibis.dev/apps/kapsul  
**Source Code:** https://github.com/suleymanibis/kapsul-desk  
**Contact:** suleymanibis1091@gmail.com

---

## English

### 1. Summary
**Kapsül** is a free, open-source (MIT) Windows 10/11 desktop utility. **Kapsül does not collect, sell, rent, transmit, or share any personal data, usage analytics, crash reports, advertising identifiers, or files.** No user account or login is required.

### 2. Local-Only Data Processing
All core features of Kapsül operate **100% locally** on your Windows device. To provide its functionality, Kapsül reads local system information solely on your machine:
- **Installed Apps & Uninstaller:** Reads Windows Registry (`Uninstall` keys), Start Menu shortcuts, Microsoft Store (UWP) package listings, and Steam/Epic/Riot local manifests to display your installed programs and launch their native uninstallers.
- **Desktop & Folder Organizer:** Reads files, folders, desktop icon positions (via Windows `IFolderView2` COM API), and your current wallpaper to organize items or align desktop zones with 1-click Undo/Restore backups.
- **Junk File Cleaner:** Scans temporary folders (`%TEMP%`, `C:\Windows\Temp`), browser disk caches (never cookies, saved passwords, or sessions), Recycle Bin, thumbnail cache, crash dumps, stale installers, and empty folders, and only deletes items you explicitly confirm.
- **Startup Applications Manager:** Reads and updates Windows startup entries (`Run`, `StartupApproved`, and Startup folders) when you toggle or add entries.
- **App Usage & Resource Monitor:** Samples active foreground window duration, RAM, CPU %, WDDM GPU %, and local app install directory sizes to display statistics directly to you.

None of this data ever leaves your computer.

### 3. Local Storage & Data Deletion
Preferences, category overrides, undo history, desktop zone snapshots, and usage statistics are stored locally on your device in `%APPDATA%\kapsul-desk\kapsul-state` (`state.json`, `usage-stats.json`, and generated zone wallpapers). You can view, reset, or permanently delete this folder at any time from **Settings → Open Settings & Backup Folder** or by uninstalling Kapsül.

### 4. Optional Network Access (Update Checks)
By default, Kapsül performs optional, read-only HTTPS requests to check whether a newer version is available:
- Public GitHub Releases API (`https://api.github.com/repos/suleymanibis/kapsul-desk/releases/latest`) — and, when downloading a user-confirmed Setup/Portable update, the official GitHub Release binary and `SHA256SUMS.txt` checksum file.
- Public Microsoft Store DisplayCatalog API (`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z...`) — used in Microsoft Store builds to check whether the latest Store package has completed certification.
- No personal data, hardware ID, or telemetry payload is sent.
- Updating is always optional; you may disable automatic update checks at any time in **Settings → App Updates**.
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
**Kapsül**, ücretsiz ve açık kaynaklı (MIT) bir Windows 10/11 masaüstü aracıdır. **Kapsül hiçbir kişisel veriyi, kullanım analitiğini, çökme raporunu, reklam kimliğini veya dosyalarınızı toplamaz, satmaz, paylaşmaz ve cihaz dışına göndermez.** Hesap veya giriş gerektirmez.

### 2. Yalnızca Yerel Veri İşleme
Kapsül'ün tüm özellikleri bilgisayarınızda **%100 yerel** olarak çalışır. Yüklü uygulamalar, başlangıç girdileri, masaüstü ikon koordinatları, seçtiğiniz klasörler, gereksiz dosya/önbellek taraması (çerez, oturum ve parolalara dokunulmaz) ve uygulama kullanım/RAM/CPU/GPU ölçümleri yalnızca kendi cihazınızda işlenir ve hiçbir sunucuya iletilmez.

### 3. Yerel Depolama ve Veri Silme
Ayarlar, geri alma (Undo) geçmişi, masaüstü bölge yedekleri ve kullanım istatistikleri yalnızca cihazınızda `%APPDATA%\kapsul-desk\kapsul-state` klasöründe saklanır. Bu verileri **Ayarlar** ekranından sıfırlayabilir veya klasörü doğrudan silebilirsiniz.

### 4. İsteğe Bağlı Ağ Erişimi (Güncelleme Kontrolü)
Kapsül yalnızca yeni sürüm kontrolü için herkese açık GitHub Releases API'sine (`api.github.com/repos/suleymanibis/kapsul-desk/releases/latest`) ve Microsoft Store sürümlerinde sertifikasyon durumunu görmek için Microsoft Store DisplayCatalog API'sine (`displaycatalog.mp.microsoft.com`) salt okunur HTTPS isteği gönderir; kişisel veri, cihaz kimliği veya telemetri iletmez. Bu kontrol **Ayarlar** üzerinden tamamen kapatılabilir.

### 5. İletişim
Gizlilik soruları veya destek için: **suleymanibis1091@gmail.com** · https://suleymanibis.dev/apps/kapsul · https://github.com/suleymanibis/kapsul-desk/issues
