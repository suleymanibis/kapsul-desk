import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Folder,
  History,
  Image as ImageIcon,
  Lock,
  Monitor,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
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

interface DesktopZonesStudioProps {
  settings: AppSettings;
  watchStatus: AutoWatchStatus | null;
  antiScrambleStatus: AntiScrambleStatus | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRestoreIconsNow: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const ACCENT_SWATCHES = ['#38bdf8', '#f59e0b', '#f43f5e', '#34d399', '#e879f9', '#fb923c', '#a3a8b8'];

export function DesktopZonesStudio({
  settings,
  watchStatus,
  antiScrambleStatus,
  onUpdateSettings,
  onRestoreIconsNow,
  onToast,
}: DesktopZonesStudioProps) {
  const { lang, t } = useI18n();
  const localizedPatterns = useMemo(() => getLocalizedZonePatterns(lang), [lang]);
  const semText = SEMANTIC_GROUP_I18N[lang];
  const onToastRef = useRef(onToast);
  const langRef = useRef(lang);
  onToastRef.current = onToast;
  langRef.current = lang;

  const [liveState, setLiveState] = useState<LiveDesktopState | null>(null);
  const [iconImages, setIconImages] = useState<Record<string, string>>({});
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
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const prevLangRef = useRef(lang);
  const restoredProfileRef = useRef(false);

  // Sync unmodified default zone titles/subtitles when language switches (preserve custom user titles)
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

  useEffect(() => {
    if (!confirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmOpen]);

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
          if (activeProfile.style) {
            setStyle(activeProfile.style);
          }
        }
      }

      const iconReq = st.icons
        .filter((i) => i.parsingPath && !i.isSystemIcon)
        .map((i) => ({ id: i.parsingPath, iconPath: i.parsingPath }));
      if (iconReq.length > 0) {
        const imgs = await window.kapsul.apps.getIcons(iconReq);
        setIconImages(imgs);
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
      if (info.profileId !== undefined) {
        setActiveProfileId(info.profileId ?? null);
      }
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
        lang === 'en'
          ? `Saved desktop profile "${res.profile.name}".`
          : `"${res.profile.name}" masaüstü profili kaydedildi.`
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : lang === 'en' ? 'Failed to save profile.' : 'Profil kaydedilemedi.',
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
          lang === 'en'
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
    onToast(
      lang === 'en'
        ? `Deleted profile "${name}".`
        : `"${name}" profili silindi.`
    );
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
          ? `${lang === 'en' ? 'Profile' : 'Profil'}: ${activeNamed.name}`
          : `${lang === 'en' ? 'Visual Zones' : 'Görsel Bölgeler'}: ${patMeta?.name ?? 'Custom'}`,
        profileId: activeNamed?.id ?? null,
        profileName: activeNamed?.name ?? null,
        patternId,
        zones,
        style,
        manualOverrides,
      });
      await loadDesktopAndSnapshots();
      onToast(
        lang === 'en'
          ? `Placed ${res.positionedCount} desktop icons into zones${res.wallpaperPath ? ' and applied zone wallpaper' : ''}.`
          : `${res.positionedCount} masaüstü ikonu bölgelere yerleştirildi${res.wallpaperPath ? ' ve bölge arkaplanı uygulandı' : ''}.`
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : lang === 'en' ? 'Failed to apply zone layout.' : 'Bölge düzeni uygulanamadı.',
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
        lang === 'en'
          ? hasPartial
            ? `Partially restored (${res.restoredIcons}/${res.totalSnapshotIcons} icons, ${res.unplacedIcons.length} could not be placed).`
            : `Original desktop restored (${res.restoredIcons} icons${res.restoredWallpaper ? ' + original wallpaper' : ''}).`
          : hasPartial
            ? `Kısmi geri yükleme (${res.restoredIcons}/${res.totalSnapshotIcons} simge yerleşti, ${res.unplacedIcons.length} simge yerleşemedi).`
            : `Eski masaüstü geri yüklendi (${res.restoredIcons} ikon${res.restoredWallpaper ? ' + orijinal duvar kağıdı' : ''}).`,
        hasPartial
      );
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : lang === 'en' ? 'Restore failed.' : 'Geri yükleme başarısız.',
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
          ? liveState?.wallpaperPreviewDataUrl
          : null;

    if (activeImg) {
      return {
        backgroundImage: `linear-gradient(rgba(8,10,15,0.22), rgba(8,10,15,0.22)), url("${activeImg}")`,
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
  }, [style.theme, customPreviewUrl, liveState?.wallpaperPreviewDataUrl]);

  const iconLookup = useMemo(() => {
    const map = new Map<string, LiveDesktopState['icons'][number]>();
    for (const ic of liveState?.icons ?? []) {
      map.set(ic.parsingPath || ic.name, ic);
    }
    return map;
  }, [liveState]);

  const workRatioH = liveState
    ? Math.max(85, Math.min(100, (liveState.workArea.height / Math.max(1, liveState.screenHeight)) * 100))
    : 95.5;

  const latestRestorableSnapshot = useMemo(
    () => snapshots.find((s) => !s.restored) ?? snapshots[0] ?? null,
    [snapshots]
  );

  return (
    <div>
      {lastRestoreReport && (lastRestoreReport.unplacedIcons.length > 0 || lastRestoreReport.wallpaperWarning) && (
        <div
          className="panel"
          style={{
            marginBottom: 14,
            borderColor: 'rgba(245, 158, 11, 0.45)',
            background: 'rgba(245, 158, 11, 0.06)',
          }}
        >
          <div className="panel-head" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={15} color="var(--accent-amber)" />
              <h3 style={{ fontSize: 13 }}>
                {lang === 'en'
                  ? `Restore Summary: ${lastRestoreReport.restoredIcons}/${lastRestoreReport.totalSnapshotIcons} icons placed`
                  : `Geri Yükleme Özeti: ${lastRestoreReport.restoredIcons}/${lastRestoreReport.totalSnapshotIcons} simge yerleştirildi`}
              </h3>
            </div>
            <button className="btn btn-sm" onClick={() => setLastRestoreReport(null)}>
              {lang === 'en' ? 'Dismiss' : 'Kapat'}
            </button>
          </div>
          {lastRestoreReport.wallpaperWarning && (
            <div style={{ fontSize: 12, color: 'var(--status-danger)', marginBottom: 6 }}>
              {lastRestoreReport.wallpaperWarning}
            </div>
          )}
          {lastRestoreReport.unplacedIcons.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              <div style={{ marginBottom: 4 }}>
                {lang === 'en'
                  ? `Icons not placed (${lastRestoreReport.unplacedIcons.length} — deleted, renamed, or moved since snapshot):`
                  : `Yerleşemeyen simgeler (${lastRestoreReport.unplacedIcons.length} — kayıttan sonra silinmiş, yeniden adlandırılmış veya taşınmış olabilir):`}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {lastRestoreReport.unplacedIcons.map((name, i) => (
                  <span key={`${name}-${i}`} className="nav-badge mono" style={{ fontSize: 11 }}>
                    {name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 1: Compact Pattern Picker */}
      <div className="zone-patterns-strip">
        {localizedPatterns.map((pat) => (
          <button
            key={pat.id}
            className={`zone-pat-card ${patternId === pat.id ? 'selected' : ''}`}
            onClick={() => handleSelectPattern(pat.id)}
          >
            <div className="zone-wireframe">
              {pat.zones.map((z) => (
                <div
                  key={z.id}
                  className="zone-wire-box"
                  style={{
                    left: `${z.xPct}%`,
                    top: `${z.yPct}%`,
                    width: `${z.wPct}%`,
                    height: `${z.hPct}%`,
                    borderColor: `${z.accent}aa`,
                    background: `${z.accent}1f`,
                  }}
                />
              ))}
            </div>
            <div className="zone-pat-meta">
              <span className="pattern-name" style={{ fontSize: 13 }}>
                {pat.name}
              </span>
              <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{pat.tagline}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Named Desktop Profiles Strip (Work / Gaming / Focus / Presentation + Tray sync) */}
      <div className="panel" style={{ marginBottom: 12, padding: '12px 14px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: savedProfiles.length > 0 ? 10 : 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Bookmark size={14} color="var(--accent-amber)" />
            <strong style={{ fontSize: 13 }}>{t('secZoneProfiles')}</strong>
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              ({savedProfiles.length})
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {(lang === 'en' ? ['Work', 'Gaming', 'Focus', 'Presentation'] : ['İş', 'Oyun', 'Odak', 'Sunum']).map(
              (preset) => (
                <button
                  key={preset}
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                  onClick={() => setProfileNameInput(preset)}
                >
                  {preset}
                </button>
              )
            )}
            <input
              className="text-input"
              style={{ width: 195, height: 28, fontSize: 12 }}
              placeholder={t('zoneProfilePlaceholder')}
              value={profileNameInput}
              onChange={(e) => setProfileNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSaveProfile();
              }}
            />
            <button
              className="btn btn-sm btn-primary"
              disabled={!profileNameInput.trim() || savingProfile}
              onClick={() => void handleSaveProfile()}
            >
              <Save size={12} />
              {t('zoneProfileSaveBtn')}
            </button>
          </div>
        </div>

        {savedProfiles.length > 0 ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {savedProfiles.map((prof) => {
              const isCurrent = activeProfileId === prof.id;
              return (
                <div
                  key={prof.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 8px 4px 10px',
                    borderRadius: 8,
                    border: `1px solid ${isCurrent ? 'var(--accent-amber)' : 'var(--border-subtle)'}`,
                    background: isCurrent ? 'rgba(245, 158, 11, 0.12)' : 'rgba(255,255,255,0.03)',
                  }}
                >
                  <button
                    type="button"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--ink-primary)',
                      fontSize: 12,
                      fontWeight: isCurrent ? 600 : 500,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    onClick={() => handleLoadProfileIntoEditor(prof)}
                  >
                    {prof.name}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    disabled={switchingProfileId === prof.id || applying}
                    onClick={() => void handleQuickApplyProfile(prof)}
                  >
                    <Play size={10} fill="currentColor" />
                    {switchingProfileId === prof.id ? '...' : t('zoneProfileApplyBtn')}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title={t('zoneProfileDeleteTitle')}
                    onClick={() => void handleDeleteProfile(prof.id, prof.name)}
                    style={{ width: 22, height: 22 }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{t('zoneProfileEmptyHint')}</div>
        )}
        {savedProfiles.length > 0 && (
          <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 7 }}>
            {t('zoneProfileTrayHint')}
          </div>
        )}
      </div>

      {/* Step 2: Primary Action Bar (Apply + Restore side-by-side) */}
      <div className="options-bar" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
            {liveState
              ? `${liveState.screenWidth}x${liveState.screenHeight} · ${liveState.icons.length} ${t('desktopIconsLabel')}`
              : t('readingDesktop')}
          </span>
          {liveState?.autoArrange && <span className="risk-pill review">{t('autoArrangeNote')}</span>}
          {plan && plan.overflowCount > 0 && (
            <span className="risk-pill review">
              +{plan.overflowCount} {t('overflowNote')}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={loadDesktopAndSnapshots} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            {t('refreshIconsBtn')}
          </button>
          {latestRestorableSnapshot && (
            <button
              className="btn btn-sm"
              disabled={restoringId !== null || applying}
              onClick={() => void handleRestore(latestRestorableSnapshot.id)}
              title={
                lang === 'en'
                  ? `Restore saved layout (${latestRestorableSnapshot.icons.length} icons)`
                  : `Kaydedilen eski düzeni geri yükle (${latestRestorableSnapshot.icons.length} simge)`
              }
            >
              <RotateCcw size={13} />
              {restoringId === latestRestorableSnapshot.id
                ? lang === 'en'
                  ? 'Restoring...'
                  : 'Geri Yükleniyor...'
                : lang === 'en'
                  ? 'Restore Previous Layout'
                  : 'Önceki Düzeni Geri Yükle'}
            </button>
          )}
          <button
            className="btn btn-sm btn-primary"
            disabled={applying || !liveState || !plan || (!style.applyWallpaper && !style.applyIconPositions)}
            onClick={() => setConfirmOpen(true)}
          >
            <Play size={12} fill="currentColor" />
            {applying ? t('applying') : t('applyToDesktopBtn')}
          </button>
        </div>
      </div>

      {/* Interactive Live Monitor Preview + Zone Inspector Split */}
      <div className="zone-studio-grid">
        <div className="monitor-bezel">
          <div className="monitor-top-meta">
            <div className="blueprint-label">
              <Sparkles size={13} />
              <span>{t('livePreviewLabel')}</span>
            </div>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
              {t('zeroDaemonBadge')}
            </span>
          </div>

          <div
            className="monitor-screen"
            style={{
              ...monitorBgStyle,
              aspectRatio: liveState ? `${liveState.screenWidth} / ${liveState.screenHeight}` : '16 / 9',
            }}
          >
            <div className="monitor-workarea" style={{ height: `${workRatioH}%` }}>
              {(plan?.zones ?? []).map((z) => {
                const isSelected = z.id === selectedZone?.id;
                return (
                  <div
                    key={z.id}
                    className={`live-zone-box ${isSelected ? 'selected' : ''}`}
                    onClick={() => setSelectedZoneId(z.id)}
                    style={{
                      left: `${z.xPct}%`,
                      top: `${z.yPct}%`,
                      width: `${z.wPct}%`,
                      height: `${z.hPct}%`,
                      background: `rgba(13, 15, 21, ${style.panelOpacity})`,
                      borderColor: isSelected ? z.accent : `${z.accent}66`,
                      backgroundImage: style.showGridOverlay
                        ? 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)'
                        : undefined,
                      backgroundSize: '12px 12px',
                    }}
                  >
                    <div
                      className="live-zone-header"
                      style={{ borderTop: `2.5px solid ${z.accent}` }}
                    >
                      <span className="cat-dot" style={{ background: z.accent, width: 6, height: 6 }} />
                      <span className="live-zone-title">{z.title}</span>
                      <span className="live-zone-count">{z.icons.length}</span>
                    </div>

                    <div className="live-zone-body">
                      {z.icons.slice(0, 14).map((p) => {
                        const meta = iconLookup.get(p.parsingPath || p.name);
                        const imgSrc = iconImages[p.parsingPath];
                        return (
                          <div
                            key={`${p.parsingPath}-${p.name}`}
                            className={`mini-desk-icon ${p.overflow ? 'overflow' : ''}`}
                            title={`${p.name} (${p.x}, ${p.y})`}
                          >
                            <div className="mini-desk-glyph">
                              {imgSrc ? (
                                <img src={imgSrc} alt="" />
                              ) : meta?.isSystemIcon ? (
                                <Monitor size={13} color={z.accent} />
                              ) : meta?.isDirectory ? (
                                <Folder size={13} color="#f59e0b" />
                              ) : (
                                <AppWindow size={13} color="var(--ink-secondary)" />
                              )}
                            </div>
                            <span className="mini-desk-label">{p.name}</span>
                          </div>
                        );
                      })}
                      {z.icons.length > 14 && (
                        <div className="mini-desk-more">+{z.icons.length - 14}</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="monitor-taskbar" style={{ height: `${100 - workRatioH}%` }}>
              <span>{t('taskbarProtected')}</span>
            </div>
          </div>
        </div>

        {/* Right Controls */}
        <div className="zone-inspector">
          {/* Collapsible Appearance Details */}
          <div className="panel" style={{ marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => setAppearanceOpen((v) => !v)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                color: 'var(--ink-primary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <SlidersHorizontal size={15} color="var(--accent-amber)" />
                <h3 style={{ margin: 0, fontSize: 13.5 }}>
                  {lang === 'en' ? 'Appearance Details' : 'Görünüm Ayrıntıları'}
                </h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--ink-muted)' }}>
                <span>{Math.round(style.panelOpacity * 100)}%</span>
                {appearanceOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </div>
            </button>

            {appearanceOpen && (
              <div style={{ marginTop: 12 }}>
                <div className="theme-grid">
                  {themes.map((th) => (
                    <button
                      key={th.id}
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
                    <strong>{Math.round(style.panelOpacity * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={0.92}
                    step={0.03}
                    value={style.panelOpacity}
                    onChange={(e) => setStyle({ ...style, panelOpacity: Number(e.target.value) })}
                    style={{ width: '100%', accentColor: 'var(--accent-amber)' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 10 }}>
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
              </div>
            )}
          </div>

          {/* Clear Auto-Watch Toggle & Close-Behavior Explanation */}
          <div
            className="panel"
            style={{
              marginBottom: 12,
              borderColor: settings.autoWatchDesktop ? 'rgba(34, 197, 94, 0.4)' : undefined,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Radar
                  size={15}
                  color={settings.autoWatchDesktop ? 'var(--status-safe)' : 'var(--ink-muted)'}
                />
                <h3 style={{ margin: 0, fontSize: 13.5 }}>{t('autoWatchBarTitle')}</h3>
              </div>
              <label className="toggle-label" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                <input
                  type="checkbox"
                  checked={settings.autoWatchDesktop}
                  onChange={(e) => void onUpdateSettings({ autoWatchDesktop: e.target.checked })}
                />
                {settings.autoWatchDesktop ? t('onLabel') : t('offLabel')}
              </label>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                <strong style={{ color: settings.autoWatchDesktop ? 'var(--ink-muted)' : 'var(--ink-primary)' }}>
                  {lang === 'en' ? 'Off:' : 'Kapalı:'}
                </strong>{' '}
                {lang === 'en'
                  ? 'Existing layout stays intact; Kapsül does not need to stay open.'
                  : 'Mevcut düzen kalır; Kapsül’ün arka planda çalışması gerekmez.'}
              </div>
              <div>
                <strong style={{ color: settings.autoWatchDesktop ? 'var(--status-safe)' : 'var(--ink-muted)' }}>
                  {lang === 'en' ? 'On:' : 'Açık:'}
                </strong>{' '}
                {lang === 'en'
                  ? 'New icons are auto-placed into zones while background watch is active.'
                  : 'Yeni gelen simgeler otomatik bölgelere yerleşir ve arka plan takibi çalışır.'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
                {settings.minimizeToTray
                  ? lang === 'en'
                    ? 'Closing the window minimizes to system tray. Right-click tray icon > Quit to exit fully.'
                    : 'Pencereyi kapatınca sistem tepsisinde çalışır. Tamamen çıkmak için tepsi ikonuna sağ tıkla > Çıkış.'
                  : lang === 'en'
                    ? 'Closing the window exits Kapsül completely. Enable "Minimize to tray" in Settings for continuous background watch.'
                    : 'Pencereyi kapatmak uygulamadan tamamen çıkar. Sürekli arka plan takibi için Ayarlar > "Sistem tepsisine küçült" aç.'}
              </div>
            </div>
          </div>

          {/* Icon Anti-Scramble Lock (Game / RDP / Monitor change protection) */}
          <div
            className="panel"
            style={{
              marginBottom: 12,
              borderColor: settings.antiScrambleDesktop ? 'rgba(56, 189, 248, 0.4)' : undefined,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Lock
                  size={15}
                  color={settings.antiScrambleDesktop ? 'var(--status-info)' : 'var(--ink-muted)'}
                />
                <h3 style={{ margin: 0, fontSize: 13.5 }}>{t('secAntiScramble')}</h3>
              </div>
              <label className="toggle-label" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
                <input
                  type="checkbox"
                  checked={settings.antiScrambleDesktop}
                  onChange={(e) => void onUpdateSettings({ antiScrambleDesktop: e.target.checked })}
                />
                {settings.antiScrambleDesktop ? t('onLabel') : t('offLabel')}
              </label>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
              {t('secAntiScrambleDesc')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                {antiScrambleStatus?.lockedResolution
                  ? `${t('antiScrambleLockedLabel')}: ${antiScrambleStatus.lockedResolution.width}x${antiScrambleStatus.lockedResolution.height}`
                  : '—'}
                {antiScrambleStatus && antiScrambleStatus.restoreCount > 0
                  ? ` · ${t('antiScrambleRestoresLabel')}: ${antiScrambleStatus.restoreCount}`
                  : ''}
              </span>
              <button className="btn btn-sm" onClick={() => void onRestoreIconsNow()}>
                <RotateCcw size={12} />
                {t('antiScrambleSnapNowBtn')}
              </button>
            </div>
          </div>

          {selectedZone && (
            <div className="panel" style={{ marginBottom: 0 }}>
              <div className="panel-head" style={{ marginBottom: 10 }}>
                <h3>{t('editZoneHeading')}</h3>
                <span className="cat-dot" style={{ background: selectedZone.accent, width: 9, height: 9 }} />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        className={`color-swatch ${selectedZone.accent === hex ? 'active' : ''}`}
                        style={{ background: hex }}
                        onClick={() => updateSelectedZone({ accent: hex })}
                        title={hex}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Auto-Watch Events if any */}
      {watchStatus && watchStatus.recentEvents.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Radar size={15} color="var(--status-safe)" />
              <h3>{t('recentAutoWatchTitle')}</h3>
            </div>
          </div>
          <div className="history-list">
            {watchStatus.recentEvents.slice(0, 5).map((ev) => (
              <div className="history-row" key={ev.id} style={{ padding: '7px 11px' }}>
                <span style={{ fontWeight: 500, fontSize: 12.5 }}>{ev.iconName}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--accent-amber-bright)' }}>
                  {ev.zoneTitle} ({ev.x}, {ev.y}) · {formatRelativeTime(ev.timestamp, lang)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Icon-to-Zone Assignment Table */}
      {liveState && liveState.icons.length > 0 && plan && (
        <div className="panel">
          <div className="panel-head">
            <h3>
              {t('iconAssignHeading')} ({liveState.icons.length} {t('itemsWord')})
            </h3>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{t('iconAssignHint')}</span>
          </div>
          <div className="plan-table-wrap">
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
                          style={{ maxWidth: 200 }}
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
        </div>
      )}

      {/* Snapshot Undo History */}
      {snapshots.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <History size={16} color="var(--ink-secondary)" />
              <h3>{t('snapshotsHeading')}</h3>
            </div>
          </div>
          <div className="history-list">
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
        </div>
      )}

      {confirmOpen && (
        <div className="modal-backdrop" onClick={() => setConfirmOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <AlertTriangle size={18} color="var(--accent-amber)" />
              <h3 style={{ margin: 0 }}>{t('modalZonesTitle')}</h3>
            </div>
            <p>
              {lang === 'en' ? (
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
                  {' '}İstediğin zaman tek tıkla <strong>Eski Masaüstüne Dön</strong> yapabilirsin.
                </>
              )}
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirmOpen(false)}>
                {t('cancelBtn')}
              </button>
              <button className="btn btn-primary" onClick={handleApply}>
                {t('confirmApplyBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
