import { createContext, useContext, type ReactNode } from 'react';
import type {
  AppCategoryId,
  AppLanguage,
  DesktopPatternId,
  JunkCategoryId,
  SemanticDesktopGroup,
  SubfolderCategoryGroup,
  ZonePatternId,
} from '@shared/types';
import { ZONE_PATTERNS } from '@shared/zonePatterns';

export const CATEGORY_I18N: Record<
  AppLanguage,
  Record<AppCategoryId, { label: string; shortLabel: string; description: string }>
> = {
  tr: {
    dev: {
      label: 'Geliştirme & IDE',
      shortLabel: 'Geliştirme',
      description: 'Kod editörleri, IDE araçları, SDK, terminal, veritabanı ve DevOps',
    },
    browsers: {
      label: 'Tarayıcılar',
      shortLabel: 'Tarayıcı',
      description: 'Web tarayıcıları ve internet istemcileri',
    },
    games: {
      label: 'Oyunlar',
      shortLabel: 'Oyunlar',
      description: 'Steam, Epic, Riot, Xbox oyunları ve oyun başlatıcıları',
    },
    creative: {
      label: 'Tasarım & Medya',
      shortLabel: 'Medya',
      description: 'Grafik tasarım, video/ses kurgu, 3D ve medya oynatıcılar',
    },
    communication: {
      label: 'İletişim & Sosyal',
      shortLabel: 'İletişim',
      description: 'Mesajlaşma, sesli/görüntülü görüşme ve e-posta uygulamaları',
    },
    productivity: {
      label: 'Ofis & Verimlilik',
      shortLabel: 'Verimlilik',
      description: 'Belge düzenleme, not alma, PDF ve bulut senkronizasyon',
    },
    security: {
      label: 'Güvenlik & Ağ',
      shortLabel: 'Güvenlik',
      description: 'VPN, parola yöneticileri, antivirüs ve şifreleme',
    },
    utilities: {
      label: 'Sistem & Araçlar',
      shortLabel: 'Araçlar',
      description: 'Arşivleme, donanım izleme, ekran görüntüsü ve sistem yardımcı araçları',
    },
    other: {
      label: 'Diğer Uygulamalar',
      shortLabel: 'Diğer',
      description: 'Sınıflandırılmamış veya özel uygulamalar',
    },
  },
  en: {
    dev: {
      label: 'Development & IDE',
      shortLabel: 'Development',
      description: 'Code editors, IDEs, SDKs, terminals, databases, and DevOps tools',
    },
    browsers: {
      label: 'Browsers',
      shortLabel: 'Browsers',
      description: 'Web browsers and internet clients',
    },
    games: {
      label: 'Games',
      shortLabel: 'Games',
      description: 'Steam, Epic, Riot, Xbox games and game launchers',
    },
    creative: {
      label: 'Design & Media',
      shortLabel: 'Media',
      description: 'Graphic design, video/audio editing, 3D, and media players',
    },
    communication: {
      label: 'Communication & Social',
      shortLabel: 'Communication',
      description: 'Messaging, voice/video calls, and email clients',
    },
    productivity: {
      label: 'Office & Productivity',
      shortLabel: 'Productivity',
      description: 'Document editing, note-taking, PDF, and cloud sync tools',
    },
    security: {
      label: 'Security & Network',
      shortLabel: 'Security',
      description: 'VPNs, password managers, antivirus, and encryption',
    },
    utilities: {
      label: 'System & Utilities',
      shortLabel: 'Utilities',
      description: 'Archivers, hardware monitors, screenshot tools, and system utilities',
    },
    other: {
      label: 'Other Apps',
      shortLabel: 'Other',
      description: 'Uncategorized or custom applications',
    },
  },
};

export const DESKTOP_PATTERN_I18N: Record<
  AppLanguage,
  Record<DesktopPatternId, { name: string; tagline: string; description: string }>
> = {
  tr: {
    'smart-categories': {
      name: 'Akıllı Kategori Klasörleri',
      tagline: 'Her şey kendi kategorisinde',
      description:
        'Masaüstündeki kısayolları ve dosyaları Geliştirme, Tarayıcı, Oyunlar, Belgeler, Medya ve Arşiv klasörlerine akıllıca ayırır.',
    },
    'developer-studio': {
      name: 'Geliştirici Stüdyo',
      tagline: 'Kod, IDE ve dokümantasyon odaklı',
      description:
        'VS Code, IntelliJ, Docker gibi geliştirme araçlarını ayrı tutar; kod, proje ve teknik dokümanları düzenli bloklara ayırır.',
    },
    'gamer-cockpit': {
      name: 'Oyuncu Kokpiti',
      tagline: 'Oyunlar, yayın ve klipler ön planda',
      description:
        'Oyun kısayollarını, Discord/OBS iletişim araçlarını ve ekran kaydı/ekran görüntüsü dosyalarını ayrı istasyonlara toplar.',
    },
    'minimalist-zen': {
      name: 'Minimalist Sıfır Dağınıklık',
      tagline: 'Sadece kısayollar kalsın, dosyalar arşive',
      description:
        'Dağınık tüm dosyaları tek bir tarihli "Masaustu_Arsivi" klasörünün alt kategorilerine süpürür, masaüstünü nefes aldırır.',
    },
    'by-file-type': {
      name: 'Dosya Türüne Göre Klasik',
      tagline: 'Uzantı bazlı sade sınıflandırma',
      description:
        'Belgeler, Görseller, Videolar, Ses, Kod, Arşivler ve Kısayollar şeklinde evrensel klasör düzeni oluşturur.',
    },
    chronological: {
      name: 'Tarihe Göre Arşiv',
      tagline: 'Yıl-Ay kronolojik düzen',
      description:
        'Dosyaları son değiştirilme tarihine göre (Arsiv_2026-11 gibi) klasörler; proje teslimleri ve yoğun dönemler için ideal.',
    },
  },
  en: {
    'smart-categories': {
      name: 'Smart Category Folders',
      tagline: 'Everything in its own category',
      description:
        'Intelligently groups desktop shortcuts and files into Development, Browsers, Games, Documents, Media, and Archives folders.',
    },
    'developer-studio': {
      name: 'Developer Studio',
      tagline: 'Focused on code, IDEs, and docs',
      description:
        'Keeps VS Code, IntelliJ, Docker, and dev tools together while separating code, projects, and technical documentation.',
    },
    'gamer-cockpit': {
      name: 'Gamer Cockpit',
      tagline: 'Games, streaming, and clips up front',
      description:
        'Organizes game shortcuts, Discord/OBS streaming apps, and gameplay clips or screenshots into clean stations.',
    },
    'minimalist-zen': {
      name: 'Minimalist Zero-Clutter',
      tagline: 'Keep shortcuts, sweep loose files to archive',
      description:
        'Moves all loose files into a single dated "Masaustu_Arsivi" folder with clean subfolders, leaving your desktop spotless.',
    },
    'by-file-type': {
      name: 'Classic By File Type',
      tagline: 'Clean extension-based classification',
      description:
        'Universal folder structure grouping Shortcuts, Documents, Images, Videos, Audio, Code, Archives, and Installers.',
    },
    chronological: {
      name: 'Chronological Archive',
      tagline: 'Year-Month timeline grouping',
      description:
        'Groups loose files by last modified date (e.g. Arsiv_2026-11) — ideal for busy project milestones.',
    },
  },
};

export const ZONE_PATTERN_EN: Record<
  ZonePatternId,
  {
    name: string;
    tagline: string;
    description: string;
    zones: Record<string, { title: string; subtitle: string }>;
  }
> = {
  'command-quad': {
    name: 'Command Quad',
    tagline: '4 balanced zones, crisp headers',
    description: 'Creates four clean labeled stations for Development, Games, Browsers/Chat, and Folders/System.',
    zones: {
      dev: { title: 'DEVELOPMENT & IDE', subtitle: 'Code editors, terminals, and dev tools' },
      games: { title: 'GAMES', subtitle: 'Steam, Epic, Riot, and game shortcuts' },
      'web-comm': { title: 'BROWSERS & CHAT', subtitle: 'Web, messaging, media, and office' },
      'files-sys': { title: 'FOLDERS & SYSTEM', subtitle: 'Folders, documents, system, and misc' },
    },
  },
  'dev-workbench': {
    name: 'Developer Workbench',
    tagline: 'Wide left IDE rail + projects & system',
    description: 'Dedicates the wide left column to IDEs and dev tools, center to folders/docs, and right to browsers & system.',
    zones: {
      'dev-main': { title: 'IDE & DEVELOPMENT', subtitle: 'VS Code, IntelliJ, Git, Terminal' },
      projects: { title: 'FOLDERS & PROJECTS', subtitle: 'Working folders and repositories' },
      'docs-media': { title: 'DOCUMENTS & GAMES', subtitle: 'Files, media, and games' },
      'tools-dock': { title: 'BROWSERS & SYSTEM', subtitle: 'Web, chat, and system icons' },
    },
  },
  'edge-minimal': {
    name: 'Minimalist Edge Rails',
    tagline: 'Center completely open for wallpaper',
    description: 'Keeps the center of your wallpaper completely clean; apps on left rail, games and folders on right rail.',
    zones: {
      'left-rail': { title: 'APPS & CODE', subtitle: 'IDEs, browsers, and daily tools' },
      'right-rail': { title: 'GAMES & FOLDERS', subtitle: 'Games, folders, and system' },
    },
  },
  'gamer-arena': {
    name: 'Gamer Arena',
    tagline: 'Wide game showcase + streaming & work',
    description: 'Gives the left half to games and launchers; top right to chat/media, bottom right to work and files.',
    zones: {
      'arena-games': { title: 'GAME ARENA', subtitle: 'Games and launchers' },
      'stream-comm': { title: 'CHAT & MEDIA', subtitle: 'Discord, browsers, music, streaming' },
      'workspace-sys': { title: 'WORK & FILES', subtitle: 'Dev tools, folders, and system' },
    },
  },
  'six-deck': {
    name: '6-Zone Full Split',
    tagline: 'Dedicated box per category',
    description: 'Six labeled panels for Development, Browsers/Chat, Games, Folders, Docs/Media, and System.',
    zones: {
      'z-dev': { title: 'DEVELOPMENT', subtitle: 'IDEs and dev tools' },
      'z-web': { title: 'BROWSERS & CHAT', subtitle: 'Web, messaging, and office' },
      'z-games': { title: 'GAMES', subtitle: 'Games and launchers' },
      'z-folders': { title: 'FOLDERS', subtitle: 'Desktop folders' },
      'z-media': { title: 'DOCS & MEDIA', subtitle: 'PDF, images, video, design' },
      'z-sys': { title: 'SYSTEM & TOOLS', subtitle: 'System icons and utilities' },
    },
  },
};

export function getLocalizedZonePatterns(lang: AppLanguage) {
  if (lang === 'tr') return ZONE_PATTERNS;
  return ZONE_PATTERNS.map((pat) => {
    const en = ZONE_PATTERN_EN[pat.id];
    return {
      ...pat,
      name: en.name,
      tagline: en.tagline,
      description: en.description,
      zones: pat.zones.map((z) => ({
        ...z,
        title: en.zones[z.id]?.title ?? z.title,
        subtitle: en.zones[z.id]?.subtitle ?? z.subtitle,
      })),
    };
  });
}

export const JUNK_CATEGORY_I18N: Record<
  AppLanguage,
  Record<JunkCategoryId, { title: string; description: string }>
> = {
  tr: {
    'user-temp': {
      title: 'Kullanıcı Geçici Dosyaları (%TEMP%)',
      description: '24 saatten eski geçici uygulama dosyaları. Aktif çalışan dosyalar atlanır.',
    },
    'browser-cache': {
      title: 'Tarayıcı Önbellekleri',
      description: 'Chrome, Edge, Brave, Opera ve Firefox disk önbelleği. Oturumlar, çerezler ve yer imleri korunur.',
    },
    'recycle-bin': {
      title: 'Geri Dönüşüm Kutusu',
      description: 'Silinmiş ve Geri Dönüşüm Kutusunda bekleyen tüm öğeler.',
    },
    'windows-temp': {
      title: 'Windows Sistem Temp',
      description: 'C:\\Windows\\Temp klasöründeki 24 saatten eski geçici sistem dosyaları.',
    },
    'crash-dumps': {
      title: 'Çökme Dökümleri & Shader Önbelleği',
      description: 'CrashDumps ve eski Direct3D shader önbellek dosyaları.',
    },
    'thumbnail-cache': {
      title: 'Küçük Resim Önbelleği',
      description: 'Windows Gezgini thumbcache veritabanları (Windows otomatik yeniden oluşturur).',
    },
    'old-installers': {
      title: 'Eski Kurulum Dosyaları (İndirilenler)',
      description: 'İndirilenler klasöründe 30 günden eski .exe / .msi kurulum paketleri.',
    },
    'empty-folders': {
      title: 'Boş Klasörler',
      description: 'Masaüstü ve İndirilenler içindeki tamamen boş alt klasörler.',
    },
  },
  en: {
    'user-temp': {
      title: 'User Temporary Files (%TEMP%)',
      description: 'Temporary app files older than 24 hours. Active in-use files are skipped safely.',
    },
    'browser-cache': {
      title: 'Browser Disk Caches',
      description: 'Chrome, Edge, Brave, Opera, and Firefox disk cache only. Cookies, logins, and bookmarks stay untouched.',
    },
    'recycle-bin': {
      title: 'Recycle Bin',
      description: 'Deleted items currently waiting inside Windows Recycle Bin.',
    },
    'windows-temp': {
      title: 'Windows System Temp',
      description: 'Temporary system files older than 24 hours in C:\\Windows\\Temp.',
    },
    'crash-dumps': {
      title: 'Crash Dumps & Shader Cache',
      description: 'Application CrashDumps and stale Direct3D shader cache files.',
    },
    'thumbnail-cache': {
      title: 'Thumbnail Cache',
      description: 'Windows Explorer thumbcache databases (Windows automatically rebuilds them).',
    },
    'old-installers': {
      title: 'Old Installers (Downloads)',
      description: 'Stale .exe / .msi installer packages older than 30 days in Downloads.',
    },
    'empty-folders': {
      title: 'Empty Folders',
      description: 'Completely empty subdirectories inside Desktop and Downloads.',
    },
  },
};

export const SUBFOLDER_GROUP_I18N: Record<AppLanguage, Record<SubfolderCategoryGroup, string>> = {
  tr: {
    Projeler_ve_Kod: 'Projeler & Kod',
    Medya_ve_Tasarim: 'Medya & Tasarım',
    Belgeler: 'Belgeler',
    Oyun_ve_Uygulama: 'Oyun & Uygulama',
    Arsiv_ve_Yedek: 'Arşiv & Yedek',
    Bos_Klasorler: 'Boş Klasörler',
    Diger: 'Diğer',
  },
  en: {
    Projeler_ve_Kod: 'Projects & Code',
    Medya_ve_Tasarim: 'Media & Design',
    Belgeler: 'Documents',
    Oyun_ve_Uygulama: 'Games & Apps',
    Arsiv_ve_Yedek: 'Archives & Backups',
    Bos_Klasorler: 'Empty Folders',
    Diger: 'Other',
  },
};

export const SEMANTIC_GROUP_I18N: Record<AppLanguage, Record<SemanticDesktopGroup, string>> = {
  tr: {
    dev: 'Geliştirme',
    browsers: 'Tarayıcı',
    games: 'Oyun',
    creative: 'Tasarım & Medya',
    communication: 'İletişim',
    productivity: 'Verimlilik',
    security: 'Güvenlik',
    utilities: 'Araçlar',
    other: 'Diğer',
    folders: 'Klasör',
    documents: 'Belge',
    media: 'Medya',
    system: 'Sistem',
    misc: 'Genel',
  },
  en: {
    dev: 'Development',
    browsers: 'Browser',
    games: 'Game',
    creative: 'Design & Media',
    communication: 'Communication',
    productivity: 'Productivity',
    security: 'Security',
    utilities: 'Utilities',
    other: 'Other',
    folders: 'Folder',
    documents: 'Document',
    media: 'Media',
    system: 'System',
    misc: 'General',
  },
};

const TR_STRINGS = {
  appBrand: 'KAPSÜL',
  searchPlaceholder: 'Uygulama, oyun veya yayıncı ara (örn. VS Code, Steam, Chrome)...',
  winMinimize: 'Küçült',
  winMaximize: 'Ekranı Kapla',
  winRestore: 'Önceki Boyut',
  winClose: 'Kapat',

  navModules: 'Komuta Modülleri',
  navSystem: 'Sistem',
  tabApps: 'Uygulamalar',
  tabAppsSub: 'Kategorili katalog & oyunlar',
  tabDesktop: 'Masaüstü Düzeni',
  tabDesktopSub: 'Görsel bölgeler & patternler',
  tabFolder: 'Klasör Kategorile',
  tabFolderSub: 'Dosya ve alt klasör düzeni',
  tabCleaner: 'Gereksiz Temizle',
  tabCleanerSub: 'Temp, önbellek & çöp tarama',
  tabSettings: 'Ayarlar',
  tabSettingsSub: 'Dil, izleyici & tepsi',
  tabAbout: 'Hakkında',
  tabAboutSub: 'Sürüm & geliştirici',

  titleApps: 'Uygulamalar & Oyunlar',
  titleDesktop: 'Masaüstü Düzenleyici',
  titleFolder: 'Klasör Kategorile',
  titleCleaner: 'Gereksiz Temizleyici',
  titleSettings: 'Ayarlar',
  titleAbout: 'Hakkında',

  telemetryDisk: 'Sistem Diski',
  telemetryFree: 'boş',
  telemetryRam: 'Bellek (RAM)',
  telemetryWatch: 'Oto-İzleyici',
  onLabel: 'AÇIK',
  offLabel: 'KAPALI',

  // Apps View
  appsHeading: 'Yüklü Uygulamalar & Oyunlar',
  appsDesc:
    'Bilgisayardaki tüm programlar, Steam/Epic/Riot oyunları ve Store uygulamaları otomatik taranır ve akıllı kategorilere ayrılır.',
  rescan: 'Yeniden Tara',
  scanning: 'Taranıyor...',
  totalApps: 'Toplam Uygulama',
  scanDuration: 'ms tarama',
  preparing: 'Hazırlanıyor',
  kpiDevSub: 'VS Code, IntelliJ, SDK ve araçlar',
  kpiBrowsersSub: 'Geliştirme araçlarından ayrı grup',
  kpiGamesSub: 'Steam, Epic, Riot ve PC oyunları',
  filterAll: 'Tümü',
  filterGamesOnly: 'Sadece Oyunlar',
  filterFavorites: 'Favoriler',
  viewGrouped: 'Kategorili',
  viewGrid: 'Düz Izgara',
  allCategories: 'Tüm Kategoriler',
  appsScanningMsg: 'Yüklü uygulamalar, Başlat Menüsü, Registry, Steam ve Epic kütüphaneleri taranıyor...',
  appsEmptyMsg: 'Arama veya filtre kriterine uyan uygulama bulunamadı.',
  launchBtn: 'Aç',
  launchTitle: 'Uygulamayı başlat',
  openFolderTitle: 'Kurulum klasörünü aç',
  addFavTitle: 'Favorilere ekle',
  removeFavTitle: 'Favorilerden çıkar',
  changeCatTitle: 'Kategoriyi değiştir',
  resetCatTitle: 'Otomatik kategoriye sıfırla',

  // Desktop View
  desktopHeading: 'Masaüstü Düzenleyici',
  desktopDescZones:
    'Dosyaları klasöre saklamadan masaüstünde etiketli görsel bölgeler oluştur ve tüm ikonları başlıklarına göre hizala.',
  desktopDescFolders:
    'Masaüstündeki dağınık dosyaları ve kısayolları hazır patternlere göre temiz klasörler altında topla.',
  modeZones: 'Görsel Bölgeler (İkon Yerleşimi)',
  modeFolders: 'Klasörleme ile Düzenle',
  openDesktopBtn: 'Masaüstünü Aç',
  refreshBtn: 'Yenile',
  applyLayoutBtn: 'Düzeni Uygula',
  applying: 'Uygulanıyor...',
  recommendedBadge: 'Önerilen',
  optKeepShortcuts: 'Uygulama kısayollarını (.lnk / .url) masaüstünde bırak',
  optIncludeFolders: 'Mevcut klasörleri de kategoriye taşı',
  optPrefixNumbers: 'Klasör başına sıra numarası ekle (01_, 02_)',
  blueprintTitle: 'CANLI MASAÜSTÜ ŞEMA ÖNİZLEMESİ',
  toMoveWord: 'taşınacak',
  toKeepWord: 'korunacak',
  desktopCleanMsg: 'Seçili pattern ve ayarlarla masaüstünde taşınacak dağınık öğe bulunmuyor.',
  moreItems: 'öğe daha...',
  movePlanTitle: 'Taşıma Planı',
  selectedWord: 'seçili',
  totalWord: 'Toplam',
  colItem: 'Öğe',
  colTargetFolder: 'Hedef Klasör',
  colReason: 'Neden',
  colSize: 'Boyut',
  folderWord: 'Klasör',
  desktopHistoryTitle: 'Masaüstü İşlem Geçmişi (Geri Alınabilir)',
  undoneBadge: 'Geri Alındı',
  undoBtn: 'Geri Al',
  modalDesktopTitle: 'Masaüstü Düzenini Uygula',
  cancelBtn: 'Vazgeç',
  confirmApplyBtn: 'Evet, Uygula',

  // Desktop Zones Studio
  autoWatchBarTitle: 'Otomatik Bölge İzleyici',
  autoWatchBarDesc: 'Masaüstüne yeni dosya veya kısayol düştüğünde otomatik olarak kendi bölgesine yerleştirir.',
  desktopIconsLabel: 'masaüstü ikonu',
  readingDesktop: 'Masaüstü okunuyor...',
  autoArrangeNote: 'Otomatik Düzenle açık (uygulanınca kapatılır, geri almada açılır)',
  overflowNote: 'ikon bölgede sıkıştı — başka düzen seçebilirsin',
  refreshIconsBtn: 'İkonları Yenile',
  applyToDesktopBtn: 'Masaüstüne Uygula',
  livePreviewLabel: 'CANLI MASAÜSTÜ ÖNİZLEMESİ (BÖLGEYE TIKLA VE DÜZENLE)',
  zeroDaemonBadge: 'Yerel Windows IFolderView2 · Kapanınca 0 MB RAM',
  taskbarProtected: 'WINDOWS GÖREV ÇUBUĞU ALANI (KORUNUR)',
  appearanceHeading: 'Arkaplan & Görünüm',
  themeCurrentWp: 'Mevcut Duvar Kağıdım',
  themeObsidian: 'Obsidyen Izgara',
  themeSlate: 'Gece Slate',
  themeAmber: 'Amber Stüdyo',
  themeCustom: 'Özel Görsel',
  panelOpacity: 'Bölge Panel Opaklığı',
  optApplyWp: 'Etiketli bölge arkaplanını uygula',
  optApplyIcons: 'Masaüstü ikonlarını bölgelere hizala',
  optShowSubtitles: 'Bölge alt başlıklarını göster',
  optShowGrid: 'Panel içi teknik nokta ızgarası',
  editZoneHeading: 'Seçili Bölgeyi Düzenle',
  zoneTitleLabel: 'Bölge Başlığı',
  zoneSubLabel: 'Alt Açıklama',
  accentColorLabel: 'Vurgu Rengi',
  iconAssignHeading: 'İkon Bölge Atamaları',
  iconAssignHint: 'İstediğin ikonu buradan farklı bir bölgeye alabilirsin',
  colDeskIcon: 'Masaüstü İkonu',
  colDetectedType: 'Algılanan Tür',
  colAssignedZone: 'Atanan Bölge',
  colTargetCoord: 'Hedef Koordinat',
  snapshotsHeading: 'Bölge & Duvar Kağıdı Yedekleri (Tek Tıkla Eski Masaüstüne Dön)',
  restoredBadge: 'Geri Yüklendi',
  restoreDesktopBtn: 'Eski Masaüstüne Dön',
  restoringBtn: 'Yükleniyor...',
  modalZonesTitle: 'Görsel Bölge Düzenini Uygula',
  recentAutoWatchTitle: 'Son Otomatik Yerleştirilenler',

  // Folder Organizer
  folderHeading: 'Klasör Kategorileyici & Alt Klasör Düzeni',
  folderDesc:
    'Herhangi bir klasörün hem dosyalarını kategorilere ayır hem de içindeki alt klasörleri yeniden adlandır, başka klasöre taşı veya otomatik grupla.',
  pickFolderBtn: 'Klasör Seç...',
  upFolderBtn: 'Üst Klasör',
  openExplorerBtn: 'Gezginde Aç',
  categorizeBtn: 'Kategorilendir',
  targetFolderHeading: 'Hedef Klasör',
  pickFromPcBtn: 'Bilgisayardan Klasör Seç',
  quickDownloads: 'İndirilenler',
  quickDocuments: 'Belgeler',
  quickPictures: 'Resimler',
  quickDesktop: 'Masaüstü',
  filesWord: 'dosya',
  subfoldersWord: 'alt klasör',
  secFileCategorize: 'Dosya Kategorileme',
  secSubfolders: 'Alt Klasör Yönetimi & Düzenleme',
  modeSmartCat: 'Akıllı Kategori',
  modeByExt: 'Uzantıya Göre',
  modeByDate: 'Tarihe Göre',
  modeBySize: 'Boyuta Göre',
  modeCustomRules: 'Özel Kurallar',
  optScanSubfolders: 'Alt klasörlerdeki dosyaları da tara',
  optGroupRare: 'Tekil uzantıları "Diger_Uzantilar" altında birleştir',
  optAddPrefix: 'Sıra numarası ekle (01_, 02_)',
  customRulesHeading: 'Özel Uzantı Kuralları',
  addRuleBtn: 'Kural Ekle',
  saveRulesBtn: 'Kuralları Kaydet',
  folderEmptyPickTitle: 'Kategorilendirmek veya alt klasörlerini düzenlemek istediğin klasörü seç',
  folderEmptyPickSub: 'Yukarıdan İndirilenler gibi hızlı bir klasör seçebilir veya bilgisayardan herhangi bir klasör gösterebilirsin.',
  folderScanning: 'Klasör içeriği taranıyor...',
  folderBucketsHeading: 'OLUŞTURULACAK KATEGORİ KLASÖRLERİ',
  fileMoveDetailsHeading: 'Dosya Taşıma Detayı',
  colFile: 'Dosya',
  colTargetCat: 'Hedef Kategori',
  colRule: 'Kural',
  noNewFilesMsg: 'Bu klasörde seçilen mod ile taşınacak yeni dosya bulunamadı.',
  folderHistoryHeading: 'Klasör İşlem Geçmişi (Geri Alınabilir)',
  modalFolderTitle: 'Klasörü Kategorilendir',
  modalFolderConfirm: 'Evet, Kategorilendir',

  // Subfolder Manager
  newSubfolderPlaceholder: 'Yeni alt klasör adı...',
  createBtn: 'Oluştur',
  moveToOtherBtn: 'Başka Klasöre Taşı',
  bulkRenameBtn: 'Toplu İsim Değiştir',
  autoGroupSubBtn: 'Klasörleri Akıllı Grupla',
  moveSelectedTitle: 'Alt Klasörü Taşı',
  moveSiblingTab: 'Mevcut Alt Klasör İçine',
  moveNewGroupTab: 'Yeni Grup Klasörü Oluştur & At',
  moveBrowseTab: 'Bilgisayardan Başka Klasör Seç',
  moveBtn: 'Taşı',
  bulkRenameTitle: 'Toplu İsim Değiştirme',
  prefixLabel: 'Ön Ek (Prefix)',
  suffixLabel: 'Son Ek (Suffix)',
  findLabel: 'Bul',
  replaceLabel: 'Değiştir',
  caseLabel: 'Yazım Düzeni',
  caseKeep: 'Olduğu Gibi',
  caseTitle: 'Başlık Düzeni',
  caseLower: 'küçük harf',
  caseUpper: 'BÜYÜK HARF',
  caseSlug: 'temiz_slug (ascii)',
  addNumLabel: 'Sıra no ekle (01_, 02_)',
  colOldName: 'Eski Ad',
  colNewName: 'Yeni Ad',
  colStatus: 'Durum',
  statusConflict: 'İsim çakışması',
  statusWillChange: 'Değişecek',
  statusSame: 'Aynı',
  applyBulkRenameBtn: 'Toplu Adlandırmayı Uygula',
  autoGroupHeading: 'Alt Klasörleri İçeriğine Göre Grupla',
  noSubfoldersToGroup: 'Gruplanacak yeni alt klasör bulunmuyor.',
  colSubfolder: 'Alt Klasör',
  colAnalysis: 'Analiz',
  groupSubfoldersBtn: 'Alt Klasörleri Grupla',
  subfoldersHeading: 'Alt Klasörler',
  filterSubfoldersPlaceholder: 'Alt klasör filtrele...',
  analyzingSubfolders: 'Alt klasörler analiz ediliyor...',
  noSubfoldersMsg: 'Bu klasörün içinde düzenlenecek alt klasör bulunmuyor.',
  colFolderName: 'Klasör Adı',
  colContent: 'İçerik',
  colActions: 'İşlemler',
  actRename: 'İsim Değiştir',
  actMove: 'Başka Klasöre Taşı',
  actEnter: 'Bu Klasörün İçine Gir',
  actExplorer: 'Windows Gezginde Aç',

  // Cleaner View
  cleanerHeading: 'Gereksiz Dosya Temizleyici',
  cleanerDesc:
    'Geçici dosyaları, tarayıcı disk önbelleklerini, eski kurulum paketlerini ve çöp öğelerini güvenle incele ve temizle.',
  cleanSelectedBtn: 'Seçilenleri Temizle',
  cleaningBtn: 'Temizleniyor...',
  kpiReclaimable: 'Toplam Kazanılabilir Alan',
  junkFoundSuffix: 'gereksiz öğe bulundu',
  scanPending: 'Tarama bekleniyor',
  kpiSelectedClean: 'Seçili Temizlik',
  itemsSelectedSuffix: 'öğe seçili',
  kpiSafetyMode: 'Güvenlik Modu',
  modeTrashShort: 'Geri Dönüşüm Kutusu',
  modePermShort: 'Kalıcı Silme',
  modeTrashSub: 'İstersen kurtarabilirsin',
  modePermSub: 'Diskten kalıcı kaldırılır',
  kpiLastClean: 'Son Temizlik',
  noCleanYet: 'Henüz temizlik yapılmadı',
  safetyBanner: 'Sistem klasörleri, çerezler, oturumlar ve kayıtlı parolalar asla dokunulmaz.',
  modeTrashBtn: 'Geri Dönüşüm Kutusuna Taşı (Güvenli)',
  modePermBtn: 'Kalıcı Sil',
  cleanerReadyTitle: 'Gereksiz dosyaları analiz etmeye hazır',
  startScanBtn: 'Taramayı Başlat',
  cleanerScanningMsg: 'Geçici dosyalar, önbellekler ve eski kurulumlar taranıyor...',
  riskSafe: 'Güvenli',
  riskReview: 'Kontrol Et',
  itemsWord: 'öğe',
  largestSamplesHeading: 'EN BÜYÜK ÖĞELERDEN ÖRNEKLER',
  emptyFolderBadge: 'Boş Klasör',
  modalPermTitle: 'Kalıcı Silme Onayı',
  modalCleanTitle: 'Temizlik Onayı',
  modalPermConfirm: 'Kalıcı Olarak Sil',
  modalCleanConfirm: 'Temizliği Başlat',

  // Settings View
  settingsHeading: 'Ayarlar',
  settingsDesc: 'Dil, canlı masaüstü izleyicisi, sistem tepsisi, başlangıç ve veri tercihlerini yönet.',
  secLanguage: 'Uygulama Dili',
  secLanguageDesc: 'Arayüz, kategori isimleri ve yeni oluşturulan bölge başlıkları anında seçilen dile geçer.',
  secAutoWatch: 'Canlı Masaüstü İzleyici (Auto-Watch)',
  secAutoWatchDesc:
    'Masaüstüne yeni bir dosya, klasör veya kısayol eklendiğinde otomatik algılar ve aktif görsel bölge düzenindeki boş yuvaya yerleştirir.',
  toggleAutoWatch: 'Yeni masaüstü öğelerini otomatik bölgesine yerleştir',
  watchDelayLabel: 'Algılama Gecikmesi (dosya yazımının bitmesini bekler)',
  watchStatusActive: 'İzleyici aktif:',
  watchStatusIdle: 'İzleyici kapalı (0 MB arka plan yükü)',
  secTrayStartup: 'Sistem Tepsisi & Windows Başlangıcı',
  toggleTray: 'Pencere kapatılınca arka planda sistem tepsisine küçült',
  toggleStartup: 'Windows açılışında Kapsül otomatik başlasın',
  secDefaults: 'Varsayılan Temizlik Modu',
  secDataReset: 'Veri & Sıfırlama',
  openDataDirBtn: 'Ayar & Yedek Klasörünü Aç',
  resetOverridesBtn: 'Uygulama Kategori Değişikliklerini Sıfırla',
  clearHistoryBtn: 'İşlem Geçmişini Temizle',

  // About View
  aboutHeading: 'Kapsül Hakkında',
  aboutTagline:
    'Windows 10/11 için tek çatıda akıllı uygulama kataloğu, görsel masaüstü bölge düzenleyici, klasör/alt klasör yöneticisi ve güvenli gereksiz dosya temizleyici.',
  aboutDeveloper: 'Geliştirici',
  aboutLicense: 'Lisans',
  aboutRuntime: 'Çalışma Ortamı',
  aboutLinks: 'Bağlantılar',
  aboutPortfolio: 'Web Sitesi (suleymanibis.dev)',
  aboutAppPage: 'Kapsül Uygulama Sayfası',
  aboutGithub: 'GitHub Kaynak Kodu',
  aboutReleases: 'Sürümler & İndirmeler',
  aboutCapabilities: 'Temel Modüller',
};

const EN_STRINGS: typeof TR_STRINGS = {
  appBrand: 'KAPSÜL',
  searchPlaceholder: 'Search apps, games, or publishers (e.g. VS Code, Steam, Chrome)...',
  winMinimize: 'Minimize',
  winMaximize: 'Maximize',
  winRestore: 'Restore',
  winClose: 'Close',

  navModules: 'Command Modules',
  navSystem: 'System',
  tabApps: 'Applications',
  tabAppsSub: 'Categorized catalog & games',
  tabDesktop: 'Desktop Layout',
  tabDesktopSub: 'Visual zones & patterns',
  tabFolder: 'Folder Organizer',
  tabFolderSub: 'Files & subfolder manager',
  tabCleaner: 'Junk Cleaner',
  tabCleanerSub: 'Temp, cache & clutter scan',
  tabSettings: 'Settings',
  tabSettingsSub: 'Language, watcher & tray',
  tabAbout: 'About',
  tabAboutSub: 'Version & developer',

  titleApps: 'Applications & Games',
  titleDesktop: 'Desktop Organizer',
  titleFolder: 'Folder Organizer',
  titleCleaner: 'Junk File Cleaner',
  titleSettings: 'Settings',
  titleAbout: 'About',

  telemetryDisk: 'System Drive',
  telemetryFree: 'free',
  telemetryRam: 'Memory (RAM)',
  telemetryWatch: 'Auto-Watch',
  onLabel: 'ON',
  offLabel: 'OFF',

  // Apps View
  appsHeading: 'Installed Apps & Games',
  appsDesc:
    'Automatically discovers installed Windows programs, Steam/Epic/Riot games, and Store apps into smart categories.',
  rescan: 'Rescan',
  scanning: 'Scanning...',
  totalApps: 'Total Apps',
  scanDuration: 'ms scan',
  preparing: 'Preparing',
  kpiDevSub: 'VS Code, IntelliJ, SDKs & tools',
  kpiBrowsersSub: 'Kept separate from dev tools',
  kpiGamesSub: 'Steam, Epic, Riot & PC games',
  filterAll: 'All',
  filterGamesOnly: 'Games Only',
  filterFavorites: 'Favorites',
  viewGrouped: 'Grouped',
  viewGrid: 'Flat Grid',
  allCategories: 'All Categories',
  appsScanningMsg: 'Scanning installed programs, Start Menu, Registry, Steam, and Epic libraries...',
  appsEmptyMsg: 'No applications match your search or filter.',
  launchBtn: 'Launch',
  launchTitle: 'Launch application',
  openFolderTitle: 'Reveal install folder',
  addFavTitle: 'Add to favorites',
  removeFavTitle: 'Remove from favorites',
  changeCatTitle: 'Change category',
  resetCatTitle: 'Reset to auto category',

  // Desktop View
  desktopHeading: 'Desktop Organizer',
  desktopDescZones:
    'Create labeled visual zones directly on your desktop and align all icons under their headers without hiding them in folders.',
  desktopDescFolders:
    'Group cluttered desktop files and shortcuts into clean folders using built-in layout patterns.',
  modeZones: 'Visual Zones (Icon Placement)',
  modeFolders: 'Organize Into Folders',
  openDesktopBtn: 'Open Desktop',
  refreshBtn: 'Refresh',
  applyLayoutBtn: 'Apply Layout',
  applying: 'Applying...',
  recommendedBadge: 'Recommended',
  optKeepShortcuts: 'Keep app shortcuts (.lnk / .url) loose on desktop',
  optIncludeFolders: 'Include existing folders in categorization',
  optPrefixNumbers: 'Add sort number prefix (01_, 02_)',
  blueprintTitle: 'LIVE DESKTOP BLUEPRINT PREVIEW',
  toMoveWord: 'to move',
  toKeepWord: 'kept',
  desktopCleanMsg: 'No loose items to move on Desktop with the current pattern and options.',
  moreItems: 'more items...',
  movePlanTitle: 'Move Plan',
  selectedWord: 'selected',
  totalWord: 'Total',
  colItem: 'Item',
  colTargetFolder: 'Target Folder',
  colReason: 'Reason',
  colSize: 'Size',
  folderWord: 'Folder',
  desktopHistoryTitle: 'Desktop Action History (Reversible)',
  undoneBadge: 'Undone',
  undoBtn: 'Undo',
  modalDesktopTitle: 'Apply Desktop Layout',
  cancelBtn: 'Cancel',
  confirmApplyBtn: 'Yes, Apply',

  // Desktop Zones Studio
  autoWatchBarTitle: 'Live Desktop Auto-Watch',
  autoWatchBarDesc: 'Automatically places newly added desktop files and shortcuts into their matching zone.',
  desktopIconsLabel: 'desktop icons',
  readingDesktop: 'Reading desktop...',
  autoArrangeNote: 'Auto-Arrange is ON (disabled on apply, restored on undo)',
  overflowNote: 'icons tight in zone — consider another pattern',
  refreshIconsBtn: 'Refresh Icons',
  applyToDesktopBtn: 'Apply to Desktop',
  livePreviewLabel: 'LIVE DESKTOP PREVIEW (CLICK A ZONE TO EDIT)',
  zeroDaemonBadge: 'Native Windows IFolderView2 · 0 MB RAM when closed',
  taskbarProtected: 'WINDOWS TASKBAR AREA (PROTECTED)',
  appearanceHeading: 'Wallpaper & Style',
  themeCurrentWp: 'My Current Wallpaper',
  themeObsidian: 'Obsidian Grid',
  themeSlate: 'Midnight Slate',
  themeAmber: 'Amber Studio',
  themeCustom: 'Custom Image',
  panelOpacity: 'Zone Panel Opacity',
  optApplyWp: 'Apply labeled zone wallpaper',
  optApplyIcons: 'Align desktop icons into zones',
  optShowSubtitles: 'Show zone subtitles',
  optShowGrid: 'Inner technical dot grid',
  editZoneHeading: 'Edit Selected Zone',
  zoneTitleLabel: 'Zone Title',
  zoneSubLabel: 'Subtitle',
  accentColorLabel: 'Accent Color',
  iconAssignHeading: 'Icon Zone Assignments',
  iconAssignHint: 'Reassign any desktop icon to a different zone below',
  colDeskIcon: 'Desktop Icon',
  colDetectedType: 'Detected Type',
  colAssignedZone: 'Assigned Zone',
  colTargetCoord: 'Target Coords',
  snapshotsHeading: 'Zone & Wallpaper Snapshots (1-Click Restore)',
  restoredBadge: 'Restored',
  restoreDesktopBtn: 'Restore Original Desktop',
  restoringBtn: 'Restoring...',
  modalZonesTitle: 'Apply Visual Zone Layout',
  recentAutoWatchTitle: 'Recently Auto-Placed Icons',

  // Folder Organizer
  folderHeading: 'Folder Categorizer & Subfolder Manager',
  folderDesc:
    'Categorize files inside any folder and rename, move, create, or auto-group its subfolders with full Undo support.',
  pickFolderBtn: 'Choose Folder...',
  upFolderBtn: 'Parent Folder',
  openExplorerBtn: 'Open in Explorer',
  categorizeBtn: 'Categorize',
  targetFolderHeading: 'Target Folder',
  pickFromPcBtn: 'Browse Computer...',
  quickDownloads: 'Downloads',
  quickDocuments: 'Documents',
  quickPictures: 'Pictures',
  quickDesktop: 'Desktop',
  filesWord: 'files',
  subfoldersWord: 'subfolders',
  secFileCategorize: 'File Categorization',
  secSubfolders: 'Subfolder Manager',
  modeSmartCat: 'Smart Category',
  modeByExt: 'By Extension',
  modeByDate: 'By Date',
  modeBySize: 'By Size',
  modeCustomRules: 'Custom Rules',
  optScanSubfolders: 'Also scan files inside subfolders',
  optGroupRare: 'Group single-file extensions into "Diger_Uzantilar"',
  optAddPrefix: 'Add numeric prefix (01_, 02_)',
  customRulesHeading: 'Custom Extension Rules',
  addRuleBtn: 'Add Rule',
  saveRulesBtn: 'Save Rules',
  folderEmptyPickTitle: 'Choose a folder to categorize or manage its subfolders',
  folderEmptyPickSub: 'Pick a quick preset like Downloads above or choose any directory on your PC.',
  folderScanning: 'Scanning folder contents...',
  folderBucketsHeading: 'TARGET CATEGORY FOLDERS',
  fileMoveDetailsHeading: 'File Move Details',
  colFile: 'File',
  colTargetCat: 'Target Category',
  colRule: 'Rule',
  noNewFilesMsg: 'No files to move in this folder with the selected mode.',
  folderHistoryHeading: 'Folder Action History (Reversible)',
  modalFolderTitle: 'Categorize Folder',
  modalFolderConfirm: 'Yes, Categorize',

  // Subfolder Manager
  newSubfolderPlaceholder: 'New subfolder name...',
  createBtn: 'Create',
  moveToOtherBtn: 'Move to Folder',
  bulkRenameBtn: 'Bulk Rename',
  autoGroupSubBtn: 'Auto-Group Folders',
  moveSelectedTitle: 'Move Subfolders',
  moveSiblingTab: 'Into Existing Subfolder',
  moveNewGroupTab: 'Create New Group & Move',
  moveBrowseTab: 'Choose Any Folder on PC',
  moveBtn: 'Move',
  bulkRenameTitle: 'Bulk Rename Subfolders',
  prefixLabel: 'Prefix',
  suffixLabel: 'Suffix',
  findLabel: 'Find',
  replaceLabel: 'Replace',
  caseLabel: 'Case Style',
  caseKeep: 'Keep Original',
  caseTitle: 'Title Case',
  caseLower: 'lowercase',
  caseUpper: 'UPPERCASE',
  caseSlug: 'clean_slug (ascii)',
  addNumLabel: 'Add numbering (01_, 02_)',
  colOldName: 'Old Name',
  colNewName: 'New Name',
  colStatus: 'Status',
  statusConflict: 'Name conflict',
  statusWillChange: 'Will change',
  statusSame: 'Unchanged',
  applyBulkRenameBtn: 'Apply Bulk Rename',
  autoGroupHeading: 'Auto-Group Subfolders by Content',
  noSubfoldersToGroup: 'No ungrouped subfolders found.',
  colSubfolder: 'Subfolder',
  colAnalysis: 'Analysis',
  groupSubfoldersBtn: 'Group Subfolders',
  subfoldersHeading: 'Subfolders',
  filterSubfoldersPlaceholder: 'Filter subfolders...',
  analyzingSubfolders: 'Analyzing subfolders...',
  noSubfoldersMsg: 'No subfolders found inside this directory.',
  colFolderName: 'Folder Name',
  colContent: 'Contents',
  colActions: 'Actions',
  actRename: 'Rename',
  actMove: 'Move to Another Folder',
  actEnter: 'Open Subfolder Here',
  actExplorer: 'Open in File Explorer',

  // Cleaner View
  cleanerHeading: 'Junk File Cleaner',
  cleanerDesc:
    'Safely inspect and clean temporary files, browser disk caches, old installers, and clutter.',
  cleanSelectedBtn: 'Clean Selected',
  cleaningBtn: 'Cleaning...',
  kpiReclaimable: 'Total Reclaimable Space',
  junkFoundSuffix: 'junk items found',
  scanPending: 'Waiting for scan',
  kpiSelectedClean: 'Selected to Clean',
  itemsSelectedSuffix: 'items selected',
  kpiSafetyMode: 'Safety Mode',
  modeTrashShort: 'Recycle Bin',
  modePermShort: 'Permanent Delete',
  modeTrashSub: 'Recoverable if needed',
  modePermSub: 'Permanently removed from disk',
  kpiLastClean: 'Last Cleaned',
  noCleanYet: 'No cleanup performed yet',
  safetyBanner: 'System directories, cookies, logins, and saved passwords are never touched.',
  modeTrashBtn: 'Move to Recycle Bin (Safe)',
  modePermBtn: 'Delete Permanently',
  cleanerReadyTitle: 'Ready to scan unnecessary files',
  startScanBtn: 'Start Scan',
  cleanerScanningMsg: 'Scanning temp files, caches, and stale installers...',
  riskSafe: 'Safe',
  riskReview: 'Review',
  itemsWord: 'items',
  largestSamplesHeading: 'LARGEST SAMPLE ITEMS',
  emptyFolderBadge: 'Empty Folder',
  modalPermTitle: 'Permanent Deletion Confirmation',
  modalCleanTitle: 'Cleanup Confirmation',
  modalPermConfirm: 'Delete Permanently',
  modalCleanConfirm: 'Start Cleanup',

  // Settings View
  settingsHeading: 'Settings',
  settingsDesc: 'Configure language, live desktop auto-watcher, system tray, startup, and stored data.',
  secLanguage: 'Application Language',
  secLanguageDesc: 'Instantly switches the entire interface, categories, and newly selected zone headers.',
  secAutoWatch: 'Live Desktop Auto-Watch',
  secAutoWatchDesc:
    'Watches your Desktop for newly downloaded or dropped files/shortcuts and automatically places them into an open slot inside their matching visual zone.',
  toggleAutoWatch: 'Automatically place new desktop items into their matching zone',
  watchDelayLabel: 'Detection Delay (waits for downloads to finish writing)',
  watchStatusActive: 'Watcher active:',
  watchStatusIdle: 'Watcher disabled (0 MB background overhead)',
  secTrayStartup: 'System Tray & Windows Startup',
  toggleTray: 'Minimize to system tray when window is closed',
  toggleStartup: 'Launch Kapsül automatically when Windows starts',
  secDefaults: 'Default Cleanup Mode',
  secDataReset: 'Data & Reset',
  openDataDirBtn: 'Open Settings & Backup Folder',
  resetOverridesBtn: 'Reset Custom App Categories',
  clearHistoryBtn: 'Clear Undo History Log',

  // About View
  aboutHeading: 'About Kapsül',
  aboutTagline:
    'An all-in-one Windows 10/11 desktop command center: smart app & game catalog, visual desktop zone organizer with auto-watch, folder & subfolder organizer, and safe junk cleaner.',
  aboutDeveloper: 'Developer',
  aboutLicense: 'License',
  aboutRuntime: 'Runtime Stack',
  aboutLinks: 'Links',
  aboutPortfolio: 'Website (suleymanibis.dev)',
  aboutAppPage: 'Kapsül Project Page',
  aboutGithub: 'GitHub Source Code',
  aboutReleases: 'Releases & Downloads',
  aboutCapabilities: 'Core Modules',
};

export type TranslationKeys = keyof typeof TR_STRINGS;

const DICT: Record<AppLanguage, typeof TR_STRINGS> = {
  tr: TR_STRINGS,
  en: EN_STRINGS,
};

interface I18nContextValue {
  lang: AppLanguage;
  t: (key: TranslationKeys) => string;
  setLang: (lang: AppLanguage) => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'tr',
  t: (k) => TR_STRINGS[k],
  setLang: () => {},
});

export function I18nProvider({
  lang,
  setLang,
  children,
}: {
  lang: AppLanguage;
  setLang: (l: AppLanguage) => void;
  children: ReactNode;
}) {
  const t = (key: TranslationKeys) => DICT[lang][key] ?? TR_STRINGS[key];
  return <I18nContext.Provider value={{ lang, t, setLang }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
