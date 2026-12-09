import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Lock,
  MousePointerClick,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  AppSettings,
  DesktopGroupsState,
  DesktopGroupTemplateId,
} from '@shared/types';
import { DESKTOP_GROUP_COLORS, DESKTOP_GROUP_TEMPLATES } from '@shared/groupTemplates';
import { useI18n } from '../i18n';

interface DesktopGroupsStudioProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const MAX_DESKTOP_GROUPS = 5;

export function DesktopGroupsStudio({
  settings,
  onUpdateSettings,
  onToast,
}: DesktopGroupsStudioProps) {
  const { lang, t } = useI18n();
  const [state, setState] = useState<DesktopGroupsState>({
    enabled: settings.desktopGroupsEnabled,
    contextMenuEnabled: settings.desktopContextMenuEnabled,
    groups: [],
  });
  const [autoPopulate, setAutoPopulate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
  const [opacityDrafts, setOpacityDrafts] = useState<Record<string, number>>({});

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

  const totalItems = state.groups.reduce((sum, g) => sum + g.items.length, 0);
  const totalVaulted = state.groups.reduce(
    (sum, g) =>
      sum + g.items.filter((i) => i.storageMode === 'vaulted' || i.storageMode === 'system').length,
    0
  );

  const isAtGroupLimit = state.groups.length >= MAX_DESKTOP_GROUPS;

  const handleCreateGroup = async () => {
    if (isAtGroupLimit) {
      onToast(
        lang === 'en'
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
        lang === 'en'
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
        lang === 'en'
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
        lang === 'en'
          ? `Restored ${res.restoredCount} items back to your desktop.`
          : `${res.restoredCount} öğe masaüstüne geri yüklendi.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGroup = async (groupId: string, title: string) => {
    const res = await window.kapsul.groups.delete(groupId);
    onToast(
      lang === 'en'
        ? `Deleted "${title}"${res.restoredCount > 0 ? ` (${res.restoredCount} items returned to Desktop)` : ''}.`
        : `"${title}" silindi${res.restoredCount > 0 ? ` (${res.restoredCount} öğe masaüstüne geri kondu)` : ''}.`
    );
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
            <Layers size={16} color="var(--status-info)" />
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
                  ? lang === 'en'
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
            <MousePointerClick size={14} color="var(--accent-amber)" />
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
            <Sparkles size={15} color="var(--accent-amber)" />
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
                      borderColor: `${g.color}cc`,
                      background: `${g.color}24`,
                    }}
                  />
                ))}
              </div>
              <div className="zone-pat-meta">
                <span className="pattern-name" style={{ fontSize: 13 }}>
                  {lang === 'en' ? tpl.nameEn : tpl.nameTr}
                </span>
                <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {lang === 'en' ? tpl.taglineEn : tpl.taglineTr}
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
            <Layers size={24} color="var(--accent-amber)" />
            <div style={{ fontWeight: 600, color: 'var(--ink-primary)' }}>{t('groupsEmptyTitle')}</div>
            <div style={{ fontSize: 12 }}>{t('groupsEmptySub')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {state.groups.map((g) => (
              <div
                key={g.id}
                style={{
                  padding: '11px 13px',
                  borderRadius: 10,
                  background: 'var(--bg-inset)',
                  border: `1px solid ${g.color}44`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 180 }}>
                    <span className="cat-dot" style={{ background: g.color, width: 9, height: 9 }} />
                    <input
                      className="text-input"
                      style={{ height: 28, width: 200, fontSize: 12.5, fontWeight: 600 }}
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
                      {g.items.length} {t('itemsWord')}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {g.width}×{g.height}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {DESKTOP_GROUP_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`color-swatch ${g.color.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                          style={{ background: hex, width: 16, height: 16 }}
                          onClick={() => void window.kapsul.groups.update(g.id, { color: hex })}
                          title={hex}
                        />
                      ))}
                    </div>

                    <input
                      type="range"
                      min={0.15}
                      max={0.95}
                      step={0.05}
                      value={opacityDrafts[g.id] ?? g.bgOpacity}
                      style={{ width: 76, accentColor: 'var(--accent-amber)' }}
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

                    <button
                      type="button"
                      className={`btn btn-sm ${g.locked ? 'btn-primary' : ''}`}
                      onClick={() =>
                        void window.kapsul.groups.update(g.id, { locked: !g.locked })
                      }
                      title={g.locked ? 'Unlock' : 'Lock'}
                    >
                      {g.locked ? <Lock size={12} /> : <Unlock size={12} />}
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
                      onClick={() => void handleDeleteGroup(g.id, g.title)}
                      title={t('groupsDeleteTitle')}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {g.items.length > 0 && (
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
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--ink-muted)',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'inline-flex',
                          }}
                          title={
                            lang === 'en' ? 'Return to Desktop' : 'Masaüstüne Geri Koy'
                          }
                          onClick={() => void window.kapsul.groups.removeItem(g.id, item.id)}
                        >
                          <RotateCcw size={10} />
                        </button>
                      </span>
                    ))}
                    {g.items.length > 12 && (
                      <span className="nav-badge mono" style={{ fontSize: 11 }}>
                        +{g.items.length - 12}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
