import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bookmark,
  ChevronDown,
  ChevronRight,
  History,
  Image as ImageIcon,
  Layers,
  Lock,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  AntiScrambleStatus,
  AppLanguage,
  AppSettings,
  AutoWatchStatus,
  DesktopZoneDef,
  DesktopZoneRestoreResult,
  DesktopZoneSnapshot,
  LiveDesktopState,
  NamedZoneProfile,
  ZoneLayoutPlan,
  ZonePatternId,
  ZoneVisualStyle,
  ZoneWallpaperTheme,
} from '@shared/types';
import { getLocalizedZonePatterns, SEMANTIC_GROUP_I18N, useI18n } from '../i18n';
import { formatRelativeTime } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { ZonesLivePreview } from './LiveDesktopPreview';

interface DesktopZonesStudioProps {
  settings: AppSettings;
  wallpaperUrl?: string | null;
  watchStatus: AutoWatchStatus | null;
  antiScrambleStatus: AntiScrambleStatus | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRestoreIconsNow: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const ACCENT_SWATCHES = ['#38bdf8', '#f59e0b', '#f43f5e', '#34d399', '#e879f9', '#fb923c', '#a3a8b8'];

interface ZonesStudioUi {
  readLiveFailed: string;
  profileSaved: (name: string) => string;
  profileSaveFailed: string;
  profileSwitched: (name: string, count: number) => string;
  profileDeleted: (name: string) => string;
  profileLabel: string;
  visualZonesLabel: string;
  customLabel: string;
  appliedZones: (count: number, withWallpaper: boolean) => string;
  applyZonesFailed: string;
  restoredPartial: (restored: number, total: number) => string;
  restoredFull: (restored: number) => string;
  restoreFailed: string;
  restoreSummary: (restored: number, total: number) => string;
  dismiss: string;
  restoreBtn: string;
  tabZone: string;
  tabStyle: string;
  tabProfiles: string;
  tabGuard: string;
  profilePresets: string[];
  autoWatchDesc: string;
  lastPlaced: string;
  genericError: string;
  confirmDesc: (applyWallpaper: boolean, applyIconPositions: boolean, iconCount: number) => ReactNode;
}

const UI: Record<AppLanguage, ZonesStudioUi> = {
  tr: {
    readLiveFailed: 'Canlı masaüstü durumu okunamadı.',
    profileSaved: (name) => `"${name}" masaüstü profili kaydedildi.`,
    profileSaveFailed: 'Profil kaydedilemedi.',
    profileSwitched: (name, count) => `"${name}" profiline geçildi (${count} ikon yerleştirildi).`,
    profileDeleted: (name) => `"${name}" profili silindi.`,
    profileLabel: 'Profil',
    visualZonesLabel: 'Görsel Bölgeler',
    customLabel: 'Özel',
    appliedZones: (count, withWp) =>
      `${count} masaüstü ikonu bölgelere yerleştirildi${withWp ? ' ve bölge arkaplanı uygulandı' : ''}.`,
    applyZonesFailed: 'Bölge düzeni uygulanamadı.',
    restoredPartial: (restored, total) => `Kısmi geri yükleme (${restored}/${total} simge).`,
    restoredFull: (restored) => `Eski masaüstü geri yüklendi (${restored} ikon).`,
    restoreFailed: 'Geri yükleme başarısız.',
    restoreSummary: (restored, total) => `Geri Yükleme: ${restored}/${total} simge yerleştirildi.`,
    dismiss: 'Kapat',
    restoreBtn: 'Geri Yükle',
    tabZone: 'Bölge',
    tabStyle: 'Görünüm',
    tabProfiles: 'Profiller',
    tabGuard: 'Koruma',
    profilePresets: ['İş', 'Oyun', 'Odak', 'Sunum'],
    autoWatchDesc: 'Masaüstüne eklenen yeni ikonları otomatik ilgili bölgeye yerleştirir.',
    lastPlaced: 'Son yerleştirilen:',
    genericError: 'Hata',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        Hiçbir dosya klasöre taşınmaz; mevcut duvar kağıdın ve tüm ikon koordinatların otomatik yedeklenir.
        {applyWp && ' Etiketli bölge arkaplanı uygulanacak.'}
        {applyIcons && ` ${iconCount} masaüstü ikonu kendi bölgelerine yerleştirilecek.`}
        {' '}İstediğin zaman tek tıkla <strong>Geri Yükle</strong> yapabilirsin.
      </>
    ),
  },
  en: {
    readLiveFailed: 'Failed to read live desktop state.',
    profileSaved: (name) => `Saved desktop profile "${name}".`,
    profileSaveFailed: 'Failed to save profile.',
    profileSwitched: (name, count) => `Switched to "${name}" profile (${count} icons placed).`,
    profileDeleted: (name) => `Deleted profile "${name}".`,
    profileLabel: 'Profile',
    visualZonesLabel: 'Visual Zones',
    customLabel: 'Custom',
    appliedZones: (count, withWp) =>
      `Placed ${count} desktop icons into zones${withWp ? ' and applied zone wallpaper' : ''}.`,
    applyZonesFailed: 'Failed to apply zone layout.',
    restoredPartial: (restored, total) => `Partially restored (${restored}/${total} icons).`,
    restoredFull: (restored) => `Original desktop restored (${restored} icons).`,
    restoreFailed: 'Restore failed.',
    restoreSummary: (restored, total) => `Restore Summary: ${restored}/${total} icons placed.`,
    dismiss: 'Dismiss',
    restoreBtn: 'Restore',
    tabZone: 'Zone',
    tabStyle: 'Style',
    tabProfiles: 'Profiles',
    tabGuard: 'Guard',
    profilePresets: ['Work', 'Gaming', 'Focus', 'Presentation'],
    autoWatchDesc: 'Automatically routes new desktop icons into their matching zone.',
    lastPlaced: 'Last placed:',
    genericError: 'Error',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        No files will be moved into folders. Your current wallpaper and all icon coordinates are backed up automatically.
        {applyWp && ' Labeled zone wallpaper will be applied.'}
        {applyIcons && ` ${iconCount} desktop icons will be aligned into their zones.`}
        {' '}You can restore your original desktop anytime in one click.
      </>
    ),
  },
  de: {
    readLiveFailed: 'Live-Desktop-Status konnte nicht gelesen werden.',
    profileSaved: (name) => `Desktop-Profil „${name}“ gespeichert.`,
    profileSaveFailed: 'Profil konnte nicht gespeichert werden.',
    profileSwitched: (name, count) => `Zu Profil „${name}“ gewechselt (${count} Symbole platziert).`,
    profileDeleted: (name) => `Profil „${name}“ gelöscht.`,
    profileLabel: 'Profil',
    visualZonesLabel: 'Visuelle Zonen',
    customLabel: 'Benutzerdefiniert',
    appliedZones: (count, withWp) =>
      `${count} Desktop-Symbole in Zonen platziert${withWp ? ' und Zonen-Hintergrund angewendet' : ''}.`,
    applyZonesFailed: 'Zonenlayout konnte nicht angewendet werden.',
    restoredPartial: (restored, total) => `Teilweise wiederhergestellt (${restored}/${total} Symbole).`,
    restoredFull: (restored) => `Ursprünglicher Desktop wiederhergestellt (${restored} Symbole).`,
    restoreFailed: 'Wiederherstellung fehlgeschlagen.',
    restoreSummary: (restored, total) => `Wiederherstellung: ${restored}/${total} Symbole platziert.`,
    dismiss: 'Schließen',
    restoreBtn: 'Wiederherstellen',
    tabZone: 'Zone',
    tabStyle: 'Stil',
    tabProfiles: 'Profile',
    tabGuard: 'Schutz',
    profilePresets: ['Arbeit', 'Gaming', 'Fokus', 'Präsentation'],
    autoWatchDesc: 'Leitet neue Desktop-Symbole automatisch in die passende Zone.',
    lastPlaced: 'Zuletzt platziert:',
    genericError: 'Fehler',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        Es werden keine Dateien in Ordner verschoben. Dein aktueller Hintergrund und alle Symbolkoordinaten werden automatisch gesichert.
        {applyWp && ' Beschrifteter Zonen-Hintergrund wird angewendet.'}
        {applyIcons && ` ${iconCount} Desktop-Symbole werden in ihren Zonen ausgerichtet.`}
        {' '}Du kannst deinen ursprünglichen Desktop jederzeit mit einem Klick wiederherstellen.
      </>
    ),
  },
  es: {
    readLiveFailed: 'No se pudo leer el estado actual del escritorio.',
    profileSaved: (name) => `Perfil de escritorio "${name}" guardado.`,
    profileSaveFailed: 'No se pudo guardar el perfil.',
    profileSwitched: (name, count) => `Cambiado al perfil "${name}" (${count} íconos ubicados).`,
    profileDeleted: (name) => `Perfil "${name}" eliminado.`,
    profileLabel: 'Perfil',
    visualZonesLabel: 'Zonas visuales',
    customLabel: 'Personalizado',
    appliedZones: (count, withWp) =>
      `Se ubicaron ${count} íconos del escritorio en zonas${withWp ? ' y se aplicó el fondo de zonas' : ''}.`,
    applyZonesFailed: 'No se pudo aplicar el diseño de zonas.',
    restoredPartial: (restored, total) => `Restauración parcial (${restored}/${total} íconos).`,
    restoredFull: (restored) => `Escritorio original restaurado (${restored} íconos).`,
    restoreFailed: 'Error al restaurar.',
    restoreSummary: (restored, total) => `Resumen de restauración: ${restored}/${total} íconos ubicados.`,
    dismiss: 'Cerrar',
    restoreBtn: 'Restaurar',
    tabZone: 'Zona',
    tabStyle: 'Estilo',
    tabProfiles: 'Perfiles',
    tabGuard: 'Protección',
    profilePresets: ['Trabajo', 'Juegos', 'Enfoque', 'Presentación'],
    autoWatchDesc: 'Envía automáticamente los nuevos íconos del escritorio a su zona correspondiente.',
    lastPlaced: 'Último ubicado:',
    genericError: 'Error',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        No se moverá ningún archivo a carpetas. Tu fondo actual y todas las coordenadas de íconos se respaldan automáticamente.
        {applyWp && ' Se aplicará el fondo con etiquetas de zona.'}
        {applyIcons && ` Se alinearán ${iconCount} íconos del escritorio en sus zonas.`}
        {' '}Puedes restaurar tu escritorio original en cualquier momento con un clic.
      </>
    ),
  },
  fr: {
    readLiveFailed: "Impossible de lire l'état en direct du bureau.",
    profileSaved: (name) => `Profil de bureau « ${name} » enregistré.`,
    profileSaveFailed: "Impossible d'enregistrer le profil.",
    profileSwitched: (name, count) => `Bascule vers le profil « ${name} » (${count} icônes placées).`,
    profileDeleted: (name) => `Profil « ${name} » supprimé.`,
    profileLabel: 'Profil',
    visualZonesLabel: 'Zones visuelles',
    customLabel: 'Personnalisé',
    appliedZones: (count, withWp) =>
      `${count} icônes du bureau placées dans leurs zones${withWp ? ' et fond de zones appliqué' : ''}.`,
    applyZonesFailed: "Impossible d'appliquer la disposition des zones.",
    restoredPartial: (restored, total) => `Restauration partielle (${restored}/${total} icônes).`,
    restoredFull: (restored) => `Bureau d'origine restauré (${restored} icônes).`,
    restoreFailed: 'Échec de la restauration.',
    restoreSummary: (restored, total) => `Résumé de restauration : ${restored}/${total} icônes placées.`,
    dismiss: 'Fermer',
    restoreBtn: 'Restaurer',
    tabZone: 'Zone',
    tabStyle: 'Style',
    tabProfiles: 'Profils',
    tabGuard: 'Protection',
    profilePresets: ['Travail', 'Jeu', 'Focus', 'Présentation'],
    autoWatchDesc: 'Place automatiquement les nouvelles icônes du bureau dans leur zone correspondante.',
    lastPlaced: 'Dernière placée :',
    genericError: 'Erreur',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        Aucun fichier ne sera déplacé dans des dossiers. Votre fond d'écran actuel et toutes les coordonnées des icônes sont sauvegardés automatiquement.
        {applyWp && ' Le fond de zones étiqueté sera appliqué.'}
        {applyIcons && ` ${iconCount} icônes du bureau seront alignées dans leurs zones.`}
        {" "}Vous pouvez restaurer votre bureau d'origine à tout moment en un clic.
      </>
    ),
  },
  pt: {
    readLiveFailed: 'Não foi possível ler o estado ao vivo da área de trabalho.',
    profileSaved: (name) => `Perfil da área de trabalho "${name}" salvo.`,
    profileSaveFailed: 'Falha ao salvar o perfil.',
    profileSwitched: (name, count) => `Alterado para o perfil "${name}" (${count} ícones posicionados).`,
    profileDeleted: (name) => `Perfil "${name}" excluído.`,
    profileLabel: 'Perfil',
    visualZonesLabel: 'Zonas visuais',
    customLabel: 'Personalizado',
    appliedZones: (count, withWp) =>
      `${count} ícones da área de trabalho posicionados nas zonas${withWp ? ' e papel de parede das zonas aplicado' : ''}.`,
    applyZonesFailed: 'Falha ao aplicar o layout de zonas.',
    restoredPartial: (restored, total) => `Restaurado parcialmente (${restored}/${total} ícones).`,
    restoredFull: (restored) => `Área de trabalho original restaurada (${restored} ícones).`,
    restoreFailed: 'Falha ao restaurar.',
    restoreSummary: (restored, total) => `Resumo da restauração: ${restored}/${total} ícones posicionados.`,
    dismiss: 'Fechar',
    restoreBtn: 'Restaurar',
    tabZone: 'Zona',
    tabStyle: 'Estilo',
    tabProfiles: 'Perfis',
    tabGuard: 'Proteção',
    profilePresets: ['Trabalho', 'Jogos', 'Foco', 'Apresentação'],
    autoWatchDesc: 'Direciona automaticamente novos ícones da área de trabalho para a zona correspondente.',
    lastPlaced: 'Último posicionado:',
    genericError: 'Erro',
    confirmDesc: (applyWp, applyIcons, iconCount) => (
      <>
        Nenhum arquivo será movido para pastas. Seu papel de parede atual e todas as coordenadas dos ícones são salvos automaticamente.
        {applyWp && ' O papel de parede com zonas identificadas será aplicado.'}
        {applyIcons && ` ${iconCount} ícones da área de trabalho serão alinhados em suas zonas.`}
        {' '}Você pode restaurar sua área de trabalho original a qualquer momento em um clique.
      </>
    ),
  },
};

export function DesktopZonesStudio({
  settings,
  wallpaperUrl,
  watchStatus,
  antiScrambleStatus,
  onUpdateSettings,
  onRestoreIconsNow,
  onToast,
}: DesktopZonesStudioProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const localizedPatterns = useMemo(() => getLocalizedZonePatterns(lang), [lang]);
  const semText = SEMANTIC_GROUP_I18N[lang];
  const onToastRef = useRef(onToast);
  const langRef = useRef(lang);
  onToastRef.current = onToast;
  langRef.current = lang;

  const [liveState, setLiveState] = useState<LiveDesktopState | null>(null);
  const [loading, setLoading] = useState(false);

  const [patternId, setPatternId] = useState<ZonePatternId>('command-quad');
  const [zones, setZones] = useState<DesktopZoneDef[]>(() =>
    getLocalizedZonePatterns(lang)[0].zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }))
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string>(localizedPatterns[0].zones[0].id);
  const [manualOverrides, setManualOverrides] = useState<Record<string, string>>({});

  const [style, setStyle] = useState<ZoneVisualStyle>({
    theme: 'current-wallpaper',
    panelOpacity: 0.72,
    showSubtitles: true,
    showGridOverlay: true,
    applyWallpaper: true,
    applyIconPositions: true,
  });
  const [customPreviewUrl, setCustomPreviewUrl] = useState<string | null>(null);

  const [plan, setPlan] = useState<ZoneLayoutPlan | null>(null);
  const [snapshots, setSnapshots] = useState<DesktopZoneSnapshot[]>([]);
  const [savedProfiles, setSavedProfiles] = useState<NamedZoneProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [switchingProfileId, setSwitchingProfileId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [lastRestoreReport, setLastRestoreReport] = useState<DesktopZoneRestoreResult | null>(null);

  // Clean collapsible inspector drawers
  const [openDrawer, setOpenDrawer] = useState<'zone' | 'appearance' | 'profiles' | 'protection'>('zone');
  const [showAssignTable, setShowAssignTable] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const prevLangRef = useRef(lang);
  const restoredProfileRef = useRef(false);

  useEffect(() => {
    if (prevLangRef.current === lang) return;
    const prevLocalized = getLocalizedZonePatterns(prevLangRef.current);
    prevLangRef.current = lang;
    const prevPat = prevLocalized.find((p) => p.id === patternId);
    const nextPat = localizedPatterns.find((p) => p.id === patternId);
    if (!nextPat) return;
    setZones((prev) =>
      prev.map((cur) => {
        const prevDef = prevPat?.zones.find((z) => z.id === cur.id);
        const nextDef = nextPat.zones.find((z) => z.id === cur.id);
        if (!nextDef) return cur;
        return {
          ...cur,
          title: !prevDef || cur.title === prevDef.title ? nextDef.title : cur.title,
          subtitle: !prevDef || cur.subtitle === prevDef.subtitle ? nextDef.subtitle : cur.subtitle,
        };
      })
    );
  }, [lang, localizedPatterns, patternId]);

  const loadDesktopAndSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const shouldRestoreProfile = !restoredProfileRef.current;
      const [st, snaps, profiles, activeProfile] = await Promise.all([
        window.kapsul.zones.readState(),
        window.kapsul.zones.snapshots(),
        window.kapsul.zones.listProfiles().catch(() => [] as NamedZoneProfile[]),
        shouldRestoreProfile
          ? window.kapsul.zones.getActiveProfile().catch(() => null)
          : Promise.resolve(null),
      ]);
      setLiveState(st);
      setSnapshots(snaps);
      setSavedProfiles(profiles);

      if (shouldRestoreProfile) {
        restoredProfileRef.current = true;
        if (activeProfile && activeProfile.zones && activeProfile.zones.length > 0) {
          setPatternId(activeProfile.patternId);
          const clonedZones = activeProfile.zones.map((z) => ({
            ...z,
            matchGroups: [...z.matchGroups],
          }));
          setZones(clonedZones);
          setSelectedZoneId(clonedZones[0]?.id ?? '');
          setManualOverrides(activeProfile.manualOverrides ?? {});
          setActiveProfileId(activeProfile.profileId ?? null);
          if (activeProfile.style) setStyle(activeProfile.style);
        }
      }
    } catch (err) {
      onToastRef.current(
        err instanceof Error
          ? err.message
          : UI[langRef.current].readLiveFailed,
        true
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDesktopAndSnapshots();
    const unsub = window.kapsul.zones.onProfileSwitched((info) => {
      if (info.profileId !== undefined) setActiveProfileId(info.profileId ?? null);
      restoredProfileRef.current = false;
      void loadDesktopAndSnapshots();
    });
    return () => unsub();
  }, [loadDesktopAndSnapshots]);

  useEffect(() => {
    if (!liveState) return;
    let cancelled = false;
    window.kapsul.zones
      .plan({
        state: {
          workArea: liveState.workArea,
          dpi: liveState.dpi,
          spacing: liveState.spacing,
          icons: liveState.icons,
        },
        zones,
        manualOverrides,
      })
      .then((next) => {
        if (!cancelled) setPlan(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [liveState, zones, manualOverrides]);

  const handleSelectPattern = (id: ZonePatternId) => {
    const found = localizedPatterns.find((p) => p.id === id);
    if (!found) return;
    setPatternId(id);
    const cloned = found.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }));
    setZones(cloned);
    setSelectedZoneId(cloned[0]?.id ?? '');
    setManualOverrides({});
    setActiveProfileId(null);
  };

  const handleSaveProfile = async () => {
    const clean = profileNameInput.trim();
    if (!clean) return;
    setSavingProfile(true);
    try {
      const res = await window.kapsul.zones.saveProfile({
        name: clean,
        patternId,
        zones,
        style,
        manualOverrides,
      });
      setSavedProfiles(res.profiles);
      setActiveProfileId(res.profile.id);
      setProfileNameInput('');
      onToast(ui.profileSaved(res.profile.name));
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : ui.profileSaveFailed,
        true
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLoadProfileIntoEditor = (prof: NamedZoneProfile) => {
    setActiveProfileId(prof.id);
    setPatternId(prof.patternId);
    const cloned = prof.zones.map((z) => ({ ...z, matchGroups: [...z.matchGroups] }));
    setZones(cloned);
    setSelectedZoneId(cloned[0]?.id ?? '');
    setManualOverrides({ ...(prof.manualOverrides ?? {}) });
    setStyle({ ...prof.style });
    setProfileNameInput(prof.name);
  };

  const handleQuickApplyProfile = async (prof: NamedZoneProfile) => {
    handleLoadProfileIntoEditor(prof);
    setSwitchingProfileId(prof.id);
    try {
      const res = await window.kapsul.zones.applyProfile(prof.id);
      if (res.ok) {
        await loadDesktopAndSnapshots();
        onToast(ui.profileSwitched(prof.name, res.positionedCount ?? 0));
      } else {
        onToast(res.error || ui.genericError, true);
      }
    } finally {
      setSwitchingProfileId(null);
    }
  };

  const handleDeleteProfile = async (profileId: string, name: string) => {
    const next = await window.kapsul.zones.deleteProfile(profileId);
    setSavedProfiles(next);
    if (activeProfileId === profileId) setActiveProfileId(null);
    onToast(ui.profileDeleted(name));
  };

  const handlePickCustomImage = async () => {
    const res = await window.kapsul.zones.pickImage();
    if (!res) return;
    setCustomPreviewUrl(res.previewDataUrl);
    setStyle((prev) => ({ ...prev, theme: 'custom-image', customImagePath: res.path }));
  };

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) ?? zones[0],
    [zones, selectedZoneId]
  );

  const updateSelectedZone = (patch: Partial<DesktopZoneDef>) => {
    if (!selectedZone) return;
    setZones((prev) => prev.map((z) => (z.id === selectedZone.id ? { ...z, ...patch } : z)));
  };

  const handleApply = async () => {
    if (!liveState || !plan) return;
    setConfirmOpen(false);
    setApplying(true);
    try {
      const patMeta = localizedPatterns.find((p) => p.id === patternId);
      const activeNamed = savedProfiles.find((p) => p.id === activeProfileId);
      const res = await window.kapsul.zones.apply({
        label: activeNamed
          ? `${ui.profileLabel}: ${activeNamed.name}`
          : `${ui.visualZonesLabel}: ${patMeta?.name ?? ui.customLabel}`,
        profileId: activeNamed?.id ?? null,
        profileName: activeNamed?.name ?? null,
        patternId,
        zones,
        style,
        manualOverrides,
      });
      await loadDesktopAndSnapshots();
      onToast(ui.appliedZones(res.positionedCount, Boolean(res.wallpaperPath)));
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : ui.applyZonesFailed,
        true
      );
    } finally {
      setApplying(false);
    }
  };

  const handleRestore = async (snapshotId: string) => {
    setRestoringId(snapshotId);
    try {
      const res = await window.kapsul.zones.restore(snapshotId);
      setLastRestoreReport(res);
      await loadDesktopAndSnapshots();
      const hasPartial = res.unplacedIcons.length > 0 || Boolean(res.wallpaperWarning);
      onToast(
        hasPartial
          ? ui.restoredPartial(res.restoredIcons, res.totalSnapshotIcons)
          : ui.restoredFull(res.restoredIcons),
        hasPartial
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : ui.restoreFailed,
        true
      );
    } finally {
      setRestoringId(null);
    }
  };

  const themes: Array<{ id: ZoneWallpaperTheme; label: string }> = [
    { id: 'current-wallpaper', label: t('themeCurrentWp') },
    { id: 'obsidian-grid', label: t('themeObsidian') },
    { id: 'midnight-slate', label: t('themeSlate') },
    { id: 'amber-studio', label: t('themeAmber') },
    { id: 'custom-image', label: t('themeCustom') },
  ];

  const monitorBgStyle = useMemo<CSSProperties>(() => {
    const activeImg =
      style.theme === 'custom-image'
        ? customPreviewUrl
        : style.theme === 'current-wallpaper'
          ? liveState?.wallpaperPreviewDataUrl || wallpaperUrl
          : null;

    if (activeImg) {
      return {
        backgroundImage: `linear-gradient(rgba(8,10,15,0.12), rgba(8,10,15,0.16)), url("${activeImg}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }
    if (style.theme === 'midnight-slate') {
      return { background: 'linear-gradient(135deg, #0a101d 0%, #11192a 100%)' };
    }
    if (style.theme === 'amber-studio') {
      return { background: 'linear-gradient(135deg, #110f0d 0%, #191511 100%)' };
    }
    return {
      backgroundColor: 'var(--blueprint-bg)',
      backgroundImage: 'radial-gradient(var(--blueprint-dot) 1px, transparent 1px)',
      backgroundSize: '14px 14px',
    };
  }, [style.theme, customPreviewUrl, liveState?.wallpaperPreviewDataUrl, wallpaperUrl]);

  const iconLookup = useMemo(() => {
    const map = new Map<string, LiveDesktopState['icons'][number]>();
    for (const ic of liveState?.icons ?? []) {
      map.set(ic.parsingPath || ic.name, ic);
    }
    return map;
  }, [liveState]);

  const latestRestorableSnapshot = useMemo(
    () => snapshots.find((s) => !s.restored) ?? snapshots[0] ?? null,
    [snapshots]
  );

  return (
    <div className="desk-mode-stack">
      {lastRestoreReport && (lastRestoreReport.unplacedIcons.length > 0 || lastRestoreReport.wallpaperWarning) && (
        <div className="winget-strip error">
          <AlertTriangle size={14} color="var(--status-warn)" />
          <span style={{ flex: 1 }}>
            {ui.restoreSummary(lastRestoreReport.restoredIcons, lastRestoreReport.totalSnapshotIcons)}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setLastRestoreReport(null)}>
            {ui.dismiss}
          </button>
        </div>
      )}

      {/* Compact 1-Row Pattern Picker + Primary Action */}
      <div className="desk-v2-topbar">
        <div className="desk-template-pills">
          {localizedPatterns.map((pat) => (
            <button
              key={pat.id}
              type="button"
              className={`desk-template-pill ${patternId === pat.id ? 'active' : ''}`}
              onClick={() => handleSelectPattern(pat.id)}
              title={pat.tagline}
            >
              <span className="desk-tpl-mini" aria-hidden="true">
                {pat.zones.map((z) => (
                  <span
                    key={z.id}
                    style={{
                      left: `${z.xPct}%`,
                      top: `${z.yPct}%`,
                      width: `${z.wPct}%`,
                      height: `${z.hPct}%`,
                      borderColor: z.accent,
                    }}
                  />
                ))}
              </span>
              <span>{pat.name}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={loadDesktopAndSnapshots}
            disabled={loading}
            title={t('refreshIconsBtn')}
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
          </button>
          {latestRestorableSnapshot && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={restoringId !== null || applying}
              onClick={() => void handleRestore(latestRestorableSnapshot.id)}
            >
              <RotateCcw size={12} />
              <span>{ui.restoreBtn}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={applying || !liveState || !plan || (!style.applyWallpaper && !style.applyIconPositions)}
            onClick={() => setConfirmOpen(true)}
          >
            <Play size={11} fill="currentColor" />
            <span>{applying ? t('applying') : t('applyToDesktopBtn')}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Live Preview + Unified Inspector */}
      <div className="desk-studio-grid">
        <ZonesLivePreview
          liveState={liveState}
          plan={plan}
          style={style}
          monitorBgStyle={monitorBgStyle}
          selectedZoneId={selectedZone?.id ?? ''}
          onSelectZone={(id) => {
            setSelectedZoneId(id);
            setOpenDrawer('zone');
          }}
        />

        {/* Single Clean Tabbed Inspector (Zone / Appearance / Profiles / Guard) */}
        <div className="desk-inspector-card">
          <div className="desk-inspector-tabs">
            <button
              type="button"
              className={openDrawer === 'zone' ? 'active' : ''}
              onClick={() => setOpenDrawer('zone')}
            >
              <Layers size={12} />
              <span>{ui.tabZone}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'appearance' ? 'active' : ''}
              onClick={() => setOpenDrawer('appearance')}
            >
              <SlidersHorizontal size={12} />
              <span>{ui.tabStyle}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'profiles' ? 'active' : ''}
              onClick={() => setOpenDrawer('profiles')}
            >
              <Bookmark size={12} />
              <span>{ui.tabProfiles}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'protection' ? 'active' : ''}
              onClick={() => setOpenDrawer('protection')}
            >
              <Radar size={12} />
              <span>{ui.tabGuard}</span>
            </button>
          </div>

          <div className="desk-inspector-body">
            {openDrawer === 'zone' && selectedZone && (
              <>
                <div className="desk-group-tabs" style={{ marginBottom: 4 }}>
                  {zones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      className={`desk-group-tab ${z.id === selectedZone.id ? 'active' : ''}`}
                      onClick={() => setSelectedZoneId(z.id)}
                    >
                      <span className="cat-dot" style={{ background: z.accent, width: 6, height: 6 }} />
                      <span className="desk-group-tab-name">{z.title}</span>
                    </button>
                  ))}
                </div>

                <label className="field-label">
                  <span>{t('zoneTitleLabel')}</span>
                  <input
                    className="text-input"
                    value={selectedZone.title}
                    onChange={(e) => updateSelectedZone({ title: e.target.value })}
                  />
                </label>

                <label className="field-label">
                  <span>{t('zoneSubLabel')}</span>
                  <input
                    className="text-input"
                    value={selectedZone.subtitle}
                    onChange={(e) => updateSelectedZone({ subtitle: e.target.value })}
                  />
                </label>

                <div className="field-label">
                  <span>{t('accentColorLabel')}</span>
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`color-swatch ${selectedZone.accent === hex ? 'active' : ''}`}
                        style={{ background: hex, width: 19, height: 19 }}
                        onClick={() => updateSelectedZone({ accent: hex })}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {openDrawer === 'appearance' && (
              <>
                <div className="theme-grid" style={{ marginBottom: 4 }}>
                  {themes.map((th) => (
                    <button
                      key={th.id}
                      type="button"
                      className={`theme-chip ${style.theme === th.id ? 'active' : ''}`}
                      onClick={() => {
                        if (th.id === 'custom-image') {
                          void handlePickCustomImage();
                        } else {
                          setStyle((prev) => ({ ...prev, theme: th.id }));
                        }
                      }}
                    >
                      {th.id === 'custom-image' && <ImageIcon size={12} />}
                      {th.label}
                    </button>
                  ))}
                </div>

                <div className="slider-row">
                  <div className="meter-label">
                    <span>{t('panelOpacity')}</span>
                    <strong className="mono">{Math.round(style.panelOpacity * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.92}
                    step={0.03}
                    value={style.panelOpacity}
                    onChange={(e) => setStyle({ ...style, panelOpacity: Number(e.target.value) })}
                    style={{ width: '100%', accentColor: 'var(--ink-primary)' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="desk-v2-switch-row">
                    <span className="desk-v2-switch-label">{t('optApplyWp')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={style.applyWallpaper}
                      className={`toggle-switch ${style.applyWallpaper ? 'on' : ''}`}
                      onClick={() => setStyle({ ...style, applyWallpaper: !style.applyWallpaper })}
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                  <div className="desk-v2-switch-row">
                    <span className="desk-v2-switch-label">{t('optApplyIcons')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={style.applyIconPositions}
                      className={`toggle-switch ${style.applyIconPositions ? 'on' : ''}`}
                      onClick={() => setStyle({ ...style, applyIconPositions: !style.applyIconPositions })}
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                  <div className="desk-v2-switch-row">
                    <span className="desk-v2-switch-label">{t('optShowSubtitles')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={style.showSubtitles}
                      className={`toggle-switch ${style.showSubtitles ? 'on' : ''}`}
                      onClick={() => setStyle({ ...style, showSubtitles: !style.showSubtitles })}
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                  <div className="desk-v2-switch-row">
                    <span className="desk-v2-switch-label">{t('optShowGrid')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={style.showGridOverlay}
                      className={`toggle-switch ${style.showGridOverlay ? 'on' : ''}`}
                      onClick={() => setStyle({ ...style, showGridOverlay: !style.showGridOverlay })}
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {openDrawer === 'profiles' && (
              <>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="text-input"
                    style={{ flex: 1, minWidth: 0 }}
                    placeholder={t('zoneProfilePlaceholder')}
                    value={profileNameInput}
                    onChange={(e) => setProfileNameInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveProfile();
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={!profileNameInput.trim() || savingProfile}
                    onClick={() => void handleSaveProfile()}
                  >
                    <Save size={12} />
                    {t('zoneProfileSaveBtn')}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {ui.profilePresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={() => setProfileNameInput(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                </div>

                {savedProfiles.length === 0 ? (
                  <div className="desk-locked-note">{t('zoneProfileEmptyHint')}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {savedProfiles.map((prof) => {
                      const isCurrent = activeProfileId === prof.id;
                      return (
                        <div
                          key={prof.id}
                          className={`desk-profile-row ${isCurrent ? 'active' : ''}`}
                        >
                          <button
                            type="button"
                            className="desk-profile-name"
                            onClick={() => handleLoadProfileIntoEditor(prof)}
                          >
                            {prof.name}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                            disabled={switchingProfileId === prof.id || applying}
                            onClick={() => void handleQuickApplyProfile(prof)}
                          >
                            <Play size={9} fill="currentColor" />
                            {switchingProfileId === prof.id ? '...' : t('zoneProfileApplyBtn')}
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 24, height: 24 }}
                            onClick={() => void handleDeleteProfile(prof.id, prof.name)}
                            title={t('zoneProfileDeleteTitle')}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {openDrawer === 'protection' && (
              <>
                <div className="desk-guard-block">
                  <div className="desk-guard-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <Radar size={14} color={settings.autoWatchDesktop ? 'var(--status-safe)' : 'var(--ink-muted)'} />
                      {t('autoWatchBarTitle')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoWatchDesktop}
                      className={`toggle-switch ${settings.autoWatchDesktop ? 'on' : ''}`}
                      onClick={() => void onUpdateSettings({ autoWatchDesktop: !settings.autoWatchDesktop })}
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                  <p className="desk-guard-desc">{ui.autoWatchDesc}</p>
                </div>

                <div className="desk-guard-block">
                  <div className="desk-guard-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <Lock size={14} color={settings.antiScrambleDesktop ? 'var(--status-info)' : 'var(--ink-muted)'} />
                      {t('secAntiScramble')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.antiScrambleDesktop}
                      className={`toggle-switch ${settings.antiScrambleDesktop ? 'on' : ''}`}
                      onClick={() =>
                        void onUpdateSettings({ antiScrambleDesktop: !settings.antiScrambleDesktop })
                      }
                    >
                      <span className="toggle-switch-thumb" />
                    </button>
                  </div>
                  <p className="desk-guard-desc">{t('secAntiScrambleDesc')}</p>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                      {antiScrambleStatus?.lockedResolution
                        ? `${antiScrambleStatus.lockedResolution.width}×${antiScrambleStatus.lockedResolution.height}`
                        : '—'}
                    </span>
                    <button type="button" className="btn btn-sm" onClick={() => void onRestoreIconsNow()}>
                      <RotateCcw size={11} />
                      {t('antiScrambleSnapNowBtn')}
                    </button>
                  </div>
                </div>

                {watchStatus && watchStatus.recentEvents.length > 0 && (
                  <div className="desk-locked-note mono" style={{ fontSize: 10.5 }}>
                    {ui.lastPlaced} {watchStatus.recentEvents[0].iconName}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Secondary Details (Icon Assignment & Snapshot Undo History) */}
      <div className="desk-collapsible-row">
        {liveState && liveState.icons.length > 0 && plan && (
          <div className="desk-drawer-card">
            <button
              type="button"
              className="desk-drawer-trigger"
              onClick={() => setShowAssignTable((v) => !v)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {showAssignTable ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>{t('iconAssignHeading')}</span>
                <span className="nav-badge">{liveState.icons.length}</span>
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{t('iconAssignHint')}</span>
            </button>

            {showAssignTable && (
              <div className="plan-table-wrap" style={{ marginTop: 10 }}>
                <table className="plan-table">
                  <thead>
                    <tr>
                      <th>{t('colDeskIcon')}</th>
                      <th>{t('colDetectedType')}</th>
                      <th>{t('colAssignedZone')}</th>
                      <th style={{ textAlign: 'right' }}>{t('colTargetCoord')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.placements.map((pl) => {
                      const meta = iconLookup.get(pl.parsingPath || pl.name);
                      const key = pl.parsingPath || pl.name;
                      return (
                        <tr key={key}>
                          <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{pl.name}</td>
                          <td className="mono" style={{ fontSize: 11 }}>
                            {meta ? semText[meta.semanticGroup] : semText.misc}
                          </td>
                          <td>
                            <select
                              className="cat-select"
                              style={{ maxWidth: 190 }}
                              value={pl.zoneId}
                              onChange={(e) =>
                                setManualOverrides((prev) => ({ ...prev, [key]: e.target.value }))
                              }
                            >
                              {zones.map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.title}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="mono" style={{ textAlign: 'right' }}>
                            ({pl.x}, {pl.y})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {snapshots.length > 0 && (
          <div className="desk-drawer-card">
            <button
              type="button"
              className="desk-drawer-trigger"
              onClick={() => setShowHistory((v) => !v)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {showHistory ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <History size={14} />
                <span>{t('snapshotsHeading')}</span>
                <span className="nav-badge">{snapshots.length}</span>
              </span>
            </button>

            {showHistory && (
              <div className="history-list" style={{ marginTop: 10 }}>
                {snapshots.slice(0, 6).map((snap) => (
                  <div className="history-row" key={snap.id}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{snap.label}</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {snap.icons.length} {t('desktopIconsLabel')} · {formatRelativeTime(snap.createdAt, lang)}
                      </div>
                    </div>
                    {snap.restored ? (
                      <span className="nav-badge">{t('restoredBadge')}</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={restoringId === snap.id}
                        onClick={() => handleRestore(snap.id)}
                      >
                        <RotateCcw size={12} />
                        {restoringId === snap.id ? t('restoringBtn') : t('restoreDesktopBtn')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmOpen}
        title={t('modalZonesTitle')}
        description={ui.confirmDesc(
          style.applyWallpaper,
          style.applyIconPositions,
          plan?.placements.length ?? 0
        )}
        confirmLabel={t('confirmApplyBtn')}
        cancelLabel={t('cancelBtn')}
        variant="primary"
        busy={applying}
        onConfirm={() => void handleApply()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
