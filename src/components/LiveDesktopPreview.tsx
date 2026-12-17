import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AppWindow,
  FileArchive,
  FileText,
  Film,
  Folder,
  Image as ImageIcon,
  Lock,
  Music,
  Pin,
  Sparkles,
} from 'lucide-react';
import type {
  AppLanguage,
  DesktopAnalyzeResult,
  DesktopGroupItem,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
  LiveDesktopIcon,
  LiveDesktopState,
  OrganizePlan,
  SystemDesktopIconId,
  ZoneLayoutPlan,
  ZoneVisualStyle,
} from '@shared/types';
import {
  DESKTOP_GROUP_TEMPLATES,
  getGroupTemplateName,
  getGroupTemplateSlotTitle,
} from '@shared/groupTemplates';
import {
  parseHexRgb,
  resolveGroupAppearance,
  rgbaFromHex,
  sortDesktopGroupItems,
} from '@shared/groupAppearance';
import { getLocaleTag, useI18n } from '../i18n';
import { GroupHeaderIconGlyph } from './GroupHeaderIconGlyph';

interface LivePreviewUi {
  liveDesktopPreview: string;
  groupsUnit: string;
  hiddenBadge: string;
  templateLayout: string;
  emptyGroupsHint: string;
  activeTasks: (count: number) => string;
  autoLocation: string;
  hiddenCount: (count: number) => string;
  dropItemsHere: string;
  iconsUnit: string;
  liveFolderPreview: string;
  foldersUnit: string;
  itemsUnit: string;
  desktopAlreadyClean: string;
}

const UI: Record<AppLanguage, LivePreviewUi> = {
  tr: {
    liveDesktopPreview: 'Canlı Masaüstü Önizleme',
    groupsUnit: 'grup',
    hiddenBadge: 'Gizli',
    templateLayout: 'Şablon düzeni',
    emptyGroupsHint: 'Canlı önizlemek için yukarıdan bir şablon seç veya yeni grup ekle',
    activeTasks: (count) => `${count} aktif görev`,
    autoLocation: 'Otomatik konum',
    hiddenCount: (count) => `${count} gizli öğe`,
    dropItemsHere: 'Öğe sürükle',
    iconsUnit: 'ikon',
    liveFolderPreview: 'Canlı Klasör Önizleme',
    foldersUnit: 'klasör',
    itemsUnit: 'öğe',
    desktopAlreadyClean: 'Masaüstü zaten düzenli — taşınacak öğe yok',
  },
  en: {
    liveDesktopPreview: 'Live Desktop Preview',
    groupsUnit: 'groups',
    hiddenBadge: 'Hidden',
    templateLayout: 'Template layout',
    emptyGroupsHint: 'Pick a template above or add a floating group to preview it live',
    activeTasks: (count) => `${count} active tasks`,
    autoLocation: 'Auto location',
    hiddenCount: (count) => `${count} hidden`,
    dropItemsHere: 'Drop items here',
    iconsUnit: 'icons',
    liveFolderPreview: 'Live Folder Layout Preview',
    foldersUnit: 'folders',
    itemsUnit: 'items',
    desktopAlreadyClean: 'Desktop is already clean — no folders needed',
  },
  de: {
    liveDesktopPreview: 'Live-Desktop-Vorschau',
    groupsUnit: 'Gruppen',
    hiddenBadge: 'Ausgeblendet',
    templateLayout: 'Vorlagen-Layout',
    emptyGroupsHint: 'Wähle oben eine Vorlage oder füge eine schwebende Gruppe für die Live-Vorschau hinzu',
    activeTasks: (count) => `${count} aktive Aufgaben`,
    autoLocation: 'Automatischer Standort',
    hiddenCount: (count) => `${count} ausgeblendet`,
    dropItemsHere: 'Elemente hier ablegen',
    iconsUnit: 'Symbole',
    liveFolderPreview: 'Live-Ordnervorschau',
    foldersUnit: 'Ordner',
    itemsUnit: 'Elemente',
    desktopAlreadyClean: 'Der Desktop ist bereits aufgeräumt — keine Ordner nötig',
  },
  es: {
    liveDesktopPreview: 'Vista previa en vivo del escritorio',
    groupsUnit: 'grupos',
    hiddenBadge: 'Oculto',
    templateLayout: 'Diseño de plantilla',
    emptyGroupsHint: 'Elige una plantilla arriba o agrega un grupo flotante para verlo en vivo',
    activeTasks: (count) => `${count} tareas activas`,
    autoLocation: 'Ubicación automática',
    hiddenCount: (count) => `${count} ocultos`,
    dropItemsHere: 'Suelta elementos aquí',
    iconsUnit: 'íconos',
    liveFolderPreview: 'Vista previa en vivo de carpetas',
    foldersUnit: 'carpetas',
    itemsUnit: 'elementos',
    desktopAlreadyClean: 'El escritorio ya está limpio — no se necesitan carpetas',
  },
  fr: {
    liveDesktopPreview: 'Aperçu en direct du bureau',
    groupsUnit: 'groupes',
    hiddenBadge: 'Masqué',
    templateLayout: 'Disposition du modèle',
    emptyGroupsHint: 'Choisissez un modèle ci-dessus ou ajoutez un groupe flottant pour le prévisualiser en direct',
    activeTasks: (count) => `${count} tâches actives`,
    autoLocation: 'Position automatique',
    hiddenCount: (count) => `${count} masqués`,
    dropItemsHere: 'Déposez des éléments ici',
    iconsUnit: 'icônes',
    liveFolderPreview: 'Aperçu en direct des dossiers',
    foldersUnit: 'dossiers',
    itemsUnit: 'éléments',
    desktopAlreadyClean: 'Le bureau est déjà propre — aucun dossier nécessaire',
  },
  pt: {
    liveDesktopPreview: 'Pré-visualização ao vivo da área de trabalho',
    groupsUnit: 'grupos',
    hiddenBadge: 'Oculto',
    templateLayout: 'Layout do modelo',
    emptyGroupsHint: 'Escolha um modelo acima ou adicione um grupo flutuante para visualizar ao vivo',
    activeTasks: (count) => `${count} tarefas ativas`,
    autoLocation: 'Localização automática',
    hiddenCount: (count) => `${count} ocultos`,
    dropItemsHere: 'Solte itens aqui',
    iconsUnit: 'ícones',
    liveFolderPreview: 'Pré-visualização ao vivo das pastas',
    foldersUnit: 'pastas',
    itemsUnit: 'itens',
    desktopAlreadyClean: 'A área de trabalho já está organizada — nenhuma pasta necessária',
  },
};

export function detectSystemIconId(
  name?: string,
  parsingPath?: string
): SystemDesktopIconId | null {
  const pathUpper = (parsingPath || '').toUpperCase();
  if (pathUpper.includes('20D04FE0-3AEA-1069-A2D8-08002B30309D')) return 'this-pc';
  if (pathUpper.includes('645FF040-5081-101B-9F08-00AA002F954E')) return 'recycle-bin';
  if (
    pathUpper.includes('5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0') ||
    pathUpper.includes('26EE0668-A00A-44D7-9371-BEB064C98683')
  ) {
    return 'control-panel';
  }
  if (pathUpper.includes('59031A47-3F72-44A7-89C5-5595FE6B30EE')) return 'user-files';
  if (pathUpper.includes('F02C1A0D-BE21-4350-88B0-7367FC96EF3C')) return 'network';

  const low = (name || '').toLocaleLowerCase('tr-TR');
  if (low.includes('bu bilgisayar') || low.includes('this pc') || low.includes('bilgisayarım')) {
    return 'this-pc';
  }
  if (low.includes('geri dönüşüm') || low.includes('recycle bin')) return 'recycle-bin';
  if (low.includes('denetim masası') || low.includes('control panel')) return 'control-panel';
  if (low === 'ağ' || low === 'network') return 'network';
  return null;
}

export function SystemIconGlyph({
  id,
  size = 20,
}: {
  id: SystemDesktopIconId;
  size?: number;
}) {
  const uid = `sys-${id}-${size}`;
  switch (id) {
    case 'this-pc':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="18" rx="3" fill={`url(#${uid})`} stroke="#7dd3fc" strokeWidth="1.2" />
          <path d="M12 23h8l1.5 3.5h-11L12 23Z" fill="#94a3b8" />
          <rect x="9" y="26.5" width="14" height="1.8" rx="0.9" fill="#cbd5e1" />
          <defs>
            <linearGradient id={uid} x1="3" y1="5" x2="29" y2="23" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38bdf8" />
              <stop offset="1" stopColor="#1d4ed8" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'recycle-bin':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M7 10h18l-1.8 17.5a2 2 0 0 1-2 1.8H10.8a2 2 0 0 1-2-1.8L7 10Z" fill={`url(#${uid})`} stroke="#cbd5e1" strokeWidth="1.2" />
          <rect x="5" y="7" width="22" height="3" rx="1.5" fill="#e2e8f0" />
          <rect x="12" y="4.5" width="8" height="2.5" rx="1" fill="#94a3b8" />
          <path d="M12 14v10M16 14v10M20 14v10" stroke="#e2e8f0" strokeWidth="1.4" strokeLinecap="round" opacity="0.85" />
          <defs>
            <linearGradient id={uid} x1="7" y1="10" x2="25" y2="29" gradientUnits="userSpaceOnUse">
              <stop stopColor="#94a3b8" />
              <stop offset="1" stopColor="#475569" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'control-panel':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <rect x="3" y="5" width="26" height="22" rx="3.5" fill={`url(#${uid})`} stroke="#93c5fd" strokeWidth="1.2" />
          <rect x="6" y="9" width="20" height="3.2" rx="1" fill="#e0f2fe" opacity="0.9" />
          <circle cx="11" cy="18.5" r="3" fill="#fbbf24" />
          <rect x="16.5" y="16" width="9" height="2" rx="1" fill="#e0f2fe" />
          <rect x="16.5" y="20" width="6.5" height="2" rx="1" fill="#bae6fd" />
          <defs>
            <linearGradient id={uid} x1="3" y1="5" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0284c7" />
              <stop offset="1" stopColor="#1e3a8a" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'user-files':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M3 9a2.5 2.5 0 0 1 2.5-2.5h7l2.5 2.5h11.5A2.5 2.5 0 0 1 29 11.5v13A2.5 2.5 0 0 1 26.5 27h-21A2.5 2.5 0 0 1 3 24.5V9Z" fill={`url(#${uid})`} stroke="#fcd34d" strokeWidth="1.1" />
          <circle cx="16" cy="15.5" r="2.7" fill="#fef3c7" />
          <path d="M11.2 22.8c.7-2.4 2.6-3.6 4.8-3.6s4.1 1.2 4.8 3.6" stroke="#fef3c7" strokeWidth="1.8" strokeLinecap="round" />
          <defs>
            <linearGradient id={uid} x1="3" y1="7" x2="29" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#f59e0b" />
              <stop offset="1" stopColor="#b45309" />
            </linearGradient>
          </defs>
        </svg>
      );
    case 'network':
      return (
        <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <circle cx="16" cy="16" r="11" fill={`url(#${uid})`} stroke="#6ee7b7" strokeWidth="1.2" />
          <ellipse cx="16" cy="16" rx="5" ry="11" stroke="#d1fae5" strokeWidth="1.2" />
          <path d="M5.5 13h21M5.5 19h21" stroke="#d1fae5" strokeWidth="1.2" />
          <defs>
            <linearGradient id={uid} x1="5" y1="5" x2="27" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#10b981" />
              <stop offset="1" stopColor="#0f766e" />
            </linearGradient>
          </defs>
        </svg>
      );
  }
}

export function DesktopItemIcon({
  iconUrl,
  name,
  parsingPath,
  systemIconId,
  isSystemIcon,
  isDirectory,
  size = 18,
}: {
  iconUrl?: string;
  name: string;
  parsingPath?: string;
  systemIconId?: SystemDesktopIconId;
  isSystemIcon?: boolean;
  isDirectory?: boolean;
  size?: number;
}) {
  if (iconUrl) {
    return (
      <img
        src={iconUrl}
        alt=""
        draggable={false}
        style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
      />
    );
  }

  const resolvedSys = systemIconId ?? (isSystemIcon ? detectSystemIconId(name, parsingPath) : null);
  if (resolvedSys) {
    return <SystemIconGlyph id={resolvedSys} size={size} />;
  }

  if (isDirectory) {
    return <Folder size={size - 2} color="#eab308" fill="rgba(234, 179, 8, 0.25)" />;
  }

  const ext = (parsingPath || name).toLowerCase();
  if (/\.(zip|rar|7z|tar|gz)$/.test(ext)) return <FileArchive size={size - 3} color="#d49635" />;
  if (/\.(png|jpg|jpeg|webp|gif|svg|bmp|ico)$/.test(ext)) return <ImageIcon size={size - 3} color="#6e9fd4" />;
  if (/\.(mp4|mkv|avi|mov|webm)$/.test(ext)) return <Film size={size - 3} color="#a78bfa" />;
  if (/\.(mp3|wav|flac|ogg|m4a)$/.test(ext)) return <Music size={size - 3} color="#34a873" />;
  if (/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|md|csv)$/.test(ext)) {
    return <FileText size={size - 3} color="#a1a1aa" />;
  }
  return <AppWindow size={size - 3} color="#d4d4d8" />;
}

/**
 * Hydrates real native Windows shell icons via IPC for any list of file/shortcut/folder paths.
 * Keeps a persistent local map so switching tabs or editing titles never flickers.
 */
export function useDesktopIconHydrator(paths: string[]): Record<string, string> {
  const [iconMap, setIconMap] = useState<Record<string, string>>({});
  const requestedRef = useRef<Set<string>>(new Set());

  const uniqueKey = useMemo(() => {
    const clean = Array.from(new Set(paths.filter(Boolean)));
    clean.sort();
    return clean.join('\n');
  }, [paths]);

  useEffect(() => {
    if (!uniqueKey) return;
    const allPaths = uniqueKey.split('\n').filter(Boolean);
    const missing = allPaths.filter((p) => !requestedRef.current.has(p));
    if (missing.length === 0) return;

    for (const p of missing) requestedRef.current.add(p);
    let cancelled = false;

    window.kapsul.apps
      .getIcons(missing.map((p) => ({ id: p, iconPath: p })))
      .then((res) => {
        if (cancelled || !res) return;
        setIconMap((prev) => ({ ...prev, ...res }));
      })
      .catch(() => {
        // Allow retry next time if IPC failed
        for (const p of missing) requestedRef.current.delete(p);
      });

    return () => {
      cancelled = true;
    };
  }, [uniqueKey]);

  return iconMap;
}

function getWallpaperBackdrop(wallpaperDataUrl?: string | null): CSSProperties {
  if (wallpaperDataUrl) {
    return {
      backgroundImage: `linear-gradient(180deg, rgba(7, 7, 8, 0.08), rgba(7, 7, 8, 0.16)), url("${wallpaperDataUrl}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  return {
    background:
      'radial-gradient(circle at 22% 18%, rgba(255, 255, 255, 0.06), transparent 44%), linear-gradient(135deg, #0b0b0e 0%, #121216 55%, #09090b 100%)',
  };
}

function MiniTaskbar({ label }: { label?: string }) {
  return (
    <div className="live-taskbar" aria-hidden="true">
      <div className="live-taskbar-dots">
        <span className="live-tb-win" />
        <span className="live-tb-dot" />
        <span className="live-tb-dot" />
        <span className="live-tb-dot" />
      </div>
      {label && <span className="live-taskbar-label">{label}</span>}
    </div>
  );
}

/* ============================================================================
   1. GROUPS MODE LIVE PREVIEW (Floating Windows + Vaulted Items + Loose Icons)
   ============================================================================ */
interface GroupsLivePreviewProps {
  groups: DesktopGroupWindow[];
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  previewTemplateId?: DesktopGroupTemplateId | null;
  liveDesktop: LiveDesktopState | null;
  workArea?: { x: number; y: number; width: number; height: number };
  wallpaperUrl?: string | null;
  enabled: boolean;
}

export function GroupsLivePreview({
  groups,
  selectedGroupId,
  onSelectGroup,
  previewTemplateId,
  liveDesktop,
  workArea,
  wallpaperUrl,
  enabled,
}: GroupsLivePreviewProps) {
  const { lang } = useI18n();
  const ui = UI[lang];

  const screenW = liveDesktop?.screenWidth || 1920;
  const screenH = liveDesktop?.screenHeight || 1080;
  const layoutW = workArea?.width || liveDesktop?.workArea.width || screenW;
  const layoutH = workArea?.height || liveDesktop?.workArea.height || screenH;
  const fileGroupCount = groups.filter((g) => !g.kind || g.kind === 'files').length;

  // Hydrate icons for ALL items inside every group AND loose desktop icons
  const allIconPaths = useMemo(() => {
    const paths: string[] = [];
    for (const g of groups) {
      if (g.isPasswordLocked) continue;
      for (const item of g.items) {
        if (item.storageMode === 'system' || item.systemIconId) continue;
        if (item.currentPath) paths.push(item.currentPath);
        if (item.originalPath && item.originalPath !== item.currentPath) {
          paths.push(item.originalPath);
        }
      }
    }
    for (const icon of liveDesktop?.icons ?? []) {
      if (!icon.isSystemIcon && icon.parsingPath) {
        paths.push(icon.parsingPath);
      }
    }
    return paths;
  }, [groups, liveDesktop]);

  const iconImages = useDesktopIconHydrator(allIconPaths);

  const resolveGroupItemIcon = (item: DesktopGroupItem): string | undefined => {
    if (item.currentPath && iconImages[item.currentPath]) return iconImages[item.currentPath];
    if (item.originalPath && iconImages[item.originalPath]) return iconImages[item.originalPath];
    return undefined;
  };

  // Loose desktop icons (not hidden/vaulted inside a group AND not visually occluded behind any group window)
  const looseIcons = useMemo(() => {
    if (!liveDesktop?.icons) return [];
    const groupedPaths = new Set<string>();
    const groupedSysIds = new Set<string>();
    for (const g of groups) {
      for (const item of g.items) {
        if (item.currentPath) groupedPaths.add(item.currentPath.toLowerCase());
        if (item.originalPath) groupedPaths.add(item.originalPath.toLowerCase());
        if (item.systemIconId) groupedSysIds.add(item.systemIconId);
      }
    }
    return liveDesktop.icons
      .filter((ic) => {
        if (groupedPaths.has((ic.parsingPath || '').toLowerCase())) return false;
        const sysId = ic.isSystemIcon ? detectSystemIconId(ic.name, ic.parsingPath) : null;
        if (sysId && groupedSysIds.has(sysId)) return false;
        // Skip loose icons whose position falls behind an open group window
        const overlapsGroup = groups.some((g) => {
          const gh = g.collapsed ? 42 : g.height;
          return (
            ic.x + 64 >= g.x &&
            ic.x <= g.x + g.width &&
            ic.y + 72 >= g.y &&
            ic.y <= g.y + gh
          );
        });
        return !overlapsGroup;
      })
      .slice(0, 14);
  }, [liveDesktop, groups]);

  const previewTemplate = useMemo(
    () =>
      previewTemplateId
        ? DESKTOP_GROUP_TEMPLATES.find((t) => t.id === previewTemplateId) ?? null
        : null,
    [previewTemplateId]
  );

  return (
    <div className="live-desk-bezel">
      <div className="live-desk-head">
        <div className="live-desk-title">
          <Sparkles size={13} />
          <span>{ui.liveDesktopPreview}</span>
          {previewTemplate && (
            <span className="live-desk-pill">
              {getGroupTemplateName(previewTemplate, lang)}
            </span>
          )}
        </div>
        <div className="live-desk-meta mono">
          <span>
            {screenW}×{screenH}
          </span>
          <span>·</span>
          <span>
            {fileGroupCount}/5 {ui.groupsUnit}
          </span>
          {!enabled && (
            <span className="risk-pill review" style={{ marginLeft: 4 }}>
              {ui.hiddenBadge}
            </span>
          )}
        </div>
      </div>

      <div
        className="live-desk-screen"
        style={{
          ...getWallpaperBackdrop(wallpaperUrl || liveDesktop?.wallpaperPreviewDataUrl),
          aspectRatio: `${screenW} / ${screenH}`,
        }}
      >
        <div className="live-desk-workarea">
          {/* Subtle loose desktop icons on the left edge */}
          {looseIcons.length > 0 && (
            <div className="live-loose-grid" aria-hidden="true">
              {looseIcons.map((ic) => (
                <div className="live-mini-icon loose" key={`${ic.parsingPath}-${ic.name}`} title={ic.name}>
                  <div className="live-mini-glyph">
                    <DesktopItemIcon
                      iconUrl={ic.parsingPath ? iconImages[ic.parsingPath] : undefined}
                      name={ic.name}
                      parsingPath={ic.parsingPath}
                      isSystemIcon={ic.isSystemIcon}
                      isDirectory={ic.isDirectory}
                      size={18}
                    />
                  </div>
                  <span className="live-mini-label">{ic.name}</span>
                </div>
              ))}
            </div>
          )}

          {/* Template Hover Ghost Preview when hovering a template */}
          {previewTemplate ? (
            previewTemplate.groups.map((tplG, idx) => (
              <div
                key={`tpl-${tplG.titleEn}-${idx}`}
                className="live-group-win template-preview"
                style={{
                  left: `${tplG.xPct}%`,
                  top: `${tplG.yPct}%`,
                  width: `${tplG.wPct}%`,
                  height: `${tplG.hPct}%`,
                  borderColor: `${tplG.color}99`,
                }}
              >
                <div className="live-group-win-head">
                  <span className="live-group-dot" style={{ background: tplG.color }} />
                  <span className="live-group-win-title">
                    {getGroupTemplateSlotTitle(tplG, lang)}
                  </span>
                </div>
                <div className="live-group-win-empty">
                  {ui.templateLayout}
                </div>
              </div>
            ))
          ) : groups.length === 0 ? (
            <div className="live-desk-empty-overlay">
              <span>{ui.emptyGroupsHint}</span>
            </div>
          ) : (
            groups.map((g) => {
              const isSelected = g.id === selectedGroupId;
              const leftPct = Math.max(0, Math.min(92, (g.x / layoutW) * 100));
              const topPct = Math.max(0, Math.min(88, (g.y / layoutH) * 100));
              const widthPct = Math.max(14, Math.min(100 - leftPct, (g.width / layoutW) * 100));
              const heightPct = g.collapsed
                ? 8
                : Math.max(14, Math.min(96 - topPct, (g.height / layoutH) * 100));
              const isVaultLocked = Boolean(g.isPasswordLocked);
              const appearance = resolveGroupAppearance(g);
              const isLight = appearance.surfaceTheme === 'light';
              const isTinted = appearance.surfaceTheme === 'tinted';
              const [ar, ag, ab] = parseHexRgb(g.color);
              const scaledRadius = Math.max(0, Math.round(appearance.cornerRadius * 0.65));
              const scaledBlur = Math.max(4, Math.round(appearance.blurStrength * 0.55));
              const count =
                g.kind === 'todo'
                  ? (g.todoItems ?? []).filter((it) => !it.completed).length
                  : g.kind === 'weather'
                    ? null
                    : isVaultLocked
                      ? (g.hiddenItemCount ?? 0)
                      : g.items.length;

              const previewBg = appearance.blurEnabled
                ? isLight
                  ? `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.92) 0%, rgba(242, 244, 249, ${Math.max(0.55, Math.min(0.88, g.bgOpacity * 0.9)).toFixed(2)}) 100%)`
                  : isTinted
                    ? `radial-gradient(125% 110% at 14% 0%, rgba(${ar}, ${ag}, ${ab}, ${Math.max(0.24, Math.min(0.5, g.bgOpacity * 0.48)).toFixed(2)}) 0%, rgba(14, 16, 22, ${Math.max(0.38, Math.min(0.78, g.bgOpacity * 0.72)).toFixed(2)}) 75%)`
                    : `radial-gradient(125% 110% at 14% 0%, rgba(255, 255, 255, 0.16) 0%, rgba(16, 18, 24, ${Math.max(0.28, Math.min(0.68, g.bgOpacity * 0.62)).toFixed(2)}) 62%, rgba(10, 11, 15, ${Math.max(0.36, Math.min(0.76, g.bgOpacity * 0.72)).toFixed(2)}) 100%)`
                : isLight
                  ? `rgba(246, 247, 250, ${Math.max(0.52, Math.min(0.95, g.bgOpacity)).toFixed(2)})`
                  : isTinted
                    ? `linear-gradient(155deg, rgba(${ar}, ${ag}, ${ab}, ${Math.max(0.2, Math.min(0.42, g.bgOpacity * 0.44)).toFixed(2)}) 0%, rgba(12, 13, 18, ${Math.max(0.45, Math.min(0.94, g.bgOpacity)).toFixed(2)}) 76%)`
                    : `rgba(11, 11, 13, ${Math.max(0.42, Math.min(0.92, g.bgOpacity)).toFixed(2)})`;

              const previewBorder = isSelected
                ? isLight
                  ? '#18181b'
                  : '#ffffff'
                : appearance.borderStyle === 'none'
                  ? 'transparent'
                  : appearance.borderStyle === 'accent'
                    ? rgbaFromHex(g.color, 0.65)
                    : isLight
                      ? 'rgba(15, 15, 20, 0.18)'
                      : 'rgba(255, 255, 255, 0.2)';

              const previewShadow =
                appearance.shadowStyle === 'none'
                  ? undefined
                  : appearance.shadowStyle === 'deep'
                    ? '0 8px 20px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.22)'
                    : appearance.blurEnabled
                      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.2)'
                      : '0 4px 12px rgba(0, 0, 0, 0.3)';

              const sortedItems =
                !isVaultLocked && (!g.kind || g.kind === 'files')
                  ? sortDesktopGroupItems(g.items, appearance.sortOrder, getLocaleTag(lang))
                  : g.items;

              const miniIconPx =
                appearance.viewMode === 'list'
                  ? 13
                  : appearance.iconSize === 'sm'
                    ? 14
                    : appearance.iconSize === 'lg'
                      ? 22
                      : 18;

              return (
                <button
                  key={g.id}
                  type="button"
                  className={`live-group-win theme-${appearance.surfaceTheme} header-${appearance.headerStyle} ${appearance.titleAlign === 'center' ? 'title-center' : ''} ${isSelected ? 'selected' : ''} ${g.collapsed ? 'collapsed' : ''}`}
                  onClick={() => onSelectGroup(g.id)}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: g.collapsed ? 'auto' : `${heightPct}%`,
                    borderRadius: `${scaledRadius}px`,
                    background: previewBg,
                    backdropFilter: appearance.blurEnabled ? `blur(${scaledBlur}px) saturate(1.22)` : 'none',
                    WebkitBackdropFilter: appearance.blurEnabled ? `blur(${scaledBlur}px) saturate(1.22)` : 'none',
                    boxShadow: previewShadow,
                    borderColor: previewBorder,
                    opacity: enabled ? 1 : 0.45,
                  }}
                  title={g.title}
                >
                  <div className="live-group-win-head">
                    {(!g.kind || g.kind === 'files') ? (
                      <GroupHeaderIconGlyph
                        icon={appearance.headerIcon}
                        color={g.color}
                        size={9.5}
                        dotClassName="live-group-dot"
                      />
                    ) : (
                      <span className="live-group-dot" style={{ background: g.color }} />
                    )}
                    <span className="live-group-win-title">{g.title}</span>
                    {g.locked && <Pin size={9} color={isLight ? '#52525b' : '#a1a1aa'} />}
                    {g.passwordProtected && <Lock size={9} color={isLight ? '#52525b' : '#a1a1aa'} />}
                    {appearance.showItemCount && count !== null && (
                      <span className="live-group-win-count">{count}</span>
                    )}
                  </div>

                  {!g.collapsed && (
                    <div
                      className={`live-group-win-body view-${appearance.viewMode} size-${appearance.iconSize} labels-${appearance.labelLines}`}
                    >
                      {g.kind === 'todo' ? (
                        <div className="live-group-win-empty">
                          {ui.activeTasks((g.todoItems ?? []).filter((it) => !it.completed).length)}
                        </div>
                      ) : g.kind === 'weather' ? (
                        <div className="live-group-win-empty">
                          {g.weatherConfig?.city || ui.autoLocation}
                        </div>
                      ) : isVaultLocked ? (
                        <div className="live-group-locked">
                          <Lock size={14} />
                          <span>{ui.hiddenCount(count ?? 0)}</span>
                        </div>
                      ) : sortedItems.length === 0 ? (
                        <div className="live-group-win-empty">
                          {ui.dropItemsHere}
                        </div>
                      ) : (
                        <>
                          {sortedItems.slice(0, 12).map((item) => (
                            <div className="live-mini-icon" key={item.id} title={item.name}>
                              <div className="live-mini-glyph">
                                <DesktopItemIcon
                                  iconUrl={resolveGroupItemIcon(item)}
                                  name={item.name}
                                  parsingPath={item.currentPath || item.originalPath}
                                  systemIconId={item.systemIconId}
                                  isSystemIcon={item.storageMode === 'system'}
                                  isDirectory={item.isDirectory}
                                  size={miniIconPx}
                                />
                              </div>
                              {(appearance.labelLines > 0 || appearance.viewMode === 'list') && (
                                <span className="live-mini-label">{item.name}</span>
                              )}
                            </div>
                          ))}
                          {sortedItems.length > 12 && (
                            <span className="live-mini-more">+{sortedItems.length - 12}</span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
        <MiniTaskbar />
      </div>
    </div>
  );
}

/* ============================================================================
   2. ZONES MODE LIVE PREVIEW (Wallpaper Zones + Hydrated Native Icons)
   ============================================================================ */
interface ZonesLivePreviewProps {
  liveState: LiveDesktopState | null;
  plan: ZoneLayoutPlan | null;
  style: ZoneVisualStyle;
  monitorBgStyle: CSSProperties;
  selectedZoneId: string;
  onSelectZone: (zoneId: string) => void;
}

export function ZonesLivePreview({
  liveState,
  plan,
  style,
  monitorBgStyle,
  selectedZoneId,
  onSelectZone,
}: ZonesLivePreviewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];

  const allPaths = useMemo(() => {
    const out: string[] = [];
    for (const ic of liveState?.icons ?? []) {
      if (!ic.isSystemIcon && ic.parsingPath) out.push(ic.parsingPath);
    }
    return out;
  }, [liveState]);

  const iconImages = useDesktopIconHydrator(allPaths);

  const iconLookup = useMemo(() => {
    const map = new Map<string, LiveDesktopIcon>();
    for (const ic of liveState?.icons ?? []) {
      map.set(ic.parsingPath || ic.name, ic);
    }
    return map;
  }, [liveState]);

  const screenW = liveState?.screenWidth || 1920;
  const screenH = liveState?.screenHeight || 1080;

  return (
    <div className="live-desk-bezel">
      <div className="live-desk-head">
        <div className="live-desk-title">
          <Sparkles size={13} />
          <span>{t('livePreviewLabel')}</span>
        </div>
        <div className="live-desk-meta mono">
          {liveState ? (
            <>
              <span>
                {screenW}×{screenH}
              </span>
              <span>·</span>
              <span>
                {liveState.icons.length} {ui.iconsUnit}
              </span>
            </>
          ) : (
            <span>{t('readingDesktop')}</span>
          )}
        </div>
      </div>

      <div
        className="live-desk-screen"
        style={{
          ...monitorBgStyle,
          aspectRatio: `${screenW} / ${screenH}`,
        }}
      >
        <div className="live-desk-workarea">
          {(plan?.zones ?? []).map((z) => {
            const isSelected = z.id === selectedZoneId;
            return (
              <div
                key={z.id}
                role="button"
                tabIndex={0}
                className={`live-zone-box ${isSelected ? 'selected' : ''}`}
                onClick={() => onSelectZone(z.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectZone(z.id);
                  }
                }}
                style={{
                  left: `${z.xPct}%`,
                  top: `${z.yPct}%`,
                  width: `${z.wPct}%`,
                  height: `${z.hPct}%`,
                  background: `rgba(11, 11, 14, ${style.panelOpacity})`,
                  borderColor: isSelected ? '#ffffff' : `${z.accent}66`,
                  backgroundImage: style.showGridOverlay
                    ? 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)'
                    : undefined,
                  backgroundSize: '12px 12px',
                }}
              >
                <div
                  className="live-zone-header"
                  style={{ borderTop: `2px solid ${z.accent}` }}
                >
                  <span className="live-group-dot" style={{ background: z.accent }} />
                  <span className="live-zone-title">{z.title}</span>
                  <span className="live-zone-count">{z.icons.length}</span>
                </div>

                <div className="live-zone-body">
                  {z.icons.slice(0, 14).map((p) => {
                    const meta = iconLookup.get(p.parsingPath || p.name);
                    return (
                      <div
                        key={`${p.parsingPath}-${p.name}`}
                        className={`live-mini-icon ${p.overflow ? 'overflow' : ''}`}
                        title={p.name}
                      >
                        <div className="live-mini-glyph">
                          <DesktopItemIcon
                            iconUrl={p.parsingPath ? iconImages[p.parsingPath] : undefined}
                            name={p.name}
                            parsingPath={p.parsingPath}
                            isSystemIcon={meta?.isSystemIcon}
                            isDirectory={meta?.isDirectory}
                            size={18}
                          />
                        </div>
                        <span className="live-mini-label">{p.name}</span>
                      </div>
                    );
                  })}
                  {z.icons.length > 14 && (
                    <span className="live-mini-more">+{z.icons.length - 14}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <MiniTaskbar label={t('taskbarProtected')} />
      </div>
    </div>
  );
}

/* ============================================================================
   3. FOLDERS MODE LIVE PREVIEW (Organized Desktop Folders + Real Item Icons)
   ============================================================================ */
interface FoldersLivePreviewProps {
  desktopData: DesktopAnalyzeResult | null;
  activeMoves: OrganizePlan['moves'];
  wallpaperDataUrl?: string | null;
  selectedBucket: string | null;
  onSelectBucket: (bucket: string | null) => void;
}

export function FoldersLivePreview({
  desktopData,
  activeMoves,
  wallpaperDataUrl,
  selectedBucket,
  onSelectBucket,
}: FoldersLivePreviewProps) {
  const { lang } = useI18n();
  const ui = UI[lang];

  // Group planned moves into destination folders
  const buckets = useMemo(() => {
    const map = new Map<string, OrganizePlan['moves']>();
    for (const m of activeMoves) {
      const list = map.get(m.bucket) ?? [];
      list.push(m);
      map.set(m.bucket, list);
    }
    return Array.from(map.entries()).map(([name, moves]) => ({ name, moves }));
  }, [activeMoves]);

  // Loose items that stay directly on the desktop
  const looseItems = useMemo(() => {
    if (!desktopData) return [];
    const movedSources = new Set(activeMoves.map((m) => m.sourcePath.toLowerCase()));
    return desktopData.items
      .filter((item) => !movedSources.has(item.fullPath.toLowerCase()))
      .slice(0, 12);
  }, [desktopData, activeMoves]);

  // Hydrate real Windows shell icons for every moved item AND every loose desktop item
  const allPaths = useMemo(() => {
    const paths: string[] = [];
    for (const m of activeMoves) {
      if (m.sourcePath) paths.push(m.sourcePath);
    }
    for (const item of looseItems) {
      if (item.fullPath) paths.push(item.fullPath);
    }
    return paths;
  }, [activeMoves, looseItems]);

  const iconImages = useDesktopIconHydrator(allPaths);

  return (
    <div className="live-desk-bezel">
      <div className="live-desk-head">
        <div className="live-desk-title">
          <Sparkles size={13} />
          <span>{ui.liveFolderPreview}</span>
        </div>
        <div className="live-desk-meta mono">
          <span>
            {buckets.length} {ui.foldersUnit}
          </span>
          <span>·</span>
          <span>
            {activeMoves.length} {ui.itemsUnit}
          </span>
        </div>
      </div>

      <div
        className="live-desk-screen"
        style={{
          ...getWallpaperBackdrop(wallpaperDataUrl),
          aspectRatio: '16 / 9',
        }}
      >
        <div className="live-desk-workarea live-folders-stage">
          {buckets.length === 0 && looseItems.length === 0 ? (
            <div className="live-desk-empty-overlay">
              <span>{ui.desktopAlreadyClean}</span>
            </div>
          ) : (
            <>
              {/* Planned Organized Folders with Real Mini Icon Previews */}
              {buckets.length > 0 && (
                <div className="live-folder-grid">
                  {buckets.map((bucket) => {
                    const isSelected = selectedBucket === bucket.name;
                    return (
                      <button
                        key={bucket.name}
                        type="button"
                        className={`live-folder-tile ${isSelected ? 'selected' : ''}`}
                        onClick={() => onSelectBucket(isSelected ? null : bucket.name)}
                        title={bucket.name}
                      >
                        <div className="live-folder-mosaic">
                          {bucket.moves.slice(0, 6).map((m) => (
                            <span className="live-folder-mini-cell" key={m.id} title={m.fileName}>
                              <DesktopItemIcon
                                iconUrl={iconImages[m.sourcePath]}
                                name={m.fileName}
                                parsingPath={m.sourcePath}
                                isDirectory={m.isDirectory}
                                size={15}
                              />
                            </span>
                          ))}
                        </div>
                        <div className="live-folder-foot">
                          <Folder size={11} color="#eab308" style={{ flexShrink: 0 }} />
                          <span className="live-folder-name">{bucket.name}</span>
                          <span className="live-folder-cnt">{bucket.moves.length}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Loose desktop items staying outside folders */}
              {looseItems.length > 0 && (
                <div className="live-folders-loose-strip">
                  {looseItems.map((item) => (
                    <div className="live-mini-icon" key={item.fullPath} title={item.name}>
                      <div className="live-mini-glyph">
                        <DesktopItemIcon
                          iconUrl={iconImages[item.fullPath]}
                          name={item.name}
                          parsingPath={item.fullPath}
                          isDirectory={item.isDirectory}
                          size={18}
                        />
                      </div>
                      <span className="live-mini-label">{item.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <MiniTaskbar />
      </div>
    </div>
  );
}
