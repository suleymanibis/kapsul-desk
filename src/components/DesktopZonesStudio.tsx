import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
  const isEn = lang !== 'tr';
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
          : langRef.current === 'en'
            ? 'Failed to read live desktop state.'
            : 'Canlı masaüstü durumu okunamadı.',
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
      onToast(
        isEn
          ? `Saved desktop profile "${res.profile.name}".`
          : `"${res.profile.name}" masaüstü profili kaydedildi.`
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : isEn ? 'Failed to save profile.' : 'Profil kaydedilemedi.',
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
        onToast(
          isEn
            ? `Switched to "${prof.name}" profile (${res.positionedCount ?? 0} icons placed).`
            : `"${prof.name}" profiline geçildi (${res.positionedCount ?? 0} ikon yerleştirildi).`
        );
      } else {
        onToast(res.error || 'Error', true);
      }
    } finally {
      setSwitchingProfileId(null);
    }
  };

  const handleDeleteProfile = async (profileId: string, name: string) => {
    const next = await window.kapsul.zones.deleteProfile(profileId);
    setSavedProfiles(next);
    if (activeProfileId === profileId) setActiveProfileId(null);
    onToast(isEn ? `Deleted profile "${name}".` : `"${name}" profili silindi.`);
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
          ? `${isEn ? 'Profile' : 'Profil'}: ${activeNamed.name}`
          : `${isEn ? 'Visual Zones' : 'Görsel Bölgeler'}: ${patMeta?.name ?? 'Custom'}`,
        profileId: activeNamed?.id ?? null,
        profileName: activeNamed?.name ?? null,
        patternId,
        zones,
        style,
        manualOverrides,
      });
      await loadDesktopAndSnapshots();
      onToast(
        isEn
          ? `Placed ${res.positionedCount} desktop icons into zones${res.wallpaperPath ? ' and applied zone wallpaper' : ''}.`
          : `${res.positionedCount} masaüstü ikonu bölgelere yerleştirildi${res.wallpaperPath ? ' ve bölge arkaplanı uygulandı' : ''}.`
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : isEn ? 'Failed to apply zone layout.' : 'Bölge düzeni uygulanamadı.',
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
        isEn
          ? hasPartial
            ? `Partially restored (${res.restoredIcons}/${res.totalSnapshotIcons} icons).`
            : `Original desktop restored (${res.restoredIcons} icons).`
          : hasPartial
            ? `Kısmi geri yükleme (${res.restoredIcons}/${res.totalSnapshotIcons} simge).`
            : `Eski masaüstü geri yüklendi (${res.restoredIcons} ikon).`,
        hasPartial
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : isEn ? 'Restore failed.' : 'Geri yükleme başarısız.',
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
      backgroundColor: '#0b0c10',
      backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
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
            {isEn
              ? `Restore Summary: ${lastRestoreReport.restoredIcons}/${lastRestoreReport.totalSnapshotIcons} icons placed.`
              : `Geri Yükleme: ${lastRestoreReport.restoredIcons}/${lastRestoreReport.totalSnapshotIcons} simge yerleştirildi.`}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setLastRestoreReport(null)}>
            {isEn ? 'Dismiss' : 'Kapat'}
          </button>
        </div>
      )}

      {/* Compact 1-Row Pattern Picker + Primary Action */}
      <div className="desk-template-bar">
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
              <span>{isEn ? 'Restore' : 'Geri Yükle'}</span>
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
              <span>{isEn ? 'Zone' : 'Bölge'}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'appearance' ? 'active' : ''}
              onClick={() => setOpenDrawer('appearance')}
            >
              <SlidersHorizontal size={12} />
              <span>{isEn ? 'Style' : 'Görünüm'}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'profiles' ? 'active' : ''}
              onClick={() => setOpenDrawer('profiles')}
            >
              <Bookmark size={12} />
              <span>{isEn ? 'Profiles' : 'Profiller'}</span>
            </button>
            <button
              type="button"
              className={openDrawer === 'protection' ? 'active' : ''}
              onClick={() => setOpenDrawer('protection')}
            >
              <Radar size={12} />
              <span>{isEn ? 'Guard' : 'Koruma'}</span>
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

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={style.applyWallpaper}
                      onChange={(e) => setStyle({ ...style, applyWallpaper: e.target.checked })}
                    />
                    {t('optApplyWp')}
                  </label>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={style.applyIconPositions}
                      onChange={(e) => setStyle({ ...style, applyIconPositions: e.target.checked })}
                    />
                    {t('optApplyIcons')}
                  </label>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={style.showSubtitles}
                      onChange={(e) => setStyle({ ...style, showSubtitles: e.target.checked })}
                    />
                    {t('optShowSubtitles')}
                  </label>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={style.showGridOverlay}
                      onChange={(e) => setStyle({ ...style, showGridOverlay: e.target.checked })}
                    />
                    {t('optShowGrid')}
                  </label>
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
                  {(isEn ? ['Work', 'Gaming', 'Focus', 'Presentation'] : ['İş', 'Oyun', 'Odak', 'Sunum']).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                        onClick={() => setProfileNameInput(preset)}
                      >
                        {preset}
                      </button>
                    )
                  )}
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
                    <label className="toggle-label">
                      <input
                        type="checkbox"
                        checked={settings.autoWatchDesktop}
                        onChange={(e) => void onUpdateSettings({ autoWatchDesktop: e.target.checked })}
                      />
                      {settings.autoWatchDesktop ? t('onLabel') : t('offLabel')}
                    </label>
                  </div>
                  <p className="desk-guard-desc">
                    {isEn
                      ? 'Automatically routes new desktop icons into their matching zone.'
                      : 'Masaüstüne eklenen yeni ikonları otomatik ilgili bölgeye yerleştirir.'}
                  </p>
                </div>

                <div className="desk-guard-block">
                  <div className="desk-guard-head">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <Lock size={14} color={settings.antiScrambleDesktop ? 'var(--status-info)' : 'var(--ink-muted)'} />
                      {t('secAntiScramble')}
                    </span>
                    <label className="toggle-label">
                      <input
                        type="checkbox"
                        checked={settings.antiScrambleDesktop}
                        onChange={(e) => void onUpdateSettings({ antiScrambleDesktop: e.target.checked })}
                      />
                      {settings.antiScrambleDesktop ? t('onLabel') : t('offLabel')}
                    </label>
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
                    {isEn ? 'Last placed:' : 'Son yerleştirilen:'} {watchStatus.recentEvents[0].iconName}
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
        description={
          isEn ? (
            <>
              No files will be moved into folders. Your current wallpaper and all icon coordinates are backed up automatically.
              {style.applyWallpaper && ' Labeled zone wallpaper will be applied.'}
              {style.applyIconPositions &&
                ` ${plan?.placements.length ?? 0} desktop icons will be aligned into their zones.`}
              {' '}You can restore your original desktop anytime in one click.
            </>
          ) : (
            <>
              Hiçbir dosya klasöre taşınmaz; mevcut duvar kağıdın ve tüm ikon koordinatların otomatik yedeklenir.
              {style.applyWallpaper && ' Etiketli bölge arkaplanı uygulanacak.'}
              {style.applyIconPositions &&
                ` ${plan?.placements.length ?? 0} masaüstü ikonu kendi bölgelerine yerleştirilecek.`}
              {' '}İstediğin zaman tek tıkla <strong>Geri Yükle</strong> yapabilirsin.
            </>
          )
        }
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
