import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Grid2x2,
  KeyRound,
  Layers,
  Lock,
  MousePointerClick,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Shield,
  ShieldOff,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AppSettings,
  DesktopGroupsState,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
  LiveDesktopState,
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
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

type PasswordModalState =
  | { mode: 'create-private' }
  | { mode: 'set'; group: DesktopGroupWindow }
  | { mode: 'unlock'; group: DesktopGroupWindow }
  | { mode: 'remove'; group: DesktopGroupWindow };

const MAX_DESKTOP_GROUPS = 5;

export function DesktopGroupsStudio({
  settings,
  liveDesktop,
  onUpdateSettings,
  onToast,
}: DesktopGroupsStudioProps) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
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
  const [modalError, setModalError] = useState<string | null>(null);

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
    const unsub = window.kapsul.groups.onChanged((next) => {
      setState(next);
    });
    return () => unsub();
  }, [loadGroups]);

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

  const isAtGroupLimit = state.groups.length >= MAX_DESKTOP_GROUPS;

  const openPwdModal = (next: PasswordModalState) => {
    setModalTitle(next.mode === 'create-private' ? (isEn ? 'Private Vault' : 'Gizli Kasa') : '');
    setModalCurrentPwd('');
    setModalNewPwd('');
    setModalError(null);
    setPwdModal(next);
  };

  const handleSubmitPwdModal = async () => {
    if (!pwdModal) return;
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
          color: '#94a3b8',
        });
        setSelectedGroupId(res.group.id);
        setPwdModal(null);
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
        pwdModal.group.passwordProtected ? modalCurrentPwd : undefined
      );
      if (!res.ok) {
        setModalError(res.error || (isEn ? 'Could not update password.' : 'Şifre güncellenemedi.'));
        return;
      }
      setPwdModal(null);
      onToast(
        isEn
          ? `Password saved for "${pwdModal.group.title}".`
          : `"${pwdModal.group.title}" için şifre kaydedildi.`
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCreateGroup = async () => {
    if (isAtGroupLimit) {
      onToast(
        isEn
          ? `Maximum ${MAX_DESKTOP_GROUPS} desktop group windows allowed.`
          : `Masaüstünde en fazla ${MAX_DESKTOP_GROUPS} grup penceresi oluşturulabilir.`,
        true
      );
      return;
    }
    setBusy(true);
    try {
      const res = await window.kapsul.groups.create();
      setSelectedGroupId(res.group.id);
      onToast(
        isEn
          ? `Added floating group "${res.group.title}" to your desktop.`
          : `"${res.group.title}" grup penceresi masaüstüne eklendi.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    } finally {
      setBusy(false);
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
            disabled={busy || isAtGroupLimit}
            onClick={() => openPwdModal({ mode: 'create-private' })}
          >
            <Lock size={12} />
            <span>{isEn ? 'Private Group' : 'Gizli Grup'}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy || isAtGroupLimit}
            onClick={() => void handleCreateGroup()}
          >
            <Plus size={13} />
            <span>{t('groupsAddBtn')}</span>
            <span className="btn-count">
              {state.groups.length}/{MAX_DESKTOP_GROUPS}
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

      {/* Main 2-Column Live Preview + Focused Inspector Studio */}
      <div className="desk-studio-grid">
        <GroupsLivePreview
          groups={state.groups}
          selectedGroupId={selectedGroup?.id ?? null}
          onSelectGroup={setSelectedGroupId}
          previewTemplateId={hoverTemplateId}
          liveDesktop={liveDesktop}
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

                    {isSelectedLocked ? (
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

                  {/* Selected Group Contents with Real Icons */}
                  <div className="desk-inspector-items">
                    <div className="desk-inspector-items-head">
                      <span>{isEn ? 'Items in Group' : 'Grup İçeriği'}</span>
                      <span className="mono">
                        {isSelectedLocked
                          ? selectedGroup.hiddenItemCount ?? 0
                          : selectedGroup.items.length}
                      </span>
                    </div>

                    {isSelectedLocked ? (
                      <div className="desk-locked-note">
                        <Shield size={14} />
                        <span>
                          {isEn
                            ? 'Contents are password locked.'
                            : 'İçerik şifreyle gizlendi.'}
                        </span>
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
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Portal-Centered Password Dialog */}
      {pwdModal &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setPwdModal(null)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
              aria-label={isEn ? 'Group Password' : 'Grup Şifresi'}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                <Lock size={16} color="var(--ink-primary)" />
                <h3 style={{ margin: 0, fontSize: 15 }}>
                  {pwdModal.mode === 'create-private'
                    ? isEn
                      ? 'Create Private Group'
                      : 'Şifreli Gizli Grup Oluştur'
                    : pwdModal.mode === 'unlock'
                      ? isEn
                        ? `Unlock "${pwdModal.group.title}"`
                        : `"${pwdModal.group.title}" Kilidini Aç`
                      : pwdModal.mode === 'remove'
                        ? isEn
                          ? `Remove Password from "${pwdModal.group.title}"`
                          : `"${pwdModal.group.title}" Şifresini Kaldır`
                        : isEn
                          ? `Protect "${pwdModal.group.title}"`
                          : `"${pwdModal.group.title}" İçin Şifre Belirle`}
                </h3>
              </div>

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

                {(pwdModal.mode === 'create-private' || pwdModal.mode === 'set') && (
                  <input
                    type="password"
                    className="text-input"
                    autoFocus={pwdModal.mode === 'create-private' || !pwdModal.group.passwordProtected}
                    placeholder={isEn ? 'Password (min 3 characters)' : 'Şifre (en az 3 karakter)'}
                    value={modalNewPwd}
                    onChange={(e) => setModalNewPwd(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSubmitPwdModal();
                    }}
                  />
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
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
