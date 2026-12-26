import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignCenter,
  AlignLeft,
  BookmarkPlus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Copy,
  FolderPlus,
  Grid2x2,
  KeyRound,
  Layers,
  LayoutGrid,
  List,
  Lock,
  Monitor,
  MousePointerClick,
  Move,
  Paintbrush,
  Palette,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AppLanguage,
  AppSettings,
  DesktopGroupBorderStyle,
  DesktopGroupHeaderStyle,
  DesktopGroupIconSize,
  DesktopGroupKind,
  DesktopGroupLabelLines,
  DesktopGroupProfileSlot,
  DesktopGroupShadowStyle,
  DesktopGroupSortOrder,
  DesktopGroupsState,
  DesktopGroupSurfaceTheme,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
  LiveDesktopState,
  NamedDesktopGroupProfile,
  SemanticDesktopGroup,
  SystemDesktopIconId,
} from '@shared/types';
import {
  DESKTOP_GROUP_COLORS,
  DESKTOP_GROUP_TEMPLATES,
  getGroupTemplateName,
  getGroupTemplateTagline,
} from '@shared/groupTemplates';
import {
  computeGroupSurfaceVisuals,
  DEFAULT_GROUP_APPEARANCE,
  DESKTOP_GROUP_HEADER_ICONS,
  DESKTOP_GROUP_STYLE_PRESETS,
  extractAppearanceForProfile,
  isNeutralGroupColor,
  resolveGroupAppearance,
  sortDesktopGroupItems,
} from '@shared/groupAppearance';
import { getLocaleTag, useI18n } from '../i18n';
import { GroupHeaderIconGlyph } from './GroupHeaderIconGlyph';
import {
  DesktopItemIcon,
  GroupsLivePreview,
  useDesktopIconHydrator,
} from './LiveDesktopPreview';

interface DesktopGroupsStudioProps {
  settings: AppSettings;
  liveDesktop: LiveDesktopState | null;
  wallpaperUrl?: string | null;
  focusGroupRequest?: { groupId: string; nonce: number } | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onDesktopMutated?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type PasswordModalState =
  | { mode: 'create-private' }
  | { mode: 'set'; group: DesktopGroupWindow }
  | { mode: 'unlock'; group: DesktopGroupWindow }
  | { mode: 'recover'; group: DesktopGroupWindow }
  | { mode: 'remove'; group: DesktopGroupWindow }
  | { mode: 'show-recovery-key'; title: string; recoveryKey: string };

const MAX_DESKTOP_GROUPS = 5;

const SYSTEM_ICON_DEFS: Array<{
  id: SystemDesktopIconId;
  labels: Record<AppLanguage, string>;
}> = [
  {
    id: 'this-pc',
    labels: {
      tr: 'Bu Bilgisayar',
      en: 'This PC',
      de: 'Dieser PC',
      es: 'Este equipo',
      fr: 'Ce PC',
      pt: 'Este Computador',
    },
  },
  {
    id: 'recycle-bin',
    labels: {
      tr: 'Geri Dönüşüm',
      en: 'Recycle Bin',
      de: 'Papierkorb',
      es: 'Papelera',
      fr: 'Corbeille',
      pt: 'Lixeira',
    },
  },
  {
    id: 'control-panel',
    labels: {
      tr: 'Denetim Masası',
      en: 'Control Panel',
      de: 'Systemsteuerung',
      es: 'Panel de control',
      fr: 'Panneau de config.',
      pt: 'Painel de Controle',
    },
  },
  {
    id: 'user-files',
    labels: {
      tr: 'Kullanıcı Dosyaları',
      en: "User's Files",
      de: 'Benutzerdateien',
      es: 'Archivos de usuario',
      fr: 'Fichiers utilisateur',
      pt: 'Arquivos do Usuário',
    },
  },
  {
    id: 'network',
    labels: {
      tr: 'Ağ',
      en: 'Network',
      de: 'Netzwerk',
      es: 'Red',
      fr: 'Réseau',
      pt: 'Rede',
    },
  },
];

const PRESET_SECURITY_QUESTIONS: Record<AppLanguage, string[]> = {
  tr: [
    'İlk evcil hayvanının adı nedir?',
    'Doğduğun şehir neresidir?',
    'En sevdiğin okul öğretmenin kimdi?',
    'Çocukluk lakabın nedir?',
  ],
  en: [
    'What was the name of your first pet?',
    'In which city were you born?',
    'Who was your favorite school teacher?',
    'What was your childhood nickname?',
  ],
  de: [
    'Wie hieß dein erstes Haustier?',
    'In welcher Stadt wurdest du geboren?',
    'Wer war dein Lieblingslehrer?',
    'Was war dein Spitzname in der Kindheit?',
  ],
  es: [
    '¿Cómo se llamaba tu primera mascota?',
    '¿En qué ciudad naciste?',
    '¿Quién fue tu profesor favorito?',
    '¿Cuál era tu apodo de infancia?',
  ],
  fr: [
    'Quel était le nom de votre premier animal ?',
    'Dans quelle ville êtes-vous né(e) ?',
    'Qui était votre enseignant préféré ?',
    "Quel était votre surnom d'enfance ?",
  ],
  pt: [
    'Qual era o nome do seu primeiro animal de estimação?',
    'Em qual cidade você nasceu?',
    'Quem foi seu professor favorito?',
    'Qual era seu apelido de infância?',
  ],
};

const PROFILE_CATEGORY_OPTIONS: Array<{
  id: SemanticDesktopGroup;
  labels: Record<AppLanguage, string>;
}> = [
  {
    id: 'browsers',
    labels: { tr: 'Tarayıcı', en: 'Browsers', de: 'Browser', es: 'Navegadores', fr: 'Navigateurs', pt: 'Navegadores' },
  },
  {
    id: 'dev',
    labels: { tr: 'Geliştirme', en: 'Dev', de: 'Entwicklung', es: 'Desarrollo', fr: 'Dév', pt: 'Dev' },
  },
  {
    id: 'games',
    labels: { tr: 'Oyunlar', en: 'Games', de: 'Spiele', es: 'Juegos', fr: 'Jeux', pt: 'Jogos' },
  },
  {
    id: 'communication',
    labels: { tr: 'İletişim', en: 'Comms', de: 'Kommunikation', es: 'Comunicación', fr: 'Communication', pt: 'Comunicação' },
  },
  {
    id: 'productivity',
    labels: { tr: 'Ofis', en: 'Office', de: 'Büro', es: 'Oficina', fr: 'Bureautique', pt: 'Escritório' },
  },
  {
    id: 'creative',
    labels: { tr: 'Tasarım', en: 'Creative', de: 'Kreativ', es: 'Diseño', fr: 'Création', pt: 'Design' },
  },
  {
    id: 'utilities',
    labels: { tr: 'Araçlar', en: 'Utilities', de: 'Werkzeuge', es: 'Utilidades', fr: 'Utilitaires', pt: 'Utilitários' },
  },
  {
    id: 'security',
    labels: { tr: 'Güvenlik', en: 'Security', de: 'Sicherheit', es: 'Seguridad', fr: 'Sécurité', pt: 'Segurança' },
  },
  {
    id: 'folders',
    labels: { tr: 'Klasörler', en: 'Folders', de: 'Ordner', es: 'Carpetas', fr: 'Dossiers', pt: 'Pastas' },
  },
  {
    id: 'documents',
    labels: { tr: 'Belgeler', en: 'Documents', de: 'Dokumente', es: 'Documentos', fr: 'Documents', pt: 'Documentos' },
  },
  {
    id: 'media',
    labels: { tr: 'Medya', en: 'Media', de: 'Medien', es: 'Multimedia', fr: 'Médias', pt: 'Mídia' },
  },
  {
    id: 'system',
    labels: { tr: 'Sistem', en: 'System', de: 'System', es: 'Sistema', fr: 'Système', pt: 'Sistema' },
  },
  {
    id: 'other',
    labels: { tr: 'Diğer Uygulamalar', en: 'Other Apps', de: 'Andere Apps', es: 'Otras apps', fr: 'Autres apps', pt: 'Outros apps' },
  },
  {
    id: 'misc',
    labels: { tr: 'Diğer Dosyalar', en: 'Other Files', de: 'Andere Dateien', es: 'Otros archivos', fr: 'Autres fichiers', pt: 'Outros arquivos' },
  },
];

const UI: Record<
  AppLanguage,
  {
    defaultPrivateTitle: string;
    pwdMinCharsError: string;
    toastCreatedPrivate: (title: string) => string;
    incorrectPassword: string;
    toastUnlocked: (title: string) => string;
    groupNameMismatch: string;
    toastLegacyReset: (count: number) => string;
    recoveryFailed: string;
    toastPwdReset: (title: string) => string;
    toastPwdRemoved: (title: string) => string;
    couldNotUpdatePwd: string;
    toastPwdSaved: (title: string) => string;
    toastMaxGroups: (max: number) => string;
    toastMaxTodo: string;
    toastMaxWeather: string;
    toastGroupAdded: (title: string) => string;
    defaultLayoutName: string;
    defaultSlotApps: string;
    defaultSlotProjectsDocs: string;
    toastSavedProfile: (name: string) => string;
    toastAppliedProfile: (name: string, groups: number, items: number) => string;
    toastDeletedProfile: (name: string) => string;
    toastAppliedTemplate: (windows: number, items: number) => string;
    toastRestoredAll: (count: number) => string;
    toastUnlockBeforeDelete: string;
    toastDeletedGroup: (title: string, restored: number) => string;
    desktopRightClick: string;
    snapToGridTooltip: string;
    snapToGrid: string;
    limitTodoTitle: string;
    todoBtn: string;
    limitWeatherTitle: string;
    weatherBtn: string;
    privateBtn: string;
    myProfiles: string;
    noSavedProfiles: string;
    deleteProfileTitle: string;
    saveCurrent: string;
    newProfile: string;
    groupNameLabel: string;
    chooseCustomColor: string;
    smoothGlassBlur: string;
    pinned: string;
    pin: string;
    expand: string;
    rollUp: string;
    unlock: string;
    lock: string;
    removePasswordTitle: string;
    addPasswordTitle: string;
    passwordBtn: string;
    todoWidgetLabel: string;
    todoWidgetDesc: string;
    weatherWidgetLabel: string;
    autoIp: string;
    weatherWidgetDesc: string;
    itemsInGroup: string;
    contentsLocked: string;
    forgotPassword: string;
    emptyGroupDragHint: string;
    returnToDesktop: string;
    groupPasswordAria: string;
    modalSaveRecoveryKey: string;
    modalCreatePrivate: string;
    modalUnlockTitle: (title: string) => string;
    modalRecoverTitle: (title: string) => string;
    modalRemovePwdTitle: (title: string) => string;
    modalProtectTitle: (title: string) => string;
    recoveryKeyNotice: (title: string) => string;
    copied: string;
    copy: string;
    iSavedIt: string;
    groupNamePlaceholder: string;
    currentPasswordPlaceholder: string;
    passwordMin3Placeholder: string;
    securityQuestionHeading: string;
    securityAnswerOptPlaceholder: string;
    recoveryKeyTab: string;
    securityQuestionTab: string;
    securityAnswerPlaceholder: string;
    newPasswordMin3Placeholder: string;
    legacyRecoverDesc: (title: string) => string;
    cancel: string;
    resetPasswordBtn: string;
    removeLockRestoreBtn: string;
    remove: string;
    save: string;
    customProfileAria: string;
    createCustomProfileTitle: string;
    defaultGroupN: (n: number) => string;
    addGroupBtn: string;
    profileNameLabel: string;
    profileNamePlaceholder: string;
    kindFilesApps: string;
    kindTodo: string;
    kindWeather: string;
    saveProfileBtn: string;
    tabGroup: string;
    tabLayouts: string;
    tabOptions: string;
    addWidgetMenu: string;
    templatesHeading: string;
    desktopRightClickDesc: string;
    snapToGridDesc: string;
    autoPopulateDesc: string;
    restoreAllDesc: string;
    browseLayoutsBtn: string;
    activeLabel: string;
    inactiveLabel: string;
    subTabAppearance: string;
    subTabContent: string;
    stylePresetsLabel: string;
    surfaceThemeLabel: string;
    themeDark: string;
    themeLight: string;
    themeTinted: string;
    blurStrengthLabel: string;
    cornerRadiusLabel: string;
    borderStyleLabel: string;
    borderSubtle: string;
    borderAccent: string;
    borderNone: string;
    shadowStyleLabel: string;
    shadowSoft: string;
    shadowDeep: string;
    shadowNone: string;
    headerStyleLabel: string;
    headerBar: string;
    headerMinimal: string;
    headerAutoHide: string;
    titleAlignLabel: string;
    alignLeft: string;
    alignCenter: string;
    headerIconLabel: string;
    iconNoneTitle: string;
    showItemCountLabel: string;
    viewModeLabel: string;
    viewGrid: string;
    viewList: string;
    iconSizeLabel: string;
    sizeSm: string;
    sizeMd: string;
    sizeLg: string;
    labelLinesLabel: string;
    lines2: string;
    lines1: string;
    lines0: string;
    sortOrderLabel: string;
    sortManual: string;
    sortNameAsc: string;
    sortNameDesc: string;
    sortType: string;
    sortRecent: string;
    applyStyleAllBtn: string;
    resetStyleBtn: string;
    toastStyleAppliedAll: (count: number) => string;
    toastStyleAlreadySynced: string;
    toastStyleReset: string;
    subTabLayout: string;
    subTabItems: string;
    quickSnapLabel: string;
    snapTL: string;
    snapTR: string;
    snapCenter: string;
    snapBL: string;
    snapBR: string;
    sizePresetsLabel: string;
    sizeCompact: string;
    sizeStandard: string;
    sizeWide: string;
    addFilesBtn: string;
    pullSystemIconsBtn: string;
    toastFilesAdded: (count: number) => string;
    toastSystemIconsAdded: (count: number) => string;
    sectionColorSurface: string;
    sectionGlassOpacity: string;
    sectionFrameShape: string;
    sectionHeaderBar: string;
    sectionContentDisplay: string;
    sectionSystemIcons: string;
    groupColorLabel: string;
    neutralLabel: string;
    pullAllSystemBtn: string;
    themeDarkSub: string;
    themeLightSub: string;
    themeTintedSub: string;
  }
> = {
  tr: {
    defaultPrivateTitle: 'Gizli Kasa',
    pwdMinCharsError: 'Şifre en az 3 karakter olmalı.',
    toastCreatedPrivate: (title) => `Şifreli "${title}" grubu oluşturuldu.`,
    incorrectPassword: 'Şifre hatalı.',
    toastUnlocked: (title) => `"${title}" kilidi açıldı.`,
    groupNameMismatch: 'Grup adı eşleşmiyor.',
    toastLegacyReset: (n) => `Kilit kaldırıldı ve ${n} öğe masaüstüne geri döndü.`,
    recoveryFailed: 'Doğrulama başarısız.',
    toastPwdReset: (title) => `"${title}" şifresi sıfırlandı ve kilidi açıldı.`,
    toastPwdRemoved: (title) => `"${title}" şifresi kaldırıldı.`,
    couldNotUpdatePwd: 'Şifre güncellenemedi.',
    toastPwdSaved: (title) => `"${title}" için şifre kaydedildi.`,
    toastMaxGroups: (max) => `Masaüstünde en fazla ${max} grup penceresi oluşturulabilir.`,
    toastMaxTodo: 'En fazla 1 Yapılacaklar grubu eklenebilir.',
    toastMaxWeather: 'En fazla 1 Hava Durumu grubu eklenebilir.',
    toastGroupAdded: (title) => `"${title}" masaüstüne eklendi.`,
    defaultLayoutName: 'Özel Düzenim',
    defaultSlotApps: 'Uygulamalar',
    defaultSlotProjectsDocs: 'Projeler & Belgeler',
    toastSavedProfile: (name) => `"${name}" özel profili kaydedildi.`,
    toastAppliedProfile: (name, g, i) => `"${name}" uygulandı (${g} grup${i > 0 ? `, ${i} öğe` : ''}).`,
    toastDeletedProfile: (name) => `"${name}" profili silindi.`,
    toastAppliedTemplate: (w, i) => `Şablon uygulandı (${w} pencere${i > 0 ? `, ${i} öğe yerleştirildi` : ''}).`,
    toastRestoredAll: (n) => `${n} öğe masaüstüne geri yüklendi.`,
    toastUnlockBeforeDelete: 'Şifreli grubu silmeden önce kilidini aç.',
    toastDeletedGroup: (title, r) => `"${title}" silindi${r > 0 ? ` (${r} öğe masaüstüne döndü)` : ''}.`,
    desktopRightClick: 'Sağ Tık Menüsü',
    snapToGridTooltip: 'Masaüstü gruplarını 24px ızgaraya hizala (serbest taşıma için Alt tuşunu basılı tut)',
    snapToGrid: 'Izgaraya Hizala',
    limitTodoTitle: 'Sınır: En fazla 1 Yapılacaklar widgetı',
    todoBtn: 'Yapılacaklar',
    limitWeatherTitle: 'Sınır: En fazla 1 Hava Durumu widgetı',
    weatherBtn: 'Hava Durumu',
    privateBtn: 'Gizli',
    myProfiles: 'Özel Profiller',
    noSavedProfiles: 'Henüz kayıtlı özel profil yok',
    deleteProfileTitle: 'Profili sil',
    saveCurrent: 'Mevcutu Kaydet',
    newProfile: 'Yeni Profil',
    groupNameLabel: 'Grup Adı',
    chooseCustomColor: 'İstediğin rengi seç',
    smoothGlassBlur: 'Yumuşak Cam Bulanıklığı',
    pinned: 'Sabit',
    pin: 'Sabitle',
    expand: 'Aç',
    rollUp: 'Katla',
    unlock: 'Kilidi Aç',
    lock: 'Kilitle',
    removePasswordTitle: 'Şifreyi kaldır',
    addPasswordTitle: 'Şifre koruması ekle',
    passwordBtn: 'Şifre',
    todoWidgetLabel: 'Yapılacaklar Widgetı',
    todoWidgetDesc: 'Bugün, yarın veya ileri tarihli görevleri doğrudan masaüstünden yönet.',
    weatherWidgetLabel: 'Hava Durumu Widgetı',
    autoIp: 'Otomatik',
    weatherWidgetDesc: 'Open-Meteo ile canlı hava durumunu gösterir. Şehir veya birimi masaüstü widgetından değiştirebilirsin.',
    itemsInGroup: 'Grup İçeriği',
    contentsLocked: 'İçerik şifreyle gizlendi.',
    forgotPassword: 'Şifremi unuttum?',
    emptyGroupDragHint: 'Masaüstündeki ikonları doğrudan bu pencereye sürükle.',
    returnToDesktop: 'Masaüstüne geri koy',
    groupPasswordAria: 'Grup Şifresi',
    modalSaveRecoveryKey: 'Kurtarma Anahtarını Kaydet',
    modalCreatePrivate: 'Şifreli Gizli Grup Oluştur',
    modalUnlockTitle: (title) => `"${title}" Kilidini Aç`,
    modalRecoverTitle: (title) => `"${title}" Şifre Kurtarma`,
    modalRemovePwdTitle: (title) => `"${title}" Şifresini Kaldır`,
    modalProtectTitle: (title) => `"${title}" İçin Şifre Belirle`,
    recoveryKeyNotice: (title) => `"${title}" için tek seferlik kurtarma anahtarını güvenli bir yere kaydet. Bu anahtar tekrar gösterilmez.`,
    copied: 'Kopyalandı',
    copy: 'Kopyala',
    iSavedIt: 'Kaydettim',
    groupNamePlaceholder: 'Grup adı',
    currentPasswordPlaceholder: 'Şifre',
    passwordMin3Placeholder: 'Şifre (en az 3 karakter)',
    securityQuestionHeading: 'Güvenlik Sorusu (şifre kurtarma için)',
    securityAnswerOptPlaceholder: 'Cevabın (isteğe bağlı, kurtarma anahtarı otomatik üretilir)',
    recoveryKeyTab: 'Kurtarma Anahtarı',
    securityQuestionTab: 'Güvenlik Sorusu',
    securityAnswerPlaceholder: 'Güvenlik sorusu cevabı',
    newPasswordMin3Placeholder: 'Yeni şifre (en az 3 karakter)',
    legacyRecoverDesc: (title) => `Bu grup kurtarma anahtarı özelliği eklenmeden önce şifrelenmiş. Kilidi kaldırıp tüm öğeleri masaüstüne geri çıkarmak için aşağıya "${title}" yaz.`,
    cancel: 'Vazgeç',
    resetPasswordBtn: 'Şifreyi Sıfırla',
    removeLockRestoreBtn: 'Kilidi Kaldır ve Geri Al',
    remove: 'Kaldır',
    save: 'Kaydet',
    customProfileAria: 'Özel Masaüstü Profili',
    createCustomProfileTitle: 'Özel Grup Profili Oluştur',
    defaultGroupN: (n) => `Grup ${n}`,
    addGroupBtn: 'Grup Ekle',
    profileNameLabel: 'Profil Adı',
    profileNamePlaceholder: 'İş / Oyun / Odak',
    kindFilesApps: 'Dosya & Uygulama',
    kindTodo: 'Yapılacaklar',
    kindWeather: 'Hava Durumu',
    saveProfileBtn: 'Profili Kaydet',
    tabGroup: 'Grup',
    tabLayouts: 'Düzenler',
    tabOptions: 'Ayarlar',
    addWidgetMenu: 'Widget / Gizli',
    templatesHeading: 'Hazır Şablonlar',
    desktopRightClickDesc: 'Masaüstü sağ tık menüsüne tek satırlı Kapsül alt menüsü ekler.',
    snapToGridDesc: 'Grup pencerelerini 24px ızgaraya hizalar. Serbest taşıma için Alt tuşunu basılı tut.',
    autoPopulateDesc: 'Şablon veya özel profil uygularken masaüstü ikonlarını otomatik gruplara yerleştirir.',
    restoreAllDesc: 'Kapsül kasasındaki tüm öğeleri orijinal masaüstü konumlarına güvenle geri koyar.',
    browseLayoutsBtn: 'Şablonlara Göz At',
    activeLabel: 'Açık',
    inactiveLabel: 'Kapalı',
    subTabAppearance: 'Görünüm',
    subTabContent: 'Başlık & İçerik',
    stylePresetsLabel: 'Hazır Stil',
    surfaceThemeLabel: 'Yüzey Teması',
    themeDark: 'Koyu',
    themeLight: 'Açık',
    themeTinted: 'Renkli',
    blurStrengthLabel: 'Bulanıklık Yoğunluğu',
    cornerRadiusLabel: 'Köşe Yuvarlaklığı',
    borderStyleLabel: 'Kenarlık',
    borderSubtle: 'İnce',
    borderAccent: 'Vurgulu',
    borderNone: 'Yok',
    shadowStyleLabel: 'Derinlik',
    shadowSoft: 'Yumuşak',
    shadowDeep: 'Derin',
    shadowNone: 'Yok',
    headerStyleLabel: 'Başlık Çubuğu',
    headerBar: 'Şerit',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Oto-Gizle',
    titleAlignLabel: 'Başlık Hizalama',
    alignLeft: 'Sol',
    alignCenter: 'Orta',
    headerIconLabel: 'Başlık İkonu',
    iconNoneTitle: 'İkon yok',
    showItemCountLabel: 'Öğe sayısını göster',
    viewModeLabel: 'Görünüm Modu',
    viewGrid: 'Izgara',
    viewList: 'Liste',
    iconSizeLabel: 'İkon Boyutu',
    sizeSm: 'Küçük',
    sizeMd: 'Orta',
    sizeLg: 'Büyük',
    labelLinesLabel: 'Etiket Satırı',
    lines2: '2 Satır',
    lines1: '1 Satır',
    lines0: 'Gizli',
    sortOrderLabel: 'Öğe Sıralaması',
    sortManual: 'Manuel',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Tür',
    sortRecent: 'En Yeni',
    applyStyleAllBtn: 'Tüm Gruplara Uygula',
    resetStyleBtn: 'Sıfırla',
    toastStyleAppliedAll: (n) => `Stil ${n} gruba daha uygulandı.`,
    toastStyleAlreadySynced: 'Tüm gruplar zaten aynı stilde.',
    toastStyleReset: 'Grup görünümü varsayılana sıfırlandı.',
    subTabLayout: 'Düzen',
    subTabItems: 'İçerik',
    quickSnapLabel: 'Hızlı Konum Hizalama',
    snapTL: 'Sol Üst',
    snapTR: 'Sağ Üst',
    snapCenter: 'Ortala',
    snapBL: 'Sol Alt',
    snapBR: 'Sağ Alt',
    sizePresetsLabel: 'Hızlı Boyut',
    sizeCompact: 'Kompakt',
    sizeStandard: 'Standart',
    sizeWide: 'Geniş',
    addFilesBtn: 'Öğe Ekle',
    pullSystemIconsBtn: 'Sistem İkonları',
    toastFilesAdded: (n) => `${n} öğe gruba eklendi.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `${n} sistem ikonu gruba alındı.` : 'Tüm sistem ikonları zaten bu grupta.'),
    sectionColorSurface: 'Renk ve Yüzey',
    sectionGlassOpacity: 'Cam ve Şeffaflık',
    sectionFrameShape: 'Çerçeve ve Köşeler',
    sectionHeaderBar: 'Başlık Çubuğu',
    sectionContentDisplay: 'İçerik Görünümü',
    sectionSystemIcons: 'Windows Sistem İkonları',
    groupColorLabel: 'Grup Rengi',
    neutralLabel: 'Nötr',
    pullAllSystemBtn: 'Tümünü Al',
    themeDarkSub: 'Koyu tonlu',
    themeLightSub: 'Açık tonlu',
    themeTintedSub: 'Tam renkli',
  },
  en: {
    defaultPrivateTitle: 'Private Vault',
    pwdMinCharsError: 'Password must be at least 3 characters.',
    toastCreatedPrivate: (title) => `Created password-protected group "${title}".`,
    incorrectPassword: 'Incorrect password.',
    toastUnlocked: (title) => `Unlocked "${title}".`,
    groupNameMismatch: 'Group name does not match.',
    toastLegacyReset: (n) => `Lock removed and ${n} item(s) returned to desktop.`,
    recoveryFailed: 'Recovery verification failed.',
    toastPwdReset: (title) => `Password reset and unlocked "${title}".`,
    toastPwdRemoved: (title) => `Password removed from "${title}".`,
    couldNotUpdatePwd: 'Could not update password.',
    toastPwdSaved: (title) => `Password saved for "${title}".`,
    toastMaxGroups: (max) => `Maximum ${max} desktop group windows allowed.`,
    toastMaxTodo: 'Only one To-Do List group can be added.',
    toastMaxWeather: 'Only one Weather group can be added.',
    toastGroupAdded: (title) => `Added "${title}" to your desktop.`,
    defaultLayoutName: 'My Layout',
    defaultSlotApps: 'Apps',
    defaultSlotProjectsDocs: 'Projects & Docs',
    toastSavedProfile: (name) => `Saved custom profile "${name}".`,
    toastAppliedProfile: (name, g, i) => `Applied "${name}" (${g} groups${i > 0 ? `, ${i} items` : ''}).`,
    toastDeletedProfile: (name) => `Deleted profile "${name}".`,
    toastAppliedTemplate: (w, i) => `Applied template (${w} windows${i > 0 ? `, ${i} items organized` : ''}).`,
    toastRestoredAll: (n) => `Restored ${n} items back to your desktop.`,
    toastUnlockBeforeDelete: 'Unlock this private group before removing it.',
    toastDeletedGroup: (title, r) => `Deleted "${title}"${r > 0 ? ` (${r} items returned)` : ''}.`,
    desktopRightClick: 'Desktop Right-Click',
    snapToGridTooltip: 'Snap desktop groups to a 24px alignment grid (hold Alt while dragging to position freely)',
    snapToGrid: 'Snap to Grid',
    limitTodoTitle: 'Limit: 1 To-Do List widget',
    todoBtn: 'To-Do',
    limitWeatherTitle: 'Limit: 1 Weather widget',
    weatherBtn: 'Weather',
    privateBtn: 'Private',
    myProfiles: 'My Profiles',
    noSavedProfiles: 'No saved custom layouts yet',
    deleteProfileTitle: 'Delete profile',
    saveCurrent: 'Save Current',
    newProfile: 'New Profile',
    groupNameLabel: 'Group Name',
    chooseCustomColor: 'Choose any custom color',
    smoothGlassBlur: 'Smooth Glass Blur',
    pinned: 'Pinned',
    pin: 'Pin',
    expand: 'Expand',
    rollUp: 'Roll Up',
    unlock: 'Unlock',
    lock: 'Lock',
    removePasswordTitle: 'Remove password',
    addPasswordTitle: 'Add password protection',
    passwordBtn: 'Password',
    todoWidgetLabel: 'To-Do Widget',
    todoWidgetDesc: 'Manage today, tomorrow, and scheduled tasks directly on your desktop.',
    weatherWidgetLabel: 'Weather Widget',
    autoIp: 'Auto (IP)',
    weatherWidgetDesc: 'Displays live weather via Open-Meteo. Change city or unit right on the desktop widget.',
    itemsInGroup: 'Items in Group',
    contentsLocked: 'Contents are password locked.',
    forgotPassword: 'Forgot password?',
    emptyGroupDragHint: 'Drag desktop icons directly into this window on your desktop.',
    returnToDesktop: 'Return to Desktop',
    groupPasswordAria: 'Group Password',
    modalSaveRecoveryKey: 'Save Your Recovery Key',
    modalCreatePrivate: 'Create Private Group',
    modalUnlockTitle: (title) => `Unlock "${title}"`,
    modalRecoverTitle: (title) => `Recover "${title}"`,
    modalRemovePwdTitle: (title) => `Remove Password from "${title}"`,
    modalProtectTitle: (title) => `Protect "${title}"`,
    recoveryKeyNotice: (title) => `Store this one-time recovery key for "${title}" in a safe place. It will not be shown again.`,
    copied: 'Copied',
    copy: 'Copy',
    iSavedIt: 'I Saved It',
    groupNamePlaceholder: 'Group name',
    currentPasswordPlaceholder: 'Current password',
    passwordMin3Placeholder: 'Password (min 3 characters)',
    securityQuestionHeading: 'Security Question (for password recovery)',
    securityAnswerOptPlaceholder: 'Your answer (optional, recovery key is always generated)',
    recoveryKeyTab: 'Recovery Key',
    securityQuestionTab: 'Security Question',
    securityAnswerPlaceholder: 'Security answer',
    newPasswordMin3Placeholder: 'New password (min 3 characters)',
    legacyRecoverDesc: (title) => `This group was protected before recovery keys were added. Type "${title}" below to remove the lock and return all items back to your desktop.`,
    cancel: 'Cancel',
    resetPasswordBtn: 'Reset Password',
    removeLockRestoreBtn: 'Remove Lock & Restore',
    remove: 'Remove',
    save: 'Save',
    customProfileAria: 'Custom Layout Profile',
    createCustomProfileTitle: 'Create Custom Group Profile',
    defaultGroupN: (n) => `Group ${n}`,
    addGroupBtn: 'Add Group',
    profileNameLabel: 'Profile Name',
    profileNamePlaceholder: 'Work / Gaming / Focus',
    kindFilesApps: 'Files & Apps',
    kindTodo: 'To-Do Widget',
    kindWeather: 'Weather Widget',
    saveProfileBtn: 'Save Profile',
    tabGroup: 'Group',
    tabLayouts: 'Layouts',
    tabOptions: 'Options',
    addWidgetMenu: 'Widget / Vault',
    templatesHeading: 'Preset Templates',
    desktopRightClickDesc: 'Adds a clean Kapsül submenu to the Windows desktop right-click menu.',
    snapToGridDesc: 'Aligns group windows to a 24px grid. Hold Alt while dragging for free placement.',
    autoPopulateDesc: 'Automatically routes desktop icons into groups when applying a template or profile.',
    restoreAllDesc: 'Safely returns all vaulted items back to their original desktop locations.',
    browseLayoutsBtn: 'Browse Templates',
    activeLabel: 'Active',
    inactiveLabel: 'Off',
    subTabAppearance: 'Appearance',
    subTabContent: 'Header & Items',
    stylePresetsLabel: 'Style Preset',
    surfaceThemeLabel: 'Surface Theme',
    themeDark: 'Dark',
    themeLight: 'Light',
    themeTinted: 'Tinted',
    blurStrengthLabel: 'Blur Intensity',
    cornerRadiusLabel: 'Corner Radius',
    borderStyleLabel: 'Border',
    borderSubtle: 'Subtle',
    borderAccent: 'Accent',
    borderNone: 'None',
    shadowStyleLabel: 'Depth',
    shadowSoft: 'Soft',
    shadowDeep: 'Deep',
    shadowNone: 'Flat',
    headerStyleLabel: 'Header Bar',
    headerBar: 'Bar',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Auto-hide',
    titleAlignLabel: 'Title Alignment',
    alignLeft: 'Left',
    alignCenter: 'Center',
    headerIconLabel: 'Header Icon',
    iconNoneTitle: 'No icon',
    showItemCountLabel: 'Show item count badge',
    viewModeLabel: 'View Mode',
    viewGrid: 'Grid',
    viewList: 'List',
    iconSizeLabel: 'Icon Size',
    sizeSm: 'Small',
    sizeMd: 'Medium',
    sizeLg: 'Large',
    labelLinesLabel: 'Label Lines',
    lines2: '2 Lines',
    lines1: '1 Line',
    lines0: 'Hidden',
    sortOrderLabel: 'Item Sorting',
    sortManual: 'Manual',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Type',
    sortRecent: 'Newest',
    applyStyleAllBtn: 'Apply to All Groups',
    resetStyleBtn: 'Reset',
    toastStyleAppliedAll: (n) => `Style applied to ${n} other group${n === 1 ? '' : 's'}.`,
    toastStyleAlreadySynced: 'All groups already use this style.',
    toastStyleReset: 'Group appearance reset to default.',
    subTabLayout: 'Layout',
    subTabItems: 'Items',
    quickSnapLabel: 'Quick Position Snap',
    snapTL: 'Top Left',
    snapTR: 'Top Right',
    snapCenter: 'Center',
    snapBL: 'Bottom Left',
    snapBR: 'Bottom Right',
    sizePresetsLabel: 'Quick Size',
    sizeCompact: 'Compact',
    sizeStandard: 'Standard',
    sizeWide: 'Wide',
    addFilesBtn: 'Add Items',
    pullSystemIconsBtn: 'System Icons',
    toastFilesAdded: (n) => `Added ${n} item${n === 1 ? '' : 's'} to group.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `Pulled ${n} system icon${n === 1 ? '' : 's'}.` : 'All system icons are already in this group.'),
    sectionColorSurface: 'Color & Surface',
    sectionGlassOpacity: 'Glass & Opacity',
    sectionFrameShape: 'Frame & Corners',
    sectionHeaderBar: 'Header Bar',
    sectionContentDisplay: 'Content Display',
    sectionSystemIcons: 'Windows System Icons',
    groupColorLabel: 'Group Color',
    neutralLabel: 'Neutral',
    pullAllSystemBtn: 'Pull All',
    themeDarkSub: 'Dark tint',
    themeLightSub: 'Light tint',
    themeTintedSub: 'Full color',
  },
  de: {
    defaultPrivateTitle: 'Privater Tresor',
    pwdMinCharsError: 'Das Passwort muss mindestens 3 Zeichen lang sein.',
    toastCreatedPrivate: (title) => `Passwortgeschützte Gruppe "${title}" erstellt.`,
    incorrectPassword: 'Falsches Passwort.',
    toastUnlocked: (title) => `"${title}" entsperrt.`,
    groupNameMismatch: 'Gruppenname stimmt nicht überein.',
    toastLegacyReset: (n) => `Sperre entfernt und ${n} Element(e) auf den Desktop zurückgelegt.`,
    recoveryFailed: 'Wiederherstellungsprüfung fehlgeschlagen.',
    toastPwdReset: (title) => `Passwort zurückgesetzt und "${title}" entsperrt.`,
    toastPwdRemoved: (title) => `Passwort von "${title}" entfernt.`,
    couldNotUpdatePwd: 'Passwort konnte nicht aktualisiert werden.',
    toastPwdSaved: (title) => `Passwort für "${title}" gespeichert.`,
    toastMaxGroups: (max) => `Maximal ${max} Desktop-Gruppenfenster erlaubt.`,
    toastMaxTodo: 'Es kann nur eine Aufgabenlisten-Gruppe hinzugefügt werden.',
    toastMaxWeather: 'Es kann nur eine Wetter-Gruppe hinzugefügt werden.',
    toastGroupAdded: (title) => `"${title}" zum Desktop hinzugefügt.`,
    defaultLayoutName: 'Mein Layout',
    defaultSlotApps: 'Apps',
    defaultSlotProjectsDocs: 'Projekte & Dokumente',
    toastSavedProfile: (name) => `Benutzerdefiniertes Profil "${name}" gespeichert.`,
    toastAppliedProfile: (name, g, i) => `"${name}" angewendet (${g} Gruppen${i > 0 ? `, ${i} Elemente` : ''}).`,
    toastDeletedProfile: (name) => `Profil "${name}" gelöscht.`,
    toastAppliedTemplate: (w, i) => `Vorlage angewendet (${w} Fenster${i > 0 ? `, ${i} Elemente einsortiert` : ''}).`,
    toastRestoredAll: (n) => `${n} Elemente zurück auf den Desktop wiederhergestellt.`,
    toastUnlockBeforeDelete: 'Entsperre diese private Gruppe vor dem Entfernen.',
    toastDeletedGroup: (title, r) => `"${title}" gelöscht${r > 0 ? ` (${r} Elemente zurückgelegt)` : ''}.`,
    desktopRightClick: 'Desktop-Kontextmenü',
    snapToGridTooltip: 'Desktop-Gruppen am 24px-Raster ausrichten (Alt beim Ziehen gedrückt halten für freie Positionierung)',
    snapToGrid: 'Am Raster ausrichten',
    limitTodoTitle: 'Limit: 1 Aufgaben-Widget',
    todoBtn: 'Aufgaben',
    limitWeatherTitle: 'Limit: 1 Wetter-Widget',
    weatherBtn: 'Wetter',
    privateBtn: 'Privat',
    myProfiles: 'Meine Profile',
    noSavedProfiles: 'Noch keine eigenen Layouts gespeichert',
    deleteProfileTitle: 'Profil löschen',
    saveCurrent: 'Aktuelles speichern',
    newProfile: 'Neues Profil',
    groupNameLabel: 'Gruppenname',
    chooseCustomColor: 'Beliebige Farbe wählen',
    smoothGlassBlur: 'Sanfte Glas-Unschärfe',
    pinned: 'Fixiert',
    pin: 'Fixieren',
    expand: 'Erweitern',
    rollUp: 'Einklappen',
    unlock: 'Entsperren',
    lock: 'Sperren',
    removePasswordTitle: 'Passwort entfernen',
    addPasswordTitle: 'Passwortschutz hinzufügen',
    passwordBtn: 'Passwort',
    todoWidgetLabel: 'Aufgaben-Widget',
    todoWidgetDesc: 'Verwalte heutige, morgige und geplante Aufgaben direkt auf dem Desktop.',
    weatherWidgetLabel: 'Wetter-Widget',
    autoIp: 'Auto (IP)',
    weatherWidgetDesc: 'Zeigt Live-Wetter über Open-Meteo. Stadt oder Einheit direkt im Desktop-Widget ändern.',
    itemsInGroup: 'Elemente in der Gruppe',
    contentsLocked: 'Inhalt ist durch ein Passwort gesperrt.',
    forgotPassword: 'Passwort vergessen?',
    emptyGroupDragHint: 'Ziehe Desktop-Symbole direkt in dieses Fenster auf deinem Desktop.',
    returnToDesktop: 'Zurück auf den Desktop',
    groupPasswordAria: 'Gruppenpasswort',
    modalSaveRecoveryKey: 'Wiederherstellungsschlüssel speichern',
    modalCreatePrivate: 'Private Gruppe erstellen',
    modalUnlockTitle: (title) => `"${title}" entsperren`,
    modalRecoverTitle: (title) => `"${title}" wiederherstellen`,
    modalRemovePwdTitle: (title) => `Passwort von "${title}" entfernen`,
    modalProtectTitle: (title) => `"${title}" schützen`,
    recoveryKeyNotice: (title) => `Bewahre diesen einmaligen Wiederherstellungsschlüssel für "${title}" sicher auf. Er wird nicht erneut angezeigt.`,
    copied: 'Kopiert',
    copy: 'Kopieren',
    iSavedIt: 'Gespeichert',
    groupNamePlaceholder: 'Gruppenname',
    currentPasswordPlaceholder: 'Aktuelles Passwort',
    passwordMin3Placeholder: 'Passwort (mind. 3 Zeichen)',
    securityQuestionHeading: 'Sicherheitsfrage (zur Passwortwiederherstellung)',
    securityAnswerOptPlaceholder: 'Deine Antwort (optional, ein Wiederherstellungsschlüssel wird immer erstellt)',
    recoveryKeyTab: 'Wiederherstellungsschlüssel',
    securityQuestionTab: 'Sicherheitsfrage',
    securityAnswerPlaceholder: 'Sicherheitsantwort',
    newPasswordMin3Placeholder: 'Neues Passwort (mind. 3 Zeichen)',
    legacyRecoverDesc: (title) => `Diese Gruppe wurde vor der Einführung von Wiederherstellungsschlüsseln geschützt. Gib unten "${title}" ein, um die Sperre zu entfernen und alle Elemente auf den Desktop zurückzulegen.`,
    cancel: 'Abbrechen',
    resetPasswordBtn: 'Passwort zurücksetzen',
    removeLockRestoreBtn: 'Sperre entfernen & wiederherstellen',
    remove: 'Entfernen',
    save: 'Speichern',
    customProfileAria: 'Benutzerdefiniertes Layout-Profil',
    createCustomProfileTitle: 'Benutzerdefiniertes Gruppenprofil erstellen',
    defaultGroupN: (n) => `Gruppe ${n}`,
    addGroupBtn: 'Gruppe hinzufügen',
    profileNameLabel: 'Profilname',
    profileNamePlaceholder: 'Arbeit / Gaming / Fokus',
    kindFilesApps: 'Dateien & Apps',
    kindTodo: 'Aufgaben-Widget',
    kindWeather: 'Wetter-Widget',
    saveProfileBtn: 'Profil speichern',
    tabGroup: 'Gruppe',
    tabLayouts: 'Layouts',
    tabOptions: 'Optionen',
    addWidgetMenu: 'Widget / Tresor',
    templatesHeading: 'Vorlagen',
    desktopRightClickDesc: 'Fügt dem Windows-Desktop-Kontextmenü ein kompaktes Kapsül-Untermenü hinzu.',
    snapToGridDesc: 'Richtet Gruppenfenster am 24px-Raster aus. Halte Alt beim Ziehen für freie Positionierung.',
    autoPopulateDesc: 'Sortiert Desktop-Symbole beim Anwenden einer Vorlage oder eines Profils automatisch ein.',
    restoreAllDesc: 'Legt alle gespeicherten Elemente sicher an ihren ursprünglichen Desktop-Platz zurück.',
    browseLayoutsBtn: 'Vorlagen ansehen',
    activeLabel: 'Aktiv',
    inactiveLabel: 'Aus',
    subTabAppearance: 'Darstellung',
    subTabContent: 'Kopfzeile & Inhalt',
    stylePresetsLabel: 'Stilvorlage',
    surfaceThemeLabel: 'Oberfläche',
    themeDark: 'Dunkel',
    themeLight: 'Hell',
    themeTinted: 'Getönt',
    blurStrengthLabel: 'Unschärfe-Stärke',
    cornerRadiusLabel: 'Eckenradius',
    borderStyleLabel: 'Rahmen',
    borderSubtle: 'Dezent',
    borderAccent: 'Akzent',
    borderNone: 'Ohne',
    shadowStyleLabel: 'Tiefe',
    shadowSoft: 'Sanft',
    shadowDeep: 'Tief',
    shadowNone: 'Flach',
    headerStyleLabel: 'Kopfzeile',
    headerBar: 'Leiste',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Auto-Ausblenden',
    titleAlignLabel: 'Titelausrichtung',
    alignLeft: 'Links',
    alignCenter: 'Mitte',
    headerIconLabel: 'Kopfzeilen-Symbol',
    iconNoneTitle: 'Kein Symbol',
    showItemCountLabel: 'Elementanzahl anzeigen',
    viewModeLabel: 'Ansicht',
    viewGrid: 'Raster',
    viewList: 'Liste',
    iconSizeLabel: 'Symbolgröße',
    sizeSm: 'Klein',
    sizeMd: 'Mittel',
    sizeLg: 'Groß',
    labelLinesLabel: 'Beschriftung',
    lines2: '2 Zeilen',
    lines1: '1 Zeile',
    lines0: 'Aus',
    sortOrderLabel: 'Sortierung',
    sortManual: 'Manuell',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Typ',
    sortRecent: 'Neueste',
    applyStyleAllBtn: 'Auf alle anwenden',
    resetStyleBtn: 'Zurücksetzen',
    toastStyleAppliedAll: (n) => `Stil auf ${n} weitere Gruppe${n === 1 ? '' : 'n'} angewendet.`,
    toastStyleAlreadySynced: 'Alle Gruppen nutzen bereits diesen Stil.',
    toastStyleReset: 'Gruppendarstellung zurückgesetzt.',
    subTabLayout: 'Layout',
    subTabItems: 'Inhalt',
    quickSnapLabel: 'Schnellposition',
    snapTL: 'Oben links',
    snapTR: 'Oben rechts',
    snapCenter: 'Mitte',
    snapBL: 'Unten links',
    snapBR: 'Unten rechts',
    sizePresetsLabel: 'Schnellgröße',
    sizeCompact: 'Kompakt',
    sizeStandard: 'Standard',
    sizeWide: 'Breit',
    addFilesBtn: 'Elemente hinzufügen',
    pullSystemIconsBtn: 'Systemsymbole',
    toastFilesAdded: (n) => `${n} Element${n === 1 ? '' : 'e'} zur Gruppe hinzugefügt.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `${n} Systemsymbole hinzugefügt.` : 'Alle Systemsymbole sind bereits in dieser Gruppe.'),
    sectionColorSurface: 'Farbe & Fläche',
    sectionGlassOpacity: 'Glas & Deckkraft',
    sectionFrameShape: 'Rahmen & Ecken',
    sectionHeaderBar: 'Kopfzeile',
    sectionContentDisplay: 'Inhaltsansicht',
    sectionSystemIcons: 'Windows-Systemsymbole',
    groupColorLabel: 'Gruppenfarbe',
    neutralLabel: 'Neutral',
    pullAllSystemBtn: 'Alle holen',
    themeDarkSub: 'Dunkel getönt',
    themeLightSub: 'Hell getönt',
    themeTintedSub: 'Vollfarbe',
  },
  es: {
    defaultPrivateTitle: 'Bóveda privada',
    pwdMinCharsError: 'La contraseña debe tener al menos 3 caracteres.',
    toastCreatedPrivate: (title) => `Se creó el grupo protegido con contraseña "${title}".`,
    incorrectPassword: 'Contraseña incorrecta.',
    toastUnlocked: (title) => `"${title}" desbloqueado.`,
    groupNameMismatch: 'El nombre del grupo no coincide.',
    toastLegacyReset: (n) => `Bloqueo eliminado y ${n} elemento(s) devuelto(s) al escritorio.`,
    recoveryFailed: 'Error al verificar la recuperación.',
    toastPwdReset: (title) => `Contraseña restablecida y "${title}" desbloqueado.`,
    toastPwdRemoved: (title) => `Contraseña eliminada de "${title}".`,
    couldNotUpdatePwd: 'No se pudo actualizar la contraseña.',
    toastPwdSaved: (title) => `Contraseña guardada para "${title}".`,
    toastMaxGroups: (max) => `Se permiten como máximo ${max} ventanas de grupo en el escritorio.`,
    toastMaxTodo: 'Solo se puede añadir un grupo de lista de tareas.',
    toastMaxWeather: 'Solo se puede añadir un grupo de clima.',
    toastGroupAdded: (title) => `Se añadió "${title}" a tu escritorio.`,
    defaultLayoutName: 'Mi diseño',
    defaultSlotApps: 'Aplicaciones',
    defaultSlotProjectsDocs: 'Proyectos y documentos',
    toastSavedProfile: (name) => `Perfil personalizado "${name}" guardado.`,
    toastAppliedProfile: (name, g, i) => `Se aplicó "${name}" (${g} grupos${i > 0 ? `, ${i} elementos` : ''}).`,
    toastDeletedProfile: (name) => `Perfil "${name}" eliminado.`,
    toastAppliedTemplate: (w, i) => `Plantilla aplicada (${w} ventanas${i > 0 ? `, ${i} elementos organizados` : ''}).`,
    toastRestoredAll: (n) => `Se restauraron ${n} elementos en tu escritorio.`,
    toastUnlockBeforeDelete: 'Desbloquea este grupo privado antes de eliminarlo.',
    toastDeletedGroup: (title, r) => `Se eliminó "${title}"${r > 0 ? ` (${r} elementos devueltos)` : ''}.`,
    desktopRightClick: 'Menú contextual del escritorio',
    snapToGridTooltip: 'Alinear grupos del escritorio a una cuadrícula de 24px (mantén Alt al arrastrar para mover libremente)',
    snapToGrid: 'Ajustar a la cuadrícula',
    limitTodoTitle: 'Límite: 1 widget de tareas',
    todoBtn: 'Tareas',
    limitWeatherTitle: 'Límite: 1 widget de clima',
    weatherBtn: 'Clima',
    privateBtn: 'Privado',
    myProfiles: 'Mis perfiles',
    noSavedProfiles: 'Aún no hay diseños personalizados guardados',
    deleteProfileTitle: 'Eliminar perfil',
    saveCurrent: 'Guardar actual',
    newProfile: 'Nuevo perfil',
    groupNameLabel: 'Nombre del grupo',
    chooseCustomColor: 'Elegir cualquier color personalizado',
    smoothGlassBlur: 'Desenfoque de vidrio suave',
    pinned: 'Fijado',
    pin: 'Fijar',
    expand: 'Expandir',
    rollUp: 'Contraer',
    unlock: 'Desbloquear',
    lock: 'Bloquear',
    removePasswordTitle: 'Quitar contraseña',
    addPasswordTitle: 'Añadir protección con contraseña',
    passwordBtn: 'Contraseña',
    todoWidgetLabel: 'Widget de tareas',
    todoWidgetDesc: 'Gestiona las tareas de hoy, mañana y futuras directamente en tu escritorio.',
    weatherWidgetLabel: 'Widget de clima',
    autoIp: 'Auto (IP)',
    weatherWidgetDesc: 'Muestra el clima en vivo mediante Open-Meteo. Cambia la ciudad o unidad desde el widget del escritorio.',
    itemsInGroup: 'Elementos en el grupo',
    contentsLocked: 'El contenido está protegido con contraseña.',
    forgotPassword: '¿Olvidaste la contraseña?',
    emptyGroupDragHint: 'Arrastra los iconos del escritorio directamente a esta ventana.',
    returnToDesktop: 'Devolver al escritorio',
    groupPasswordAria: 'Contraseña del grupo',
    modalSaveRecoveryKey: 'Guarda tu clave de recuperación',
    modalCreatePrivate: 'Crear grupo privado',
    modalUnlockTitle: (title) => `Desbloquear "${title}"`,
    modalRecoverTitle: (title) => `Recuperar "${title}"`,
    modalRemovePwdTitle: (title) => `Quitar contraseña de "${title}"`,
    modalProtectTitle: (title) => `Proteger "${title}"`,
    recoveryKeyNotice: (title) => `Guarda esta clave de recuperación única para "${title}" en un lugar seguro. No se volverá a mostrar.`,
    copied: 'Copiado',
    copy: 'Copiar',
    iSavedIt: 'La guardé',
    groupNamePlaceholder: 'Nombre del grupo',
    currentPasswordPlaceholder: 'Contraseña actual',
    passwordMin3Placeholder: 'Contraseña (mín. 3 caracteres)',
    securityQuestionHeading: 'Pregunta de seguridad (para recuperar la contraseña)',
    securityAnswerOptPlaceholder: 'Tu respuesta (opcional, siempre se genera una clave de recuperación)',
    recoveryKeyTab: 'Clave de recuperación',
    securityQuestionTab: 'Pregunta de seguridad',
    securityAnswerPlaceholder: 'Respuesta de seguridad',
    newPasswordMin3Placeholder: 'Nueva contraseña (mín. 3 caracteres)',
    legacyRecoverDesc: (title) => `Este grupo se protegió antes de añadir las claves de recuperación. Escribe "${title}" abajo para quitar el bloqueo y devolver todos los elementos al escritorio.`,
    cancel: 'Cancelar',
    resetPasswordBtn: 'Restablecer contraseña',
    removeLockRestoreBtn: 'Quitar bloqueo y restaurar',
    remove: 'Quitar',
    save: 'Guardar',
    customProfileAria: 'Perfil de diseño personalizado',
    createCustomProfileTitle: 'Crear perfil de grupo personalizado',
    defaultGroupN: (n) => `Grupo ${n}`,
    addGroupBtn: 'Añadir grupo',
    profileNameLabel: 'Nombre del perfil',
    profileNamePlaceholder: 'Trabajo / Juegos / Enfoque',
    kindFilesApps: 'Archivos y apps',
    kindTodo: 'Widget de tareas',
    kindWeather: 'Widget de clima',
    saveProfileBtn: 'Guardar perfil',
    tabGroup: 'Grupo',
    tabLayouts: 'Diseños',
    tabOptions: 'Opciones',
    addWidgetMenu: 'Widget / Privado',
    templatesHeading: 'Plantillas',
    desktopRightClickDesc: 'Añade un submenú compacto de Kapsül al menú contextual del escritorio.',
    snapToGridDesc: 'Alinea ventanas a una cuadrícula de 24px. Mantén Alt al arrastrar para mover libremente.',
    autoPopulateDesc: 'Coloca automáticamente los iconos del escritorio en grupos al aplicar una plantilla o perfil.',
    restoreAllDesc: 'Devuelve de forma segura todos los elementos guardados a su posición original en el escritorio.',
    browseLayoutsBtn: 'Ver plantillas',
    activeLabel: 'Activo',
    inactiveLabel: 'Apagado',
    subTabAppearance: 'Apariencia',
    subTabContent: 'Cabecera y contenido',
    stylePresetsLabel: 'Estilo rápido',
    surfaceThemeLabel: 'Superficie',
    themeDark: 'Oscuro',
    themeLight: 'Claro',
    themeTinted: 'Tintado',
    blurStrengthLabel: 'Intensidad de desenfoque',
    cornerRadiusLabel: 'Radio de esquinas',
    borderStyleLabel: 'Borde',
    borderSubtle: 'Sutil',
    borderAccent: 'Acento',
    borderNone: 'Sin borde',
    shadowStyleLabel: 'Profundidad',
    shadowSoft: 'Suave',
    shadowDeep: 'Profunda',
    shadowNone: 'Plana',
    headerStyleLabel: 'Barra superior',
    headerBar: 'Barra',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Auto-ocultar',
    titleAlignLabel: 'Alineación del título',
    alignLeft: 'Izquierda',
    alignCenter: 'Centro',
    headerIconLabel: 'Icono de cabecera',
    iconNoneTitle: 'Sin icono',
    showItemCountLabel: 'Mostrar contador',
    viewModeLabel: 'Vista',
    viewGrid: 'Cuadrícula',
    viewList: 'Lista',
    iconSizeLabel: 'Tamaño de iconos',
    sizeSm: 'Pequeño',
    sizeMd: 'Mediano',
    sizeLg: 'Grande',
    labelLinesLabel: 'Etiquetas',
    lines2: '2 líneas',
    lines1: '1 línea',
    lines0: 'Ocultas',
    sortOrderLabel: 'Ordenar elementos',
    sortManual: 'Manual',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Tipo',
    sortRecent: 'Recientes',
    applyStyleAllBtn: 'Aplicar a todos',
    resetStyleBtn: 'Restablecer',
    toastStyleAppliedAll: (n) => `Estilo aplicado a ${n} grupo${n === 1 ? '' : 's'} más.`,
    toastStyleAlreadySynced: 'Todos los grupos ya usan este estilo.',
    toastStyleReset: 'Apariencia del grupo restablecida.',
    subTabLayout: 'Diseño',
    subTabItems: 'Contenido',
    quickSnapLabel: 'Posición rápida',
    snapTL: 'Arriba izq.',
    snapTR: 'Arriba der.',
    snapCenter: 'Centro',
    snapBL: 'Abajo izq.',
    snapBR: 'Abajo der.',
    sizePresetsLabel: 'Tamaño rápido',
    sizeCompact: 'Compacto',
    sizeStandard: 'Estándar',
    sizeWide: 'Ancho',
    addFilesBtn: 'Añadir elementos',
    pullSystemIconsBtn: 'Iconos del sistema',
    toastFilesAdded: (n) => `Se añadieron ${n} elemento${n === 1 ? '' : 's'} al grupo.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `Se añadieron ${n} iconos del sistema.` : 'Todos los iconos del sistema ya están en este grupo.'),
    sectionColorSurface: 'Color y superficie',
    sectionGlassOpacity: 'Cristal y opacidad',
    sectionFrameShape: 'Borde y esquinas',
    sectionHeaderBar: 'Barra de título',
    sectionContentDisplay: 'Vista del contenido',
    sectionSystemIcons: 'Iconos del sistema',
    groupColorLabel: 'Color del grupo',
    neutralLabel: 'Neutro',
    pullAllSystemBtn: 'Traer todos',
    themeDarkSub: 'Tono oscuro',
    themeLightSub: 'Tono claro',
    themeTintedSub: 'Color total',
  },
  fr: {
    defaultPrivateTitle: 'Coffre privé',
    pwdMinCharsError: 'Le mot de passe doit contenir au moins 3 caractères.',
    toastCreatedPrivate: (title) => `Groupe protégé par mot de passe « ${title} » créé.`,
    incorrectPassword: 'Mot de passe incorrect.',
    toastUnlocked: (title) => `« ${title} » déverrouillé.`,
    groupNameMismatch: 'Le nom du groupe ne correspond pas.',
    toastLegacyReset: (n) => `Verrou retiré et ${n} élément(s) remis sur le bureau.`,
    recoveryFailed: 'Échec de la vérification de récupération.',
    toastPwdReset: (title) => `Mot de passe réinitialisé et « ${title} » déverrouillé.`,
    toastPwdRemoved: (title) => `Mot de passe retiré de « ${title} ».`,
    couldNotUpdatePwd: 'Impossible de mettre à jour le mot de passe.',
    toastPwdSaved: (title) => `Mot de passe enregistré pour « ${title} ».`,
    toastMaxGroups: (max) => `Maximum ${max} fenêtres de groupe autorisées sur le bureau.`,
    toastMaxTodo: 'Un seul groupe Liste de tâches peut être ajouté.',
    toastMaxWeather: 'Un seul groupe Météo peut être ajouté.',
    toastGroupAdded: (title) => `« ${title} » ajouté à votre bureau.`,
    defaultLayoutName: 'Ma disposition',
    defaultSlotApps: 'Applications',
    defaultSlotProjectsDocs: 'Projets et documents',
    toastSavedProfile: (name) => `Profil personnalisé « ${name} » enregistré.`,
    toastAppliedProfile: (name, g, i) => `« ${name} » appliqué (${g} groupes${i > 0 ? `, ${i} éléments` : ''}).`,
    toastDeletedProfile: (name) => `Profil « ${name} » supprimé.`,
    toastAppliedTemplate: (w, i) => `Modèle appliqué (${w} fenêtres${i > 0 ? `, ${i} éléments organisés` : ''}).`,
    toastRestoredAll: (n) => `${n} éléments restaurés sur votre bureau.`,
    toastUnlockBeforeDelete: 'Déverrouillez ce groupe privé avant de le supprimer.',
    toastDeletedGroup: (title, r) => `« ${title} » supprimé${r > 0 ? ` (${r} éléments remis)` : ''}.`,
    desktopRightClick: 'Menu clic droit du bureau',
    snapToGridTooltip: 'Aligner les groupes sur une grille de 24px (maintenez Alt en glissant pour placer librement)',
    snapToGrid: 'Aligner sur la grille',
    limitTodoTitle: 'Limite : 1 widget Tâches',
    todoBtn: 'Tâches',
    limitWeatherTitle: 'Limite : 1 widget Météo',
    weatherBtn: 'Météo',
    privateBtn: 'Privé',
    myProfiles: 'Mes profils',
    noSavedProfiles: 'Aucune disposition personnalisée enregistrée',
    deleteProfileTitle: 'Supprimer le profil',
    saveCurrent: "Enregistrer l'actuel",
    newProfile: 'Nouveau profil',
    groupNameLabel: 'Nom du groupe',
    chooseCustomColor: 'Choisir une couleur personnalisée',
    smoothGlassBlur: 'Flou de verre doux',
    pinned: 'Épinglé',
    pin: 'Épingler',
    expand: 'Développer',
    rollUp: 'Enrouler',
    unlock: 'Déverrouiller',
    lock: 'Verrouiller',
    removePasswordTitle: 'Retirer le mot de passe',
    addPasswordTitle: 'Ajouter une protection par mot de passe',
    passwordBtn: 'Mot de passe',
    todoWidgetLabel: 'Widget Tâches',
    todoWidgetDesc: 'Gérez vos tâches du jour, de demain et à venir directement sur votre bureau.',
    weatherWidgetLabel: 'Widget Météo',
    autoIp: 'Auto (IP)',
    weatherWidgetDesc: "Affiche la météo en direct via Open-Meteo. Changez de ville ou d'unité directement sur le widget.",
    itemsInGroup: 'Éléments du groupe',
    contentsLocked: 'Le contenu est verrouillé par mot de passe.',
    forgotPassword: 'Mot de passe oublié ?',
    emptyGroupDragHint: 'Glissez les icônes du bureau directement dans cette fenêtre.',
    returnToDesktop: 'Remettre sur le bureau',
    groupPasswordAria: 'Mot de passe du groupe',
    modalSaveRecoveryKey: 'Enregistrez votre clé de récupération',
    modalCreatePrivate: 'Créer un groupe privé',
    modalUnlockTitle: (title) => `Déverrouiller « ${title} »`,
    modalRecoverTitle: (title) => `Récupérer « ${title} »`,
    modalRemovePwdTitle: (title) => `Retirer le mot de passe de « ${title} »`,
    modalProtectTitle: (title) => `Protéger « ${title} »`,
    recoveryKeyNotice: (title) => `Conservez cette clé de récupération unique pour « ${title} » en lieu sûr. Elle ne sera plus affichée.`,
    copied: 'Copié',
    copy: 'Copier',
    iSavedIt: "Je l'ai enregistrée",
    groupNamePlaceholder: 'Nom du groupe',
    currentPasswordPlaceholder: 'Mot de passe actuel',
    passwordMin3Placeholder: 'Mot de passe (min. 3 caractères)',
    securityQuestionHeading: 'Question de sécurité (pour la récupération)',
    securityAnswerOptPlaceholder: 'Votre réponse (facultatif, une clé de récupération est toujours générée)',
    recoveryKeyTab: 'Clé de récupération',
    securityQuestionTab: 'Question de sécurité',
    securityAnswerPlaceholder: 'Réponse de sécurité',
    newPasswordMin3Placeholder: 'Nouveau mot de passe (min. 3 caractères)',
    legacyRecoverDesc: (title) => `Ce groupe a été protégé avant l'ajout des clés de récupération. Saisissez « ${title} » ci-dessous pour retirer le verrou et remettre tous les éléments sur le bureau.`,
    cancel: 'Annuler',
    resetPasswordBtn: 'Réinitialiser le mot de passe',
    removeLockRestoreBtn: 'Retirer le verrou et restaurer',
    remove: 'Retirer',
    save: 'Enregistrer',
    customProfileAria: 'Profil de disposition personnalisé',
    createCustomProfileTitle: 'Créer un profil de groupe personnalisé',
    defaultGroupN: (n) => `Groupe ${n}`,
    addGroupBtn: 'Ajouter un groupe',
    profileNameLabel: 'Nom du profil',
    profileNamePlaceholder: 'Travail / Jeux / Concentration',
    kindFilesApps: 'Fichiers et apps',
    kindTodo: 'Widget Tâches',
    kindWeather: 'Widget Météo',
    saveProfileBtn: 'Enregistrer le profil',
    tabGroup: 'Groupe',
    tabLayouts: 'Dispositions',
    tabOptions: 'Options',
    addWidgetMenu: 'Widget / Coffre',
    templatesHeading: 'Modèles',
    desktopRightClickDesc: 'Ajoute un sous-menu Kapsül discret au menu contextuel du bureau Windows.',
    snapToGridDesc: 'Aligne les fenêtres sur une grille de 24px. Maintenez Alt en glissant pour placer librement.',
    autoPopulateDesc: 'Range automatiquement les icônes du bureau dans les groupes lors de l’application d’un modèle.',
    restoreAllDesc: 'Remet en toute sécurité tous les éléments rangés à leur emplacement d’origine sur le bureau.',
    browseLayoutsBtn: 'Voir les modèles',
    activeLabel: 'Actif',
    inactiveLabel: 'Désactivé',
    subTabAppearance: 'Apparence',
    subTabContent: 'En-tête et contenu',
    stylePresetsLabel: 'Style prédéfini',
    surfaceThemeLabel: 'Surface',
    themeDark: 'Sombre',
    themeLight: 'Clair',
    themeTinted: 'Teinté',
    blurStrengthLabel: 'Intensité du flou',
    cornerRadiusLabel: 'Arrondi des coins',
    borderStyleLabel: 'Bordure',
    borderSubtle: 'Subtile',
    borderAccent: 'Accent',
    borderNone: 'Aucune',
    shadowStyleLabel: 'Profondeur',
    shadowSoft: 'Douce',
    shadowDeep: 'Marquée',
    shadowNone: 'Plate',
    headerStyleLabel: 'Barre d’en-tête',
    headerBar: 'Barre',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Auto-masquer',
    titleAlignLabel: 'Alignement du titre',
    alignLeft: 'Gauche',
    alignCenter: 'Centre',
    headerIconLabel: 'Icône d’en-tête',
    iconNoneTitle: 'Aucune icône',
    showItemCountLabel: 'Afficher le compteur',
    viewModeLabel: 'Mode d’affichage',
    viewGrid: 'Grille',
    viewList: 'Liste',
    iconSizeLabel: 'Taille des icônes',
    sizeSm: 'Petite',
    sizeMd: 'Moyenne',
    sizeLg: 'Grande',
    labelLinesLabel: 'Libellés',
    lines2: '2 lignes',
    lines1: '1 ligne',
    lines0: 'Masqués',
    sortOrderLabel: 'Tri des éléments',
    sortManual: 'Manuel',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Type',
    sortRecent: 'Récents',
    applyStyleAllBtn: 'Appliquer à tous',
    resetStyleBtn: 'Réinitialiser',
    toastStyleAppliedAll: (n) => `Style appliqué à ${n} autre${n > 1 ? 's' : ''} groupe${n > 1 ? 's' : ''}.`,
    toastStyleAlreadySynced: 'Tous les groupes utilisent déjà ce style.',
    toastStyleReset: 'Apparence du groupe réinitialisée.',
    subTabLayout: 'Disposition',
    subTabItems: 'Contenu',
    quickSnapLabel: 'Position rapide',
    snapTL: 'Haut gauche',
    snapTR: 'Haut droite',
    snapCenter: 'Centre',
    snapBL: 'Bas gauche',
    snapBR: 'Bas droite',
    sizePresetsLabel: 'Taille rapide',
    sizeCompact: 'Compact',
    sizeStandard: 'Standard',
    sizeWide: 'Large',
    addFilesBtn: 'Ajouter',
    pullSystemIconsBtn: 'Icônes système',
    toastFilesAdded: (n) => `${n} élément${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} au groupe.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `${n} icônes système ajoutées.` : 'Toutes les icônes système sont déjà dans ce groupe.'),
    sectionColorSurface: 'Couleur et surface',
    sectionGlassOpacity: 'Verre et opacité',
    sectionFrameShape: 'Bordure et coins',
    sectionHeaderBar: 'Barre d’en-tête',
    sectionContentDisplay: 'Affichage du contenu',
    sectionSystemIcons: 'Icônes système Windows',
    groupColorLabel: 'Couleur du groupe',
    neutralLabel: 'Neutre',
    pullAllSystemBtn: 'Tout importer',
    themeDarkSub: 'Teinte sombre',
    themeLightSub: 'Teinte claire',
    themeTintedSub: 'Pleine couleur',
  },
  pt: {
    defaultPrivateTitle: 'Cofre privado',
    pwdMinCharsError: 'A senha deve ter pelo menos 3 caracteres.',
    toastCreatedPrivate: (title) => `Grupo protegido por senha "${title}" criado.`,
    incorrectPassword: 'Senha incorreta.',
    toastUnlocked: (title) => `"${title}" desbloqueado.`,
    groupNameMismatch: 'O nome do grupo não corresponde.',
    toastLegacyReset: (n) => `Bloqueio removido e ${n} item(ns) devolvido(s) à Área de Trabalho.`,
    recoveryFailed: 'Falha na verificação de recuperação.',
    toastPwdReset: (title) => `Senha redefinida e "${title}" desbloqueado.`,
    toastPwdRemoved: (title) => `Senha removida de "${title}".`,
    couldNotUpdatePwd: 'Não foi possível atualizar a senha.',
    toastPwdSaved: (title) => `Senha salva para "${title}".`,
    toastMaxGroups: (max) => `Máximo de ${max} janelas de grupo permitidas na Área de Trabalho.`,
    toastMaxTodo: 'Apenas um grupo de Lista de tarefas pode ser adicionado.',
    toastMaxWeather: 'Apenas um grupo de Clima pode ser adicionado.',
    toastGroupAdded: (title) => `"${title}" adicionado à sua Área de Trabalho.`,
    defaultLayoutName: 'Meu layout',
    defaultSlotApps: 'Aplicativos',
    defaultSlotProjectsDocs: 'Projetos e Documentos',
    toastSavedProfile: (name) => `Perfil personalizado "${name}" salvo.`,
    toastAppliedProfile: (name, g, i) => `"${name}" aplicado (${g} grupos${i > 0 ? `, ${i} itens` : ''}).`,
    toastDeletedProfile: (name) => `Perfil "${name}" excluído.`,
    toastAppliedTemplate: (w, i) => `Modelo aplicado (${w} janelas${i > 0 ? `, ${i} itens organizados` : ''}).`,
    toastRestoredAll: (n) => `${n} itens restaurados para a sua Área de Trabalho.`,
    toastUnlockBeforeDelete: 'Desbloqueie este grupo privado antes de removê-lo.',
    toastDeletedGroup: (title, r) => `"${title}" excluído${r > 0 ? ` (${r} itens devolvidos)` : ''}.`,
    desktopRightClick: 'Menu de contexto da Área de Trabalho',
    snapToGridTooltip: 'Alinhar grupos à grade de 24px (segure Alt ao arrastar para posicionar livremente)',
    snapToGrid: 'Alinhar à grade',
    limitTodoTitle: 'Limite: 1 widget de tarefas',
    todoBtn: 'Tarefas',
    limitWeatherTitle: 'Limite: 1 widget de clima',
    weatherBtn: 'Clima',
    privateBtn: 'Privado',
    myProfiles: 'Meus perfis',
    noSavedProfiles: 'Nenhum layout personalizado salvo ainda',
    deleteProfileTitle: 'Excluir perfil',
    saveCurrent: 'Salvar atual',
    newProfile: 'Novo perfil',
    groupNameLabel: 'Nome do grupo',
    chooseCustomColor: 'Escolher qualquer cor personalizada',
    smoothGlassBlur: 'Desfoque de vidro suave',
    pinned: 'Fixado',
    pin: 'Fixar',
    expand: 'Expandir',
    rollUp: 'Recolher',
    unlock: 'Desbloquear',
    lock: 'Bloquear',
    removePasswordTitle: 'Remover senha',
    addPasswordTitle: 'Adicionar proteção por senha',
    passwordBtn: 'Senha',
    todoWidgetLabel: 'Widget de tarefas',
    todoWidgetDesc: 'Gerencie tarefas de hoje, amanhã e futuras diretamente na sua Área de Trabalho.',
    weatherWidgetLabel: 'Widget de clima',
    autoIp: 'Auto (IP)',
    weatherWidgetDesc: 'Exibe o clima ao vivo via Open-Meteo. Altere a cidade ou unidade diretamente no widget da Área de Trabalho.',
    itemsInGroup: 'Itens no grupo',
    contentsLocked: 'O conteúdo está bloqueado por senha.',
    forgotPassword: 'Esqueceu a senha?',
    emptyGroupDragHint: 'Arraste os ícones da Área de Trabalho diretamente para esta janela.',
    returnToDesktop: 'Devolver à Área de Trabalho',
    groupPasswordAria: 'Senha do grupo',
    modalSaveRecoveryKey: 'Salve sua chave de recuperação',
    modalCreatePrivate: 'Criar grupo privado',
    modalUnlockTitle: (title) => `Desbloquear "${title}"`,
    modalRecoverTitle: (title) => `Recuperar "${title}"`,
    modalRemovePwdTitle: (title) => `Remover senha de "${title}"`,
    modalProtectTitle: (title) => `Proteger "${title}"`,
    recoveryKeyNotice: (title) => `Guarde esta chave de recuperação única de "${title}" em um local seguro. Ela não será exibida novamente.`,
    copied: 'Copiado',
    copy: 'Copiar',
    iSavedIt: 'Já salvei',
    groupNamePlaceholder: 'Nome do grupo',
    currentPasswordPlaceholder: 'Senha atual',
    passwordMin3Placeholder: 'Senha (mín. 3 caracteres)',
    securityQuestionHeading: 'Pergunta de segurança (para recuperação de senha)',
    securityAnswerOptPlaceholder: 'Sua resposta (opcional, uma chave de recuperação é sempre gerada)',
    recoveryKeyTab: 'Chave de recuperação',
    securityQuestionTab: 'Pergunta de segurança',
    securityAnswerPlaceholder: 'Resposta de segurança',
    newPasswordMin3Placeholder: 'Nova senha (mín. 3 caracteres)',
    legacyRecoverDesc: (title) => `Este grupo foi protegido antes da adição das chaves de recuperação. Digite "${title}" abaixo para remover o bloqueio e devolver todos os itens à Área de Trabalho.`,
    cancel: 'Cancelar',
    resetPasswordBtn: 'Redefinir senha',
    removeLockRestoreBtn: 'Remover bloqueio e restaurar',
    remove: 'Remover',
    save: 'Salvar',
    customProfileAria: 'Perfil de layout personalizado',
    createCustomProfileTitle: 'Criar perfil de grupo personalizado',
    defaultGroupN: (n) => `Grupo ${n}`,
    addGroupBtn: 'Adicionar grupo',
    profileNameLabel: 'Nome do perfil',
    profileNamePlaceholder: 'Trabalho / Jogos / Foco',
    kindFilesApps: 'Arquivos e Apps',
    kindTodo: 'Widget de tarefas',
    kindWeather: 'Widget de clima',
    saveProfileBtn: 'Salvar perfil',
    tabGroup: 'Grupo',
    tabLayouts: 'Layouts',
    tabOptions: 'Opções',
    addWidgetMenu: 'Widget / Cofre',
    templatesHeading: 'Modelos prontos',
    desktopRightClickDesc: 'Adiciona um submenu compacto do Kapsül ao menu de contexto da Área de Trabalho.',
    snapToGridDesc: 'Alinha janelas à grade de 24px. Segure Alt ao arrastar para posicionar livremente.',
    autoPopulateDesc: 'Organiza automaticamente os ícones da Área de Trabalho ao aplicar um modelo ou perfil.',
    restoreAllDesc: 'Devolve com segurança todos os itens guardados ao local original na Área de Trabalho.',
    browseLayoutsBtn: 'Ver modelos',
    activeLabel: 'Ativo',
    inactiveLabel: 'Desligado',
    subTabAppearance: 'Aparência',
    subTabContent: 'Cabeçalho e itens',
    stylePresetsLabel: 'Estilo rápido',
    surfaceThemeLabel: 'Superfície',
    themeDark: 'Escuro',
    themeLight: 'Claro',
    themeTinted: 'Colorido',
    blurStrengthLabel: 'Intensidade do desfoque',
    cornerRadiusLabel: 'Raio dos cantos',
    borderStyleLabel: 'Borda',
    borderSubtle: 'Sutil',
    borderAccent: 'Destaque',
    borderNone: 'Nenhuma',
    shadowStyleLabel: 'Profundidade',
    shadowSoft: 'Suave',
    shadowDeep: 'Forte',
    shadowNone: 'Plano',
    headerStyleLabel: 'Barra superior',
    headerBar: 'Barra',
    headerMinimal: 'Minimal',
    headerAutoHide: 'Auto-ocultar',
    titleAlignLabel: 'Alinhamento do título',
    alignLeft: 'Esquerda',
    alignCenter: 'Centro',
    headerIconLabel: 'Ícone do cabeçalho',
    iconNoneTitle: 'Sem ícone',
    showItemCountLabel: 'Mostrar contador',
    viewModeLabel: 'Visualização',
    viewGrid: 'Grade',
    viewList: 'Lista',
    iconSizeLabel: 'Tamanho dos ícones',
    sizeSm: 'Pequeno',
    sizeMd: 'Médio',
    sizeLg: 'Grande',
    labelLinesLabel: 'Rótulos',
    lines2: '2 linhas',
    lines1: '1 linha',
    lines0: 'Ocultos',
    sortOrderLabel: 'Ordenação',
    sortManual: 'Manual',
    sortNameAsc: 'A→Z',
    sortNameDesc: 'Z→A',
    sortType: 'Tipo',
    sortRecent: 'Recentes',
    applyStyleAllBtn: 'Aplicar a todos',
    resetStyleBtn: 'Redefinir',
    toastStyleAppliedAll: (n) => `Estilo aplicado a mais ${n} grupo${n === 1 ? '' : 's'}.`,
    toastStyleAlreadySynced: 'Todos os grupos já usam este estilo.',
    toastStyleReset: 'Aparência do grupo redefinida.',
    subTabLayout: 'Layout',
    subTabItems: 'Itens',
    quickSnapLabel: 'Posição rápida',
    snapTL: 'Topo esq.',
    snapTR: 'Topo dir.',
    snapCenter: 'Centro',
    snapBL: 'Base esq.',
    snapBR: 'Base dir.',
    sizePresetsLabel: 'Tamanho rápido',
    sizeCompact: 'Compacto',
    sizeStandard: 'Padrão',
    sizeWide: 'Largo',
    addFilesBtn: 'Adicionar itens',
    pullSystemIconsBtn: 'Ícones do sistema',
    toastFilesAdded: (n) => `${n} ite${n === 1 ? 'm adicionado' : 'ns adicionados'} ao grupo.`,
    toastSystemIconsAdded: (n) => (n > 0 ? `${n} ícones do sistema adicionados.` : 'Todos os ícones do sistema já estão neste grupo.'),
    sectionColorSurface: 'Cor e superfície',
    sectionGlassOpacity: 'Vidro e opacidade',
    sectionFrameShape: 'Borda e cantos',
    sectionHeaderBar: 'Barra superior',
    sectionContentDisplay: 'Exibição de conteúdo',
    sectionSystemIcons: 'Ícones do sistema',
    groupColorLabel: 'Cor do grupo',
    neutralLabel: 'Neutro',
    pullAllSystemBtn: 'Trazer todos',
    themeDarkSub: 'Tom escuro',
    themeLightSub: 'Tom claro',
    themeTintedSub: 'Cor total',
  },
};

export function DesktopGroupsStudio({
  settings,
  liveDesktop,
  wallpaperUrl,
  focusGroupRequest,
  onUpdateSettings,
  onDesktopMutated,
  onToast,
}: DesktopGroupsStudioProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const [state, setState] = useState<DesktopGroupsState>({
    enabled: settings.desktopGroupsEnabled,
    contextMenuEnabled: settings.desktopContextMenuEnabled,
    groups: [],
  });
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'group' | 'layouts' | 'options'>('group');
  const [groupSubTab, setGroupSubTab] = useState<'appearance' | 'layout' | 'items'>('appearance');

  useEffect(() => {
    if (!focusGroupRequest?.groupId) return;
    setSelectedGroupId(focusGroupRequest.groupId);
    setInspectorTab('group');
    setGroupSubTab('appearance');
  }, [focusGroupRequest]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const [hoverTemplateId, setHoverTemplateId] = useState<DesktopGroupTemplateId | null>(null);
  const [autoPopulate, setAutoPopulate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
  const [opacityDrafts, setOpacityDrafts] = useState<Record<string, number>>({});
  const [blurDrafts, setBlurDrafts] = useState<Record<string, number>>({});
  const [radiusDrafts, setRadiusDrafts] = useState<Record<string, number>>({});
  const [colorDrafts, setColorDrafts] = useState<Record<string, string>>({});
  const colorCommitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (colorCommitTimerRef.current !== null) {
        window.clearTimeout(colorCommitTimerRef.current);
      }
    };
  }, []);
  const [pwdModal, setPwdModal] = useState<PasswordModalState | null>(null);
  const [modalTitle, setModalTitle] = useState('');
  const [modalCurrentPwd, setModalCurrentPwd] = useState('');
  const [modalNewPwd, setModalNewPwd] = useState('');
  const [modalSecQuestion, setModalSecQuestion] = useState('');
  const [modalSecAnswer, setModalSecAnswer] = useState('');
  const [recoverMethod, setRecoverMethod] = useState<'recovery-key' | 'security-question'>('recovery-key');
  const [recoverSecret, setRecoverSecret] = useState('');
  const [legacyConfirmName, setLegacyConfirmName] = useState('');
  const [copiedRecoveryKey, setCopiedRecoveryKey] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Custom Desktop Layout Profiles
  const [customProfiles, setCustomProfiles] = useState<NamedDesktopGroupProfile[]>([]);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileBuilderSlots, setProfileBuilderSlots] = useState<DesktopGroupProfileSlot[]>([]);

  const loadCustomProfiles = useCallback(async () => {
    try {
      const list = await window.kapsul.groups.listProfiles();
      setCustomProfiles(list);
    } catch {
      // ignore
    }
  }, []);

  const loadGroups = useCallback(async () => {
    try {
      const st = await window.kapsul.groups.getState();
      setState(st);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadGroups();
    void loadCustomProfiles();
    const unsub = window.kapsul.groups.onChanged((next) => {
      setState(next);
    });
    return () => unsub();
  }, [loadGroups, loadCustomProfiles]);

  // Keep a valid selectedGroupId whenever groups change
  useEffect(() => {
    if (state.groups.length === 0) {
      setSelectedGroupId(null);
      return;
    }
    if (!selectedGroupId || !state.groups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(state.groups[0].id);
    }
  }, [state.groups, selectedGroupId]);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [addMenuOpen]);

  useEffect(() => {
    if (!pwdModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPwdModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pwdModal]);

  const selectedGroup = useMemo(
    () => state.groups.find((g) => g.id === selectedGroupId) ?? state.groups[0] ?? null,
    [state.groups, selectedGroupId]
  );

  // Hydrate icons for selected group's inspector chips
  const selectedItemPaths = useMemo(() => {
    if (!selectedGroup || selectedGroup.isPasswordLocked) return [];
    const out: string[] = [];
    for (const item of selectedGroup.items) {
      if (item.storageMode === 'system' || item.systemIconId) continue;
      if (item.currentPath) out.push(item.currentPath);
      if (item.originalPath && item.originalPath !== item.currentPath) out.push(item.originalPath);
    }
    return out;
  }, [selectedGroup]);

  const chipIcons = useDesktopIconHydrator(selectedItemPaths);

  const totalVaulted = state.groups.reduce(
    (sum, g) =>
      sum +
      (g.isPasswordLocked
        ? 0
        : g.items.filter((i) => i.storageMode === 'vaulted' || i.storageMode === 'system').length),
    0
  );

  const fileGroupCount = state.groups.filter((g) => !g.kind || g.kind === 'files').length;
  const hasTodoGroup = state.groups.some((g) => g.kind === 'todo');
  const hasWeatherGroup = state.groups.some((g) => g.kind === 'weather');
  const isAtGroupLimit = fileGroupCount >= MAX_DESKTOP_GROUPS;

  const openPwdModal = (next: PasswordModalState) => {
    setModalTitle(next.mode === 'create-private' ? ui.defaultPrivateTitle : '');
    setModalCurrentPwd('');
    setModalNewPwd('');
    setModalSecQuestion(PRESET_SECURITY_QUESTIONS[lang][0]);
    setModalSecAnswer('');
    setRecoverMethod('recovery-key');
    setRecoverSecret('');
    setLegacyConfirmName('');
    setCopiedRecoveryKey(false);
    setModalError(null);
    setPwdModal(next);
  };

  const handleSubmitPwdModal = async () => {
    if (!pwdModal || pwdModal.mode === 'show-recovery-key') return;
    setModalError(null);
    try {
      if (pwdModal.mode === 'create-private') {
        const pwd = modalNewPwd.trim();
        if (pwd.length < 3) {
          setModalError(ui.pwdMinCharsError);
          return;
        }
        const res = await window.kapsul.groups.create({
          title: modalTitle.trim() || ui.defaultPrivateTitle,
          password: pwd,
          securityQuestion: modalSecAnswer.trim() ? modalSecQuestion.trim() : undefined,
          securityAnswer: modalSecAnswer.trim() || undefined,
          color: '#94a3b8',
        });
        setSelectedGroupId(res.group.id);
        if (res.recoveryKey) {
          setPwdModal({
            mode: 'show-recovery-key',
            title: res.group.title,
            recoveryKey: res.recoveryKey,
          });
        } else {
          setPwdModal(null);
        }
        onToast(ui.toastCreatedPrivate(res.group.title));
        return;
      }

      if (pwdModal.mode === 'unlock') {
        const res = await window.kapsul.groups.unlock(pwdModal.group.id, modalCurrentPwd);
        if (!res.ok) {
          setModalError(res.error || ui.incorrectPassword);
          return;
        }
        setPwdModal(null);
        onToast(ui.toastUnlocked(pwdModal.group.title));
        return;
      }

      if (pwdModal.mode === 'recover') {
        if (!pwdModal.group.hasRecovery) {
          const res = await window.kapsul.groups.emergencyResetLegacy(
            pwdModal.group.id,
            legacyConfirmName
          );
          if (!res.ok) {
            setModalError(res.error || ui.groupNameMismatch);
            return;
          }
          setPwdModal(null);
          onToast(ui.toastLegacyReset(res.restoredCount));
          return;
        }
        const res = await window.kapsul.groups.recoverPassword({
          groupId: pwdModal.group.id,
          method: recoverMethod,
          secret: recoverSecret,
          newPassword: modalNewPwd,
        });
        if (!res.ok) {
          setModalError(res.error || ui.recoveryFailed);
          return;
        }
        if (res.newRecoveryKey) {
          setPwdModal({
            mode: 'show-recovery-key',
            title: pwdModal.group.title,
            recoveryKey: res.newRecoveryKey,
          });
        } else {
          setPwdModal(null);
        }
        onToast(ui.toastPwdReset(pwdModal.group.title));
        return;
      }

      if (pwdModal.mode === 'remove') {
        const res = await window.kapsul.groups.removePassword(pwdModal.group.id, modalCurrentPwd);
        if (!res.ok) {
          setModalError(res.error || ui.incorrectPassword);
          return;
        }
        setPwdModal(null);
        onToast(ui.toastPwdRemoved(pwdModal.group.title));
        return;
      }

      const res = await window.kapsul.groups.setPassword(
        pwdModal.group.id,
        modalNewPwd,
        pwdModal.group.passwordProtected ? modalCurrentPwd : undefined,
        modalSecAnswer.trim() ? modalSecQuestion.trim() : undefined,
        modalSecAnswer.trim() || undefined
      );
      if (!res.ok) {
        setModalError(res.error || ui.couldNotUpdatePwd);
        return;
      }
      if (res.recoveryKey) {
        setPwdModal({
          mode: 'show-recovery-key',
          title: pwdModal.group.title,
          recoveryKey: res.recoveryKey,
        });
      } else {
        setPwdModal(null);
      }
      onToast(ui.toastPwdSaved(pwdModal.group.title));
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCreateGroup = async (kind: DesktopGroupKind = 'files') => {
    if (kind === 'files' && isAtGroupLimit) {
      onToast(ui.toastMaxGroups(MAX_DESKTOP_GROUPS), true);
      return;
    }
    if (kind === 'todo' && hasTodoGroup) {
      onToast(ui.toastMaxTodo, true);
      return;
    }
    if (kind === 'weather' && hasWeatherGroup) {
      onToast(ui.toastMaxWeather, true);
      return;
    }
    setBusy(true);
    try {
      const res = await window.kapsul.groups.create({ kind });
      setSelectedGroupId(res.group.id);
      onToast(ui.toastGroupAdded(res.group.title));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
    }
  };

  const openCustomProfileModal = (captureCurrent: boolean) => {
    setProfileNameDraft(ui.defaultLayoutName);
    if (captureCurrent && state.groups.some((g) => !g.passwordProtected)) {
      const sw = state.workArea?.width || liveDesktop?.workArea.width || 1920;
      const sh = state.workArea?.height || liveDesktop?.workArea.height || 1032;
      setProfileBuilderSlots(
        state.groups
          .filter((g) => !g.passwordProtected)
          .map((g) => {
            const kind = g.kind ?? 'files';
            const pinnedItemKeys =
              kind === 'files'
                ? Array.from(
                    new Set(
                      g.items
                        .map((it) => {
                          if (it.storageMode === 'system' && it.systemIconId) {
                            return `system:${it.systemIconId.toLowerCase()}`;
                          }
                          const raw = it.originalPath || it.currentPath || it.name || '';
                          const parts = raw.split(/[\\/]/);
                          const base = (parts[parts.length - 1] || '').trim();
                          return base ? base.toLowerCase() : null;
                        })
                        .filter((k): k is string => Boolean(k))
                    )
                  ).slice(0, 200)
                : undefined;
            return {
              title: g.title,
              kind,
              color: g.color,
              bgOpacity: g.bgOpacity,
              ...extractAppearanceForProfile(g),
              ...(g.locked ? { locked: true } : {}),
              ...(g.collapsed ? { collapsed: true } : {}),
              xPct: Math.round(((g.anchorX ?? g.x) / sw) * 1000) / 10,
              yPct: Math.round(((g.anchorY ?? g.y) / sh) * 1000) / 10,
              wPct: Math.round((g.width / sw) * 1000) / 10,
              hPct: Math.round((g.height / sh) * 1000) / 10,
              matchGroups: Array.isArray(g.matchGroups) ? [...g.matchGroups] : [],
              isFallback: g.isFallback,
              ...(pinnedItemKeys && pinnedItemKeys.length > 0 ? { pinnedItemKeys } : {}),
              ...(kind === 'weather' && g.weatherConfig
                ? { weatherConfig: { ...g.weatherConfig } }
                : {}),
            };
          })
      );
    } else {
      setProfileBuilderSlots([
        {
          title: ui.defaultSlotApps,
          kind: 'files',
          color: '#6b8cae',
          bgOpacity: 0.72,
          xPct: 2,
          yPct: 4,
          wPct: 30,
          hPct: 44,
          matchGroups: ['browsers', 'communication', 'productivity', 'utilities', 'other'],
        },
        {
          title: ui.defaultSlotProjectsDocs,
          kind: 'files',
          color: '#5f9a82',
          bgOpacity: 0.72,
          xPct: 68,
          yPct: 4,
          wPct: 30,
          hPct: 44,
          matchGroups: ['folders', 'documents', 'dev', 'misc'],
          isFallback: true,
        },
      ]);
    }
    setProfileModalOpen(true);
  };

  const handleSaveCustomProfile = async () => {
    const cleanName = profileNameDraft.trim();
    if (!cleanName || profileBuilderSlots.length === 0) return;
    setBusy(true);
    try {
      const res = await window.kapsul.groups.saveProfile({
        name: cleanName,
        groups: profileBuilderSlots,
      });
      setCustomProfiles(res.profiles);
      setProfileModalOpen(false);
      onToast(ui.toastSavedProfile(res.profile.name));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCustomProfile = async (profileId: string) => {
    setBusy(true);
    try {
      const res = await window.kapsul.groups.applyProfile(profileId, autoPopulate);
      if (res.groups[0]) setSelectedGroupId(res.groups[0].id);
      onDesktopMutated?.();
      onToast(ui.toastAppliedProfile(res.profileName, res.groups.length, res.populatedCount));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustomProfile = async (profileId: string, name: string) => {
    try {
      const list = await window.kapsul.groups.deleteProfile(profileId);
      setCustomProfiles(list);
      onToast(ui.toastDeletedProfile(name));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handleApplyTemplate = async (templateId: DesktopGroupTemplateId) => {
    setBusy(true);
    try {
      const res = await window.kapsul.groups.applyTemplate(templateId, autoPopulate);
      setHoverTemplateId(null);
      if (res.groups[0]) setSelectedGroupId(res.groups[0].id);
      onDesktopMutated?.();
      onToast(ui.toastAppliedTemplate(res.groups.length, res.populatedCount));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Template failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreAll = async () => {
    setBusy(true);
    try {
      const res = await window.kapsul.groups.restoreAll(false);
      onDesktopMutated?.();
      onToast(ui.toastRestoredAll(res.restoredCount));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGroup = async (group: DesktopGroupWindow) => {
    if (group.isPasswordLocked) {
      onToast(ui.toastUnlockBeforeDelete, true);
      return;
    }
    try {
      const res = await window.kapsul.groups.delete(group.id);
      onDesktopMutated?.();
      onToast(ui.toastDeletedGroup(group.title, res.restoredCount));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handleApplyStyleToAll = async (sourceGroupId: string) => {
    setBusy(true);
    try {
      const res = await window.kapsul.groups.applyStyleToAll(sourceGroupId);
      if (res.updatedCount > 0) {
        onToast(ui.toastStyleAppliedAll(res.updatedCount));
      } else {
        onToast(ui.toastStyleAlreadySynced);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
    }
  };

  const handleResetGroupStyle = async (groupId: string) => {
    try {
      await window.kapsul.groups.update(groupId, {
        bgOpacity: 0.72,
        ...DEFAULT_GROUP_APPEARANCE,
      });
      onToast(ui.toastStyleReset);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handleQuickSnap = async (
    group: DesktopGroupWindow,
    corner: 'tl' | 'tr' | 'center' | 'bl' | 'br'
  ) => {
    const waW = state.workArea?.width || 1920;
    const waH = state.workArea?.height || 1032;
    const margin = 16;
    const effH = group.collapsed ? 36 : group.height;
    let x = margin;
    let y = margin;
    if (corner === 'tr') {
      x = Math.max(margin, waW - group.width - margin);
      y = margin;
    } else if (corner === 'bl') {
      x = margin;
      y = Math.max(margin, waH - effH - margin);
    } else if (corner === 'br') {
      x = Math.max(margin, waW - group.width - margin);
      y = Math.max(margin, waH - effH - margin);
    } else if (corner === 'center') {
      x = Math.max(margin, Math.round((waW - group.width) / 2));
      y = Math.max(margin, Math.round((waH - effH) / 2));
    }
    try {
      await window.kapsul.groups.update(group.id, { x, y });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handleQuickSize = async (group: DesktopGroupWindow, preset: 'compact' | 'standard' | 'wide') => {
    const dims =
      preset === 'compact'
        ? { width: 264, height: 216 }
        : preset === 'wide'
          ? { width: 528, height: 336 }
          : { width: 360, height: 288 };
    try {
      await window.kapsul.groups.update(group.id, dims);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handlePickAndAddFiles = async (groupId: string) => {
    try {
      const paths = await window.kapsul.groups.pickFiles();
      if (!paths || paths.length === 0) return;
      const res = await window.kapsul.groups.addItems(groupId, paths);
      if (res.addedCount > 0) {
        onDesktopMutated?.();
        onToast(ui.toastFilesAdded(res.addedCount));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handlePullSystemIcons = async (groupId: string) => {
    try {
      const res = await window.kapsul.groups.addSystemIcons(groupId);
      if (res.addedCount > 0) onDesktopMutated?.();
      onToast(ui.toastSystemIconsAdded(res.addedCount));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const handleToggleSystemIcon = async (group: DesktopGroupWindow, iconId: SystemDesktopIconId) => {
    try {
      const existing = group.items.find(
        (it) => it.storageMode === 'system' && it.systemIconId === iconId
      );
      if (existing) {
        await window.kapsul.groups.removeItem(group.id, existing.id);
        onDesktopMutated?.();
      } else {
        const res = await window.kapsul.groups.addSystemIcons(group.id, [iconId]);
        if (res.addedCount > 0) onDesktopMutated?.();
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const isSelectedLocked = Boolean(selectedGroup?.isPasswordLocked);
  const selectedAppearance = useMemo(
    () => (selectedGroup ? resolveGroupAppearance(selectedGroup) : null),
    [selectedGroup]
  );
  const sortedSelectedItems = useMemo(() => {
    if (!selectedGroup || !selectedAppearance || selectedGroup.isPasswordLocked) return [];
    return sortDesktopGroupItems(selectedGroup.items, selectedAppearance.sortOrder, getLocaleTag(lang));
  }, [selectedGroup, selectedAppearance, lang]);

  return (
    <div className="desk-mode-stack">
      {/* Single Clean Top Status & Action Bar */}
      <div className="desk-v2-topbar">
        <div className="desk-v2-topbar-left">
          <button
            type="button"
            role="switch"
            aria-checked={settings.desktopGroupsEnabled}
            className={`toggle-switch ${settings.desktopGroupsEnabled ? 'on' : ''}`}
            onClick={() =>
              void onUpdateSettings({ desktopGroupsEnabled: !settings.desktopGroupsEnabled })
            }
          >
            <span className="toggle-switch-thumb" />
          </button>
          <div className="desk-v2-status-copy">
            <strong>{t('groupsEnableToggle')}</strong>
            <span className="desk-v2-status-meta">
              <span className={`desk-v2-dot ${settings.desktopGroupsEnabled ? 'on' : ''}`} />
              <span>{settings.desktopGroupsEnabled ? ui.activeLabel : ui.inactiveLabel}</span>
              <span className="folder-stats-sep">·</span>
              <span className="mono">
                {fileGroupCount}/{MAX_DESKTOP_GROUPS}
              </span>
            </span>
          </div>
        </div>

        <div className="desk-v2-topbar-right">
          {totalVaulted > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => void handleRestoreAll()}
            >
              <RotateCcw size={12} />
              <span>{t('groupsRestoreAllBtn')}</span>
              <span className="btn-count">{totalVaulted}</span>
            </button>
          )}

          <div className="desk-v2-add-menu" ref={addMenuRef}>
            <button
              type="button"
              className={`btn btn-sm ${addMenuOpen ? 'active' : ''}`}
              disabled={busy}
              onClick={() => setAddMenuOpen((v) => !v)}
            >
              <Sparkles size={12} />
              <span>{ui.addWidgetMenu}</span>
              <ChevronDown size={12} />
            </button>

            {addMenuOpen && (
              <div className="desk-v2-popover" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="desk-v2-popover-item"
                  disabled={busy || hasTodoGroup}
                  title={hasTodoGroup ? ui.limitTodoTitle : undefined}
                  onClick={() => {
                    setAddMenuOpen(false);
                    void handleCreateGroup('todo');
                  }}
                >
                  <CheckSquare size={14} />
                  <span>{ui.todoBtn}</span>
                  <span className="mono desk-v2-popover-meta">{hasTodoGroup ? '1/1' : '0/1'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="desk-v2-popover-item"
                  disabled={busy || hasWeatherGroup}
                  title={hasWeatherGroup ? ui.limitWeatherTitle : undefined}
                  onClick={() => {
                    setAddMenuOpen(false);
                    void handleCreateGroup('weather');
                  }}
                >
                  <CloudSun size={14} />
                  <span>{ui.weatherBtn}</span>
                  <span className="mono desk-v2-popover-meta">{hasWeatherGroup ? '1/1' : '0/1'}</span>
                </button>
                <div className="desk-v2-popover-sep" />
                <button
                  type="button"
                  role="menuitem"
                  className="desk-v2-popover-item"
                  disabled={busy || isAtGroupLimit}
                  onClick={() => {
                    setAddMenuOpen(false);
                    openPwdModal({ mode: 'create-private' });
                  }}
                >
                  <Lock size={14} />
                  <span>{ui.privateBtn}</span>
                  <span className="mono desk-v2-popover-meta">
                    {fileGroupCount}/{MAX_DESKTOP_GROUPS}
                  </span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy || isAtGroupLimit}
            onClick={() => {
              setInspectorTab('group');
              void handleCreateGroup('files');
            }}
          >
            <Plus size={13} />
            <span>{t('groupsAddBtn')}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Live Preview + Clean 3-Tab Inspector */}
      <div className="desk-studio-grid">
        <GroupsLivePreview
          groups={state.groups}
          selectedGroupId={selectedGroup?.id ?? null}
          onSelectGroup={(id) => {
            setSelectedGroupId(id);
            setInspectorTab('group');
          }}
          previewTemplateId={hoverTemplateId}
          liveDesktop={liveDesktop}
          workArea={state.workArea}
          wallpaperUrl={wallpaperUrl}
          enabled={settings.desktopGroupsEnabled}
        />

        <div className="desk-inspector-card">
          <div className="desk-inspector-tabs">
            <button
              type="button"
              className={inspectorTab === 'group' ? 'active' : ''}
              onClick={() => setInspectorTab('group')}
            >
              <Layers size={12} />
              <span>{ui.tabGroup}</span>
            </button>
            <button
              type="button"
              className={inspectorTab === 'layouts' ? 'active' : ''}
              onClick={() => setInspectorTab('layouts')}
            >
              <Sparkles size={12} />
              <span>{ui.tabLayouts}</span>
            </button>
            <button
              type="button"
              className={inspectorTab === 'options' ? 'active' : ''}
              onClick={() => setInspectorTab('options')}
            >
              <SlidersHorizontal size={12} />
              <span>{ui.tabOptions}</span>
            </button>
          </div>

          {inspectorTab === 'group' && (
            state.groups.length === 0 ? (
              <div className="desk-inspector-empty">
                <Layers size={22} color="var(--ink-muted)" />
                <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('groupsEmptyTitle')}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{t('groupsEmptySub')}</div>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => void handleCreateGroup('files')}
                  >
                    <Plus size={12} />
                    {t('groupsAddBtn')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setInspectorTab('layouts')}
                  >
                    <Sparkles size={12} />
                    {ui.browseLayoutsBtn}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="desk-group-tabs">
                  {state.groups.map((g) => {
                    const active = g.id === selectedGroup?.id;
                    const count = g.isPasswordLocked ? (g.hiddenItemCount ?? 0) : g.items.length;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={`desk-group-tab ${active ? 'active' : ''}`}
                        onClick={() => setSelectedGroupId(g.id)}
                      >
                        <span className="cat-dot" style={{ background: g.color, width: 7, height: 7 }} />
                        <span className="desk-group-tab-name">{g.title}</span>
                        <span className="mono" style={{ fontSize: 10.5, opacity: 0.72 }}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedGroup && selectedAppearance && (
                  <div className="desk-inspector-body">
                    {/* Group Identity Header Card */}
                    <div className="desk-group-head-card">
                      <div className="desk-group-head-top">
                        <span
                          className="desk-group-color-pill"
                          style={{ background: selectedGroup.color }}
                          aria-hidden="true"
                        />
                        <input
                          className="text-input desk-group-title-input"
                          aria-label={ui.groupNameLabel}
                          value={titleDrafts[selectedGroup.id] ?? selectedGroup.title}
                          maxLength={48}
                          onChange={(e) =>
                            setTitleDrafts((prev) => ({ ...prev, [selectedGroup.id]: e.target.value }))
                          }
                          onBlur={() => {
                            const draft = (titleDrafts[selectedGroup.id] ?? selectedGroup.title).trim();
                            setTitleDrafts((prev) => {
                              const next = { ...prev };
                              delete next[selectedGroup.id];
                              return next;
                            });
                            if (draft && draft !== selectedGroup.title) {
                              void window.kapsul.groups.update(selectedGroup.id, { title: draft });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                        />
                      </div>

                      <div className="desk-inspector-actions">
                        <button
                          type="button"
                          className={`btn btn-sm ${selectedGroup.locked ? 'btn-primary' : ''}`}
                          onClick={() =>
                            void window.kapsul.groups.update(selectedGroup.id, {
                              locked: !selectedGroup.locked,
                            })
                          }
                        >
                          {selectedGroup.locked ? <Pin size={12} /> : <PinOff size={12} />}
                          <span>{selectedGroup.locked ? ui.pinned : ui.pin}</span>
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            void window.kapsul.groups.update(selectedGroup.id, {
                              collapsed: !selectedGroup.collapsed,
                            })
                          }
                        >
                          {selectedGroup.collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                          <span>
                            {selectedGroup.collapsed ? ui.expand : ui.rollUp}
                          </span>
                        </button>

                        {selectedGroup.kind === 'todo' || selectedGroup.kind === 'weather' ? null : isSelectedLocked ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => openPwdModal({ mode: 'unlock', group: selectedGroup })}
                          >
                            <Unlock size={12} />
                            <span>{ui.unlock}</span>
                          </button>
                        ) : selectedGroup.passwordProtected ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void window.kapsul.groups.lock(selectedGroup.id)}
                            >
                              <Lock size={12} />
                              <span>{ui.lock}</span>
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              onClick={() => openPwdModal({ mode: 'remove', group: selectedGroup })}
                              title={ui.removePasswordTitle}
                            >
                              <ShieldOff size={13} />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openPwdModal({ mode: 'set', group: selectedGroup })}
                            title={ui.addPasswordTitle}
                          >
                            <KeyRound size={12} />
                            <span>{ui.passwordBtn}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          style={{ marginLeft: 'auto' }}
                          disabled={isSelectedLocked}
                          onClick={() => void handleDeleteGroup(selectedGroup)}
                          title={t('groupsDeleteTitle')}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {/* Clean 3-Tab Sub-Switcher: Appearance / Layout / Items & Position */}
                    <div className="desk-subtab-bar">
                      <button
                        type="button"
                        className={groupSubTab === 'appearance' ? 'active' : ''}
                        onClick={() => setGroupSubTab('appearance')}
                      >
                        <Palette size={11.5} />
                        <span>{ui.subTabAppearance}</span>
                      </button>
                      <button
                        type="button"
                        className={groupSubTab === 'layout' ? 'active' : ''}
                        onClick={() => setGroupSubTab('layout')}
                      >
                        <LayoutGrid size={11.5} />
                        <span>{ui.subTabLayout}</span>
                      </button>
                      <button
                        type="button"
                        className={groupSubTab === 'items' ? 'active' : ''}
                        onClick={() => setGroupSubTab('items')}
                      >
                        <Move size={11.5} />
                        <span>{ui.subTabItems}</span>
                      </button>
                    </div>

                    {groupSubTab === 'appearance' ? (
                      <div className="desk-style-stack">
                        {/* Section 1: Visual Style Presets */}
                        <div className="desk-panel-section">
                          <div className="desk-section-kicker">{ui.stylePresetsLabel}</div>
                          <div className="desk-preset-visual-grid">
                            {DESKTOP_GROUP_STYLE_PRESETS.map((preset) => {
                              const isActivePreset =
                                selectedAppearance.surfaceTheme === preset.patch.surfaceTheme &&
                                selectedAppearance.blurEnabled === preset.patch.blurEnabled &&
                                selectedAppearance.cornerRadius === preset.patch.cornerRadius &&
                                selectedAppearance.borderStyle === preset.patch.borderStyle &&
                                selectedAppearance.headerStyle === preset.patch.headerStyle;
                              const presetVisuals = computeGroupSurfaceVisuals(
                                selectedGroup.color,
                                preset.patch.bgOpacity,
                                resolveGroupAppearance(preset.patch)
                              );
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  className={`desk-preset-card ${isActivePreset ? 'active' : ''}`}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, preset.patch)
                                  }
                                >
                                  <span
                                    className="desk-preset-thumb"
                                    style={{
                                      background: presetVisuals.nonBlurBg,
                                      borderColor: presetVisuals.borderColor,
                                      borderRadius: Math.min(8, Math.round((preset.patch.cornerRadius ?? 12) * 0.45)),
                                    }}
                                    aria-hidden="true"
                                  >
                                    <span
                                      className="desk-preset-thumb-head"
                                      style={{
                                        background:
                                          preset.patch.headerStyle === 'minimal'
                                            ? 'transparent'
                                            : presetVisuals.headerBarBg,
                                        borderBottomColor:
                                          preset.patch.headerStyle === 'minimal'
                                            ? 'transparent'
                                            : presetVisuals.headerBarBorder,
                                      }}
                                    >
                                      <span
                                        className="desk-preset-thumb-dot"
                                        style={{ background: selectedGroup.color }}
                                      />
                                      <span
                                        className="desk-preset-thumb-bar"
                                        style={{
                                          background: presetVisuals.useLightForegroundTheme
                                            ? 'rgba(20, 20, 24, 0.42)'
                                            : 'rgba(255, 255, 255, 0.55)',
                                        }}
                                      />
                                    </span>
                                  </span>
                                  <span className="desk-preset-card-name">{preset.names[lang]}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Section 2: Group Color & Surface Theme */}
                        <div className="desk-panel-section">
                          <div className="desk-section-head-row">
                            <span className="desk-section-kicker">{ui.sectionColorSurface}</span>
                            <span className="desk-hex-pill mono">
                              <span
                                className="desk-hex-pill-dot"
                                style={{ background: selectedGroup.color }}
                              />
                              {isNeutralGroupColor(selectedGroup.color)
                                ? ui.neutralLabel
                                : selectedGroup.color.toUpperCase()}
                            </span>
                          </div>

                          <div className="desk-color-swatch-grid">
                            {DESKTOP_GROUP_COLORS.map((hex) => {
                              const isActive = selectedGroup.color.toLowerCase() === hex.toLowerCase();
                              const isNeutral = isNeutralGroupColor(hex);
                              return (
                                <button
                                  key={hex}
                                  type="button"
                                  className={`desk-color-dot ${isActive ? 'active' : ''} ${isNeutral ? 'neutral' : ''}`}
                                  style={{ background: hex }}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, { color: hex })
                                  }
                                  title={isNeutral ? `${ui.neutralLabel} (${hex})` : hex}
                                >
                                  {isActive && (
                                    <Check
                                      size={11}
                                      strokeWidth={2.75}
                                      color={isNeutral || hex === '#38bdf8' || hex === '#f59e0b' ? '#111114' : '#ffffff'}
                                    />
                                  )}
                                </button>
                              );
                            })}
                            <label
                              className="dg-color-picker-btn desk-color-wheel"
                              title={ui.chooseCustomColor}
                            >
                              <input
                                type="color"
                                value={
                                  colorDrafts[selectedGroup.id] ??
                                  (/^#[0-9a-f]{6}$/i.test(selectedGroup.color) ? selectedGroup.color : '#38bdf8')
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const gid = selectedGroup.id;
                                  setColorDrafts((prev) => ({ ...prev, [gid]: val }));
                                  setState((prev) => ({
                                    ...prev,
                                    groups: prev.groups.map((g) => (g.id === gid ? { ...g, color: val } : g)),
                                  }));
                                  if (colorCommitTimerRef.current !== null) {
                                    window.clearTimeout(colorCommitTimerRef.current);
                                  }
                                  colorCommitTimerRef.current = window.setTimeout(() => {
                                    colorCommitTimerRef.current = null;
                                    setColorDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[gid];
                                      return next;
                                    });
                                    void window.kapsul.groups.update(gid, { color: val });
                                  }, 140);
                                }}
                              />
                            </label>
                          </div>

                          <div className="desk-theme-card-grid">
                            {(
                              [
                                ['dark', ui.themeDark, ui.themeDarkSub],
                                ['light', ui.themeLight, ui.themeLightSub],
                                ['tinted', ui.themeTinted, ui.themeTintedSub],
                              ] as Array<[DesktopGroupSurfaceTheme, string, string]>
                            ).map(([val, label, sub]) => {
                              const sample = computeGroupSurfaceVisuals(
                                selectedGroup.color,
                                0.82,
                                { ...selectedAppearance, surfaceTheme: val }
                              );
                              return (
                                <button
                                  key={val}
                                  type="button"
                                  className={`desk-theme-card ${selectedAppearance.surfaceTheme === val ? 'active' : ''}`}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, {
                                      surfaceTheme: val,
                                    })
                                  }
                                >
                                  <span
                                    className="desk-theme-swatch"
                                    style={{
                                      background: sample.nonBlurBg,
                                      borderColor: sample.borderColor,
                                    }}
                                    aria-hidden="true"
                                  >
                                    <span
                                      className="desk-theme-swatch-bar"
                                      style={{ background: sample.headerBarBg }}
                                    />
                                  </span>
                                  <span className="desk-theme-card-copy">
                                    <strong>{label}</strong>
                                    <span>{sub}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Section 3: Glass & Opacity */}
                        <div className="desk-panel-section">
                          <div className="desk-section-kicker">{ui.sectionGlassOpacity}</div>
                          <div className="slider-row">
                            <div className="meter-label">
                              <span>{t('panelOpacity')}</span>
                              <strong className="mono">
                                {Math.round((opacityDrafts[selectedGroup.id] ?? selectedGroup.bgOpacity) * 100)}%
                              </strong>
                            </div>
                            <input
                              type="range"
                              min={0.15}
                              max={0.95}
                              step={0.05}
                              value={opacityDrafts[selectedGroup.id] ?? selectedGroup.bgOpacity}
                              style={{ width: '100%', accentColor: 'var(--ink-primary)' }}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const gid = selectedGroup.id;
                                setOpacityDrafts((prev) => ({ ...prev, [gid]: val }));
                                setState((prev) => ({
                                  ...prev,
                                  groups: prev.groups.map((g) => (g.id === gid ? { ...g, bgOpacity: val } : g)),
                                }));
                              }}
                              onPointerUp={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setOpacityDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { bgOpacity: val });
                              }}
                              onKeyUp={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setOpacityDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { bgOpacity: val });
                              }}
                              onBlur={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setOpacityDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { bgOpacity: val });
                              }}
                            />
                          </div>

                          <div className="desk-v2-switch-row">
                            <span className="desk-v2-switch-label">
                              <Sparkles size={13} />
                              <span>{ui.smoothGlassBlur}</span>
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={selectedAppearance.blurEnabled}
                              className={`toggle-switch ${selectedAppearance.blurEnabled ? 'on' : ''}`}
                              onClick={() =>
                                void window.kapsul.groups.update(selectedGroup.id, {
                                  blurEnabled: !selectedAppearance.blurEnabled,
                                })
                              }
                            >
                              <span className="toggle-switch-thumb" />
                            </button>
                          </div>

                          {selectedAppearance.blurEnabled && (
                            <div className="slider-row">
                              <div className="meter-label">
                                <span>{ui.blurStrengthLabel}</span>
                                <strong className="mono">
                                  {blurDrafts[selectedGroup.id] ?? selectedAppearance.blurStrength}px
                                </strong>
                              </div>
                              <input
                                type="range"
                                min={6}
                                max={32}
                                step={2}
                                value={blurDrafts[selectedGroup.id] ?? selectedAppearance.blurStrength}
                                style={{ width: '100%', accentColor: 'var(--ink-primary)' }}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  const gid = selectedGroup.id;
                                  setBlurDrafts((prev) => ({ ...prev, [gid]: val }));
                                  setState((prev) => ({
                                    ...prev,
                                    groups: prev.groups.map((g) => (g.id === gid ? { ...g, blurStrength: val } : g)),
                                  }));
                                }}
                                onPointerUp={(e) => {
                                  const val = Number((e.target as HTMLInputElement).value);
                                  setBlurDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[selectedGroup.id];
                                    return next;
                                  });
                                  void window.kapsul.groups.update(selectedGroup.id, { blurStrength: val });
                                }}
                                onKeyUp={(e) => {
                                  const val = Number((e.target as HTMLInputElement).value);
                                  setBlurDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[selectedGroup.id];
                                    return next;
                                  });
                                  void window.kapsul.groups.update(selectedGroup.id, { blurStrength: val });
                                }}
                                onBlur={(e) => {
                                  const val = Number((e.target as HTMLInputElement).value);
                                  setBlurDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[selectedGroup.id];
                                    return next;
                                  });
                                  void window.kapsul.groups.update(selectedGroup.id, { blurStrength: val });
                                }}
                              />
                            </div>
                          )}
                        </div>

                        {/* Section 4: Frame & Shape */}
                        <div className="desk-panel-section">
                          <div className="desk-section-kicker">{ui.sectionFrameShape}</div>
                          <div className="slider-row">
                            <div className="meter-label">
                              <span>{ui.cornerRadiusLabel}</span>
                              <strong className="mono">
                                {radiusDrafts[selectedGroup.id] ?? selectedAppearance.cornerRadius}px
                              </strong>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={24}
                              step={2}
                              value={radiusDrafts[selectedGroup.id] ?? selectedAppearance.cornerRadius}
                              style={{ width: '100%', accentColor: 'var(--ink-primary)' }}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                const gid = selectedGroup.id;
                                setRadiusDrafts((prev) => ({ ...prev, [gid]: val }));
                                setState((prev) => ({
                                  ...prev,
                                  groups: prev.groups.map((g) => (g.id === gid ? { ...g, cornerRadius: val } : g)),
                                }));
                              }}
                              onPointerUp={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setRadiusDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { cornerRadius: val });
                              }}
                              onKeyUp={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setRadiusDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { cornerRadius: val });
                              }}
                              onBlur={(e) => {
                                const val = Number((e.target as HTMLInputElement).value);
                                setRadiusDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[selectedGroup.id];
                                  return next;
                                });
                                void window.kapsul.groups.update(selectedGroup.id, { cornerRadius: val });
                              }}
                            />
                          </div>

                          <div className="desk-two-col">
                            <div className="field-label">
                              <span>{ui.borderStyleLabel}</span>
                              <div className="desk-seg-group">
                                {(
                                  [
                                    ['subtle', ui.borderSubtle],
                                    ['accent', ui.borderAccent],
                                    ['none', ui.borderNone],
                                  ] as Array<[DesktopGroupBorderStyle, string]>
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    type="button"
                                    className={selectedAppearance.borderStyle === val ? 'active' : ''}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        borderStyle: val,
                                      })
                                    }
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="field-label">
                              <span>{ui.shadowStyleLabel}</span>
                              <div className="desk-seg-group">
                                {(
                                  [
                                    ['soft', ui.shadowSoft],
                                    ['deep', ui.shadowDeep],
                                    ['none', ui.shadowNone],
                                  ] as Array<[DesktopGroupShadowStyle, string]>
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    type="button"
                                    className={selectedAppearance.shadowStyle === val ? 'active' : ''}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        shadowStyle: val,
                                      })
                                    }
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Apply to All & Reset Actions */}
                        <div className="desk-style-footer">
                          {state.groups.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ flex: 1 }}
                              disabled={busy}
                              onClick={() => void handleApplyStyleToAll(selectedGroup.id)}
                            >
                              <Paintbrush size={12} />
                              <span>{ui.applyStyleAllBtn}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void handleResetGroupStyle(selectedGroup.id)}
                          >
                            <RotateCcw size={12} />
                            <span>{ui.resetStyleBtn}</span>
                          </button>
                        </div>
                      </div>
                    ) : groupSubTab === 'layout' ? (
                      <div className="desk-style-stack">
                        {/* Section 1: Header Bar */}
                        <div className="desk-panel-section">
                          <div className="desk-section-kicker">{ui.sectionHeaderBar}</div>

                          <div className="field-label">
                            <span>{ui.headerStyleLabel}</span>
                            <div className="desk-seg-group">
                              {(
                                [
                                  ['bar', ui.headerBar],
                                  ['minimal', ui.headerMinimal],
                                  ['auto-hide', ui.headerAutoHide],
                                ] as Array<[DesktopGroupHeaderStyle, string]>
                              ).map(([val, label]) => (
                                <button
                                  key={val}
                                  type="button"
                                  className={selectedAppearance.headerStyle === val ? 'active' : ''}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, {
                                      headerStyle: val,
                                    })
                                  }
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="desk-two-col">
                            <div className="field-label">
                              <span>{ui.titleAlignLabel}</span>
                              <div className="desk-seg-group">
                                <button
                                  type="button"
                                  className={selectedAppearance.titleAlign === 'left' ? 'active' : ''}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, {
                                      titleAlign: 'left',
                                    })
                                  }
                                >
                                  <AlignLeft size={11.5} />
                                  <span>{ui.alignLeft}</span>
                                </button>
                                <button
                                  type="button"
                                  className={selectedAppearance.titleAlign === 'center' ? 'active' : ''}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, {
                                      titleAlign: 'center',
                                    })
                                  }
                                >
                                  <AlignCenter size={11.5} />
                                  <span>{ui.alignCenter}</span>
                                </button>
                              </div>
                            </div>

                            <div className="field-label">
                              <span>{ui.showItemCountLabel}</span>
                              <div className="desk-v2-switch-row" style={{ marginTop: 2, minHeight: 28 }}>
                                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                                  {selectedAppearance.showItemCount ? ui.activeLabel : ui.inactiveLabel}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={selectedAppearance.showItemCount}
                                  className={`toggle-switch ${selectedAppearance.showItemCount ? 'on' : ''}`}
                                  onClick={() =>
                                    void window.kapsul.groups.update(selectedGroup.id, {
                                      showItemCount: !selectedAppearance.showItemCount,
                                    })
                                  }
                                >
                                  <span className="toggle-switch-thumb" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {(!selectedGroup.kind || selectedGroup.kind === 'files') && (
                            <div className="field-label">
                              <span>{ui.headerIconLabel}</span>
                              <div className="desk-icon-picker-row">
                                {DESKTOP_GROUP_HEADER_ICONS.map((iconId) => (
                                  <button
                                    key={iconId}
                                    type="button"
                                    className={`desk-icon-pick-btn ${selectedAppearance.headerIcon === iconId ? 'active' : ''}`}
                                    title={iconId === 'none' ? ui.iconNoneTitle : iconId}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        headerIcon: iconId,
                                      })
                                    }
                                  >
                                    {iconId === 'none' ? (
                                      <span style={{ fontSize: 11, opacity: 0.7 }}>—</span>
                                    ) : (
                                      <GroupHeaderIconGlyph
                                        icon={iconId}
                                        color={
                                          iconId === 'dot'
                                            ? selectedGroup.color
                                            : 'currentColor'
                                        }
                                        size={13}
                                      />
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Section 2: Content Display (File groups) */}
                        {(!selectedGroup.kind || selectedGroup.kind === 'files') && (
                          <div className="desk-panel-section">
                            <div className="desk-section-kicker">{ui.sectionContentDisplay}</div>

                            <div className="desk-two-col">
                              <div className="field-label">
                                <span>{ui.viewModeLabel}</span>
                                <div className="desk-seg-group">
                                  <button
                                    type="button"
                                    className={selectedAppearance.viewMode === 'grid' ? 'active' : ''}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        viewMode: 'grid',
                                      })
                                    }
                                  >
                                    <LayoutGrid size={11.5} />
                                    <span>{ui.viewGrid}</span>
                                  </button>
                                  <button
                                    type="button"
                                    className={selectedAppearance.viewMode === 'list' ? 'active' : ''}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        viewMode: 'list',
                                      })
                                    }
                                  >
                                    <List size={11.5} />
                                    <span>{ui.viewList}</span>
                                  </button>
                                </div>
                              </div>

                              <div className="field-label">
                                <span>{ui.iconSizeLabel}</span>
                                <div className="desk-seg-group">
                                  {(
                                    [
                                      ['sm', ui.sizeSm],
                                      ['md', ui.sizeMd],
                                      ['lg', ui.sizeLg],
                                    ] as Array<[DesktopGroupIconSize, string]>
                                  ).map(([val, label]) => (
                                    <button
                                      key={val}
                                      type="button"
                                      className={selectedAppearance.iconSize === val ? 'active' : ''}
                                      onClick={() =>
                                        void window.kapsul.groups.update(selectedGroup.id, {
                                          iconSize: val,
                                        })
                                      }
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>

                            {selectedAppearance.viewMode === 'grid' && (
                              <div className="field-label">
                                <span>{ui.labelLinesLabel}</span>
                                <div className="desk-seg-group">
                                  {(
                                    [
                                      [2, ui.lines2],
                                      [1, ui.lines1],
                                      [0, ui.lines0],
                                    ] as Array<[DesktopGroupLabelLines, string]>
                                  ).map(([val, label]) => (
                                    <button
                                      key={val}
                                      type="button"
                                      className={selectedAppearance.labelLines === val ? 'active' : ''}
                                      onClick={() =>
                                        void window.kapsul.groups.update(selectedGroup.id, {
                                          labelLines: val,
                                        })
                                      }
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="field-label">
                              <span>{ui.sortOrderLabel}</span>
                              <div className="desk-seg-group">
                                {(
                                  [
                                    ['manual', ui.sortManual],
                                    ['name-asc', ui.sortNameAsc],
                                    ['name-desc', ui.sortNameDesc],
                                    ['type', ui.sortType],
                                    ['recent', ui.sortRecent],
                                  ] as Array<[DesktopGroupSortOrder, string]>
                                ).map(([val, label]) => (
                                  <button
                                    key={val}
                                    type="button"
                                    className={selectedAppearance.sortOrder === val ? 'active' : ''}
                                    onClick={() =>
                                      void window.kapsul.groups.update(selectedGroup.id, {
                                        sortOrder: val,
                                      })
                                    }
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="desk-style-stack">
                        {/* Section 1: Visual Screen Snap Pad & Quick Size */}
                        <div className="desk-panel-section">
                          <div className="desk-section-head-row">
                            <span className="desk-section-kicker">{ui.quickSnapLabel}</span>
                            <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                              {Math.round(selectedGroup.width)} × {Math.round(selectedGroup.height)}
                            </span>
                          </div>

                          <div className="desk-snap-pad">
                            <button
                              type="button"
                              className="desk-snap-anchor pos-tl"
                              disabled={selectedGroup.locked}
                              onClick={() => void handleQuickSnap(selectedGroup, 'tl')}
                              title={ui.snapTL}
                            >
                              {ui.snapTL}
                            </button>
                            <button
                              type="button"
                              className="desk-snap-anchor pos-tr"
                              disabled={selectedGroup.locked}
                              onClick={() => void handleQuickSnap(selectedGroup, 'tr')}
                              title={ui.snapTR}
                            >
                              {ui.snapTR}
                            </button>
                            <button
                              type="button"
                              className="desk-snap-anchor pos-center"
                              disabled={selectedGroup.locked}
                              onClick={() => void handleQuickSnap(selectedGroup, 'center')}
                              title={ui.snapCenter}
                            >
                              {ui.snapCenter}
                            </button>
                            <button
                              type="button"
                              className="desk-snap-anchor pos-bl"
                              disabled={selectedGroup.locked}
                              onClick={() => void handleQuickSnap(selectedGroup, 'bl')}
                              title={ui.snapBL}
                            >
                              {ui.snapBL}
                            </button>
                            <button
                              type="button"
                              className="desk-snap-anchor pos-br"
                              disabled={selectedGroup.locked}
                              onClick={() => void handleQuickSnap(selectedGroup, 'br')}
                              title={ui.snapBR}
                            >
                              {ui.snapBR}
                            </button>
                          </div>

                          <div className="field-label">
                            <span>{ui.sizePresetsLabel}</span>
                            <div className="desk-seg-group">
                              <button
                                type="button"
                                disabled={selectedGroup.locked}
                                onClick={() => void handleQuickSize(selectedGroup, 'compact')}
                              >
                                {ui.sizeCompact}
                              </button>
                              <button
                                type="button"
                                disabled={selectedGroup.locked}
                                onClick={() => void handleQuickSize(selectedGroup, 'standard')}
                              >
                                {ui.sizeStandard}
                              </button>
                              <button
                                type="button"
                                disabled={selectedGroup.locked}
                                onClick={() => void handleQuickSize(selectedGroup, 'wide')}
                              >
                                {ui.sizeWide}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Section 2: Windows System Icons Picker (File groups) */}
                        {(!selectedGroup.kind || selectedGroup.kind === 'files') && !isSelectedLocked && (
                          <div className="desk-panel-section">
                            <div className="desk-section-head-row">
                              <span className="desk-section-kicker">{ui.sectionSystemIcons}</span>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
                                disabled={busy}
                                onClick={() => void handlePullSystemIcons(selectedGroup.id)}
                              >
                                <Monitor size={11} />
                                <span>{ui.pullAllSystemBtn}</span>
                              </button>
                            </div>
                            <div className="desk-sys-icon-grid">
                              {SYSTEM_ICON_DEFS.map((sysDef) => {
                                const inGroup = selectedGroup.items.some(
                                  (it) => it.storageMode === 'system' && it.systemIconId === sysDef.id
                                );
                                return (
                                  <button
                                    key={sysDef.id}
                                    type="button"
                                    className={`desk-sys-pill ${inGroup ? 'active' : ''}`}
                                    disabled={busy}
                                    onClick={() => void handleToggleSystemIcon(selectedGroup, sysDef.id)}
                                  >
                                    {inGroup ? <Check size={11} /> : <Plus size={11} />}
                                    <span>{sysDef.labels[lang]}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Section 3: Selected Group Contents / Widget Summary */}
                        <div className="desk-panel-section">
                          {selectedGroup.kind === 'todo' ? (
                            <>
                              <div className="desk-section-head-row">
                                <span className="desk-section-kicker">{ui.todoWidgetLabel}</span>
                                <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                                  {selectedGroup.todoItems?.length ?? 0}
                                </span>
                              </div>
                              <div className="desk-locked-note">
                                <CheckSquare size={14} />
                                <span>{ui.todoWidgetDesc}</span>
                              </div>
                            </>
                          ) : selectedGroup.kind === 'weather' ? (
                            <>
                              <div className="desk-section-head-row">
                                <span className="desk-section-kicker">{ui.weatherWidgetLabel}</span>
                                <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                                  {selectedGroup.weatherConfig?.mode === 'manual' && selectedGroup.weatherConfig?.city
                                    ? selectedGroup.weatherConfig.city
                                    : ui.autoIp}
                                </span>
                              </div>
                              <div className="desk-locked-note">
                                <CloudSun size={14} />
                                <span>{ui.weatherWidgetDesc}</span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="desk-section-head-row">
                                <span className="desk-section-kicker">
                                  {ui.itemsInGroup} (
                                  {isSelectedLocked
                                    ? selectedGroup.hiddenItemCount ?? 0
                                    : selectedGroup.items.length}
                                  )
                                </span>
                                {!isSelectedLocked && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
                                    disabled={busy}
                                    onClick={() => void handlePickAndAddFiles(selectedGroup.id)}
                                  >
                                    <FolderPlus size={11} />
                                    <span>{ui.addFilesBtn}</span>
                                  </button>
                                )}
                              </div>

                              {isSelectedLocked ? (
                                <div className="desk-locked-note" style={{ justifyContent: 'space-between' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <Shield size={14} />
                                    {ui.contentsLocked}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => openPwdModal({ mode: 'recover', group: selectedGroup })}
                                  >
                                    {ui.forgotPassword}
                                  </button>
                                </div>
                              ) : sortedSelectedItems.length === 0 ? (
                                <div className="desk-locked-note">
                                  <span>{ui.emptyGroupDragHint}</span>
                                </div>
                              ) : (
                                <div className="desk-item-chip-list">
                                  {sortedSelectedItems.map((item) => (
                                    <div className="desk-item-chip" key={item.id} title={item.name}>
                                      <DesktopItemIcon
                                        iconUrl={
                                          (item.currentPath && chipIcons[item.currentPath]) ||
                                          (item.originalPath && chipIcons[item.originalPath]) ||
                                          undefined
                                        }
                                        name={item.name}
                                        parsingPath={item.currentPath || item.originalPath}
                                        systemIconId={item.systemIconId}
                                        isSystemIcon={item.storageMode === 'system'}
                                        isDirectory={item.isDirectory}
                                        size={15}
                                      />
                                      <span className="desk-item-chip-name">{item.name}</span>
                                      <button
                                        type="button"
                                        className="desk-item-chip-rm"
                                        title={ui.returnToDesktop}
                                        onClick={() =>
                                          void window.kapsul.groups.removeItem(selectedGroup.id, item.id)
                                        }
                                      >
                                        <RotateCcw size={10} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )
          )}

          {inspectorTab === 'layouts' && (
            <div className="desk-inspector-body">
              <div className="desk-v2-section">
                <div className="desk-v2-section-head">
                  <span>{ui.templatesHeading}</span>
                </div>
                <div className="desk-v2-tpl-grid">
                  {DESKTOP_GROUP_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="desk-v2-tpl-card"
                      disabled={busy}
                      onMouseEnter={() => setHoverTemplateId(tpl.id)}
                      onMouseLeave={() => setHoverTemplateId(null)}
                      onClick={() => void handleApplyTemplate(tpl.id)}
                      title={getGroupTemplateTagline(tpl, lang)}
                    >
                      <span className="desk-tpl-mini" aria-hidden="true">
                        {tpl.groups.map((g, idx) => (
                          <span
                            key={`${tpl.id}-${idx}`}
                            style={{
                              left: `${g.xPct}%`,
                              top: `${g.yPct}%`,
                              width: `${g.wPct}%`,
                              height: `${g.hPct}%`,
                              borderColor: g.color,
                            }}
                          />
                        ))}
                      </span>
                      <span className="desk-v2-tpl-name">{getGroupTemplateName(tpl, lang)}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="desk-v2-switch-row">
                <span className="desk-v2-switch-label">{t('groupsAutoPopulateOpt')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoPopulate}
                  className={`toggle-switch ${autoPopulate ? 'on' : ''}`}
                  onClick={() => setAutoPopulate((v) => !v)}
                >
                  <span className="toggle-switch-thumb" />
                </button>
              </div>

              <div className="desk-v2-section">
                <div className="desk-v2-section-head">
                  <span>{ui.myProfiles}</span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {state.groups.some((g) => !g.passwordProtected) && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                        disabled={busy}
                        onClick={() => openCustomProfileModal(true)}
                      >
                        <Save size={11} />
                        <span>{ui.saveCurrent}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                      disabled={busy}
                      onClick={() => openCustomProfileModal(false)}
                    >
                      <BookmarkPlus size={11} />
                      <span>{ui.newProfile}</span>
                    </button>
                  </div>
                </div>

                {customProfiles.length === 0 ? (
                  <div className="desk-locked-note">{ui.noSavedProfiles}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {customProfiles.map((prof) => (
                      <div key={prof.id} className="desk-profile-row">
                        <button
                          type="button"
                          className="desk-profile-name"
                          disabled={busy}
                          onClick={() => void handleApplyCustomProfile(prof.id)}
                          title={`${prof.name} (${prof.groups.length})`}
                        >
                          <span>{prof.name}</span>
                        </button>
                        <span className="nav-badge mono">{prof.groups.length}</span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 24, height: 24 }}
                          title={ui.deleteProfileTitle}
                          onClick={() => void handleDeleteCustomProfile(prof.id, prof.name)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {inspectorTab === 'options' && (
            <div className="desk-inspector-body">
              <div className="desk-guard-block">
                <div className="desk-guard-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <MousePointerClick size={13} />
                    {ui.desktopRightClick}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.desktopContextMenuEnabled}
                    className={`toggle-switch ${settings.desktopContextMenuEnabled ? 'on' : ''}`}
                    onClick={() =>
                      void onUpdateSettings({
                        desktopContextMenuEnabled: !settings.desktopContextMenuEnabled,
                      })
                    }
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>
                <p className="desk-guard-desc">{ui.desktopRightClickDesc}</p>
              </div>

              <div className="desk-guard-block">
                <div className="desk-guard-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <Grid2x2 size={13} />
                    {ui.snapToGrid}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.desktopGroupsGridSnap !== false}
                    className={`toggle-switch ${settings.desktopGroupsGridSnap !== false ? 'on' : ''}`}
                    onClick={() =>
                      void onUpdateSettings({
                        desktopGroupsGridSnap: settings.desktopGroupsGridSnap === false,
                      })
                    }
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>
                <p className="desk-guard-desc">{ui.snapToGridDesc}</p>
              </div>

              <div className="desk-guard-block">
                <div className="desk-guard-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                    <Sparkles size={13} />
                    {t('groupsAutoPopulateOpt')}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPopulate}
                    className={`toggle-switch ${autoPopulate ? 'on' : ''}`}
                    onClick={() => setAutoPopulate((v) => !v)}
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>
                <p className="desk-guard-desc">{ui.autoPopulateDesc}</p>
              </div>

              {totalVaulted > 0 && (
                <div className="desk-guard-block">
                  <div className="desk-guard-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <RotateCcw size={13} />
                      {t('groupsRestoreAllBtn')}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => void handleRestoreAll()}
                    >
                      <span>{totalVaulted}</span>
                    </button>
                  </div>
                  <p className="desk-guard-desc">{ui.restoreAllDesc}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Portal-Centered Password & Recovery Dialog */}
      {pwdModal &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setPwdModal(null)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={ui.groupPasswordAria}
              style={{ maxWidth: 440 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                <Lock size={16} color="var(--ink-primary)" />
                <h3 style={{ margin: 0, fontSize: 15 }}>
                  {pwdModal.mode === 'show-recovery-key'
                    ? ui.modalSaveRecoveryKey
                    : pwdModal.mode === 'create-private'
                      ? ui.modalCreatePrivate
                      : pwdModal.mode === 'unlock'
                        ? ui.modalUnlockTitle(pwdModal.group.title)
                        : pwdModal.mode === 'recover'
                          ? ui.modalRecoverTitle(pwdModal.group.title)
                          : pwdModal.mode === 'remove'
                            ? ui.modalRemovePwdTitle(pwdModal.group.title)
                            : ui.modalProtectTitle(pwdModal.group.title)}
                </h3>
              </div>

              {pwdModal.mode === 'show-recovery-key' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    {ui.recoveryKeyNotice(pwdModal.title)}
                  </p>
                  <div className="recovery-key-box">
                    <code className="mono">{pwdModal.recoveryKey}</code>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(pwdModal.recoveryKey);
                        setCopiedRecoveryKey(true);
                      }}
                    >
                      {copiedRecoveryKey ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedRecoveryKey ? ui.copied : ui.copy}</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setPwdModal(null)}>
                      {ui.iSavedIt}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {pwdModal.mode === 'create-private' && (
                    <input
                      className="text-input"
                      placeholder={ui.groupNamePlaceholder}
                      value={modalTitle}
                      maxLength={48}
                      onChange={(e) => setModalTitle(e.target.value)}
                    />
                  )}

                  {(pwdModal.mode === 'unlock' ||
                    pwdModal.mode === 'remove' ||
                    (pwdModal.mode === 'set' && pwdModal.group.passwordProtected)) && (
                    <input
                      type="password"
                      className="text-input"
                      autoFocus
                      placeholder={ui.currentPasswordPlaceholder}
                      value={modalCurrentPwd}
                      onChange={(e) => setModalCurrentPwd(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && pwdModal.mode !== 'set') void handleSubmitPwdModal();
                      }}
                    />
                  )}

                  {pwdModal.mode === 'unlock' && (
                    <button
                      type="button"
                      className="tour-skip-link"
                      style={{ alignSelf: 'flex-start', padding: 0 }}
                      onClick={() => openPwdModal({ mode: 'recover', group: pwdModal.group })}
                    >
                      {ui.forgotPassword}
                    </button>
                  )}

                  {(pwdModal.mode === 'create-private' || pwdModal.mode === 'set') && (
                    <>
                      <input
                        type="password"
                        className="text-input"
                        autoFocus={pwdModal.mode === 'create-private' || !pwdModal.group.passwordProtected}
                        placeholder={ui.passwordMin3Placeholder}
                        value={modalNewPwd}
                        onChange={(e) => setModalNewPwd(e.target.value)}
                      />
                      <div className="recovery-setup-block">
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                          {ui.securityQuestionHeading}
                        </span>
                        <select
                          className="text-input"
                          value={modalSecQuestion}
                          onChange={(e) => setModalSecQuestion(e.target.value)}
                        >
                          {PRESET_SECURITY_QUESTIONS[lang].map((q) => (
                            <option key={q} value={q}>
                              {q}
                            </option>
                          ))}
                        </select>
                        <input
                          className="text-input"
                          placeholder={ui.securityAnswerOptPlaceholder}
                          value={modalSecAnswer}
                          onChange={(e) => setModalSecAnswer(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSubmitPwdModal();
                          }}
                        />
                      </div>
                    </>
                  )}

                  {pwdModal.mode === 'recover' && (
                    pwdModal.group.hasRecovery ? (
                      <>
                        <div className="segmented">
                          <button
                            type="button"
                            className={recoverMethod === 'recovery-key' ? 'active' : ''}
                            onClick={() => {
                              setRecoverMethod('recovery-key');
                              setRecoverSecret('');
                              setModalError(null);
                            }}
                          >
                            {ui.recoveryKeyTab}
                          </button>
                          {pwdModal.group.securityQuestion && (
                            <button
                              type="button"
                              className={recoverMethod === 'security-question' ? 'active' : ''}
                              onClick={() => {
                                setRecoverMethod('security-question');
                                setRecoverSecret('');
                                setModalError(null);
                              }}
                            >
                              {ui.securityQuestionTab}
                            </button>
                          )}
                        </div>
                        {recoverMethod === 'security-question' && pwdModal.group.securityQuestion && (
                          <div style={{ fontSize: 12.5, color: 'var(--ink-primary)', fontWeight: 500 }}>
                            {pwdModal.group.securityQuestion}
                          </div>
                        )}
                        <input
                          className={`text-input ${recoverMethod === 'recovery-key' ? 'mono' : ''}`}
                          autoFocus
                          placeholder={
                            recoverMethod === 'recovery-key'
                              ? 'KPS-XXXX-XXXX-XXXX'
                              : ui.securityAnswerPlaceholder
                          }
                          value={recoverSecret}
                          onChange={(e) => setRecoverSecret(e.target.value)}
                        />
                        <input
                          type="password"
                          className="text-input"
                          placeholder={ui.newPasswordMin3Placeholder}
                          value={modalNewPwd}
                          onChange={(e) => setModalNewPwd(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSubmitPwdModal();
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                          {ui.legacyRecoverDesc(pwdModal.group.title)}
                        </p>
                        <input
                          className="text-input"
                          autoFocus
                          placeholder={pwdModal.group.title}
                          value={legacyConfirmName}
                          onChange={(e) => setLegacyConfirmName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSubmitPwdModal();
                          }}
                        />
                      </>
                    )
                  )}

                  {modalError && (
                    <div style={{ fontSize: 12, color: 'var(--status-danger)' }}>{modalError}</div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                    <button type="button" className="btn btn-sm" onClick={() => setPwdModal(null)}>
                      {ui.cancel}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => void handleSubmitPwdModal()}
                    >
                      {pwdModal.mode === 'unlock'
                        ? ui.unlock
                        : pwdModal.mode === 'recover'
                          ? pwdModal.group.hasRecovery
                            ? ui.resetPasswordBtn
                            : ui.removeLockRestoreBtn
                          : pwdModal.mode === 'remove'
                            ? ui.remove
                            : ui.save}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Custom Desktop Layout Profile Builder Modal */}
      {profileModalOpen &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setProfileModalOpen(false)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={ui.customProfileAria}
              style={{ maxWidth: 620 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>
                  {ui.createCustomProfileTitle}
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={profileBuilderSlots.length >= 6}
                  onClick={() => {
                    const idx = profileBuilderSlots.length;
                    setProfileBuilderSlots((prev) => [
                      ...prev,
                      {
                        title: ui.defaultGroupN(idx + 1),
                        kind: 'files',
                        color: DESKTOP_GROUP_COLORS[idx % DESKTOP_GROUP_COLORS.length],
                        bgOpacity: 0.72,
                        xPct: (idx % 2) * 34 + 2,
                        yPct: Math.floor(idx / 2) * 46 + 4,
                        wPct: 30,
                        hPct: 42,
                        matchGroups: [],
                      },
                    ]);
                  }}
                >
                  <Plus size={12} />
                  {ui.addGroupBtn}
                </button>
              </div>

              <label className="field-label" style={{ marginBottom: 12 }}>
                <span>{ui.profileNameLabel}</span>
                <input
                  className="text-input"
                  value={profileNameDraft}
                  maxLength={48}
                  onChange={(e) => setProfileNameDraft(e.target.value)}
                  placeholder={ui.profileNamePlaceholder}
                />
              </label>

              <div className="profile-builder-list">
                {profileBuilderSlots.map((slot, idx) => (
                  <div key={idx} className="profile-builder-row">
                    <div className="profile-builder-top">
                      <input
                        className="text-input"
                        style={{ flex: 1 }}
                        value={slot.title}
                        maxLength={48}
                        onChange={(e) =>
                          setProfileBuilderSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, title: e.target.value } : s))
                          )
                        }
                      />
                      <select
                        className="text-input"
                        style={{ width: 132 }}
                        value={slot.kind ?? 'files'}
                        onChange={(e) => {
                          const nextKind = e.target.value as DesktopGroupKind;
                          setProfileBuilderSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, kind: nextKind } : s))
                          );
                        }}
                      >
                        <option value="files">{ui.kindFilesApps}</option>
                        <option
                          value="todo"
                          disabled={profileBuilderSlots.some((s, i) => i !== idx && s.kind === 'todo')}
                        >
                          {ui.kindTodo}
                        </option>
                        <option
                          value="weather"
                          disabled={profileBuilderSlots.some((s, i) => i !== idx && s.kind === 'weather')}
                        >
                          {ui.kindWeather}
                        </option>
                      </select>
                      <input
                        type="color"
                        value={slot.color}
                        style={{ width: 28, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
                        onChange={(e) =>
                          setProfileBuilderSlots((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, color: e.target.value } : s))
                          )
                        }
                      />
                      <button
                        type="button"
                        className={`icon-btn ${slot.locked ? 'active' : ''}`}
                        onClick={() =>
                          setProfileBuilderSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, locked: s.locked ? undefined : true } : s
                            )
                          )
                        }
                        title={slot.locked ? ui.pinned : ui.pin}
                      >
                        {slot.locked ? <Pin size={13} /> : <PinOff size={13} />}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={profileBuilderSlots.length <= 1}
                        onClick={() =>
                          setProfileBuilderSlots((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title={ui.remove}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {(!slot.kind || slot.kind === 'files') && (
                      <div className="profile-cat-chips">
                        {PROFILE_CATEGORY_OPTIONS.map((cat) => {
                          const active = slot.matchGroups.includes(cat.id);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              className={`profile-cat-chip ${active ? 'active' : ''}`}
                              onClick={() =>
                                setProfileBuilderSlots((prev) =>
                                  prev.map((s, i) => {
                                    if (i !== idx) return s;
                                    const next = active
                                      ? s.matchGroups.filter((m) => m !== cat.id)
                                      : [...s.matchGroups, cat.id];
                                    return { ...s, matchGroups: next };
                                  })
                                )
                              }
                            >
                              {cat.labels[lang]}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="modal-actions" style={{ marginTop: 14 }}>
                <button type="button" className="btn btn-sm" onClick={() => setProfileModalOpen(false)}>
                  {ui.cancel}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!profileNameDraft.trim() || profileBuilderSlots.length === 0 || busy}
                  onClick={() => void handleSaveCustomProfile()}
                >
                  <Save size={12} />
                  {ui.saveProfileBtn}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
