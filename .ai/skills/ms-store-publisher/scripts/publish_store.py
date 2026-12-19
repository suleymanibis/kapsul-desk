import argparse
import json
import os
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

def find_partner_center_page(browser):
    for context in browser.contexts:
        for page in context.pages:
            if "partner.microsoft.com" in page.url:
                page.bring_to_front()
                return page
    raise RuntimeError("Açık Chrome sekmelerinde 'partner.microsoft.com' bulunamadı.")

def upload_package(page, package_path: str):
    print(f"[1/3] Paket yükleniyor: {package_path}")
    # Submission ana sayfasından Packages bölümüne geçiş
    packages_link = page.locator("a:has-text('Packages'), button:has-text('Packages')").first
    if packages_link.is_visible():
        packages_link.click()
        page.wait_for_load_state("networkidle")

    # Dosya yükleme input'unu bul ve dosyayı gönder
    file_input = page.locator("input[type='file']").first
    file_input.set_input_files(package_path)

    # Yükleme ve paket doğrulamasının tamamlanmasını bekle (Maksimum 5 dakika)
    print("Paket yükleniyor ve Microsoft tarafından doğrulanıyor...")
    page.wait_for_selector("text=Save", timeout=300000)
    time.sleep(3)
    page.locator("button:has-text('Save')").first.click()
    page.wait_for_load_state("networkidle")
    print("Paket başarıyla kaydedildi.")

def update_listings(page, notes_map: dict, screenshots_dir: str | None):
    print("[2/3] Mağaza listelemeleri (diller) güncelleniyor...")
    
    for lang_code, release_note in notes_map.items():
        print(f" -> Dil işleniyor: {lang_code}")
        # Dil bağlantısını bul (ör. English (United States), Turkish veya lang kodu)
        lang_link = page.locator(f"a[href*='{lang_code}'], a:has-text('{lang_code}')").first
        if not lang_link.is_visible():
            print(f"    UYARI: {lang_code} sekmesi bulunamadı, atlanıyor.")
            continue

        lang_link.click()
        page.wait_for_load_state("networkidle")

        # "What's new in this version" alanını bul ve doldur
        whats_new_box = page.locator("textarea[aria-label*='What'], textarea[id*='ReleaseNotes'], textarea[name*='whatsNew']").first
        if whats_new_box.is_visible():
            whats_new_box.fill(release_note)

        # Ekran görüntüleri klasörü belirtilmişse yükle
        if screenshots_dir and os.path.isdir(screenshots_dir):
            # Dile özel alt klasör varsa (örn: screenshots/tr-tr) onu, yoksa ana klasörü kullan
            lang_ss_path = os.path.join(screenshots_dir, lang_code)
            target_dir = lang_ss_path if os.path.isdir(lang_ss_path) else screenshots_dir
            
            images = [
                str(p) for p in Path(target_dir).glob("*")
                if p.suffix.lower() in [".png", ".jpg", ".jpeg"]
            ]
            if images:
                ss_input = page.locator("input[type='file'][accept*='image']").first
                if ss_input.count() > 0:
                    ss_input.set_input_files(images)
                    time.sleep(5) # Görsellerin işlenmesi için kısa bekleme

        # Dil sayfasını kaydet
        save_btn = page.locator("button:has-text('Save')").first
        save_btn.click()
        page.wait_for_load_state("networkidle")
        time.sleep(2)

def main():
    parser = argparse.ArgumentParser(description="Microsoft Partner Center Store Otomasyonu")
    parser.add_argument("--package", required=True, help=".appx veya .msix dosya yolu")
    parser.add_argument("--notes", required=True, help="Dil bazlı sürüm notları JSON dosyası")
    parser.add_argument("--screenshots", required=False, default=None, help="Ekran görüntüleri klasörü")
    parser.add_argument("--cdp", default="http://localhost:9222", help="Chrome Remote Debugging URL")
    args = parser.parse_args()

    with open(args.notes, "r", encoding="utf-8") as f:
        notes_map = json.load(f)

    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(args.cdp)
        page = find_partner_center_page(browser)

        # Eğer gönderim henüz oluşturulmadıysa "Update" butonuna tıkla
        update_btn = page.locator("button:has-text('Update')").first
        if update_btn.is_visible():
            update_btn.click()
            page.wait_for_load_state("networkidle")

        upload_package(page, os.path.abspath(args.package))
        update_listings(page, notes_map, args.screenshots)
        print("[3/3] Tüm işlemler tamamlandı. Gönderim 'Submit to the Store' onayı için hazır.")

if __name__ == "__main__":
    main()
