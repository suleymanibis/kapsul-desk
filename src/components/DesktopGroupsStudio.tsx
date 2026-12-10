import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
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
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AppSettings,
  DesktopGroupsState,
  DesktopGroupTemplateId,
  DesktopGroupWindow,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS, DESKTOP_GROUP_TEMPLATES } from '@shared/groupTemplates';
import { useI18n } from '../i18n';

interface DesktopGroupsStudioProps {
  settings: AppSettings;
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

  useEffect(() => {
    if (!pwdModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPwdModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pwdModal]);

  const totalItems = state.groups.reduce(
    (sum, g) => sum + (g.isPasswordLocked ? (g.hiddenItemCount ?? 0) : g.items.length),
    0
  );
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
      onToast(
        isEn
          ? `Applied template (${res.groups.length} windows${res.populatedCount > 0 ? `, ${res.populatedCount} desktop items organized` : ''}).`
          : `Şablon uygulandı (${res.groups.length} pencere${res.populatedCount > 0 ? `, ${res.populatedCount} masaüstü öğesi yerleştirildi` : ''}).`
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
          ? `Deleted "${group.title}"${res.restoredCount > 0 ? ` (${res.restoredCount} items returned to Desktop)` : ''}.`
          : `"${group.title}" silindi${res.restoredCount > 0 ? ` (${res.restoredCount} öğe masaüstüne geri kondu)` : ''}.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error', true);
    }
  };

  return (
    <div>
      {/* Master Control Bar */}
      <div
        className="panel"
        style={{
          borderColor: settings.desktopGroupsEnabled ? 'var(--status-safe-border)' : undefined,
        }}
      >
        <div className="panel-head" style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={16} color="var(--ink-primary)" />
            <h3>{t('groupsHeading')}</h3>
            <span className={`risk-pill ${settings.desktopGroupsEnabled ? 'safe' : 'review'}`}>
              {settings.desktopGroupsEnabled ? t('onLabel') : t('offLabel')}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
            <button
              className="btn btn-sm btn-primary"
              disabled={busy || isAtGroupLimit}
              title={
                isAtGroupLimit
                  ? isEn
                    ? `Limit reached: ${MAX_DESKTOP_GROUPS}`
                    : `Maksimum sınır: ${MAX_DESKTOP_GROUPS}`
                  : undefined
              }
              onClick={() => void handleCreateGroup()}
            >
              <Plus size={13} />
              <span>{t('groupsAddBtn')}</span>
              <span className="btn-count">
                {state.groups.length}/{MAX_DESKTOP_GROUPS}
              </span>
            </button>
            <button
              className="btn btn-sm"
              disabled={busy || isAtGroupLimit}
              onClick={() => openPwdModal({ mode: 'create-private' })}
              title={isEn ? 'Create password-protected private group' : 'Şifre korumalı gizli grup oluştur'}
            >
              <Lock size={13} />
              <span>{isEn ? 'Private Group' : 'Gizli Grup'}</span>
            </button>
            {totalVaulted > 0 && (
              <button
                className="btn btn-sm btn-soft"
                disabled={busy}
                onClick={() => void handleRestoreAll()}
              >
                <RotateCcw size={13} />
                <span>{t('groupsRestoreAllBtn')}</span>
                <span className="btn-count">{totalVaulted}</span>
              </button>
            )}
          </div>
        </div>
        <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {t('groupsDesc')}
        </p>

        {/* Classic Windows Right-Click Integration */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            paddingTop: 10,
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <MousePointerClick size={14} color="var(--ink-secondary)" />
            <label className="toggle-label" style={{ color: 'var(--ink-primary)' }}>
              <input
                type="checkbox"
                checked={settings.desktopContextMenuEnabled}
                onChange={(e) =>
                  void onUpdateSettings({ desktopContextMenuEnabled: e.target.checked })
                }
              />
              {t('groupsContextMenuToggle')}
            </label>
          </div>
          <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            {t('groupsContextMenuHint')}
          </span>
        </div>
      </div>

      {/* Default Templates for Window Mode */}
      <div className="panel">
        <div className="panel-head" style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={15} color="var(--ink-secondary)" />
            <h3>{t('groupsTemplatesHeading')}</h3>
          </div>
          <label className="toggle-label" style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={autoPopulate}
              onChange={(e) => setAutoPopulate(e.target.checked)}
            />
            {t('groupsAutoPopulateOpt')}
          </label>
        </div>

        <div className="zone-patterns-strip" style={{ marginBottom: 0 }}>
          {DESKTOP_GROUP_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className="zone-pat-card"
              disabled={busy}
              onClick={() => void handleApplyTemplate(tpl.id)}
            >
              <div className="zone-wireframe">
                {tpl.groups.map((g, idx) => (
                  <div
                    key={`${tpl.id}-${idx}`}
                    className="zone-wire-box"
                    style={{
                      left: `${g.xPct}%`,
                      top: `${g.yPct}%`,
                      width: `${g.wPct}%`,
                      height: `${g.hPct}%`,
                      borderColor: `${g.color}99`,
                      background: `${g.color}1a`,
                    }}
                  />
                ))}
              </div>
              <div className="zone-pat-meta">
                <span className="pattern-name" style={{ fontSize: 13 }}>
                  {isEn ? tpl.nameEn : tpl.nameTr}
                </span>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {isEn ? tpl.taglineEn : tpl.taglineTr}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Active Floating Group Windows List */}
      <div className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h3>{t('groupsActiveListHeading')}</h3>
            <span className="nav-badge">{state.groups.length}</span>
            {totalItems > 0 && (
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {totalItems} {t('itemsWord')}
              </span>
            )}
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
            {t('groupsDirectEditHint')}
          </span>
        </div>

        {state.groups.length === 0 ? (
          <div className="empty-state" style={{ padding: 26 }}>
            <Layers size={24} color="var(--ink-muted)" />
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('groupsEmptyTitle')}</div>
            <div style={{ fontSize: 12 }}>{t('groupsEmptySub')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {state.groups.map((g) => {
              const isVaultLocked = Boolean(g.isPasswordLocked);
              const count = isVaultLocked ? (g.hiddenItemCount ?? 0) : g.items.length;
              return (
                <div
                  key={g.id}
                  style={{
                    position: 'relative',
                    padding: '11px 13px 11px 16px',
                    borderRadius: 10,
                    background: 'var(--bg-inset)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 9,
                    overflow: 'hidden',
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: 3,
                      background: g.color,
                      opacity: 0.72,
                    }}
                  />

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 190 }}>
                      <span className="cat-dot" style={{ background: g.color, width: 8, height: 8 }} />
                      <input
                        className="text-input"
                        style={{ height: 28, width: 190, fontSize: 12.5, fontWeight: 600 }}
                        value={titleDrafts[g.id] ?? g.title}
                        maxLength={48}
                        onChange={(e) =>
                          setTitleDrafts((prev) => ({ ...prev, [g.id]: e.target.value }))
                        }
                        onBlur={() => {
                          const draft = (titleDrafts[g.id] ?? g.title).trim();
                          setTitleDrafts((prev) => {
                            const next = { ...prev };
                            delete next[g.id];
                            return next;
                          });
                          if (draft && draft !== g.title) {
                            void window.kapsul.groups.update(g.id, { title: draft });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            (e.target as HTMLInputElement).blur();
                          } else if (e.key === 'Escape') {
                            setTitleDrafts((prev) => {
                              const next = { ...prev };
                              delete next[g.id];
                              return next;
                            });
                          }
                        }}
                      />
                      <span className="nav-badge mono">
                        {count} {t('itemsWord')}
                      </span>
                      {g.passwordProtected && (
                        <span className={`risk-pill ${isVaultLocked ? 'review' : 'safe'}`}>
                          {isVaultLocked
                            ? isEn
                              ? 'Locked'
                              : 'Kilitli'
                            : isEn
                              ? 'Protected'
                              : 'Şifreli'}
                        </span>
                      )}
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        {g.width}×{g.height}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {DESKTOP_GROUP_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`color-swatch ${g.color.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                            style={{ background: hex, width: 15, height: 15 }}
                            onClick={() => void window.kapsul.groups.update(g.id, { color: hex })}
                            title={hex}
                          />
                        ))}
                        <label
                          className="dg-color-picker-btn"
                          style={{ width: 18, height: 18, marginLeft: 2 }}
                          title={isEn ? 'Choose any custom color' : 'İstediğin rengi seç'}
                        >
                          <input
                            type="color"
                            value={/^#[0-9a-f]{6}$/i.test(g.color) ? g.color : '#6b8cae'}
                            onChange={(e) =>
                              void window.kapsul.groups.update(g.id, { color: e.target.value })
                            }
                          />
                        </label>
                      </div>

                      <input
                        type="range"
                        min={0.15}
                        max={0.95}
                        step={0.05}
                        value={opacityDrafts[g.id] ?? g.bgOpacity}
                        style={{ width: 68, accentColor: 'var(--ink-primary)' }}
                        title={`${Math.round((opacityDrafts[g.id] ?? g.bgOpacity) * 100)}%`}
                        onChange={(e) =>
                          setOpacityDrafts((prev) => ({ ...prev, [g.id]: Number(e.target.value) }))
                        }
                        onPointerUp={(e) => {
                          const val = Number((e.target as HTMLInputElement).value);
                          setOpacityDrafts((prev) => {
                            const next = { ...prev };
                            delete next[g.id];
                            return next;
                          });
                          void window.kapsul.groups.update(g.id, { bgOpacity: val });
                        }}
                      />

                      {isVaultLocked ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => openPwdModal({ mode: 'unlock', group: g })}
                          title={isEn ? 'Unlock private group' : 'Şifreli grubu aç'}
                        >
                          <Unlock size={12} />
                          <span>{isEn ? 'Unlock' : 'Aç'}</span>
                        </button>
                      ) : g.passwordProtected ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void window.kapsul.groups.lock(g.id)}
                            title={isEn ? 'Lock private group now' : 'Gizli grubu kilitle'}
                          >
                            <Lock size={12} />
                            <span>{isEn ? 'Lock' : 'Kilitle'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openPwdModal({ mode: 'remove', group: g })}
                            title={isEn ? 'Remove password protection' : 'Şifre korumasını kaldır'}
                          >
                            <ShieldOff size={12} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => openPwdModal({ mode: 'set', group: g })}
                          title={isEn ? 'Add password protection' : 'Şifre koruması ekle'}
                        >
                          <KeyRound size={12} />
                        </button>
                      )}

                      <button
                        type="button"
                        className={`btn btn-sm ${g.locked ? 'btn-primary' : ''}`}
                        onClick={() =>
                          void window.kapsul.groups.update(g.id, { locked: !g.locked })
                        }
                        title={
                          g.locked
                            ? isEn
                              ? 'Unpin position'
                              : 'Konum sabitlemeyi kaldır'
                            : isEn
                              ? 'Pin position'
                              : 'Konumu sabitle'
                        }
                      >
                        {g.locked ? <Pin size={12} /> : <PinOff size={12} />}
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          void window.kapsul.groups.update(g.id, { collapsed: !g.collapsed })
                        }
                        title={g.collapsed ? 'Expand' : 'Collapse'}
                      >
                        {g.collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={isVaultLocked}
                        onClick={() => void handleDeleteGroup(g)}
                        title={
                          isVaultLocked
                            ? isEn
                              ? 'Unlock group first'
                              : 'Önce grubun kilidini aç'
                            : t('groupsDeleteTitle')
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {isVaultLocked ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 12,
                        color: 'var(--ink-muted)',
                      }}
                    >
                      <Shield size={13} />
                      <span>
                        {isEn
                          ? `Contents hidden (${count} item${count === 1 ? '' : 's'}). Enter password to view or edit.`
                          : `İçerik gizli (${count} öğe). Görüntülemek için şifreyi gir.`}
                      </span>
                    </div>
                  ) : (
                    g.items.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {g.items.slice(0, 12).map((item) => (
                          <span
                            key={item.id}
                            className="nav-badge"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11 }}
                          >
                            <span>{item.name}</span>
                            <button
                              type="button"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--ink-muted)',
                                cursor: 'pointer',
                                padding: 0,
                                display: 'inline-flex',
                              }}
                              title={isEn ? 'Return to Desktop' : 'Masaüstüne geri koy'}
                              onClick={() => void window.kapsul.groups.removeItem(g.id, item.id)}
                            >
                              <RotateCcw size={10} />
                            </button>
                          </span>
                        ))}
                        {g.items.length > 12 && (
                          <span className="nav-badge mono">+{g.items.length - 12}</span>
                        )}
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Portal-Centered Password Dialog */}
      {pwdModal &&
        createPortal(
          <div className="modal-backdrop" onClick={() => setPwdModal(null)}>
            <div
              className="modal-box"
              role="dialog"
              aria-modal="true"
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
