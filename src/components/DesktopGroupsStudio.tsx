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
import {
  MAX_DESKTOP_GROUPS,
  PRESET_SECURITY_QUESTIONS,
  PROFILE_CATEGORY_OPTIONS,
  STUDIO_UI as UI,
  SYSTEM_ICON_DEFS,
} from './studio/studioI18n';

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
