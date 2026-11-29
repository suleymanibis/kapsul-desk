import type { AppCategoryId, AppCategoryMeta, DesktopPatternMeta } from './types';

export const APP_CATEGORIES: AppCategoryMeta[] = [
  {
    id: 'dev',
    label: 'Geliştirme & IDE',
    shortLabel: 'Geliştirme',
    description: 'Kod editörleri, IDE araçları, SDK, terminal, veritabanı ve DevOps',
    accent: '#38bdf8',
    order: 1,
  },
  {
    id: 'browsers',
    label: 'Tarayıcılar',
    shortLabel: 'Tarayıcı',
    description: 'Web tarayıcıları ve internet istemcileri',
    accent: '#fb923c',
    order: 2,
  },
  {
    id: 'games',
    label: 'Oyunlar',
    shortLabel: 'Oyunlar',
    description: 'Steam, Epic, Riot, Xbox oyunları ve oyun başlatıcıları',
    accent: '#f43f5e',
    order: 3,
  },
  {
    id: 'creative',
    label: 'Tasarım & Medya',
    shortLabel: 'Medya',
    description: 'Grafik tasarım, video/ses kurgu, 3D ve medya oynatıcılar',
    accent: '#e879f9',
    order: 4,
  },
  {
    id: 'communication',
    label: 'İletişim & Sosyal',
    shortLabel: 'İletişim',
    description: 'Mesajlaşma, sesli/görüntülü görüşme ve e-posta uygulamaları',
    accent: '#34d399',
    order: 5,
  },
  {
    id: 'productivity',
    label: 'Ofis & Verimlilik',
    shortLabel: 'Verimlilik',
    description: 'Belge düzenleme, not alma, PDF ve bulut senkronizasyon',
    accent: '#facc15',
    order: 6,
  },
  {
    id: 'security',
    label: 'Güvenlik & Ağ',
    shortLabel: 'Güvenlik',
    description: 'VPN, parola yöneticileri, antivirüs ve şifreleme',
    accent: '#2dd4bf',
    order: 7,
  },
  {
    id: 'utilities',
    label: 'Sistem & Araçlar',
    shortLabel: 'Araçlar',
    description: 'Arşivleme, donanım izleme, ekran görüntüsü ve sistem yardımcı araçları',
    accent: '#a3a8b8',
    order: 8,
  },
  {
    id: 'other',
    label: 'Diğer Uygulamalar',
    shortLabel: 'Diğer',
    description: 'Sınıflandırılmamış veya özel uygulamalar',
    accent: '#717684',
    order: 9,
  },
];

export const CATEGORY_MAP: Record<AppCategoryId, AppCategoryMeta> = APP_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<AppCategoryId, AppCategoryMeta>
);

export const DESKTOP_PATTERNS: DesktopPatternMeta[] = [
  {
    id: 'smart-categories',
    name: 'Akıllı Kategori Klasörleri',
    tagline: 'Her şey kendi kategorisinde',
    description:
      'Masaüstündeki kısayolları ve dosyaları Geliştirme, Tarayıcı, Oyunlar, Belgeler, Medya ve Arşiv klasörlerine akıllıca ayırır.',
    buckets: ['Gelistirme', 'Tarayici_ve_Iletisim', 'Oyunlar', 'Belgeler', 'Medya_ve_Tasarim', 'Arsiv_ve_Kurulum', 'Araclar_ve_Diger'],
    accent: '#f59e0b',
    recommended: true,
  },
  {
    id: 'developer-studio',
    name: 'Geliştirici Stüdyo',
    tagline: 'Kod, IDE ve dokümantasyon odaklı',
    description:
      'VS Code, IntelliJ, Docker gibi geliştirme araçlarını ayrı tutar; kod, proje ve teknik dokümanları düzenli bloklara ayırır.',
    buckets: ['IDE_ve_Araclar', 'Projeler_ve_Kod', 'Dokumanlar_ve_Notlar', 'Medya_ve_Gorseller', 'Gecici_ve_Diger'],
    accent: '#38bdf8',
  },
  {
    id: 'gamer-cockpit',
    name: 'Oyuncu Kokpiti',
    tagline: 'Oyunlar, yayın ve klipler ön planda',
    description:
      'Oyun kısayollarını, Discord/OBS iletişim araçlarını ve ekran kaydı/ekran görüntüsü dosyalarını ayrı istasyonlara toplar.',
    buckets: ['Oyunlar', 'Yayin_ve_Iletisim', 'Tarayici_ve_Uygulamalar', 'Klipler_ve_EkranGoruntuleri', 'Dosyalar_ve_Diger'],
    accent: '#f43f5e',
  },
  {
    id: 'minimalist-zen',
    name: 'Minimalist Sıfır Dağınıklık',
    tagline: 'Sadece kısayollar kalsın, dosyalar arşive',
    description:
      'Dağınık tüm dosyaları tek bir tarihli "Masaustu_Arsivi" klasörünün alt kategorilerine süpürür, masaüstünü nefes aldırır.',
    buckets: ['Uygulamalar', 'Masaustu_Arsivi/Belgeler', 'Masaustu_Arsivi/Medya', 'Masaustu_Arsivi/Arsivler', 'Masaustu_Arsivi/Diger'],
    accent: '#34d399',
  },
  {
    id: 'by-file-type',
    name: 'Dosya Türüne Göre Klasik',
    tagline: 'Uzantı bazlı sade sınıflandırma',
    description:
      'Belgeler, Görseller, Videolar, Ses, Kod, Arşivler ve Kısayollar şeklinde evrensel klasör düzeni oluşturur.',
    buckets: ['Kisayollar', 'Belgeler', 'Gorseller', 'Videolar', 'Ses', 'Kod', 'Arsivler', 'Kurulumlar', 'Diger'],
    accent: '#fb923c',
  },
  {
    id: 'chronological',
    name: 'Tarihe Göre Arşiv',
    tagline: 'Yıl-Ay kronolojik düzen',
    description:
      'Dosyaları son değiştirilme tarihine göre (Arsiv_2026-11 gibi) klasörler; proje teslimleri ve yoğun dönemler için ideal.',
    buckets: ['Kisayollar', 'Arsiv_YYYY-MM'],
    accent: '#a3a8b8',
  },
];
