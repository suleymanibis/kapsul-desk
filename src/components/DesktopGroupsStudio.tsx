import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookmarkPlus,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Copy,
  Grid2x2,
  KeyRound,
  Layers,
  Lock,
  MousePointerClick,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldOff,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AppLanguage,
  AppSettings,
  DesktopGroupKind,
  DesktopGroupProfileSlot,
  DesktopGroupsState,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
  LiveDesktopState,
  NamedDesktopGroupProfile,
  SemanticDesktopGroup,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS, DESKTOP_GROUP_TEMPLATES } from '@shared/groupTemplates';
import { useI18n } from '../i18n';
import {
  DesktopItemIcon,
  GroupsLivePreview,
  useDesktopIconHydrator,
} from './LiveDesktopPreview';

interface DesktopGroupsStudioProps {
  settings: AppSettings;
  liveDesktop: LiveDesktopState | null;
  wallpaperUrl?: string | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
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

const PROFILE_CATEGORY_OPTIONS: Array<{ id: SemanticDesktopGroup; tr: string; en: string }> = [
  { id: 'browsers', tr: 'Tarayıcı', en: 'Browsers' },
  { id: 'dev', tr: 'Geliştirme', en: 'Dev' },
  { id: 'games', tr: 'Oyunlar', en: 'Games' },
  { id: 'communication', tr: 'İletişim', en: 'Comms' },
  { id: 'productivity', tr: 'Ofis', en: 'Office' },
  { id: 'creative', tr: 'Tasarım', en: 'Creative' },
  { id: 'utilities', tr: 'Araçlar', en: 'Utilities' },
  { id: 'security', tr: 'Güvenlik', en: 'Security' },
  { id: 'folders', tr: 'Klasörler', en: 'Folders' },
  { id: 'documents', tr: 'Belgeler', en: 'Documents' },
  { id: 'media', tr: 'Medya', en: 'Media' },
  { id: 'system', tr: 'Sistem', en: 'System' },
  { id: 'other', tr: 'Diğer Uygulamalar', en: 'Other Apps' },
  { id: 'misc', tr: 'Diğer Dosyalar', en: 'Other Files' },
];

export function DesktopGroupsStudio({
  settings,
  liveDesktop,
  wallpaperUrl,
  onUpdateSettings,
  onToast,
}: DesktopGroupsStudioProps) {
  const { lang, t } = useI18n();
  const isEn = lang !== 'tr';
  const [state, setState] = useState<DesktopGroupsState>({
    enabled: settings.desktopGroupsEnabled,
    contextMenuEnabled: settings.desktopContextMenuEnabled,
    groups: [],
  });
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [hoverTemplateId, setHoverTemplateId] = useState<DesktopGroupTemplateId | null>(null);
  const [autoPopulate, setAutoPopulate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
  const [opacityDrafts, setOpacityDrafts] = useState<Record<string, number>>({});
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
    setModalTitle(next.mode === 'create-private' ? (isEn ? 'Private Vault' : 'Gizli Kasa') : '');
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
          setModalError(isEn ? 'Password must be at least 3 characters.' : 'Şifre en az 3 karakter olmalı.');
          return;
        }
        const res = await window.kapsul.groups.create({
          title: modalTitle.trim() || (isEn ? 'Private Vault' : 'Gizli Kasa'),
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
        onToast(
          isEn
            ? `Created password-protected group "${res.group.title}".`
            : `Şifreli "${res.group.title}" grubu oluşturuldu.`
        );
        return;
      }

      if (pwdModal.mode === 'unlock') {
        const res = await window.kapsul.groups.unlock(pwdModal.group.id, modalCurrentPwd);
        if (!res.ok) {
          setModalError(res.error || (isEn ? 'Incorrect password.' : 'Şifre hatalı.'));
          return;
        }
        setPwdModal(null);
        onToast(
          isEn
            ? `Unlocked "${pwdModal.group.title}".`
            : `"${pwdModal.group.title}" kilidi açıldı.`
        );
        return;
      }

      if (pwdModal.mode === 'recover') {
        if (!pwdModal.group.hasRecovery) {
          const res = await window.kapsul.groups.emergencyResetLegacy(
            pwdModal.group.id,
            legacyConfirmName
          );
          if (!res.ok) {
            setModalError(res.error || (isEn ? 'Group name does not match.' : 'Grup adı eşleşmiyor.'));
            return;
          }
          setPwdModal(null);
          onToast(
            isEn
              ? `Lock removed and ${res.restoredCount} item(s) returned to desktop.`
              : `Kilit kaldırıldı ve ${res.restoredCount} öğe masaüstüne geri döndü.`
          );
          return;
        }
        const res = await window.kapsul.groups.recoverPassword({
          groupId: pwdModal.group.id,
          method: recoverMethod,
          secret: recoverSecret,
          newPassword: modalNewPwd,
        });
        if (!res.ok) {
          setModalError(res.error || (isEn ? 'Recovery verification failed.' : 'Doğrulama başarısız.'));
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
        onToast(
          isEn
            ? `Password reset and unlocked "${pwdModal.group.title}".`
            : `"${pwdModal.group.title}" şifresi sıfırlandı ve kilidi açıldı.`
        );
        return;
      }

      if (pwdModal.mode === 'remove') {
        const res = await window.kapsul.groups.removePassword(pwdModal.group.id, modalCurrentPwd);
        if (!res.ok) {
          setModalError(res.error || (isEn ? 'Incorrect password.' : 'Şifre hatalı.'));
          return;
        }
        setPwdModal(null);
        onToast(
          isEn
            ? `Password removed from "${pwdModal.group.title}".`
            : `"${pwdModal.group.title}" şifresi kaldırıldı.`
        );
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
        setModalError(res.error || (isEn ? 'Could not update password.' : 'Şifre güncellenemedi.'));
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
      onToast(
        isEn
          ? `Password saved for "${pwdModal.group.title}".`
          : `"${pwdModal.group.title}" için şifre kaydedildi.`
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCreateGroup = async (kind: DesktopGroupKind = 'files') => {
    if (kind === 'files' && isAtGroupLimit) {
      onToast(
        isEn
          ? `Maximum ${MAX_DESKTOP_GROUPS} desktop group windows allowed.`
          : `Masaüstünde en fazla ${MAX_DESKTOP_GROUPS} grup penceresi oluşturulabilir.`,
        true
      );
      return;
    }
    if (kind === 'todo' && hasTodoGroup) {
      onToast(
        isEn ? 'Only one To-Do List group can be added.' : 'En fazla 1 Yapılacaklar grubu eklenebilir.',
        true
      );
      return;
    }
    if (kind === 'weather' && hasWeatherGroup) {
      onToast(
        isEn ? 'Only one Weather group can be added.' : 'En fazla 1 Hava Durumu grubu eklenebilir.',
        true
      );
      return;
    }
    setBusy(true);
    try {
      const res = await window.kapsul.groups.create({ kind });
      setSelectedGroupId(res.group.id);
      onToast(
        isEn
          ? `Added "${res.group.title}" to your desktop.`
          : `"${res.group.title}" masaüstüne eklendi.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
    }
  };

  const openCustomProfileModal = (captureCurrent: boolean) => {
    setProfileNameDraft(isEn ? 'My Layout' : 'Özel Düzenim');
    if (captureCurrent && state.groups.some((g) => !g.passwordProtected)) {
      const sw = liveDesktop?.workArea.width || 1920;
      const sh = liveDesktop?.workArea.height || 1032;
      setProfileBuilderSlots(
        state.groups
          .filter((g) => !g.passwordProtected)
          .map((g) => ({
            title: g.title,
            kind: g.kind ?? 'files',
            color: g.color,
            bgOpacity: g.bgOpacity,
            xPct: Math.round((g.x / sw) * 1000) / 10,
            yPct: Math.round((g.y / sh) * 1000) / 10,
            wPct: Math.round((g.width / sw) * 1000) / 10,
            hPct: Math.round((g.height / sh) * 1000) / 10,
            matchGroups: Array.isArray(g.matchGroups) ? [...g.matchGroups] : [],
            isFallback: g.isFallback,
          }))
      );
    } else {
      setProfileBuilderSlots([
        {
          title: isEn ? 'Apps' : 'Uygulamalar',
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
          title: isEn ? 'Projects & Docs' : 'Projeler & Belgeler',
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
      onToast(
        isEn
          ? `Saved custom profile "${res.profile.name}".`
          : `"${res.profile.name}" özel profili kaydedildi.`
      );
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
      onToast(
        isEn
          ? `Applied "${res.profileName}" (${res.groups.length} groups${res.populatedCount > 0 ? `, ${res.populatedCount} items` : ''}).`
          : `"${res.profileName}" uygulandı (${res.groups.length} grup${res.populatedCount > 0 ? `, ${res.populatedCount} öğe` : ''}).`
      );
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
      onToast(
        isEn ? `Deleted profile "${name}".` : `"${name}" profili silindi.`
      );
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
      onToast(
        isEn
          ? `Applied template (${res.groups.length} windows${res.populatedCount > 0 ? `, ${res.populatedCount} items organized` : ''}).`
          : `Şablon uygulandı (${res.groups.length} pencere${res.populatedCount > 0 ? `, ${res.populatedCount} öğe yerleştirildi` : ''}).`
      );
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
      onToast(
        isEn
          ? `Restored ${res.restoredCount} items back to your desktop.`
          : `${res.restoredCount} öğe masaüstüne geri yüklendi.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGroup = async (group: DesktopGroupWindow) => {
    if (group.isPasswordLocked) {
      onToast(
        isEn
          ? 'Unlock this private group before removing it.'
          : 'Şifreli grubu silmeden önce kilidini aç.',
        true
      );
      return;
    }
    try {
      const res = await window.kapsul.groups.delete(group.id);
      onToast(
        isEn
          ? `Deleted "${group.title}"${res.restoredCount > 0 ? ` (${res.restoredCount} items returned)` : ''}.`
          : `"${group.title}" silindi${res.restoredCount > 0 ? ` (${res.restoredCount} öğe masaüstüne döndü)` : ''}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  const isSelectedLocked = Boolean(selectedGroup?.isPasswordLocked);

  return (
    <div className="desk-mode-stack">
      {/* Slim Action & Toggle Strip */}
      <div className="desk-control-bar">
        <div className="desk-control-left">
          <label className="toggle-label" style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>
            <input
              type="checkbox"
              checked={settings.desktopGroupsEnabled}
              onChange={(e) =>
                void onUpdateSettings({ desktopGroupsEnabled: e.target.checked })
              }
            />
            {t('groupsEnableToggle')}
          </label>
          <span className="desk-bar-sep" />
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.desktopContextMenuEnabled}
              onChange={(e) =>
                void onUpdateSettings({ desktopContextMenuEnabled: e.target.checked })
              }
            />
            <MousePointerClick size={13} />
            {isEn ? 'Desktop Right-Click' : 'Sağ Tık Menüsü'}
          </label>
          <span className="desk-bar-sep" />
          <label
            className="toggle-label"
            title={
              isEn
                ? 'Snap desktop groups to a 24px alignment grid (hold Alt while dragging to position freely)'
                : 'Masaüstü gruplarını 24px ızgaraya hizala (serbest taşıma için Alt tuşunu basılı tut)'
            }
          >
            <input
              type="checkbox"
              checked={settings.desktopGroupsGridSnap !== false}
              onChange={(e) =>
                void onUpdateSettings({ desktopGroupsGridSnap: e.target.checked })
              }
            />
            <Grid2x2 size={13} />
            {isEn ? 'Snap to Grid' : 'Izgaraya Hizala'}
          </label>
        </div>

        <div className="desk-control-right">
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
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy || hasTodoGroup}
            onClick={() => void handleCreateGroup('todo')}
            title={
              hasTodoGroup
                ? isEn
                  ? 'Limit: 1 To-Do List widget'
                  : 'Sınır: En fazla 1 Yapılacaklar widgetı'
                : undefined
            }
          >
            <CheckSquare size={12} />
            <span>{isEn ? 'To-Do' : 'Yapılacaklar'}</span>
            <span className="btn-count">{hasTodoGroup ? '1/1' : '0/1'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy || hasWeatherGroup}
            onClick={() => void handleCreateGroup('weather')}
            title={
              hasWeatherGroup
                ? isEn
                  ? 'Limit: 1 Weather widget'
                  : 'Sınır: En fazla 1 Hava Durumu widgetı'
                : undefined
            }
          >
            <CloudSun size={12} />
            <span>{isEn ? 'Weather' : 'Hava Durumu'}</span>
            <span className="btn-count">{hasWeatherGroup ? '1/1' : '0/1'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy || isAtGroupLimit}
            onClick={() => openPwdModal({ mode: 'create-private' })}
          >
            <Lock size={12} />
            <span>{isEn ? 'Private' : 'Gizli'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy || isAtGroupLimit}
            onClick={() => void handleCreateGroup('files')}
          >
            <Plus size={13} />
            <span>{t('groupsAddBtn')}</span>
            <span className="btn-count">
              {fileGroupCount}/{MAX_DESKTOP_GROUPS}
            </span>
          </button>
        </div>
      </div>

      {/* Compact 1-Row Template Strip (hover previews live inside the monitor) */}
      <div className="desk-template-bar">
        <div className="desk-template-pills">
          {DESKTOP_GROUP_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="desk-template-pill"
              disabled={busy}
              onMouseEnter={() => setHoverTemplateId(tpl.id)}
              onMouseLeave={() => setHoverTemplateId(null)}
              onClick={() => void handleApplyTemplate(tpl.id)}
              title={isEn ? tpl.taglineEn : tpl.taglineTr}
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
              <span>{isEn ? tpl.nameEn : tpl.nameTr}</span>
            </button>
          ))}
        </div>

        <label className="toggle-label" style={{ fontSize: 11.5, flexShrink: 0 }}>
          <input
            type="checkbox"
            checked={autoPopulate}
            onChange={(e) => setAutoPopulate(e.target.checked)}
          />
          {t('groupsAutoPopulateOpt')}
        </label>
      </div>

      {/* Custom Desktop Layout Profiles Bar */}
      <div className="desk-template-bar" style={{ gap: 8 }}>
        <div className="desk-template-pills" style={{ alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)', marginRight: 2 }}>
            {isEn ? 'My Profiles' : 'Özel Profiller'}:
          </span>
          {customProfiles.length === 0 ? (
            <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {isEn ? 'No saved custom layouts yet' : 'Henüz kayıtlı özel profil yok'}
            </span>
          ) : (
            customProfiles.map((prof) => (
              <div key={prof.id} className="desk-profile-chip">
                <button
                  type="button"
                  className="desk-profile-chip-apply"
                  disabled={busy}
                  onClick={() => void handleApplyCustomProfile(prof.id)}
                  title={`${prof.name} (${prof.groups.length})`}
                >
                  <span>{prof.name}</span>
                  <span className="mono" style={{ fontSize: 10.5, opacity: 0.7 }}>
                    {prof.groups.length}
                  </span>
                </button>
                <button
                  type="button"
                  className="desk-profile-chip-del"
                  title={isEn ? 'Delete profile' : 'Profili sil'}
                  onClick={() => void handleDeleteCustomProfile(prof.id, prof.name)}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          {state.groups.some((g) => !g.passwordProtected) && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => openCustomProfileModal(true)}
            >
              <Save size={12} />
              <span>{isEn ? 'Save Current' : 'Mevcutu Kaydet'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => openCustomProfileModal(false)}
          >
            <BookmarkPlus size={12} />
            <span>{isEn ? 'New Profile' : 'Yeni Profil'}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Column Live Preview + Focused Inspector Studio */}
      <div className="desk-studio-grid">
        <GroupsLivePreview
          groups={state.groups}
          selectedGroupId={selectedGroup?.id ?? null}
          onSelectGroup={setSelectedGroupId}
          previewTemplateId={hoverTemplateId}
          liveDesktop={liveDesktop}
          wallpaperUrl={wallpaperUrl}
          enabled={settings.desktopGroupsEnabled}
        />

        <div className="desk-inspector-card">
          {state.groups.length === 0 ? (
            <div className="desk-inspector-empty">
              <Layers size={22} color="var(--ink-muted)" />
              <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('groupsEmptyTitle')}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{t('groupsEmptySub')}</div>
            </div>
          ) : (
            <>
              {/* Clean Group Selector Tabs */}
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

              {selectedGroup && (
                <div className="desk-inspector-body">
                  {/* Title + Dimensions */}
                  <div className="desk-field-row">
                    <label className="field-label" style={{ flex: 1 }}>
                      <span>{isEn ? 'Group Name' : 'Grup Adı'}</span>
                      <input
                        className="text-input"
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
                    </label>
                  </div>

                  {/* Color Swatches + Custom Color Picker */}
                  <div className="field-label">
                    <span>{t('accentColorLabel')}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      {DESKTOP_GROUP_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`color-swatch ${selectedGroup.color.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                          style={{ background: hex, width: 18, height: 18 }}
                          onClick={() =>
                            void window.kapsul.groups.update(selectedGroup.id, { color: hex })
                          }
                          title={hex}
                        />
                      ))}
                      <label
                        className="dg-color-picker-btn"
                        style={{ width: 20, height: 20 }}
                        title={isEn ? 'Choose any custom color' : 'İstediğin rengi seç'}
                      >
                        <input
                          type="color"
                          value={/^#[0-9a-f]{6}$/i.test(selectedGroup.color) ? selectedGroup.color : '#6b8cae'}
                          onChange={(e) =>
                            void window.kapsul.groups.update(selectedGroup.id, {
                              color: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>

                  {/* Opacity Slider */}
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
                      onChange={(e) =>
                        setOpacityDrafts((prev) => ({
                          ...prev,
                          [selectedGroup.id]: Number(e.target.value),
                        }))
                      }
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

                  {/* Smooth Blur Toggle */}
                  <label className="toggle-label" style={{ fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={selectedGroup.blurEnabled !== false}
                      onChange={(e) =>
                        void window.kapsul.groups.update(selectedGroup.id, {
                          blurEnabled: e.target.checked,
                        })
                      }
                    />
                    <Sparkles size={12} />
                    <span>{isEn ? 'Smooth Glass Blur' : 'Yumuşak Cam Bulanıklığı'}</span>
                  </label>

                  {/* Quick Actions Row */}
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
                      <span>{selectedGroup.locked ? (isEn ? 'Pinned' : 'Sabit') : isEn ? 'Pin' : 'Sabitle'}</span>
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
                        {selectedGroup.collapsed
                          ? isEn
                            ? 'Expand'
                            : 'Aç'
                          : isEn
                            ? 'Roll Up'
                            : 'Katla'}
                      </span>
                    </button>

                    {selectedGroup.kind === 'todo' || selectedGroup.kind === 'weather' ? null : isSelectedLocked ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => openPwdModal({ mode: 'unlock', group: selectedGroup })}
                      >
                        <Unlock size={12} />
                        <span>{isEn ? 'Unlock' : 'Kilidi Aç'}</span>
                      </button>
                    ) : selectedGroup.passwordProtected ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void window.kapsul.groups.lock(selectedGroup.id)}
                        >
                          <Lock size={12} />
                          <span>{isEn ? 'Lock' : 'Kilitle'}</span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28 }}
                          onClick={() => openPwdModal({ mode: 'remove', group: selectedGroup })}
                          title={isEn ? 'Remove password' : 'Şifreyi kaldır'}
                        >
                          <ShieldOff size={13} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => openPwdModal({ mode: 'set', group: selectedGroup })}
                        title={isEn ? 'Add password protection' : 'Şifre koruması ekle'}
                      >
                        <KeyRound size={12} />
                        <span>{isEn ? 'Password' : 'Şifre'}</span>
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

                  {/* Selected Group Contents / Widget Summary */}
                  <div className="desk-inspector-items">
                    {selectedGroup.kind === 'todo' ? (
                      <>
                        <div className="desk-inspector-items-head">
                          <span>{isEn ? 'To-Do Widget' : 'Yapılacaklar Widgetı'}</span>
                          <span className="mono">{selectedGroup.todoItems?.length ?? 0}</span>
                        </div>
                        <div className="desk-locked-note">
                          <CheckSquare size={14} />
                          <span>
                            {isEn
                              ? 'Manage today, tomorrow, and scheduled tasks directly on your desktop.'
                              : 'Bugün, yarın veya ileri tarihli görevleri doğrudan masaüstünden yönet.'}
                          </span>
                        </div>
                      </>
                    ) : selectedGroup.kind === 'weather' ? (
                      <>
                        <div className="desk-inspector-items-head">
                          <span>{isEn ? 'Weather Widget' : 'Hava Durumu Widgetı'}</span>
                          <span className="mono">
                            {selectedGroup.weatherConfig?.mode === 'manual' && selectedGroup.weatherConfig?.city
                              ? selectedGroup.weatherConfig.city
                              : isEn
                                ? 'Auto (IP)'
                                : 'Otomatik'}
                          </span>
                        </div>
                        <div className="desk-locked-note">
                          <CloudSun size={14} />
                          <span>
                            {isEn
                              ? 'Displays live weather via Open-Meteo. Change city or unit right on the desktop widget.'
                              : 'Open-Meteo ile canlı hava durumunu gösterir. Şehir veya birimi masaüstü widgetından değiştirebilirsin.'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="desk-inspector-items-head">
                          <span>{isEn ? 'Items in Group' : 'Grup İçeriği'}</span>
                          <span className="mono">
                            {isSelectedLocked
                              ? selectedGroup.hiddenItemCount ?? 0
                              : selectedGroup.items.length}
                          </span>
                        </div>

                        {isSelectedLocked ? (
                          <div className="desk-locked-note" style={{ justifyContent: 'space-between' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <Shield size={14} />
                              {isEn ? 'Contents are password locked.' : 'İçerik şifreyle gizlendi.'}
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openPwdModal({ mode: 'recover', group: selectedGroup })}
                            >
                              {isEn ? 'Forgot password?' : 'Şifremi unuttum?'}
                            </button>
                          </div>
                        ) : selectedGroup.items.length === 0 ? (
                          <div className="desk-locked-note">
                            <span>
                              {isEn
                                ? 'Drag desktop icons directly into this window on your desktop.'
                                : 'Masaüstündeki ikonları doğrudan bu pencereye sürükle.'}
                            </span>
                          </div>
                        ) : (
                          <div className="desk-item-chip-list">
                            {selectedGroup.items.map((item) => (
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
                                  title={isEn ? 'Return to Desktop' : 'Masaüstüne geri koy'}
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
            </>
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
              aria-label={isEn ? 'Group Password' : 'Grup Şifresi'}
              style={{ maxWidth: 440 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                <Lock size={16} color="var(--ink-primary)" />
                <h3 style={{ margin: 0, fontSize: 15 }}>
                  {pwdModal.mode === 'show-recovery-key'
                    ? isEn
                      ? 'Save Your Recovery Key'
                      : 'Kurtarma Anahtarını Kaydet'
                    : pwdModal.mode === 'create-private'
                      ? isEn
                        ? 'Create Private Group'
                        : 'Şifreli Gizli Grup Oluştur'
                      : pwdModal.mode === 'unlock'
                        ? isEn
                          ? `Unlock "${pwdModal.group.title}"`
                          : `"${pwdModal.group.title}" Kilidini Aç`
                        : pwdModal.mode === 'recover'
                          ? isEn
                            ? `Recover "${pwdModal.group.title}"`
                            : `"${pwdModal.group.title}" Şifre Kurtarma`
                          : pwdModal.mode === 'remove'
                            ? isEn
                              ? `Remove Password from "${pwdModal.group.title}"`
                              : `"${pwdModal.group.title}" Şifresini Kaldır`
                            : isEn
                              ? `Protect "${pwdModal.group.title}"`
                              : `"${pwdModal.group.title}" İçin Şifre Belirle`}
                </h3>
              </div>

              {pwdModal.mode === 'show-recovery-key' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    {isEn
                      ? `Store this one-time recovery key for "${pwdModal.title}" in a safe place. It will not be shown again.`
                      : `"${pwdModal.title}" için tek seferlik kurtarma anahtarını güvenli bir yere kaydet. Bu anahtar tekrar gösterilmez.`}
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
                      <span>{copiedRecoveryKey ? (isEn ? 'Copied' : 'Kopyalandı') : isEn ? 'Copy' : 'Kopyala'}</span>
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => setPwdModal(null)}>
                      {isEn ? 'I Saved It' : 'Kaydettim'}
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {pwdModal.mode === 'create-private' && (
                    <input
                      className="text-input"
                      placeholder={isEn ? 'Group name' : 'Grup adı'}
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
                      placeholder={isEn ? 'Current password' : 'Şifre'}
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
                      {isEn ? 'Forgot password?' : 'Şifremi unuttum?'}
                    </button>
                  )}

                  {(pwdModal.mode === 'create-private' || pwdModal.mode === 'set') && (
                    <>
                      <input
                        type="password"
                        className="text-input"
                        autoFocus={pwdModal.mode === 'create-private' || !pwdModal.group.passwordProtected}
                        placeholder={isEn ? 'Password (min 3 characters)' : 'Şifre (en az 3 karakter)'}
                        value={modalNewPwd}
                        onChange={(e) => setModalNewPwd(e.target.value)}
                      />
                      <div className="recovery-setup-block">
                        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                          {isEn ? 'Security Question (for password recovery)' : 'Güvenlik Sorusu (şifre kurtarma için)'}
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
                          placeholder={isEn ? 'Your answer (optional, recovery key is always generated)' : 'Cevabın (isteğe bağlı, kurtarma anahtarı otomatik üretilir)'}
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
                            {isEn ? 'Recovery Key' : 'Kurtarma Anahtarı'}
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
                              {isEn ? 'Security Question' : 'Güvenlik Sorusu'}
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
                              : isEn
                                ? 'Security answer'
                                : 'Güvenlik sorusu cevabı'
                          }
                          value={recoverSecret}
                          onChange={(e) => setRecoverSecret(e.target.value)}
                        />
                        <input
                          type="password"
                          className="text-input"
                          placeholder={isEn ? 'New password (min 3 characters)' : 'Yeni şifre (en az 3 karakter)'}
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
                          {isEn
                            ? `This group was protected before recovery keys were added. Type "${pwdModal.group.title}" below to remove the lock and return all items back to your desktop.`
                            : `Bu grup kurtarma anahtarı özelliği eklenmeden önce şifrelenmiş. Kilidi kaldırıp tüm öğeleri masaüstüne geri çıkarmak için aşağıya "${pwdModal.group.title}" yaz.`}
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
                      {isEn ? 'Cancel' : 'Vazgeç'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => void handleSubmitPwdModal()}
                    >
                      {pwdModal.mode === 'unlock'
                        ? isEn
                          ? 'Unlock'
                          : 'Kilidi Aç'
                        : pwdModal.mode === 'recover'
                          ? pwdModal.group.hasRecovery
                            ? isEn
                              ? 'Reset Password'
                              : 'Şifreyi Sıfırla'
                            : isEn
                              ? 'Remove Lock & Restore'
                              : 'Kilidi Kaldır ve Geri Al'
                          : pwdModal.mode === 'remove'
                            ? isEn
                              ? 'Remove'
                              : 'Kaldır'
                            : isEn
                              ? 'Save'
                              : 'Kaydet'}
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
              aria-label={isEn ? 'Custom Layout Profile' : 'Özel Masaüstü Profili'}
              style={{ maxWidth: 620 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>
                  {isEn ? 'Create Custom Group Profile' : 'Özel Grup Profili Oluştur'}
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
                        title: isEn ? `Group ${idx + 1}` : `Grup ${idx + 1}`,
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
                  {isEn ? 'Add Group' : 'Grup Ekle'}
                </button>
              </div>

              <label className="field-label" style={{ marginBottom: 12 }}>
                <span>{isEn ? 'Profile Name' : 'Profil Adı'}</span>
                <input
                  className="text-input"
                  value={profileNameDraft}
                  maxLength={48}
                  onChange={(e) => setProfileNameDraft(e.target.value)}
                  placeholder={isEn ? 'Work / Gaming / Focus' : 'İş / Oyun / Odak'}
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
                        <option value="files">{isEn ? 'Files & Apps' : 'Dosya & Uygulama'}</option>
                        <option
                          value="todo"
                          disabled={profileBuilderSlots.some((s, i) => i !== idx && s.kind === 'todo')}
                        >
                          {isEn ? 'To-Do Widget' : 'Yapılacaklar'}
                        </option>
                        <option
                          value="weather"
                          disabled={profileBuilderSlots.some((s, i) => i !== idx && s.kind === 'weather')}
                        >
                          {isEn ? 'Weather Widget' : 'Hava Durumu'}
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
                        className="icon-btn"
                        disabled={profileBuilderSlots.length <= 1}
                        onClick={() =>
                          setProfileBuilderSlots((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title={isEn ? 'Remove' : 'Kaldır'}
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
                              {isEn ? cat.en : cat.tr}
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
                  {isEn ? 'Cancel' : 'Vazgeç'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!profileNameDraft.trim() || profileBuilderSlots.length === 0 || busy}
                  onClick={() => void handleSaveCustomProfile()}
                >
                  <Save size={12} />
                  {isEn ? 'Save Profile' : 'Profili Kaydet'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
