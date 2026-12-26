import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AppWindow,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  CloudSun,
  Copy,
  ExternalLink,
  Folder,
  FolderOpen,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Monitor,
  Paintbrush,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { TodoWidgetBody, WeatherWidgetBody } from './DesktopGroupWidgets';
import { GroupHeaderIconGlyph } from './GroupHeaderIconGlyph';
import { SystemIconGlyph } from './SystemIconGlyph';
import { getLocaleTag } from '../i18n/localeTag';
import type {
  ActiveWallpaperInfo,
  AppLanguage,
  DesktopGroupItem,
  DesktopGroupLabelLines,
  DesktopGroupRect,
  DesktopGroupSortOrder,
  DesktopGroupSurfaceTheme,
  DesktopGroupWindow,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS } from '@shared/groupTemplates';
import {
  parseHexRgb,
  resolveGroupAppearance,
  rgbaFromHex,
  sortDesktopGroupItems,
} from '@shared/groupAppearance';
import {
  LAYOUT_EDGE_MARGIN,
  LAYOUT_GRID_SIZE,
  resolveGroupDragPosition,
  resolveGroupResize,
} from '@shared/groupLayoutEngine';

const HEADER_HEIGHT = 36;
const MIN_WIDTH = 220;
const MIN_HEIGHT = 150;
const COLLAPSE_ANIM_MS = 220;
const ITEM_DRAG_THRESHOLD_PX = 6;

const UI: Record<
  AppLanguage,
  {
    defaultSecQuestion: string;
    incorrectPassword: string;
    couldNotSavePassword: string;
    groupNameMismatch: string;
    verificationFailed: string;
    passwordLocked: string;
    privateVaultUnlocked: string;
    lockPrivateGroupTitle: string;
    colorAndOpacity: string;
    unpinPosSize: string;
    pinPosSize: string;
    expandGroupTitle: string;
    collapseToHeaderTitle: string;
    chooseAnyColor: string;
    opacity: string;
    toggleSmoothBlur: string;
    managePasswordTitle: string;
    protectWithPasswordTitle: string;
    deleteGroupRestoreTitle: string;
    currentPassword: string;
    newPasswordMin3: string;
    setPasswordMin3: string;
    secAnswerOptional: string;
    remove: string;
    save: string;
    removeLock: string;
    cancel: string;
    saveRecoveryKeyPrompt: string;
    copy: string;
    passwordRecovery: string;
    keyTab: string;
    questionTab: string;
    secAnswerPlaceholder: string;
    newPasswordPlaceholder: string;
    legacyResetPrompt: (title: string) => string;
    reset: string;
    back: string;
    protectedHiddenItems: (count: number) => string;
    enterPasswordPlaceholder: string;
    unlock: string;
    forgotPassword: string;
    dropIntoSlot1: string;
    dropAtSlot: (pos: number) => string;
    dropHereSlot: string;
    dropToDesktop: string;
    emptyDropHint: string;
    resizeTitle: string;
    ctxCustomize: string;
    ctxRefreshIcons: string;
    ctxRenameGroup: string;
    ctxLockPrivateGroup: string;
    ctxProtectWithPassword: string;
    ctxRemovePassword: string;
    ctxPullSystemIcons: string;
    ctxUnpinPosition: string;
    ctxPinPosition: string;
    ctxExpandGroup: string;
    ctxCollapseToHeader: string;
    ctxRemoveGroupRestore: string;
    ctxOpen: string;
    ctxShowInFolder: string;
    ctxReturnToDesktop: string;
    ctxRemoveFromGroup: string;
    themeDark: string;
    themeLight: string;
    themeTinted: string;
    viewGrid: string;
    viewList: string;
    labelsOff: string;
    sortLabels: Record<DesktopGroupSortOrder, string>;
    ctxSwitchToList: string;
    ctxSwitchToGrid: string;
    ctxApplyStyleAll: string;
  }
> = {
  tr: {
    defaultSecQuestion: 'İlk evcil hayvanının adı nedir?',
    incorrectPassword: 'Şifre hatalı.',
    couldNotSavePassword: 'Şifre kaydedilemedi.',
    groupNameMismatch: 'Grup adı eşleşmiyor.',
    verificationFailed: 'Doğrulama başarısız.',
    passwordLocked: 'Şifre ile kilitli',
    privateVaultUnlocked: 'Gizli grup açık',
    lockPrivateGroupTitle: 'Gizli grubu kilitle',
    colorAndOpacity: 'Renk ve Şeffaflık',
    unpinPosSize: 'Konum sabitlemeyi kaldır',
    pinPosSize: 'Konum ve boyutu sabitle',
    expandGroupTitle: 'Pencereyi aç',
    collapseToHeaderTitle: 'Başlığa katla',
    chooseAnyColor: 'İstediğin rengi seç',
    opacity: 'Şeffaflık',
    toggleSmoothBlur: 'Yumuşak bulanıklığı aç/kapat',
    managePasswordTitle: 'Şifreyi yönet',
    protectWithPasswordTitle: 'Şifre ekle',
    deleteGroupRestoreTitle: 'Grubu sil (tüm ikonlar masaüstüne geri döner)',
    currentPassword: 'Mevcut şifre',
    newPasswordMin3: 'Yeni şifre (en az 3)',
    setPasswordMin3: 'Şifre belirle (en az 3)',
    secAnswerOptional: 'Güvenlik sorusu cevabı (opsiyonel)',
    remove: 'Kaldır',
    save: 'Kaydet',
    removeLock: 'Şifreyi Kaldır',
    cancel: 'İptal',
    saveRecoveryKeyPrompt: 'Kurtarma anahtarını kaydet:',
    copy: 'Kopyala',
    passwordRecovery: 'Şifre Kurtarma',
    keyTab: 'Anahtar',
    questionTab: 'Soru',
    secAnswerPlaceholder: 'Cevap',
    newPasswordPlaceholder: 'Yeni şifre',
    legacyResetPrompt: (title) => `Kilidi sıfırlamak için "${title}" yaz:`,
    reset: 'Sıfırla',
    back: 'Geri',
    protectedHiddenItems: (n) => `Şifre korumalı · ${n} gizli öğe`,
    enterPasswordPlaceholder: 'Şifreyi gir...',
    unlock: 'Aç',
    forgotPassword: 'Şifremi unuttum?',
    dropIntoSlot1: '1. sıraya eklemek için bırak',
    dropAtSlot: (pos) => `${pos}. sıraya yerleştirmek için bırak`,
    dropHereSlot: 'Buraya bırak',
    dropToDesktop: 'Masaüstüne bırak',
    emptyDropHint: 'Uygulama, dosya veya klasör sürükleyip bırak',
    resizeTitle: 'Boyutlandır',
    ctxCustomize: 'Özelleştir',
    ctxRefreshIcons: 'Yenile',
    ctxRenameGroup: 'İsimlendir',
    ctxLockPrivateGroup: 'Gizli Grubu Kilitle',
    ctxProtectWithPassword: 'Şifre Ekle',
    ctxRemovePassword: 'Şifreyi Kaldır',
    ctxPullSystemIcons: 'Sistem İkonlarını Buraya Al',
    ctxUnpinPosition: 'Konum Sabitlemeyi Kaldır',
    ctxPinPosition: 'Konumu Sabitle',
    ctxExpandGroup: 'Pencereyi Aç',
    ctxCollapseToHeader: 'Başlığa Katla',
    ctxRemoveGroupRestore: 'Grubu Kaldır (İkonları Geri Koy)',
    ctxOpen: 'Aç',
    ctxShowInFolder: 'Klasörde Göster',
    ctxReturnToDesktop: 'Masaüstüne Geri Koy',
    ctxRemoveFromGroup: 'Gruptan Kaldır',
    themeDark: 'Koyu',
    themeLight: 'Açık',
    themeTinted: 'Renkli',
    viewGrid: 'Izgara',
    viewList: 'Liste',
    labelsOff: 'Gizli',
    sortLabels: {
      manual: 'Manuel',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Tür',
      recent: 'Yeni',
    },
    ctxSwitchToList: 'Liste Görünümüne Geç',
    ctxSwitchToGrid: 'Izgara Görünümüne Geç',
    ctxApplyStyleAll: 'Stili Tüm Gruplara Uygula',
  },
  en: {
    defaultSecQuestion: 'What was the name of your first pet?',
    incorrectPassword: 'Incorrect password.',
    couldNotSavePassword: 'Could not save password.',
    groupNameMismatch: 'Group name does not match.',
    verificationFailed: 'Verification failed.',
    passwordLocked: 'Password locked',
    privateVaultUnlocked: 'Private vault unlocked',
    lockPrivateGroupTitle: 'Lock private group',
    colorAndOpacity: 'Color & Opacity',
    unpinPosSize: 'Unpin position & size',
    pinPosSize: 'Pin position & size',
    expandGroupTitle: 'Expand group',
    collapseToHeaderTitle: 'Collapse to header',
    chooseAnyColor: 'Choose any color',
    opacity: 'Opacity',
    toggleSmoothBlur: 'Toggle smooth blur',
    managePasswordTitle: 'Manage password',
    protectWithPasswordTitle: 'Protect with password',
    deleteGroupRestoreTitle: 'Delete group (restores all icons to Desktop)',
    currentPassword: 'Current password',
    newPasswordMin3: 'New password (min 3)',
    setPasswordMin3: 'Set password (min 3)',
    secAnswerOptional: 'Security answer (optional)',
    remove: 'Remove',
    save: 'Save',
    removeLock: 'Remove Lock',
    cancel: 'Cancel',
    saveRecoveryKeyPrompt: 'Save your recovery key:',
    copy: 'Copy',
    passwordRecovery: 'Password Recovery',
    keyTab: 'Key',
    questionTab: 'Question',
    secAnswerPlaceholder: 'Security answer',
    newPasswordPlaceholder: 'New password',
    legacyResetPrompt: (title) => `Type "${title}" to unlock & restore items:`,
    reset: 'Reset',
    back: 'Back',
    protectedHiddenItems: (n) => `Protected · ${n} hidden item${n === 1 ? '' : 's'}`,
    enterPasswordPlaceholder: 'Enter password...',
    unlock: 'Unlock',
    forgotPassword: 'Forgot password?',
    dropIntoSlot1: 'Drop to add into slot #1',
    dropAtSlot: (pos) => `Drop to place in slot #${pos}`,
    dropHereSlot: 'Drop here',
    dropToDesktop: 'Return to Desktop',
    emptyDropHint: 'Drag apps, files or folders here',
    resizeTitle: 'Resize',
    ctxCustomize: 'Customize',
    ctxRefreshIcons: 'Refresh Icons',
    ctxRenameGroup: 'Rename Group',
    ctxLockPrivateGroup: 'Lock Private Group',
    ctxProtectWithPassword: 'Protect with Password',
    ctxRemovePassword: 'Remove Password',
    ctxPullSystemIcons: 'Pull System Icons Here',
    ctxUnpinPosition: 'Unpin Position',
    ctxPinPosition: 'Pin Position',
    ctxExpandGroup: 'Expand Group',
    ctxCollapseToHeader: 'Collapse to Header',
    ctxRemoveGroupRestore: 'Remove Group (Restore Icons)',
    ctxOpen: 'Open',
    ctxShowInFolder: 'Show in Folder',
    ctxReturnToDesktop: 'Return to Desktop',
    ctxRemoveFromGroup: 'Remove from Group',
    themeDark: 'Dark',
    themeLight: 'Light',
    themeTinted: 'Tinted',
    viewGrid: 'Grid',
    viewList: 'List',
    labelsOff: 'Off',
    sortLabels: {
      manual: 'Manual',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Type',
      recent: 'New',
    },
    ctxSwitchToList: 'Switch to List View',
    ctxSwitchToGrid: 'Switch to Grid View',
    ctxApplyStyleAll: 'Apply Style to All Groups',
  },
  de: {
    defaultSecQuestion: 'Wie hieß dein erstes Haustier?',
    incorrectPassword: 'Falsches Passwort.',
    couldNotSavePassword: 'Passwort konnte nicht gespeichert werden.',
    groupNameMismatch: 'Gruppenname stimmt nicht überein.',
    verificationFailed: 'Überprüfung fehlgeschlagen.',
    passwordLocked: 'Mit Passwort gesperrt',
    privateVaultUnlocked: 'Privater Tresor entsperrt',
    lockPrivateGroupTitle: 'Private Gruppe sperren',
    colorAndOpacity: 'Farbe & Deckkraft',
    unpinPosSize: 'Position & Größe lösen',
    pinPosSize: 'Position & Größe fixieren',
    expandGroupTitle: 'Gruppe erweitern',
    collapseToHeaderTitle: 'Auf Kopfzeile einklappen',
    chooseAnyColor: 'Beliebige Farbe wählen',
    opacity: 'Deckkraft',
    toggleSmoothBlur: 'Sanfte Unschärfe umschalten',
    managePasswordTitle: 'Passwort verwalten',
    protectWithPasswordTitle: 'Mit Passwort schützen',
    deleteGroupRestoreTitle: 'Gruppe löschen (alle Symbole kehren auf den Desktop zurück)',
    currentPassword: 'Aktuelles Passwort',
    newPasswordMin3: 'Neues Passwort (mind. 3)',
    setPasswordMin3: 'Passwort festlegen (mind. 3)',
    secAnswerOptional: 'Sicherheitsantwort (optional)',
    remove: 'Entfernen',
    save: 'Speichern',
    removeLock: 'Sperre entfernen',
    cancel: 'Abbrechen',
    saveRecoveryKeyPrompt: 'Wiederherstellungsschlüssel speichern:',
    copy: 'Kopieren',
    passwordRecovery: 'Passwortwiederherstellung',
    keyTab: 'Schlüssel',
    questionTab: 'Frage',
    secAnswerPlaceholder: 'Sicherheitsantwort',
    newPasswordPlaceholder: 'Neues Passwort',
    legacyResetPrompt: (title) => `Gib "${title}" ein, um zu entsperren & Elemente wiederherzustellen:`,
    reset: 'Zurücksetzen',
    back: 'Zurück',
    protectedHiddenItems: (n) => `Geschützt · ${n} verborgene${n === 1 ? 's Element' : ' Elemente'}`,
    enterPasswordPlaceholder: 'Passwort eingeben...',
    unlock: 'Entsperren',
    forgotPassword: 'Passwort vergessen?',
    dropIntoSlot1: 'Ablegen für Platz #1',
    dropAtSlot: (pos) => `Ablegen für Platz #${pos}`,
    dropHereSlot: 'Hier ablegen',
    dropToDesktop: 'Auf Desktop ablegen',
    emptyDropHint: 'Apps, Dateien oder Ordner hierher ziehen',
    resizeTitle: 'Größe ändern',
    ctxCustomize: 'Anpassen',
    ctxRefreshIcons: 'Symbole aktualisieren',
    ctxRenameGroup: 'Gruppe umbenennen',
    ctxLockPrivateGroup: 'Private Gruppe sperren',
    ctxProtectWithPassword: 'Mit Passwort schützen',
    ctxRemovePassword: 'Passwort entfernen',
    ctxPullSystemIcons: 'Systemsymbole hierher holen',
    ctxUnpinPosition: 'Position lösen',
    ctxPinPosition: 'Position fixieren',
    ctxExpandGroup: 'Gruppe erweitern',
    ctxCollapseToHeader: 'Auf Kopfzeile einklappen',
    ctxRemoveGroupRestore: 'Gruppe entfernen (Symbole wiederherstellen)',
    ctxOpen: 'Öffnen',
    ctxShowInFolder: 'Im Ordner anzeigen',
    ctxReturnToDesktop: 'Zurück auf den Desktop',
    ctxRemoveFromGroup: 'Aus Gruppe entfernen',
    themeDark: 'Dunkel',
    themeLight: 'Hell',
    themeTinted: 'Getönt',
    viewGrid: 'Raster',
    viewList: 'Liste',
    labelsOff: 'Aus',
    sortLabels: {
      manual: 'Manuell',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Typ',
      recent: 'Neu',
    },
    ctxSwitchToList: 'Zur Listenansicht wechseln',
    ctxSwitchToGrid: 'Zur Rasteransicht wechseln',
    ctxApplyStyleAll: 'Stil auf alle Gruppen anwenden',
  },
  es: {
    defaultSecQuestion: '¿Cómo se llamaba tu primera mascota?',
    incorrectPassword: 'Contraseña incorrecta.',
    couldNotSavePassword: 'No se pudo guardar la contraseña.',
    groupNameMismatch: 'El nombre del grupo no coincide.',
    verificationFailed: 'Error de verificación.',
    passwordLocked: 'Bloqueado con contraseña',
    privateVaultUnlocked: 'Bóveda privada desbloqueada',
    lockPrivateGroupTitle: 'Bloquear grupo privado',
    colorAndOpacity: 'Color y opacidad',
    unpinPosSize: 'Desfijar posición y tamaño',
    pinPosSize: 'Fijar posición y tamaño',
    expandGroupTitle: 'Expandir grupo',
    collapseToHeaderTitle: 'Contraer a la barra',
    chooseAnyColor: 'Elegir cualquier color',
    opacity: 'Opacidad',
    toggleSmoothBlur: 'Alternar desenfoque suave',
    managePasswordTitle: 'Gestionar contraseña',
    protectWithPasswordTitle: 'Proteger con contraseña',
    deleteGroupRestoreTitle: 'Eliminar grupo (devuelve todos los iconos al escritorio)',
    currentPassword: 'Contraseña actual',
    newPasswordMin3: 'Nueva contraseña (mín. 3)',
    setPasswordMin3: 'Definir contraseña (mín. 3)',
    secAnswerOptional: 'Respuesta de seguridad (opcional)',
    remove: 'Quitar',
    save: 'Guardar',
    removeLock: 'Quitar bloqueo',
    cancel: 'Cancelar',
    saveRecoveryKeyPrompt: 'Guarda tu clave de recuperación:',
    copy: 'Copiar',
    passwordRecovery: 'Recuperar contraseña',
    keyTab: 'Clave',
    questionTab: 'Pregunta',
    secAnswerPlaceholder: 'Respuesta de seguridad',
    newPasswordPlaceholder: 'Nueva contraseña',
    legacyResetPrompt: (title) => `Escribe "${title}" para desbloquear y restaurar elementos:`,
    reset: 'Restablecer',
    back: 'Volver',
    protectedHiddenItems: (n) => `Protegido · ${n} elemento${n === 1 ? '' : 's'} oculto${n === 1 ? '' : 's'}`,
    enterPasswordPlaceholder: 'Ingresa la contraseña...',
    unlock: 'Desbloquear',
    forgotPassword: '¿Olvidaste la contraseña?',
    dropIntoSlot1: 'Suelta para añadir en la posición #1',
    dropAtSlot: (pos) => `Suelta para colocar en la posición #${pos}`,
    dropHereSlot: 'Soltar aquí',
    dropToDesktop: 'Devolver al escritorio',
    emptyDropHint: 'Arrastra apps, archivos o carpetas aquí',
    resizeTitle: 'Redimensionar',
    ctxCustomize: 'Personalizar',
    ctxRefreshIcons: 'Actualizar iconos',
    ctxRenameGroup: 'Renombrar grupo',
    ctxLockPrivateGroup: 'Bloquear grupo privado',
    ctxProtectWithPassword: 'Proteger con contraseña',
    ctxRemovePassword: 'Quitar contraseña',
    ctxPullSystemIcons: 'Traer iconos del sistema aquí',
    ctxUnpinPosition: 'Desfijar posición',
    ctxPinPosition: 'Fijar posición',
    ctxExpandGroup: 'Expandir grupo',
    ctxCollapseToHeader: 'Contraer a la barra',
    ctxRemoveGroupRestore: 'Eliminar grupo (restaurar iconos)',
    ctxOpen: 'Abrir',
    ctxShowInFolder: 'Mostrar en carpeta',
    ctxReturnToDesktop: 'Devolver al escritorio',
    ctxRemoveFromGroup: 'Quitar del grupo',
    themeDark: 'Oscuro',
    themeLight: 'Claro',
    themeTinted: 'Tintado',
    viewGrid: 'Cuadrícula',
    viewList: 'Lista',
    labelsOff: 'Oculto',
    sortLabels: {
      manual: 'Manual',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Tipo',
      recent: 'Nuevo',
    },
    ctxSwitchToList: 'Cambiar a vista de lista',
    ctxSwitchToGrid: 'Cambiar a cuadrícula',
    ctxApplyStyleAll: 'Aplicar estilo a todos los grupos',
  },
  fr: {
    defaultSecQuestion: 'Quel était le nom de votre premier animal ?',
    incorrectPassword: 'Mot de passe incorrect.',
    couldNotSavePassword: "Impossible d'enregistrer le mot de passe.",
    groupNameMismatch: 'Le nom du groupe ne correspond pas.',
    verificationFailed: 'Échec de la vérification.',
    passwordLocked: 'Verrouillé par mot de passe',
    privateVaultUnlocked: 'Coffre privé déverrouillé',
    lockPrivateGroupTitle: 'Verrouiller le groupe privé',
    colorAndOpacity: 'Couleur et opacité',
    unpinPosSize: 'Détacher position et taille',
    pinPosSize: 'Épingler position et taille',
    expandGroupTitle: 'Développer le groupe',
    collapseToHeaderTitle: "Réduire à l'en-tête",
    chooseAnyColor: 'Choisir une couleur',
    opacity: 'Opacité',
    toggleSmoothBlur: 'Activer/désactiver le flou doux',
    managePasswordTitle: 'Gérer le mot de passe',
    protectWithPasswordTitle: 'Protéger par mot de passe',
    deleteGroupRestoreTitle: 'Supprimer le groupe (restaure les icônes sur le bureau)',
    currentPassword: 'Mot de passe actuel',
    newPasswordMin3: 'Nouveau mot de passe (min. 3)',
    setPasswordMin3: 'Définir un mot de passe (min. 3)',
    secAnswerOptional: 'Réponse de sécurité (facultatif)',
    remove: 'Retirer',
    save: 'Enregistrer',
    removeLock: 'Retirer le verrou',
    cancel: 'Annuler',
    saveRecoveryKeyPrompt: 'Enregistrez votre clé de récupération :',
    copy: 'Copier',
    passwordRecovery: 'Récupération du mot de passe',
    keyTab: 'Clé',
    questionTab: 'Question',
    secAnswerPlaceholder: 'Réponse de sécurité',
    newPasswordPlaceholder: 'Nouveau mot de passe',
    legacyResetPrompt: (title) => `Saisissez « ${title} » pour déverrouiller et restaurer les éléments :`,
    reset: 'Réinitialiser',
    back: 'Retour',
    protectedHiddenItems: (n) => `Protégé · ${n} élément${n > 1 ? 's' : ''} masqué${n > 1 ? 's' : ''}`,
    enterPasswordPlaceholder: 'Saisir le mot de passe...',
    unlock: 'Déverrouiller',
    forgotPassword: 'Mot de passe oublié ?',
    dropIntoSlot1: 'Déposer pour ajouter en position #1',
    dropAtSlot: (pos) => `Déposer en position #${pos}`,
    dropHereSlot: 'Déposer ici',
    dropToDesktop: 'Remettre sur le bureau',
    emptyDropHint: 'Glissez des applications, fichiers ou dossiers ici',
    resizeTitle: 'Redimensionner',
    ctxCustomize: 'Personnaliser',
    ctxRefreshIcons: 'Actualiser les icônes',
    ctxRenameGroup: 'Renommer le groupe',
    ctxLockPrivateGroup: 'Verrouiller le groupe privé',
    ctxProtectWithPassword: 'Protéger par mot de passe',
    ctxRemovePassword: 'Retirer le mot de passe',
    ctxPullSystemIcons: 'Importer les icônes système ici',
    ctxUnpinPosition: 'Détacher la position',
    ctxPinPosition: 'Épingler la position',
    ctxExpandGroup: 'Développer le groupe',
    ctxCollapseToHeader: "Réduire à l'en-tête",
    ctxRemoveGroupRestore: 'Supprimer le groupe (restaurer les icônes)',
    ctxOpen: 'Ouvrir',
    ctxShowInFolder: 'Afficher dans le dossier',
    ctxReturnToDesktop: 'Remettre sur le bureau',
    ctxRemoveFromGroup: 'Retirer du groupe',
    themeDark: 'Sombre',
    themeLight: 'Clair',
    themeTinted: 'Teinté',
    viewGrid: 'Grille',
    viewList: 'Liste',
    labelsOff: 'Masqué',
    sortLabels: {
      manual: 'Manuel',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Type',
      recent: 'Récent',
    },
    ctxSwitchToList: 'Passer en vue liste',
    ctxSwitchToGrid: 'Passer en vue grille',
    ctxApplyStyleAll: 'Appliquer le style à tous les groupes',
  },
  pt: {
    defaultSecQuestion: 'Qual era o nome do seu primeiro animal de estimação?',
    incorrectPassword: 'Senha incorreta.',
    couldNotSavePassword: 'Não foi possível salvar a senha.',
    groupNameMismatch: 'O nome do grupo não corresponde.',
    verificationFailed: 'Falha na verificação.',
    passwordLocked: 'Bloqueado por senha',
    privateVaultUnlocked: 'Cofre privado desbloqueado',
    lockPrivateGroupTitle: 'Bloquear grupo privado',
    colorAndOpacity: 'Cor e opacidade',
    unpinPosSize: 'Desafixar posição e tamanho',
    pinPosSize: 'Fixar posição e tamanho',
    expandGroupTitle: 'Expandir grupo',
    collapseToHeaderTitle: 'Recolher ao cabeçalho',
    chooseAnyColor: 'Escolher qualquer cor',
    opacity: 'Opacidade',
    toggleSmoothBlur: 'Alternar desfoque suave',
    managePasswordTitle: 'Gerenciar senha',
    protectWithPasswordTitle: 'Proteger com senha',
    deleteGroupRestoreTitle: 'Excluir grupo (restaura todos os ícones para a Área de Trabalho)',
    currentPassword: 'Senha atual',
    newPasswordMin3: 'Nova senha (mín. 3)',
    setPasswordMin3: 'Definir senha (mín. 3)',
    secAnswerOptional: 'Resposta de segurança (opcional)',
    remove: 'Remover',
    save: 'Salvar',
    removeLock: 'Remover bloqueio',
    cancel: 'Cancelar',
    saveRecoveryKeyPrompt: 'Salve sua chave de recuperação:',
    copy: 'Copiar',
    passwordRecovery: 'Recuperação de senha',
    keyTab: 'Chave',
    questionTab: 'Pergunta',
    secAnswerPlaceholder: 'Resposta de segurança',
    newPasswordPlaceholder: 'Nova senha',
    legacyResetPrompt: (title) => `Digite "${title}" para desbloquear e restaurar os itens:`,
    reset: 'Redefinir',
    back: 'Voltar',
    protectedHiddenItems: (n) => `Protegido · ${n} ${n === 1 ? 'item oculto' : 'itens ocultos'}`,
    enterPasswordPlaceholder: 'Digite a senha...',
    unlock: 'Desbloquear',
    forgotPassword: 'Esqueceu a senha?',
    dropIntoSlot1: 'Solte para adicionar na posição #1',
    dropAtSlot: (pos) => `Solte para colocar na posição #${pos}`,
    dropHereSlot: 'Soltar aqui',
    dropToDesktop: 'Devolver à Área de Trabalho',
    emptyDropHint: 'Arraste aplicativos, arquivos ou pastas aqui',
    resizeTitle: 'Redimensionar',
    ctxCustomize: 'Personalizar',
    ctxRefreshIcons: 'Atualizar ícones',
    ctxRenameGroup: 'Renomear grupo',
    ctxLockPrivateGroup: 'Bloquear grupo privado',
    ctxProtectWithPassword: 'Proteger com senha',
    ctxRemovePassword: 'Remover senha',
    ctxPullSystemIcons: 'Trazer ícones do sistema para cá',
    ctxUnpinPosition: 'Desafixar posição',
    ctxPinPosition: 'Fixar posição',
    ctxExpandGroup: 'Expandir grupo',
    ctxCollapseToHeader: 'Recolher ao cabeçalho',
    ctxRemoveGroupRestore: 'Remover grupo (restaurar ícones)',
    ctxOpen: 'Abrir',
    ctxShowInFolder: 'Mostrar na pasta',
    ctxReturnToDesktop: 'Devolver à Área de Trabalho',
    ctxRemoveFromGroup: 'Remover do grupo',
    themeDark: 'Escuro',
    themeLight: 'Claro',
    themeTinted: 'Colorido',
    viewGrid: 'Grade',
    viewList: 'Lista',
    labelsOff: 'Oculto',
    sortLabels: {
      manual: 'Manual',
      'name-asc': 'A→Z',
      'name-desc': 'Z→A',
      type: 'Tipo',
      recent: 'Novo',
    },
    ctxSwitchToList: 'Mudar para lista',
    ctxSwitchToGrid: 'Mudar para grade',
    ctxApplyStyleAll: 'Aplicar estilo a todos os grupos',
  },
};

const SORT_CYCLE_ORDER: DesktopGroupSortOrder[] = [
  'manual',
  'name-asc',
  'name-desc',
  'type',
  'recent',
];

function buildSolidFrostedStyle(
  solidHex: string,
  bgOpacity: number,
  surfaceTheme: DesktopGroupSurfaceTheme,
  accentHex: string
): CSSProperties {
  const clamped = Math.max(0.2, Math.min(0.94, bgOpacity));
  if (surfaceTheme === 'light') {
    const a1 = Math.min(0.92, Math.max(0.56, clamped * 0.92)).toFixed(2);
    const a2 = Math.min(0.88, Math.max(0.48, clamped * 0.84)).toFixed(2);
    return {
      background: `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.92) 0%, rgba(244, 245, 249, ${a1}) 58%, rgba(232, 235, 242, ${a2}) 100%)`,
    };
  }
  if (surfaceTheme === 'tinted') {
    const [ar, ag, ab] = parseHexRgb(accentHex);
    const tintA = Math.min(0.52, Math.max(0.24, clamped * 0.48)).toFixed(2);
    const baseA = Math.min(0.86, Math.max(0.42, clamped * 0.82)).toFixed(2);
    return {
      background: `radial-gradient(130% 110% at 12% 0%, rgba(${ar}, ${ag}, ${ab}, ${tintA}) 0%, rgba(16, 18, 24, ${baseA}) 65%, rgba(10, 11, 16, ${baseA}) 100%)`,
    };
  }
  const [r, g, b] = parseHexRgb(solidHex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum < 0.35) {
    const lr = Math.min(255, r + 34);
    const lg = Math.min(255, g + 36);
    const lb = Math.min(255, b + 44);
    const baseAlpha = Math.min(0.84, Math.max(0.42, clamped * 0.82)).toFixed(2);
    return {
      background: `radial-gradient(125% 110% at 12% 0%, rgba(255, 255, 255, 0.17) 0%, rgba(255, 255, 255, 0.04) 48%, rgba(0, 0, 0, 0.16) 100%), linear-gradient(155deg, rgba(${lr}, ${lg}, ${lb}, ${baseAlpha}) 0%, rgba(${Math.min(255, r + 14)}, ${Math.min(255, g + 16)}, ${Math.min(255, b + 22)}, ${baseAlpha}) 100%)`,
    };
  }
  if (lum < 0.72) {
    const tintAlpha = Math.min(0.62, Math.max(0.26, clamped * 0.58)).toFixed(2);
    return {
      background: `radial-gradient(125% 105% at 14% 0%, rgba(255, 255, 255, 0.24) 0%, rgba(${r}, ${g}, ${b}, 0.28) 50%, rgba(10, 12, 18, ${tintAlpha}) 100%), linear-gradient(160deg, rgba(${r}, ${g}, ${b}, 0.42) 0%, rgba(12, 14, 20, ${tintAlpha}) 100%)`,
    };
  }
  const darkAlpha = Math.min(0.76, Math.max(0.46, clamped * 0.72)).toFixed(2);
  return {
    background: `radial-gradient(125% 105% at 12% 0%, rgba(255, 255, 255, 0.24) 0%, rgba(28, 32, 40, ${darkAlpha}) 54%, rgba(14, 16, 22, ${Math.min(0.82, clamped * 0.8).toFixed(2)}) 100%)`,
  };
}

function readableHeaderAccent(hex: string, lightSurface = false): string {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return lightSurface ? '#27272a' : '#d4d4d8';
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lightSurface) {
    return lum > 185 ? '#3f3f46' : `#${m[1]}`;
  }
  return lum < 85 ? '#d4d4d8' : `#${m[1]}`;
}

interface DragInteraction {
  kind: 'move' | 'resize';
  groupId: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  curX: number;
  curY: number;
  curW: number;
  curH: number;
}

interface ItemDragState {
  fromGroupId: string;
  item: DesktopGroupItem;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  active: boolean;
  targetGroupId: string | null;
  targetGroupTitle: string | null;
  overAnyGroup: boolean;
}

interface ItemContextMenuState {
  groupId: string;
  item: DesktopGroupItem;
  x: number;
  y: number;
}

interface GroupContextMenuState {
  group: DesktopGroupWindow;
  x: number;
  y: number;
}

export function DesktopOverlayApp() {
  const [groups, setGroups] = useState<DesktopGroupWindow[]>([]);
  const groupsRef = useRef<DesktopGroupWindow[]>([]);
  groupsRef.current = groups;

  const [lang, setLang] = useState<AppLanguage>('tr');
  const ui = UI[lang];
  const [gridSnapEnabled, setGridSnapEnabled] = useState(true);
  const gridSnapRef = useRef(true);
  gridSnapRef.current = gridSnapEnabled;
  const [gridOverlayVisible, setGridOverlayVisible] = useState(false);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const iconsRef = useRef<Record<string, string>>({});
  iconsRef.current = icons;

  const [interaction, setInteraction] = useState<DragInteraction | null>(null);
  const interactionRef = useRef<DragInteraction | null>(null);
  interactionRef.current = interaction;

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [styleOpenGroupId, setStyleOpenGroupId] = useState<string | null>(null);
  const [hexDrafts, setHexDrafts] = useState<Record<string, string>>({});
  const [pwdOpenGroupId, setPwdOpenGroupId] = useState<string | null>(null);
  const [pwdMode, setPwdMode] = useState<'set' | 'remove'>('set');
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdSecQuestion, setPwdSecQuestion] = useState('');
  const [pwdSecAnswer, setPwdSecAnswer] = useState('');
  const [pwdRecoveryNotice, setPwdRecoveryNotice] = useState<{ groupId: string; key: string } | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [unlockInputs, setUnlockInputs] = useState<Record<string, string>>({});
  const [unlockErrors, setUnlockErrors] = useState<Record<string, string>>({});
  const [recoverGroupId, setRecoverGroupId] = useState<string | null>(null);
  const [recoverMethod, setRecoverMethod] = useState<'recovery-key' | 'security-question'>('recovery-key');
  const [recoverSecret, setRecoverSecret] = useState('');
  const [recoverNewPwd, setRecoverNewPwd] = useState('');
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(null);
  const [wallpaperInfo, setWallpaperInfo] = useState<ActiveWallpaperInfo | null>(null);
  const [dropHighlightGroupId, setDropHighlightGroupId] = useState<string | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [itemDrag, setItemDrag] = useState<ItemDragState | null>(null);
  const itemDragRef = useRef<ItemDragState | null>(null);
  itemDragRef.current = itemDrag;
  const [dropSlot, setDropSlot] = useState<{ groupId: string; index: number; isExternal?: boolean } | null>(null);
  const [closingGroupIds, setClosingGroupIds] = useState<Set<string>>(new Set());
  const [removingItemIds, setRemovingItemIds] = useState<Set<string>>(new Set());
  const [itemMenu, setItemMenu] = useState<ItemContextMenuState | null>(null);
  const [groupMenu, setGroupMenu] = useState<GroupContextMenuState | null>(null);
  const [workAreaHint, setWorkAreaHint] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const suppressClickUntilRef = useRef(0);
  const dragCaptureRef = useRef<{ el: HTMLElement; pointerId: number } | null>(null);
  const nativeDragPathsRef = useRef<string[]>([]);
  const colorCommitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (colorCommitTimerRef.current !== null) {
        window.clearTimeout(colorCommitTimerRef.current);
      }
    };
  }, []);

  // Global Ctrl+Z (Undo) and Ctrl+Y / Ctrl+Shift+Z (Redo) inside desktop overlay (never breaks text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void window.kapsul.actions.undo().catch(() => {});
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void window.kapsul.actions.redo().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track previous rects so Win32 SetWindowRgn never clips roll-up or elastic reflow mid-animation
  const prevRectsRef = useRef<Map<string, DesktopGroupRect>>(new Map());
  const regionDelayTimerRef = useRef<number | null>(null);
  const displayGroupsRef = useRef<DesktopGroupWindow[]>([]);

  // Native Tauri v2 OS drag-and-drop bridge for adding Windows Explorer / Desktop files into Desktop Groups
  useEffect(() => {
    const sub = window.kapsul?.groups?.onNativeFileDrop;
    if (!sub) return;
    return sub((ev) => {
      if (ev.type === 'leave') {
        nativeDragPathsRef.current = [];
        setDropHighlightGroupId(null);
        setDropSlot(null);
        return;
      }
      if (ev.type === 'enter' && ev.paths.length > 0) {
        nativeDragPathsRef.current = ev.paths;
      }
      const dpr = window.devicePixelRatio || 1;
      const dipX = ev.x / dpr;
      const dipY = ev.y / dpr;
      const rendered = displayGroupsRef.current;
      let hit: DesktopGroupWindow | undefined;
      for (let i = rendered.length - 1; i >= 0; i--) {
        const g = rendered[i];
        if (g.kind === 'todo' || g.kind === 'weather' || g.isPasswordLocked) continue;
        const effH = g.collapsed ? HEADER_HEIGHT : g.height;
        if (dipX >= g.x && dipX <= g.x + g.width && dipY >= g.y && dipY <= g.y + effH) {
          hit = g;
          break;
        }
      }
      if (ev.type === 'enter' || ev.type === 'over') {
        setDropHighlightGroupId(hit?.id ?? null);
        setDropSlot(hit ? { groupId: hit.id, index: 0, isExternal: true } : null);
        return;
      }
      const droppedPaths = ev.paths.length > 0 ? ev.paths : nativeDragPathsRef.current;
      nativeDragPathsRef.current = [];
      setDropHighlightGroupId(null);
      setDropSlot(null);
      if (hit && droppedPaths.length > 0) {
        void window.kapsul.groups.addItems(hit.id, droppedPaths).catch(() => {});
      }
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('kapsul-overlay-mode');
    document.body.classList.add('kapsul-overlay-mode');
    return () => {
      document.documentElement.classList.remove('kapsul-overlay-mode');
      document.body.classList.remove('kapsul-overlay-mode');
    };
  }, []);

  const hydrateIcons = useCallback(async (list: DesktopGroupWindow[], forceRefresh = false) => {
    const req: Array<{ id: string; iconPath: string }> = [];
    for (const g of list) {
      for (const it of g.items) {
        if (
          it.storageMode !== 'system' &&
          !it.isDirectory &&
          it.currentPath &&
          (forceRefresh || !iconsRef.current[it.currentPath])
        ) {
          req.push({ id: it.currentPath, iconPath: it.currentPath });
        }
      }
    }
    if (req.length === 0) return;
    try {
      const map = await window.kapsul.apps.getIcons(req, forceRefresh);
      if (Object.keys(map).length > 0) {
        setIcons((prev) => ({ ...prev, ...map }));
      }
    } catch {
      // ignore icon lookup failure
    }
  }, []);

  const handleRefreshGroup = useCallback(async () => {
    const fresh = await window.kapsul.groups.refresh();
    setGroups(fresh);
    await hydrateIcons(fresh, true);
    window.kapsul.groups
      .getWallpaperInfo?.(true)
      .then((info) => {
        setWallpaperInfo(info);
        setWallpaperUrl(info.dataUrl);
      })
      .catch(() => {});
  }, [hydrateIcons]);

  useEffect(() => {
    void window.kapsul.groups.getState().then((st) => {
      setGroups(st.groups);
      if (st.workArea) setWorkAreaHint(st.workArea);
      void hydrateIcons(st.groups);
    });
    window.kapsul.groups
      .getWallpaperInfo?.(false)
      .then((info) => {
        setWallpaperInfo(info);
        setWallpaperUrl(info.dataUrl);
      })
      .catch(() => {});
    const unsubWallpaper = window.kapsul.groups.onWallpaperChanged?.((url) => {
      setWallpaperUrl(url);
    });
    const unsubWallpaperInfo = window.kapsul.groups.onWallpaperInfoChanged?.((info) => {
      setWallpaperInfo(info);
      setWallpaperUrl(info.dataUrl);
    });
    void window.kapsul.settings
      .get()
      .then((s) => {
        setLang(s.language);
        setGridSnapEnabled(s.desktopGroupsGridSnap !== false);
      })
      .catch(() => {});

    const unsubGroups = window.kapsul.groups.onChanged((st) => {
      setGroups(st.groups);
      if (st.workArea) setWorkAreaHint(st.workArea);
      void hydrateIcons(st.groups);
    });
    const unsubSettings = window.kapsul.settings.onChanged(() => {
      void window.kapsul.settings
        .get()
        .then((s) => {
          setLang(s.language);
          setGridSnapEnabled(s.desktopGroupsGridSnap !== false);
        })
        .catch(() => {});
    });
    return () => {
      unsubGroups();
      unsubSettings();
      unsubWallpaper?.();
      unsubWallpaperInfo?.();
    };
  }, [hydrateIcons]);

  const [viewport, setViewport] = useState(() => ({
    w: Math.max(400, window.innerWidth),
    h: Math.max(300, window.innerHeight),
    screenW: Math.max(window.innerWidth, window.screen?.width || window.innerWidth),
    screenH: Math.max(window.innerHeight, window.screen?.height || window.innerHeight),
    offsetX: Number.isFinite(window.screenX) ? window.screenX : 0,
    offsetY: Number.isFinite(window.screenY) ? window.screenY : 0,
  }));

  useEffect(() => {
    const syncViewport = () => {
      const nextW = Math.max(400, window.innerWidth, workAreaHint?.width ?? 0);
      const nextH = Math.max(300, window.innerHeight, workAreaHint?.height ?? 0);
      setViewport({
        w: nextW,
        h: nextH,
        screenW: Math.max(nextW, window.screen?.width || nextW),
        screenH: Math.max(nextH, window.screen?.height || nextH),
        offsetX: workAreaHint?.x ?? (Number.isFinite(window.screenX) ? window.screenX : 0),
        offsetY: workAreaHint?.y ?? (Number.isFinite(window.screenY) ? window.screenY : 0),
      });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);

    // Watch dynamic DPI scale changes (100% <-> 125% <-> 150% <-> 200%)
    let mq: MediaQueryList | null = null;
    const attachDprListener = () => {
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      const onDpr = () => {
        syncViewport();
        mq?.removeEventListener('change', onDpr);
        attachDprListener();
      };
      mq.addEventListener('change', onDpr, { once: true });
    };
    if (typeof window.matchMedia === 'function') {
      attachDprListener();
    }

    return () => {
      window.removeEventListener('resize', syncViewport);
    };
  }, [workAreaHint]);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  // Clamp all group coordinates safely inside current viewport (and preview live resize reflow)
  const displayGroups = useMemo(() => {
    const maxW = viewport.w;
    const maxH = viewport.h;

    let working = groups;
    if (interaction) {
      if (interaction.kind === 'resize') {
        const resized = resolveGroupResize(
          groups,
          interaction.groupId,
          interaction.curW,
          interaction.curH,
          { width: maxW, height: maxH },
          { gridSnap: false }
        );
        working = resized.groups;
      } else {
        working = groups.map((g) =>
          g.id === interaction.groupId
            ? {
                ...g,
                x: interaction.curX,
                y: interaction.curY,
              }
            : g
        );
      }
    }

    return working.map((raw) => {
      const clampedW = Math.min(raw.width, maxW - 16);
      const clampedH = Math.min(raw.height, maxH - 16);
      const effH = raw.collapsed ? HEADER_HEIGHT : clampedH;
      const clampedX = Math.max(4, Math.min(maxW - clampedW - 4, raw.x));
      const clampedY = Math.max(4, Math.min(maxH - effH - 4, raw.y));
      return { ...raw, x: clampedX, y: clampedY, width: clampedW, height: clampedH };
    });
  }, [groups, interaction, viewport]);

  displayGroupsRef.current = displayGroups;

  const isItemDraggingActive = Boolean(itemDrag?.active);

  // Transition-aware Win32 SetWindowRgn sync (unions prev + next rects during 220ms roll-up & reflow glide)
  useEffect(() => {
    if (interaction || isItemDraggingActive) return;
    if (regionDelayTimerRef.current !== null) {
      window.clearTimeout(regionDelayTimerRef.current);
      regionDelayTimerRef.current = null;
    }

    const buildRects = (): DesktopGroupRect[] => {
      const rects: DesktopGroupRect[] = displayGroups.map((g) => ({
        id: g.id,
        x: g.x,
        y: g.y,
        width: g.width,
        height: g.collapsed ? HEADER_HEIGHT : g.height,
        radius: resolveGroupAppearance(g).cornerRadius,
      }));
      if (itemMenu) {
        rects.push({
          id: '__ctx_menu',
          x: itemMenu.x,
          y: itemMenu.y,
          width: 214,
          height: 132,
          radius: 10,
        });
      }
      if (groupMenu) {
        rects.push({
          id: '__grp_ctx_menu',
          x: groupMenu.x,
          y: groupMenu.y,
          width: 236,
          height: 382,
          radius: 10,
        });
      }
      return rects;
    };

    const nextRects = buildRects();
    const transitionRects: DesktopGroupRect[] = [];
    let needsAnimationUnion = false;

    for (const r of nextRects) {
      const prev = prevRectsRef.current.get(r.id);
      if (prev && (prev.x !== r.x || prev.y !== r.y || prev.height !== r.height || prev.width !== r.width)) {
        needsAnimationUnion = true;
        // Bounding union box covering full glide path from prev -> next
        const minX = Math.min(prev.x, r.x);
        const minY = Math.min(prev.y, r.y);
        const maxX = Math.max(prev.x + prev.width, r.x + r.width);
        const maxY = Math.max(prev.y + prev.height, r.y + r.height);
        transitionRects.push({
          id: r.id,
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY,
          radius: r.radius,
        });
      } else {
        transitionRects.push(r);
      }
    }

    const nextMap = new Map<string, DesktopGroupRect>();
    for (const r of nextRects) nextMap.set(r.id, r);
    prevRectsRef.current = nextMap;

    if (needsAnimationUnion) {
      window.kapsul.groups.syncRegions(transitionRects);
      regionDelayTimerRef.current = window.setTimeout(() => {
        regionDelayTimerRef.current = null;
        window.kapsul.groups.syncRegions(nextRects);
      }, COLLAPSE_ANIM_MS + 30);
    } else {
      window.kapsul.groups.syncRegions(nextRects);
    }

    return () => {
      if (regionDelayTimerRef.current !== null) {
        window.clearTimeout(regionDelayTimerRef.current);
        regionDelayTimerRef.current = null;
      }
    };
  }, [displayGroups, interaction, isItemDraggingActive, itemMenu, groupMenu]);

  // Close context menus on Escape or outside click
  useEffect(() => {
    if (!itemMenu && !groupMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setItemMenu(null);
        setGroupMenu(null);
      }
    };
    const onDown = () => {
      setItemMenu(null);
      setGroupMenu(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [itemMenu, groupMenu]);

  // Pointer drag / resize lifecycle (reads groupsRef to avoid listener teardown mid-drag)
  useEffect(() => {
    if (!interaction) return;

    const onPointerMove = (e: PointerEvent) => {
      const cur = interactionRef.current;
      if (!cur) return;
      const dx = e.clientX - cur.startClientX;
      const dy = e.clientY - cur.startClientY;
      const maxW = Math.max(window.innerWidth, viewportRef.current.w);
      const maxH = Math.max(window.innerHeight, viewportRef.current.h);

      if (cur.kind === 'move') {
        const useGrid = gridSnapRef.current && !e.altKey;
        setGridOverlayVisible(useGrid);
        const desiredX = Math.round(cur.origX + dx);
        const desiredY = Math.round(cur.origY + dy);
        const resolved = resolveGroupDragPosition(
          groupsRef.current,
          cur.groupId,
          desiredX,
          desiredY,
          { width: maxW, height: maxH },
          cur.curX,
          cur.curY,
          { gridSnap: useGrid }
        );
        setInteraction({ ...cur, curX: resolved.x, curY: resolved.y });
      } else {
        const useGrid = gridSnapRef.current && !e.altKey;
        setGridOverlayVisible(useGrid);
        const desiredW = Math.max(
          MIN_WIDTH,
          Math.min(maxW - cur.origX - 8, Math.round(cur.origW + dx))
        );
        const desiredH = Math.max(
          MIN_HEIGHT,
          Math.min(maxH - cur.origY - 8, Math.round(cur.origH + dy))
        );
        const resolved = resolveGroupResize(
          groupsRef.current,
          cur.groupId,
          desiredW,
          desiredH,
          { width: maxW, height: maxH },
          { gridSnap: useGrid }
        );
        setInteraction({ ...cur, curW: resolved.width, curH: resolved.height });
      }
    };

    const onPointerUp = () => {
      const cur = interactionRef.current;
      setInteraction(null);
      setGridOverlayVisible(false);
      if (!cur) return;
      const patch =
        cur.kind === 'move'
          ? { x: cur.curX, y: cur.curY }
          : { width: cur.curW, height: cur.curH };
      setGroups((prev) => {
        if (cur.kind === 'resize') {
          return resolveGroupResize(
            prev,
            cur.groupId,
            cur.curW,
            cur.curH,
            {
              width: Math.max(window.innerWidth, viewportRef.current.w),
              height: Math.max(window.innerHeight, viewportRef.current.h),
            },
            { gridSnap: false }
          ).groups;
        }
        return prev.map((g) =>
          g.id === cur.groupId
            ? { ...g, x: cur.curX, y: cur.curY, anchorX: cur.curX, anchorY: cur.curY }
            : g
        );
      });
      void window.kapsul.groups.update(cur.groupId, patch);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onPointerUp);
    };
  }, [Boolean(interaction)]);

  const startDragMove = (e: React.PointerEvent, group: DesktopGroupWindow) => {
    if (e.button !== 0 || group.locked || editingGroupId === group.id) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.preventDefault();
    setItemMenu(null);
    setGroupMenu(null);
    window.kapsul.groups.setInteractiveMode(true);
    setGridOverlayVisible(gridSnapRef.current && !e.altKey);
    setInteraction({
      kind: 'move',
      groupId: group.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: group.x,
      origY: group.y,
      origW: group.width,
      origH: group.height,
      curX: group.x,
      curY: group.y,
      curW: group.width,
      curH: group.height,
    });
  };

  const startResize = (e: React.PointerEvent, group: DesktopGroupWindow) => {
    if (e.button !== 0 || group.locked || group.collapsed) return;
    e.preventDefault();
    e.stopPropagation();
    setItemMenu(null);
    setGroupMenu(null);
    window.kapsul.groups.setInteractiveMode(true);
    setGridOverlayVisible(gridSnapRef.current && !e.altKey);
    setInteraction({
      kind: 'resize',
      groupId: group.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: group.x,
      origY: group.y,
      origW: group.width,
      origH: group.height,
      curX: group.x,
      curY: group.y,
      curW: group.width,
      curH: group.height,
    });
  };

  const beginRename = (group: DesktopGroupWindow) => {
    setGroupMenu(null);
    setItemMenu(null);
    setEditingGroupId(group.id);
    setEditingTitle(group.title);
    window.kapsul.groups.setFocusable(true);
  };

  const commitRename = async (group: DesktopGroupWindow) => {
    const clean = editingTitle.trim();
    setEditingGroupId(null);
    window.kapsul.groups.setFocusable(false);
    if (!clean || clean === group.title) return;
    await window.kapsul.groups.update(group.id, { title: clean });
  };

  const beginPasswordDrawer = (group: DesktopGroupWindow, mode: 'set' | 'remove') => {
    setGroupMenu(null);
    setItemMenu(null);
    setStyleOpenGroupId(null);
    setPwdOpenGroupId(group.id);
    setPwdMode(mode);
    setPwdCurrent('');
    setPwdNew('');
    setPwdSecQuestion(ui.defaultSecQuestion);
    setPwdSecAnswer('');
    setPwdError(null);
    if (group.collapsed) {
      void window.kapsul.groups.update(group.id, { collapsed: false });
    }
    window.kapsul.groups.setFocusable(true);
  };

  const closePasswordDrawer = () => {
    setPwdOpenGroupId(null);
    setPwdCurrent('');
    setPwdNew('');
    setPwdSecAnswer('');
    setPwdError(null);
    window.kapsul.groups.setFocusable(false);
  };

  const submitPasswordDrawer = async (group: DesktopGroupWindow) => {
    setPwdError(null);
    if (pwdMode === 'remove') {
      const res = await window.kapsul.groups.removePassword(group.id, pwdCurrent);
      if (!res.ok) {
        setPwdError(res.error || ui.incorrectPassword);
        return;
      }
      closePasswordDrawer();
      return;
    }
    const res = await window.kapsul.groups.setPassword(
      group.id,
      pwdNew,
      group.passwordProtected ? pwdCurrent : undefined,
      pwdSecAnswer.trim() ? pwdSecQuestion.trim() : undefined,
      pwdSecAnswer.trim() || undefined
    );
    if (!res.ok) {
      setPwdError(res.error || ui.couldNotSavePassword);
      return;
    }
    if (res.recoveryKey) {
      setPwdRecoveryNotice({ groupId: group.id, key: res.recoveryKey });
    }
    closePasswordDrawer();
  };

  const submitRecoverGroup = async (group: DesktopGroupWindow) => {
    setRecoverError(null);
    if (!group.hasRecovery) {
      const res = await window.kapsul.groups.emergencyResetLegacy(group.id, recoverSecret);
      if (!res.ok) {
        setRecoverError(res.error || ui.groupNameMismatch);
        return;
      }
      setRecoverGroupId(null);
      setRecoverSecret('');
      setRecoverNewPwd('');
      window.kapsul.groups.setFocusable(false);
      return;
    }
    const res = await window.kapsul.groups.recoverPassword({
      groupId: group.id,
      method: recoverMethod,
      secret: recoverSecret,
      newPassword: recoverNewPwd,
    });
    if (!res.ok) {
      setRecoverError(res.error || ui.verificationFailed);
      return;
    }
    if (res.newRecoveryKey) {
      setPwdRecoveryNotice({ groupId: group.id, key: res.newRecoveryKey });
    }
    setRecoverGroupId(null);
    setRecoverSecret('');
    setRecoverNewPwd('');
    window.kapsul.groups.setFocusable(false);
  };

  const submitUnlockGroup = async (groupId: string) => {
    const attempt = (unlockInputs[groupId] || '').trim();
    if (!attempt) return;
    const res = await window.kapsul.groups.unlock(groupId, attempt);
    if (!res.ok) {
      setUnlockErrors((prev) => ({
        ...prev,
        [groupId]: res.error || ui.incorrectPassword,
      }));
      return;
    }
    setUnlockInputs((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
    setUnlockErrors((prev) => {
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
    window.kapsul.groups.setFocusable(false);
  };

  const applyCustomHexColor = (groupId: string, raw: string) => {
    const clean = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
    if (/^#[0-9a-f]{6}$/i.test(clean)) {
      void window.kapsul.groups.update(groupId, { color: clean });
    }
  };

  const animatedDeleteGroup = (groupId: string) => {
    const target = groupsRef.current.find((g) => g.id === groupId);
    if (target?.isPasswordLocked) return;
    setStyleOpenGroupId(null);
    setPwdOpenGroupId(null);
    setGroupMenu(null);
    setClosingGroupIds((prev) => new Set(prev).add(groupId));
    window.setTimeout(() => {
      void window.kapsul.groups.delete(groupId).finally(() => {
        setClosingGroupIds((prev) => {
          const next = new Set(prev);
          next.delete(groupId);
          return next;
        });
      });
    }, 170);
  };

  const animatedRemoveItem = (groupId: string, itemId: string) => {
    setItemMenu(null);
    setRemovingItemIds((prev) => new Set(prev).add(itemId));
    window.setTimeout(() => {
      void window.kapsul.groups.removeItem(groupId, itemId).finally(() => {
        setRemovingItemIds((prev) => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
      });
    }, 150);
  };

  const computePointerDropTarget = useCallback(
    (
      clientX: number,
      clientY: number
    ): {
      overAnyGroup: boolean;
      targetGroup: DesktopGroupWindow | null;
      targetIndex: number | null;
    } => {
      const list = displayGroupsRef.current;
      let anyHit: DesktopGroupWindow | null = null;
      for (let i = list.length - 1; i >= 0; i--) {
        const g = list[i];
        const effH = g.collapsed ? HEADER_HEIGHT : g.height;
        if (clientX >= g.x && clientX <= g.x + g.width && clientY >= g.y && clientY <= g.y + effH) {
          anyHit = g;
          break;
        }
      }
      if (!anyHit) {
        return { overAnyGroup: false, targetGroup: null, targetIndex: null };
      }
      if (anyHit.kind === 'todo' || anyHit.kind === 'weather' || anyHit.isPasswordLocked) {
        return { overAnyGroup: true, targetGroup: null, targetIndex: null };
      }
      if (anyHit.collapsed || anyHit.items.length === 0) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }

      const escapedId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(anyHit.id)
          : anyHit.id.replace(/["\\]/g, '\\$&');
      const sectionEl = document.querySelector<HTMLElement>(
        `section.dg-window[data-group-id="${escapedId}"]`
      );
      if (!sectionEl) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: anyHit.items.length };
      }
      const itemEls = Array.from(
        sectionEl.querySelectorAll<HTMLElement>('.dg-item[data-item-index]')
      );
      if (itemEls.length === 0) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }

      const appearance = resolveGroupAppearance(anyHit);
      const isList = appearance.viewMode === 'list';

      for (let i = 0; i < itemEls.length; i++) {
        const rect = itemEls[i].getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const insertAfter = isList
            ? clientY > rect.top + rect.height / 2
            : clientX > rect.left + rect.width / 2;
          return {
            overAnyGroup: true,
            targetGroup: anyHit,
            targetIndex: insertAfter ? i + 1 : i,
          };
        }
      }

      if (isList) {
        for (let i = 0; i < itemEls.length; i++) {
          const rect = itemEls[i].getBoundingClientRect();
          if (clientY < rect.top + rect.height / 2) {
            return { overAnyGroup: true, targetGroup: anyHit, targetIndex: i };
          }
        }
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: itemEls.length };
      }

      let firstRowTop = Infinity;
      const rowEntries: Array<{ idx: number; rect: DOMRect }> = [];
      for (let i = 0; i < itemEls.length; i++) {
        const rect = itemEls[i].getBoundingClientRect();
        if (rect.top < firstRowTop) firstRowTop = rect.top;
        if (clientY >= rect.top - 8 && clientY <= rect.bottom + 8) {
          rowEntries.push({ idx: i, rect });
        }
      }
      if (rowEntries.length > 0) {
        for (const entry of rowEntries) {
          if (clientX < entry.rect.left + entry.rect.width / 2) {
            return { overAnyGroup: true, targetGroup: anyHit, targetIndex: entry.idx };
          }
        }
        return {
          overAnyGroup: true,
          targetGroup: anyHit,
          targetIndex: rowEntries[rowEntries.length - 1].idx + 1,
        };
      }
      if (clientY < firstRowTop) {
        return { overAnyGroup: true, targetGroup: anyHit, targetIndex: 0 };
      }
      return { overAnyGroup: true, targetGroup: anyHit, targetIndex: itemEls.length };
    },
    []
  );

  // Pointer-based internal item drag-and-drop (works seamlessly alongside Tauri v2's native
  // Windows OLE IDropTarget, which disables WebView2 HTML5 draggable drops).
  useEffect(() => {
    if (!itemDrag) return;

    const clearItemDrag = () => {
      if (dragCaptureRef.current) {
        try {
          dragCaptureRef.current.el.releasePointerCapture(dragCaptureRef.current.pointerId);
        } catch {
          // ignore if capture was already released
        }
        dragCaptureRef.current = null;
      }
      itemDragRef.current = null;
      setItemDrag(null);
      setDraggingItemId(null);
      setDropHighlightGroupId(null);
      setDropSlot(null);
    };

    const onPointerMove = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      if (!cur) return;
      if (!cur.active) {
        const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
        if (dist < ITEM_DRAG_THRESHOLD_PX) return;
        setDraggingItemId(cur.item.id);
        window.kapsul.groups.setInteractiveMode(true);
        if (dragCaptureRef.current) {
          try {
            dragCaptureRef.current.el.setPointerCapture(dragCaptureRef.current.pointerId);
          } catch {
            // ignore if pointer capture is unavailable
          }
        }
      }

      const hit = computePointerDropTarget(e.clientX, e.clientY);
      if (hit.targetGroup && hit.targetIndex !== null) {
        setDropHighlightGroupId(hit.targetGroup.id);
        setDropSlot({
          groupId: hit.targetGroup.id,
          index: hit.targetIndex,
          isExternal: false,
        });
      } else {
        setDropHighlightGroupId(null);
        setDropSlot(null);
      }

      const next: ItemDragState = {
        ...cur,
        active: true,
        curX: e.clientX,
        curY: e.clientY,
        targetGroupId: hit.targetGroup?.id ?? null,
        targetGroupTitle: hit.targetGroup?.title ?? null,
        overAnyGroup: hit.overAnyGroup,
      };
      itemDragRef.current = next;
      setItemDrag(next);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && itemDragRef.current) {
        e.preventDefault();
        clearItemDrag();
      }
    };

    const onPointerCancel = () => {
      clearItemDrag();
    };

    const onPointerUp = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      clearItemDrag();
      if (!cur || !cur.active) return;

      suppressClickUntilRef.current = Date.now() + 250;
      const hit = computePointerDropTarget(e.clientX, e.clientY);

      if (hit.targetGroup) {
        const targetGroup = hit.targetGroup;
        const sameGroup = targetGroup.id === cur.fromGroupId;
        const targetAppearance = resolveGroupAppearance(targetGroup);
        const rawSlot = hit.targetIndex ?? targetGroup.items.length;

        let finalIndex = rawSlot;
        if (sameGroup) {
          const visualItems = sortDesktopGroupItems(
            targetGroup.items,
            targetAppearance.sortOrder,
            getLocaleTag(lang)
          );
          const origIdx =
            targetAppearance.sortOrder === 'manual'
              ? visualItems.findIndex((it) => it.id === cur.item.id)
              : targetGroup.items.findIndex((it) => it.id === cur.item.id);
          if (origIdx >= 0 && rawSlot > origIdx) {
            finalIndex = rawSlot - 1;
          }
          if (targetAppearance.sortOrder === 'manual' && finalIndex === origIdx) {
            return;
          }
        }

        void (async () => {
          if (targetAppearance.sortOrder !== 'manual') {
            await window.kapsul.groups.update(targetGroup.id, { sortOrder: 'manual' });
          }
          await window.kapsul.groups.moveItem({
            fromGroupId: cur.fromGroupId,
            toGroupId: targetGroup.id,
            itemId: cur.item.id,
            targetIndex: finalIndex,
          });
        })().catch(() => {});
        return;
      }

      if (!hit.overAnyGroup) {
        void window.kapsul.groups.dropOutToDesktop(cur.fromGroupId, cur.item.id).catch(() => {});
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('blur', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('blur', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [Boolean(itemDrag), computePointerDropTarget, lang]);

  const startItemPointerDrag = (
    e: React.PointerEvent<HTMLElement>,
    group: DesktopGroupWindow,
    item: DesktopGroupItem
  ) => {
    if (e.button !== 0 || group.isPasswordLocked || removingItemIds.has(item.id)) return;
    setItemMenu(null);
    setGroupMenu(null);
    dragCaptureRef.current = { el: e.currentTarget, pointerId: e.pointerId };
    const initial: ItemDragState = {
      fromGroupId: group.id,
      item,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
      targetGroupId: null,
      targetGroupTitle: null,
      overAnyGroup: true,
    };
    itemDragRef.current = initial;
    setItemDrag(initial);
  };

  return (
    <div
      className={`kapsul-overlay-stage ${interaction && gridOverlayVisible ? 'grid-active' : ''}`}
      style={
        interaction && gridOverlayVisible
          ? ({
              '--dg-grid-size': `${LAYOUT_GRID_SIZE}px`,
              '--dg-grid-origin': `${LAYOUT_EDGE_MARGIN}px`,
            } as CSSProperties)
          : undefined
      }
    >
      {displayGroups.map((group) => {
        const isEditing = editingGroupId === group.id;
        const isStyleOpen = styleOpenGroupId === group.id && !group.collapsed;
        const isPwdOpen = pwdOpenGroupId === group.id && !group.collapsed;
        const isDropTarget = dropHighlightGroupId === group.id;
        const isDragging = interaction?.groupId === group.id;
        const isClosing = closingGroupIds.has(group.id);
        const isVaultLocked = Boolean(group.isPasswordLocked);
        const isWidget = group.kind === 'todo' || group.kind === 'weather';
        const visibleCount =
          group.kind === 'todo'
            ? (group.todoItems ?? []).filter((t) => !t.completed).length
            : group.kind === 'weather'
              ? null
              : isVaultLocked
                ? (group.hiddenItemCount ?? 0)
                : group.items.length;
        const effectiveHeight = group.collapsed ? HEADER_HEIGHT : group.height;
        const appearance = resolveGroupAppearance(group);
        const useSmoothBlur = appearance.blurEnabled;
        const isLightSurface = appearance.surfaceTheme === 'light';
        const isTintedSurface = appearance.surfaceTheme === 'tinted';
        const isSolidBackground = Boolean(
          wallpaperInfo?.isSolidColor ||
            (!wallpaperUrl && !wallpaperInfo) ||
            (wallpaperUrl && wallpaperUrl.startsWith('data:image/svg+xml'))
        );
        const solidBgHex = wallpaperInfo?.solidColorHex || '#0b0c10';
        const [ar, ag, ab] = parseHexRgb(group.color);

        const nonBlurBg = isLightSurface
          ? `rgba(246, 247, 250, ${group.bgOpacity})`
          : isTintedSurface
            ? `linear-gradient(155deg, rgba(${ar}, ${ag}, ${ab}, ${Math.min(0.42, Math.max(0.18, group.bgOpacity * 0.44)).toFixed(2)}) 0%, rgba(12, 13, 18, ${group.bgOpacity}) 74%)`
            : `rgba(10, 10, 12, ${group.bgOpacity})`;

        const borderColorStyle =
          appearance.borderStyle === 'none'
            ? 'transparent'
            : appearance.borderStyle === 'accent'
              ? rgbaFromHex(group.color, isLightSurface ? 0.55 : 0.48)
              : undefined;

        const boxShadowStyle =
          appearance.shadowStyle === 'none'
            ? 'none'
            : appearance.shadowStyle === 'deep'
              ? isLightSurface
                ? 'inset 0 1px 0 rgba(255, 255, 255, 0.85), inset 0 0 0 1px rgba(15, 15, 20, 0.08), 0 14px 36px rgba(0, 0, 0, 0.34)'
                : 'inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 -1px 0 rgba(0, 0, 0, 0.45), 0 14px 36px rgba(0, 0, 0, 0.56)'
              : isLightSurface
                ? 'inset 0 1px 0 rgba(255, 255, 255, 0.65), 0 8px 24px rgba(0, 0, 0, 0.16)'
                : '0 8px 24px rgba(0, 0, 0, 0.34)';

        const blurTintStyle: CSSProperties = isLightSurface
          ? {
              backgroundColor: `rgba(246, 247, 251, ${Math.min(0.84, Math.max(0.38, group.bgOpacity * 0.8)).toFixed(2)})`,
            }
          : isTintedSurface
            ? {
                background: `linear-gradient(155deg, rgba(${ar}, ${ag}, ${ab}, ${Math.min(0.36, Math.max(0.16, group.bgOpacity * 0.36)).toFixed(2)}) 0%, rgba(10, 11, 16, ${Math.min(0.68, Math.max(0.22, group.bgOpacity * 0.58)).toFixed(2)}) 78%)`,
              }
            : {
                backgroundColor: `rgba(10, 11, 15, ${Math.min(0.62, Math.max(0.16, group.bgOpacity * 0.52)).toFixed(2)})`,
              };

        const sortedItems =
          !isWidget && !isVaultLocked
            ? sortDesktopGroupItems(group.items, appearance.sortOrder, getLocaleTag(lang))
            : group.items;

        const systemGlyphSize =
          appearance.viewMode === 'list'
            ? appearance.iconSize === 'sm'
              ? 16
              : appearance.iconSize === 'lg'
                ? 24
                : 20
            : appearance.iconSize === 'sm'
              ? 24
              : appearance.iconSize === 'lg'
                ? 40
                : 32;

        return (
          <section
            key={group.id}
            data-group-id={group.id}
            className={`dg-window theme-${appearance.surfaceTheme} border-${appearance.borderStyle} shadow-${appearance.shadowStyle} header-${appearance.headerStyle} ${appearance.titleAlign === 'center' ? 'title-center' : ''} ${useSmoothBlur ? 'has-blur' : ''} ${useSmoothBlur && isSolidBackground ? 'has-solid-blur' : ''} ${group.collapsed ? 'collapsed' : ''} ${group.locked ? 'locked' : ''} ${isDropTarget ? 'drop-active' : ''} ${isDragging ? 'dragging' : ''} ${isClosing ? 'closing' : ''} ${isStyleOpen || isPwdOpen ? 'has-drawer' : ''} ${isEditing ? 'is-editing' : ''}`}
            style={
              {
                left: group.x,
                top: group.y,
                width: group.width,
                height: effectiveHeight,
                borderRadius: appearance.cornerRadius,
                background: useSmoothBlur ? 'transparent' : nonBlurBg,
                ...(borderColorStyle ? { borderColor: borderColorStyle } : {}),
                boxShadow: boxShadowStyle,
                '--dg-accent': group.color,
              } as CSSProperties
            }
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setItemMenu(null);
              const mx = Math.min(Math.max(window.innerWidth, viewport.w) - 242, e.clientX);
              const my = Math.min(Math.max(window.innerHeight, viewport.h) - 388, e.clientY);
              setGroupMenu({ group, x: Math.max(8, mx), y: Math.max(8, my) });
            }}
          >
            {/* Real wallpaper-backed blur OR luminosity-adaptive Acrylic frosted glass for solid backgrounds */}
            {useSmoothBlur && (
              <div className="dg-blur-layer" aria-hidden="true">
                {!isSolidBackground && wallpaperUrl ? (
                  <>
                    <img
                      src={wallpaperUrl}
                      alt=""
                      draggable={false}
                      style={{
                        left: -(group.x + viewport.offsetX),
                        top: -(group.y + viewport.offsetY),
                        width: viewport.screenW,
                        height: viewport.screenH,
                        objectFit: wallpaperInfo?.objectFit || 'cover',
                        filter: `blur(${appearance.blurStrength}px) saturate(1.26) brightness(${isLightSurface ? 1.12 : 1.06})`,
                      }}
                    />
                    <div className="dg-blur-tint" style={blurTintStyle} />
                  </>
                ) : (
                  <div
                    className="dg-blur-solid-glass"
                    style={buildSolidFrostedStyle(
                      solidBgHex,
                      group.bgOpacity,
                      appearance.surfaceTheme,
                      group.color
                    )}
                  />
                )}
                <div className="dg-blur-grain" />
              </div>
            )}

            {/* Header Strip */}
            <header
              className="dg-header"
              style={{ cursor: group.locked ? 'default' : 'grab' }}
              onPointerDown={(e) => startDragMove(e, group)}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest('button, input')) return;
                void window.kapsul.groups.update(group.id, { collapsed: !group.collapsed });
              }}
            >
              {group.kind === 'todo' ? (
                <CheckSquare
                  size={12}
                  color={readableHeaderAccent(group.color, isLightSurface)}
                  style={{ flexShrink: 0 }}
                />
              ) : group.kind === 'weather' ? (
                <CloudSun
                  size={12.5}
                  color={readableHeaderAccent(group.color, isLightSurface)}
                  style={{ flexShrink: 0 }}
                />
              ) : (
                <GroupHeaderIconGlyph
                  icon={appearance.headerIcon}
                  color={
                    appearance.headerIcon === 'dot'
                      ? group.color
                      : readableHeaderAccent(group.color, isLightSurface)
                  }
                  size={12.5}
                />
              )}

              {group.passwordProtected && (
                <span
                  className="dg-vault-chip"
                  title={isVaultLocked ? ui.passwordLocked : ui.privateVaultUnlocked}
                >
                  {isVaultLocked ? <Lock size={10} /> : <Shield size={10} />}
                </span>
              )}

              {isEditing ? (
                <div className="dg-title-edit">
                  <input
                    className="dg-title-input"
                    value={editingTitle}
                    autoFocus
                    maxLength={48}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(group);
                      if (e.key === 'Escape') {
                        setEditingGroupId(null);
                        window.kapsul.groups.setFocusable(false);
                      }
                    }}
                    onBlur={() => void commitRename(group)}
                  />
                  <button
                    type="button"
                    className="dg-icon-btn"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void commitRename(group)}
                    title="OK"
                  >
                    <Check size={12} />
                  </button>
                </div>
              ) : (
                <span
                  className="dg-title"
                  title={group.title}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    beginRename(group);
                  }}
                >
                  {group.title}
                </span>
              )}

              {appearance.showItemCount && visibleCount !== null && (
                <span className="dg-count">{visibleCount}</span>
              )}

              <div className="dg-actions">
                {group.passwordProtected && !isVaultLocked && (
                  <button
                    type="button"
                    className="dg-icon-btn active"
                    title={ui.lockPrivateGroupTitle}
                    onClick={() => {
                      setStyleOpenGroupId(null);
                      setPwdOpenGroupId(null);
                      void window.kapsul.groups.lock(group.id);
                    }}
                  >
                    <Lock size={11.5} />
                  </button>
                )}
                <button
                  type="button"
                  className={`dg-icon-btn ${isStyleOpen ? 'active' : ''}`}
                  title={ui.colorAndOpacity}
                  onClick={() => {
                    setPwdOpenGroupId(null);
                    if (group.collapsed) {
                      void window.kapsul.groups.update(group.id, { collapsed: false });
                      setStyleOpenGroupId(group.id);
                    } else {
                      setStyleOpenGroupId(isStyleOpen ? null : group.id);
                    }
                  }}
                >
                  <Palette size={11.5} />
                </button>
                <button
                  type="button"
                  className={`dg-icon-btn ${group.locked ? 'active' : ''}`}
                  title={group.locked ? ui.unpinPosSize : ui.pinPosSize}
                  onClick={() => void window.kapsul.groups.update(group.id, { locked: !group.locked })}
                >
                  {group.locked ? <Pin size={11.5} /> : <PinOff size={11.5} />}
                </button>
                <button
                  type="button"
                  className="dg-icon-btn"
                  title={group.collapsed ? ui.expandGroupTitle : ui.collapseToHeaderTitle}
                  onClick={() => {
                    setStyleOpenGroupId(null);
                    setPwdOpenGroupId(null);
                    void window.kapsul.groups.update(group.id, { collapsed: !group.collapsed });
                  }}
                >
                  <ChevronDown
                    size={13}
                    className={`dg-chevron ${group.collapsed ? '' : 'expanded'}`}
                  />
                </button>
              </div>
            </header>

            {/* Inline Style & Custom Color Drawer */}
            {isStyleOpen && (
              <div className="dg-style-bar">
                <div className="dg-swatch-row">
                  {DESKTOP_GROUP_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`dg-swatch ${group.color.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                      style={{ background: hex }}
                      onClick={() => {
                        setHexDrafts((prev) => {
                          const next = { ...prev };
                          delete next[group.id];
                          return next;
                        });
                        void window.kapsul.groups.update(group.id, { color: hex });
                      }}
                      title={hex}
                    />
                  ))}
                  <div className="dg-custom-color-wrap">
                    <label
                      className="dg-color-picker-btn"
                      title={ui.chooseAnyColor}
                    >
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(group.color) ? group.color : '#6b8cae'}
                        onPointerDown={() => window.kapsul.groups.setFocusable(true)}
                        onBlur={() => window.kapsul.groups.setFocusable(false)}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGroups((prev) =>
                            prev.map((g) => (g.id === group.id ? { ...g, color: val } : g))
                          );
                          setHexDrafts((prev) => ({ ...prev, [group.id]: val }));
                          if (colorCommitTimerRef.current !== null) {
                            window.clearTimeout(colorCommitTimerRef.current);
                          }
                          const gid = group.id;
                          colorCommitTimerRef.current = window.setTimeout(() => {
                            colorCommitTimerRef.current = null;
                            void window.kapsul.groups.update(gid, { color: val });
                          }, 140);
                        }}
                      />
                    </label>
                    <input
                      className="dg-hex-input"
                      value={hexDrafts[group.id] ?? group.color}
                      maxLength={7}
                      onFocus={() => window.kapsul.groups.setFocusable(true)}
                      onChange={(e) => {
                        const v = e.target.value;
                        setHexDrafts((prev) => ({ ...prev, [group.id]: v }));
                        if (/^#[0-9a-f]{6}$/i.test(v.trim())) {
                          void window.kapsul.groups.update(group.id, { color: v.trim() });
                        }
                      }}
                      onBlur={() => {
                        const draft = hexDrafts[group.id];
                        if (draft) applyCustomHexColor(group.id, draft);
                        setHexDrafts((prev) => {
                          const next = { ...prev };
                          delete next[group.id];
                          return next;
                        });
                        window.kapsul.groups.setFocusable(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                    />
                  </div>
                </div>
                <div className="dg-opacity-row">
                  <span>{ui.opacity}</span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.95}
                    step={0.05}
                    value={group.bgOpacity}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setGroups((prev) =>
                        prev.map((g) => (g.id === group.id ? { ...g, bgOpacity: val } : g))
                      );
                    }}
                    onPointerUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                    onKeyUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                    onBlur={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      void window.kapsul.groups.update(group.id, { bgOpacity: val });
                    }}
                  />
                  <span className="mono">{Math.round(group.bgOpacity * 100)}%</span>
                  <button
                    type="button"
                    className={`dg-icon-btn ${useSmoothBlur ? 'active' : ''}`}
                    title={ui.toggleSmoothBlur}
                    onClick={() =>
                      void window.kapsul.groups.update(group.id, { blurEnabled: !useSmoothBlur })
                    }
                  >
                    <Sparkles size={11.5} />
                  </button>
                  {!isVaultLocked && !isWidget && (
                    <button
                      type="button"
                      className="dg-icon-btn"
                      title={
                        group.passwordProtected
                          ? ui.managePasswordTitle
                          : ui.protectWithPasswordTitle
                      }
                      onClick={() => beginPasswordDrawer(group, 'set')}
                    >
                      <KeyRound size={12} />
                    </button>
                  )}
                  {!isVaultLocked && (
                    <button
                      type="button"
                      className="dg-delete-btn"
                      title={ui.deleteGroupRestoreTitle}
                      onClick={() => animatedDeleteGroup(group.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>

                {/* Quick Surface Theme & Corner Radius Row */}
                <div className="dg-quick-row">
                  <div className="dg-seg-mini">
                    {(['dark', 'light', 'tinted'] as const).map((themeVal) => (
                      <button
                        key={themeVal}
                        type="button"
                        className={appearance.surfaceTheme === themeVal ? 'active' : ''}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { surfaceTheme: themeVal })
                        }
                      >
                        {themeVal === 'dark'
                          ? ui.themeDark
                          : themeVal === 'light'
                            ? ui.themeLight
                            : ui.themeTinted}
                      </button>
                    ))}
                  </div>
                  <div className="dg-seg-mini">
                    {([0, 8, 12, 18] as const).map((rad) => (
                      <button
                        key={rad}
                        type="button"
                        className={appearance.cornerRadius === rad ? 'active' : ''}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { cornerRadius: rad })
                        }
                      >
                        {rad}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quick View Mode, Icon Size, Labels & Sort Row (File groups) */}
                {!isWidget && !isVaultLocked && (
                  <div className="dg-quick-row">
                    <div className="dg-seg-mini">
                      <button
                        type="button"
                        className={appearance.viewMode === 'grid' ? 'active' : ''}
                        title={ui.viewGrid}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { viewMode: 'grid' })
                        }
                      >
                        <LayoutGrid size={11} />
                      </button>
                      <button
                        type="button"
                        className={appearance.viewMode === 'list' ? 'active' : ''}
                        title={ui.viewList}
                        onClick={() =>
                          void window.kapsul.groups.update(group.id, { viewMode: 'list' })
                        }
                      >
                        <List size={11} />
                      </button>
                    </div>
                    <div className="dg-seg-mini">
                      {(['sm', 'md', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className={appearance.iconSize === sz ? 'active' : ''}
                          onClick={() =>
                            void window.kapsul.groups.update(group.id, { iconSize: sz })
                          }
                        >
                          {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
                        </button>
                      ))}
                    </div>
                    <div className="dg-seg-mini">
                      {([2, 1, 0] as DesktopGroupLabelLines[]).map((lines) => (
                        <button
                          key={lines}
                          type="button"
                          className={appearance.labelLines === lines ? 'active' : ''}
                          onClick={() =>
                            void window.kapsul.groups.update(group.id, { labelLines: lines })
                          }
                        >
                          {lines === 0 ? ui.labelsOff : `${lines}L`}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className={`dg-quick-chip ${appearance.sortOrder !== 'manual' ? 'active' : ''}`}
                      onClick={() => {
                        const idx = SORT_CYCLE_ORDER.indexOf(appearance.sortOrder);
                        const nextSort = SORT_CYCLE_ORDER[(idx + 1) % SORT_CYCLE_ORDER.length];
                        void window.kapsul.groups.update(group.id, { sortOrder: nextSort });
                      }}
                    >
                      <ArrowUpDown size={10} />
                      <span>{ui.sortLabels[appearance.sortOrder]}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Inline Password Setup / Remove Drawer */}
            {isPwdOpen && (
              <div className="dg-pwd-drawer">
                {group.passwordProtected && (
                  <div className="dg-pwd-row">
                    <input
                      type="password"
                      className="dg-pwd-input"
                      placeholder={ui.currentPassword}
                      value={pwdCurrent}
                      autoFocus
                      onChange={(e) => setPwdCurrent(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') closePasswordDrawer();
                        if (e.key === 'Enter' && pwdMode === 'remove') void submitPasswordDrawer(group);
                      }}
                    />
                  </div>
                )}
                {pwdMode === 'set' && (
                  <>
                    <div className="dg-pwd-row">
                      <input
                        type="password"
                        className="dg-pwd-input"
                        placeholder={
                          group.passwordProtected
                            ? ui.newPasswordMin3
                            : ui.setPasswordMin3
                        }
                        value={pwdNew}
                        autoFocus={!group.passwordProtected}
                        onChange={(e) => setPwdNew(e.target.value)}
                      />
                    </div>
                    <div className="dg-pwd-row">
                      <input
                        className="dg-pwd-input"
                        placeholder={ui.secAnswerOptional}
                        title={pwdSecQuestion}
                        value={pwdSecAnswer}
                        onChange={(e) => setPwdSecAnswer(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') closePasswordDrawer();
                          if (e.key === 'Enter') void submitPasswordDrawer(group);
                        }}
                      />
                    </div>
                  </>
                )}
                <div className="dg-pwd-row">
                  <button
                    type="button"
                    className="dg-pwd-btn"
                    onClick={() => void submitPasswordDrawer(group)}
                  >
                    {pwdMode === 'remove' ? ui.remove : ui.save}
                  </button>
                  {group.passwordProtected && pwdMode === 'set' && (
                    <button
                      type="button"
                      className="dg-pwd-btn ghost"
                      onClick={() => {
                        setPwdMode('remove');
                        setPwdError(null);
                      }}
                    >
                      {ui.removeLock}
                    </button>
                  )}
                  <button type="button" className="dg-pwd-btn ghost" onClick={closePasswordDrawer}>
                    {ui.cancel}
                  </button>
                </div>
                {pwdError && <div className="dg-pwd-error">{pwdError}</div>}
              </div>
            )}

            {/* One-Time Recovery Key Banner */}
            {pwdRecoveryNotice && pwdRecoveryNotice.groupId === group.id && !group.collapsed && (
              <div className="dg-pwd-drawer">
                <div style={{ fontSize: 10.5, color: '#e4e4e7', fontWeight: 600 }}>
                  {ui.saveRecoveryKeyPrompt}
                </div>
                <div className="dg-pwd-row">
                  <code className="dg-recovery-code">{pwdRecoveryNotice.key}</code>
                  <button
                    type="button"
                    className="dg-pwd-btn"
                    onClick={() => void navigator.clipboard.writeText(pwdRecoveryNotice.key)}
                    title={ui.copy}
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    className="dg-pwd-btn ghost"
                    onClick={() => setPwdRecoveryNotice(null)}
                  >
                    OK
                  </button>
                </div>
              </div>
            )}

            {/* Icon Grid Body, Widget Body, OR Private Vault Lock Screen */}
            <div className={`dg-body ${group.collapsed ? 'collapsed' : ''}`}>
              {group.kind === 'todo' ? (
                <TodoWidgetBody group={group} lang={lang} />
              ) : group.kind === 'weather' ? (
                <WeatherWidgetBody group={group} lang={lang} />
              ) : isVaultLocked ? (
                <div className="dg-locked-vault">
                  {recoverGroupId === group.id ? (
                    <>
                      <div className="dg-locked-meta" style={{ fontWeight: 600, color: '#f4f4f5' }}>
                        {ui.passwordRecovery}
                      </div>
                      {group.hasRecovery ? (
                        <>
                          <div className="dg-todo-tabs" style={{ width: '100%' }}>
                            <button
                              type="button"
                              className={`dg-todo-tab ${recoverMethod === 'recovery-key' ? 'active' : ''}`}
                              onClick={() => {
                                setRecoverMethod('recovery-key');
                                setRecoverSecret('');
                                setRecoverError(null);
                              }}
                            >
                              {ui.keyTab}
                            </button>
                            {group.securityQuestion && (
                              <button
                                type="button"
                                className={`dg-todo-tab ${recoverMethod === 'security-question' ? 'active' : ''}`}
                                onClick={() => {
                                  setRecoverMethod('security-question');
                                  setRecoverSecret('');
                                  setRecoverError(null);
                                }}
                              >
                                {ui.questionTab}
                              </button>
                            )}
                          </div>
                          {recoverMethod === 'security-question' && group.securityQuestion && (
                            <div className="dg-locked-meta">{group.securityQuestion}</div>
                          )}
                          <input
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={
                              recoverMethod === 'recovery-key'
                                ? 'KPS-XXXX-XXXX-XXXX'
                                : ui.secAnswerPlaceholder
                            }
                            value={recoverSecret}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverSecret(e.target.value)}
                          />
                          <input
                            type="password"
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={ui.newPasswordPlaceholder}
                            value={recoverNewPwd}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverNewPwd(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitRecoverGroup(group);
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <div className="dg-locked-meta">
                            {ui.legacyResetPrompt(group.title)}
                          </div>
                          <input
                            className="dg-pwd-input"
                            style={{ width: '100%' }}
                            placeholder={group.title}
                            value={recoverSecret}
                            onFocus={() => window.kapsul.groups.setFocusable(true)}
                            onBlur={() => window.kapsul.groups.setFocusable(false)}
                            onChange={(e) => setRecoverSecret(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitRecoverGroup(group);
                            }}
                          />
                        </>
                      )}
                      <div className="dg-pwd-row" style={{ width: '100%' }}>
                        <button
                          type="button"
                          className="dg-pwd-btn"
                          style={{ flex: 1 }}
                          onClick={() => void submitRecoverGroup(group)}
                        >
                          {ui.reset}
                        </button>
                        <button
                          type="button"
                          className="dg-pwd-btn ghost"
                          onClick={() => {
                            setRecoverGroupId(null);
                            setRecoverError(null);
                            window.kapsul.groups.setFocusable(false);
                          }}
                        >
                          {ui.back}
                        </button>
                      </div>
                      {recoverError && <div className="dg-pwd-error">{recoverError}</div>}
                    </>
                  ) : (
                    <>
                      <div className="dg-locked-icon">
                        <Lock size={16} />
                      </div>
                      <div className="dg-locked-meta">
                        {ui.protectedHiddenItems(visibleCount ?? 0)}
                      </div>
                      <div className="dg-locked-form">
                        <input
                          type="password"
                          className="dg-pwd-input"
                          placeholder={ui.enterPasswordPlaceholder}
                          value={unlockInputs[group.id] || ''}
                          onFocus={() => window.kapsul.groups.setFocusable(true)}
                          onBlur={() => window.kapsul.groups.setFocusable(false)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUnlockInputs((prev) => ({ ...prev, [group.id]: val }));
                            if (unlockErrors[group.id]) {
                              setUnlockErrors((prev) => {
                                const next = { ...prev };
                                delete next[group.id];
                                return next;
                              });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void submitUnlockGroup(group.id);
                          }}
                        />
                        <button
                          type="button"
                          className="dg-pwd-btn"
                          onClick={() => void submitUnlockGroup(group.id)}
                        >
                          {ui.unlock}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="dg-forgot-link"
                        onClick={() => {
                          setRecoverGroupId(group.id);
                          setRecoverMethod('recovery-key');
                          setRecoverSecret('');
                          setRecoverNewPwd('');
                          setRecoverError(null);
                          window.kapsul.groups.setFocusable(true);
                        }}
                      >
                        {ui.forgotPassword}
                      </button>
                      {unlockErrors[group.id] && (
                        <div className="dg-pwd-error">{unlockErrors[group.id]}</div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
                  {isDropTarget && !group.collapsed && (
                    <div className="dg-drop-pill">
                      <Upload size={11} />
                      <span>
                        {dropSlot && dropSlot.groupId === group.id
                          ? ui.dropAtSlot(dropSlot.index + 1)
                          : ui.dropIntoSlot1}
                      </span>
                    </div>
                  )}

                  {group.items.length === 0 ? (
                    <div className={`dg-empty ${isDropTarget ? 'drop-ready' : ''}`}>
                      <Upload size={16} style={{ opacity: isDropTarget ? 1 : 0.65 }} />
                      <span>{isDropTarget ? ui.dropHereSlot : ui.emptyDropHint}</span>
                    </div>
                  ) : (
                    <div
                      className={`dg-grid view-${appearance.viewMode} size-${appearance.iconSize} labels-${appearance.labelLines}`}
                    >
                      {isDropTarget && dropSlot?.groupId === group.id && dropSlot.isExternal && (
                        <div className="dg-drop-ghost-slot" aria-hidden="true">
                          <Plus size={16} />
                          <span>{ui.dropHereSlot}</span>
                        </div>
                      )}
                      {sortedItems.map((item, idx) => {
                        const iconSrc = icons[item.currentPath];
                        const isItemDragging = draggingItemId === item.id;
                        const activeSlot =
                          dropSlot && dropSlot.groupId === group.id && !dropSlot.isExternal
                            ? dropSlot.index
                            : null;
                        const isDropBefore = activeSlot === idx && draggingItemId !== item.id;
                        const isDropAfter =
                          activeSlot === idx + 1 &&
                          idx === sortedItems.length - 1 &&
                          draggingItemId !== item.id;
                        const isRemoving = removingItemIds.has(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            data-item-index={idx}
                            className={`dg-item ${isItemDragging ? 'dragging-item' : ''} ${isDropBefore ? 'drop-before' : ''} ${isDropAfter ? 'drop-after' : ''} ${isRemoving ? 'removing' : ''}`}
                            title={item.name}
                            onPointerDown={(e) => startItemPointerDrag(e, group, item)}
                            onDoubleClick={() => {
                              if (Date.now() < suppressClickUntilRef.current) return;
                              void window.kapsul.groups.openItem(item.currentPath);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setGroupMenu(null);
                              const mx = Math.min(Math.max(window.innerWidth, viewport.w) - 210, e.clientX);
                              const my = Math.min(Math.max(window.innerHeight, viewport.h) - 138, e.clientY);
                              setItemMenu({ groupId: group.id, item, x: Math.max(8, mx), y: Math.max(8, my) });
                            }}
                          >
                            <div className="dg-item-glyph">
                              {item.storageMode === 'system' && item.systemIconId ? (
                                <SystemIconGlyph id={item.systemIconId} size={systemGlyphSize} />
                              ) : iconSrc ? (
                                <img src={iconSrc} alt="" draggable={false} />
                              ) : item.isDirectory ? (
                                <Folder size={Math.max(16, systemGlyphSize - 6)} color="#c49a5c" />
                              ) : (
                                <AppWindow
                                  size={Math.max(15, systemGlyphSize - 8)}
                                  color={isLightSurface ? '#52525b' : '#a1a1aa'}
                                />
                              )}
                            </div>
                            {(appearance.labelLines > 0 || appearance.viewMode === 'list') && (
                              <span className="dg-item-label">{item.name}</span>
                            )}
                          </button>
                        );
                      })}
                      {isDropTarget &&
                        dropSlot?.groupId === group.id &&
                        !dropSlot.isExternal &&
                        dropSlot.index >= sortedItems.length && (
                          <div className="dg-drop-ghost-slot" aria-hidden="true">
                            <Plus size={14} />
                            <span>{ui.dropHereSlot}</span>
                          </div>
                        )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Resize Grip */}
            {!group.locked && !group.collapsed && (
              <div
                className="dg-resize-handle"
                title={ui.resizeTitle}
                onPointerDown={(e) => startResize(e, group)}
              />
            )}
          </section>
        );
      })}

      {/* Group Right-Click Context Menu */}
      {groupMenu && (
        <div
          className="dg-ctx-menu"
          style={{ left: groupMenu.x, top: groupMenu.y, width: 232 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const targetId = groupMenu.group.id;
              setGroupMenu(null);
              void window.kapsul.groups.openCustomize(targetId);
            }}
          >
            <SlidersHorizontal size={12} />
            {ui.ctxCustomize}
          </button>
          <button
            type="button"
            onClick={() => {
              setGroupMenu(null);
              void handleRefreshGroup();
            }}
          >
            <RefreshCw size={12} />
            {ui.ctxRefreshIcons}
          </button>
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              beginRename(target);
            }}
          >
            <Pencil size={12} />
            {ui.ctxRenameGroup}
          </button>
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const target = groupMenu.group;
                if (target.passwordProtected) {
                  setGroupMenu(null);
                  void window.kapsul.groups.lock(target.id);
                } else {
                  beginPasswordDrawer(target, 'set');
                }
              }}
            >
              {groupMenu.group.passwordProtected ? <Lock size={12} /> : <KeyRound size={12} />}
              {groupMenu.group.passwordProtected
                ? ui.ctxLockPrivateGroup
                : ui.ctxProtectWithPassword}
            </button>
          )}
          {groupMenu.group.passwordProtected && !groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              onClick={() => beginPasswordDrawer(groupMenu.group, 'remove')}
            >
              <ShieldOff size={12} />
              {ui.ctxRemovePassword}
            </button>
          )}
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const targetId = groupMenu.group.id;
                setGroupMenu(null);
                void window.kapsul.groups.addSystemIcons(targetId);
              }}
            >
              <Monitor size={12} />
              {ui.ctxPullSystemIcons}
            </button>
          )}
          {!groupMenu.group.isPasswordLocked &&
            groupMenu.group.kind !== 'todo' &&
            groupMenu.group.kind !== 'weather' && (
            <button
              type="button"
              onClick={() => {
                const target = groupMenu.group;
                const nextView =
                  resolveGroupAppearance(target).viewMode === 'list' ? 'grid' : 'list';
                setGroupMenu(null);
                void window.kapsul.groups.update(target.id, { viewMode: nextView });
              }}
            >
              {resolveGroupAppearance(groupMenu.group).viewMode === 'list' ? (
                <LayoutGrid size={12} />
              ) : (
                <List size={12} />
              )}
              {resolveGroupAppearance(groupMenu.group).viewMode === 'list'
                ? ui.ctxSwitchToGrid
                : ui.ctxSwitchToList}
            </button>
          )}
          {groups.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const targetId = groupMenu.group.id;
                setGroupMenu(null);
                void window.kapsul.groups.applyStyleToAll(targetId);
              }}
            >
              <Paintbrush size={12} />
              {ui.ctxApplyStyleAll}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              void window.kapsul.groups.update(target.id, { locked: !target.locked });
            }}
          >
            {groupMenu.group.locked ? <PinOff size={12} /> : <Pin size={12} />}
            {groupMenu.group.locked ? ui.ctxUnpinPosition : ui.ctxPinPosition}
          </button>
          <button
            type="button"
            onClick={() => {
              const target = groupMenu.group;
              setGroupMenu(null);
              void window.kapsul.groups.update(target.id, { collapsed: !target.collapsed });
            }}
          >
            <ChevronDown size={12} className={`dg-chevron ${groupMenu.group.collapsed ? '' : 'expanded'}`} />
            {groupMenu.group.collapsed ? ui.ctxExpandGroup : ui.ctxCollapseToHeader}
          </button>
          {!groupMenu.group.isPasswordLocked && (
            <button
              type="button"
              className="danger"
              onClick={() => animatedDeleteGroup(groupMenu.group.id)}
            >
              <Trash2 size={12} />
              {ui.ctxRemoveGroupRestore}
            </button>
          )}
        </div>
      )}

      {/* Item Right-Click Context Menu */}
      {itemMenu && (
        <div
          className="dg-ctx-menu"
          style={{ left: itemMenu.x, top: itemMenu.y, width: 200 }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const target = itemMenu.item.currentPath;
              setItemMenu(null);
              void window.kapsul.groups.openItem(target);
            }}
          >
            <ExternalLink size={12} />
            {ui.ctxOpen}
          </button>
          {itemMenu.item.storageMode !== 'system' && (
            <button
              type="button"
              onClick={() => {
                const target = itemMenu.item.currentPath;
                setItemMenu(null);
                void window.kapsul.groups.showItemInFolder(target);
              }}
            >
              <FolderOpen size={12} />
              {ui.ctxShowInFolder}
            </button>
          )}
          <button
            type="button"
            className="danger"
            onClick={() => animatedRemoveItem(itemMenu.groupId, itemMenu.item.id)}
          >
            <RotateCcw size={12} />
            {itemMenu.item.storageMode === 'vaulted' || itemMenu.item.storageMode === 'system'
              ? ui.ctxReturnToDesktop
              : ui.ctxRemoveFromGroup}
          </button>
        </div>
      )}
      {/* Floating Drag Ghost for Pointer-Based Item Dragging */}
      {itemDrag?.active && (
        <div
          className="dg-drag-ghost"
          style={{ left: itemDrag.curX + 14, top: itemDrag.curY + 14 }}
          aria-hidden="true"
        >
          <div className="dg-drag-ghost-icon">
            {itemDrag.item.storageMode === 'system' && itemDrag.item.systemIconId ? (
              <SystemIconGlyph id={itemDrag.item.systemIconId} size={20} />
            ) : icons[itemDrag.item.currentPath] ? (
              <img src={icons[itemDrag.item.currentPath]} alt="" draggable={false} />
            ) : itemDrag.item.isDirectory ? (
              <Folder size={18} color="#c49a5c" />
            ) : (
              <AppWindow size={18} color="#d4d4d8" />
            )}
          </div>
          <div className="dg-drag-ghost-meta">
            <span className="dg-drag-ghost-label">{itemDrag.item.name}</span>
            {itemDrag.targetGroupId && itemDrag.targetGroupId !== itemDrag.fromGroupId && itemDrag.targetGroupTitle ? (
              <span className="dg-drag-ghost-badge">{itemDrag.targetGroupTitle}</span>
            ) : !itemDrag.overAnyGroup ? (
              <span className="dg-drag-ghost-badge">{ui.dropToDesktop}</span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
