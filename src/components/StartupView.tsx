import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FolderOpen,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { InstalledApp, StartupAppEntry, StartupScope } from '@shared/types';
import { useI18n } from '../i18n';
import { getInitials, normalizeTurkishSearch } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';

interface StartupViewProps {
  installedApps: InstalledApp[];
  onChanged?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function StartupView({ installedApps, onChanged, onToast }: StartupViewProps) {
  const { lang, t } = useI18n();
  const [items, setItems] = useState<StartupAppEntry[]>([]);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<StartupAppEntry | null>(null);

  // Add Modal
  const [addOpen, setAddOpen] = useState(false);
  const [addTab, setAddTab] = useState<'installed' | 'file'>('installed');
  const [appSearch, setAppSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newArgs, setNewArgs] = useState('');
  const [adding, setAdding] = useState(false);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const loadStartup = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.kapsul.startup.list();
      setItems(list);
      const iconReq = list
        .filter((i) => i.iconPath)
        .map((i) => ({ id: i.id, iconPath: i.iconPath }));
      if (iconReq.length > 0) {
        const map = await window.kapsul.apps.getIcons(iconReq);
        setIcons(map);
      }
    } catch (err) {
      onToastRef.current(
        err instanceof Error
          ? err.message
          : lang === 'en'
            ? 'Failed to load startup apps.'
            : 'Başlangıç uygulamaları yüklenemedi.',
        true
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStartup();
  }, [loadStartup]);

  useEffect(() => {
    if (!addOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !adding) setAddOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addOpen, adding]);

  const scopeLabel = (scope: StartupScope) => {
    switch (scope) {
      case 'hkcu-run':
        return t('startupScopeUser');
      case 'hklm-run':
      case 'hklm-run32':
        return t('startupScopeSystem');
      case 'user-folder':
        return t('startupScopeUserFolder');
      case 'common-folder':
        return t('startupScopeCommonFolder');
    }
  };

  const handleToggle = async (entry: StartupAppEntry) => {
    const nextEnabled = !entry.enabled;
    setBusyId(entry.id);
    try {
      const res = await window.kapsul.startup.toggle(
        { name: entry.name, scope: entry.scope },
        nextEnabled
      );
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) => (i.id === entry.id ? { ...i, enabled: nextEnabled } : i))
        );
        onChanged?.();
        onToast(
          lang === 'en'
            ? `${entry.name} ${nextEnabled ? 'enabled' : 'disabled'} at startup.`
            : `${entry.name} başlangıçta ${nextEnabled ? 'aktif edildi' : 'devre dışı bırakıldı'}.`
        );
      } else {
        onToast(res.error || 'Error', true);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (entry: StartupAppEntry) => {
    setBusyId(entry.id);
    try {
      const res = await window.kapsul.startup.remove({
        name: entry.name,
        scope: entry.scope,
        command: entry.command,
      });
      if (res.ok) {
        setItems((prev) => prev.filter((i) => i.id !== entry.id));
        onChanged?.();
        onToast(
          lang === 'en'
            ? `Removed ${entry.name} from startup.`
            : `${entry.name} başlangıç listesinden kaldırıldı.`
        );
      } else {
        onToast(res.error || 'Error', true);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePickFile = async () => {
    const picked = await window.kapsul.startup.pickExe();
    if (!picked) return;
    setNewPath(picked);
    if (!newName.trim()) {
      const base = picked.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || '';
      setNewName(base);
    }
  };

  const handleSubmitAdd = async () => {
    const addedName = newName.trim();
    const addedPath = newPath.trim();
    if (!addedName || !addedPath) return;
    setAdding(true);
    try {
      const res = await window.kapsul.startup.add({
        name: addedName,
        targetPath: addedPath,
        args: newArgs.trim() || undefined,
      });
      if (res.ok) {
        setAddOpen(false);
        setNewName('');
        setNewPath('');
        setNewArgs('');
        await loadStartup();
        onChanged?.();
        onToast(
          lang === 'en'
            ? `Added "${addedName}" to Windows startup.`
            : `"${addedName}" Windows başlangıcına eklendi.`
        );
      } else {
        onToast(res.error || 'Error', true);
      }
    } finally {
      setAdding(false);
    }
  };

  const addableInstalledApps = useMemo(() => {
    const q = normalizeTurkishSearch(appSearch.trim());
    return installedApps
      .filter(
        (a) =>
          (a.launchType === 'exe' || a.launchType === 'lnk') &&
          a.launchTarget &&
          /\.(exe|lnk|bat|cmd)$/i.test(a.launchTarget)
      )
      .filter(
        (a) =>
          !q ||
          normalizeTurkishSearch(a.name).includes(q) ||
          normalizeTurkishSearch(a.publisher).includes(q)
      )
      .slice(0, 40);
  }, [installedApps, appSearch]);

  const filtered = useMemo(() => {
    const q = normalizeTurkishSearch(query.trim());
    return items.filter((item) => {
      if (filter === 'enabled' && !item.enabled) return false;
      if (filter === 'disabled' && item.enabled) return false;
      if (!q) return true;
      return (
        normalizeTurkishSearch(item.name).includes(q) ||
        normalizeTurkishSearch(item.publisher).includes(q) ||
        normalizeTurkishSearch(item.targetPath).includes(q)
      );
    });
  }, [items, filter, query]);

  const enabledCount = items.filter((i) => i.enabled).length;
  const disabledCount = items.length - enabledCount;
  const highImpactEnabled = items.filter((i) => i.enabled && i.impact === 'high').length;

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('startupHeading')}</h1>
          <p>{t('startupDesc')}</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={loadStartup} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('refreshBtn')}
          </button>
          <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
            <Plus size={14} />
            {t('addStartupBtn')}
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiStartupTotal')}</span>
          <span className="kpi-value">{items.length}</span>
          <span className="kpi-sub">
            {lang === 'en' ? 'Registry & Startup' : 'Kayıt Defteri ve Başlangıç'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiStartupEnabled')}</span>
          <span className="kpi-value" style={{ color: 'var(--status-safe)' }}>
            {enabledCount}
          </span>
          <span className="kpi-sub">
            {lang === 'en' ? 'Windows Task Manager sync' : 'Windows Görev Yöneticisi uyumlu'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiStartupDisabled')}</span>
          <span className="kpi-value" style={{ color: 'var(--ink-secondary)' }}>
            {disabledCount}
          </span>
          <span className="kpi-sub">{t('startupFilterDisabled')}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">{t('kpiStartupHigh')}</span>
          <span className="kpi-value" style={{ color: highImpactEnabled > 3 ? 'var(--accent-amber)' : 'var(--ink-primary)' }}>
            {highImpactEnabled}
          </span>
          <span className="kpi-sub">{t('startupImpactHigh')}</span>
        </div>
      </div>

      <div className="toolbar-row">
        <div className="segmented">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            {t('startupFilterAll')}
            <span className="seg-count">{items.length}</span>
          </button>
          <button className={filter === 'enabled' ? 'active' : ''} onClick={() => setFilter('enabled')}>
            {t('startupFilterEnabled')}
            <span className="seg-count">{enabledCount}</span>
          </button>
          <button className={filter === 'disabled' ? 'active' : ''} onClick={() => setFilter('disabled')}>
            {t('startupFilterDisabled')}
            <span className="seg-count">{disabledCount}</span>
          </button>
        </div>

        <input
          className="text-input"
          style={{ width: 260 }}
          placeholder={t('searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading && items.length === 0 ? (
        <div className="empty-state">
          <RefreshCw size={22} className="spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">{t('startupEmptyMsg')}</div>
      ) : (
        <div className="junk-list">
          {filtered.map((item) => {
            const impactClass =
              item.impact === 'high' ? 'danger' : item.impact === 'medium' ? 'review' : 'safe';
            const impactText =
              item.impact === 'high'
                ? t('startupImpactHigh')
                : item.impact === 'medium'
                  ? t('startupImpactMedium')
                  : t('startupImpactLow');
            return (
              <div
                key={item.id}
                className={`junk-card ${item.enabled ? 'selected' : ''}`}
                style={{ opacity: item.enabled ? 1 : 0.72 }}
              >
                <div className="junk-card-main">
                  <div className="app-icon-box" style={{ width: 36, height: 36 }}>
                    {icons[item.id] ? (
                      <img src={icons[item.id]} alt={item.name} />
                    ) : (
                      getInitials(item.name)
                    )}
                  </div>

                  <div className="junk-info">
                    <div className="junk-title-row">
                      <span className="junk-title">{item.name}</span>
                      <span className={`risk-pill ${impactClass}`}>{impactText}</span>
                      <span className="app-badge">{scopeLabel(item.scope)}</span>
                      {!item.canToggle && (
                        <span className="app-badge" title={t('startupAdminNote')}>
                          <ShieldAlert size={10} style={{ marginRight: 3, verticalAlign: -1 }} />
                          {lang === 'en' ? 'Admin' : 'Yönetici'}
                        </span>
                      )}
                    </div>
                    <div className="junk-desc mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.command}>
                      {item.publisher ? `${item.publisher} · ` : ''}
                      {item.targetPath || item.command}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {item.targetPath && (
                      <button
                        className="icon-btn"
                        title={t('openFolderTitle')}
                        onClick={() => window.kapsul.apps.openFolder(item.targetPath)}
                      >
                        <FolderOpen size={14} />
                      </button>
                    )}

                    {item.canDelete && (
                      <button
                        className="icon-btn"
                        title={t('startupDeleteTitle')}
                        disabled={busyId === item.id}
                        onClick={() => setConfirmDeleteItem(item)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}

                    <button
                      className={`switch-pill ${item.enabled ? 'on' : 'off'}`}
                      disabled={busyId === item.id}
                      title={!item.canToggle ? t('startupAdminNote') : undefined}
                      onClick={() => void handleToggle(item)}
                    >
                      <Power size={12} />
                      <span>{item.enabled ? t('onLabel') : t('offLabel')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Startup App Modal */}
      {addOpen && createPortal(
        <div className="modal-backdrop" onClick={() => setAddOpen(false)}>
          <div
            className="modal-box"
            role="dialog"
            aria-modal="true"
            aria-label={t('startupAddModalTitle')}
            style={{ maxWidth: 540 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>{t('startupAddModalTitle')}</h3>

            <div className="segmented" style={{ marginBottom: 14 }}>
              <button
                className={addTab === 'installed' ? 'active' : ''}
                onClick={() => setAddTab('installed')}
              >
                {t('startupPickInstalledTab')}
              </button>
              <button
                className={addTab === 'file' ? 'active' : ''}
                onClick={() => setAddTab('file')}
              >
                {t('startupPickFileTab')}
              </button>
            </div>

            {addTab === 'installed' ? (
              <div>
                <div style={{ position: 'relative', marginBottom: 8 }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-muted)' }}
                  />
                  <input
                    className="text-input"
                    style={{ width: '100%', paddingLeft: 28 }}
                    placeholder={t('searchPlaceholder')}
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                  />
                </div>
                <div className="plan-table-wrap" style={{ maxHeight: 240, marginBottom: 12 }}>
                  <table className="plan-table">
                    <tbody>
                      {addableInstalledApps.map((a) => (
                        <tr
                          key={a.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setNewName(a.name);
                            setNewPath(a.launchTarget);
                            setAddTab('file');
                          }}
                        >
                          <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{a.name}</td>
                          <td style={{ fontSize: 11.5 }}>{a.publisher}</td>
                          <td style={{ textAlign: 'right' }}>
                            <span className="nav-badge">+</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
                <label className="field-label">
                  <span>{t('startupNameLabel')}</span>
                  <input
                    className="text-input"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Discord / VS Code"
                  />
                </label>

                <label className="field-label">
                  <span>{t('startupPathLabel')}</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="text-input mono"
                      style={{ flex: 1 }}
                      value={newPath}
                      onChange={(e) => setNewPath(e.target.value)}
                      placeholder="C:\Path\To\App.exe"
                    />
                    <button className="btn btn-sm" onClick={handlePickFile}>
                      {t('startupBrowseBtn')}
                    </button>
                  </div>
                </label>

                <label className="field-label">
                  <span>{t('startupArgsLabel')}</span>
                  <input
                    className="text-input mono"
                    value={newArgs}
                    onChange={(e) => setNewArgs(e.target.value)}
                    placeholder="--minimized"
                  />
                </label>
              </div>
            )}

            <div className="modal-actions">
              <button className="btn" onClick={() => setAddOpen(false)}>
                {t('cancelBtn')}
              </button>
              {addTab === 'file' && (
                <button
                  className="btn btn-primary"
                  disabled={!newName.trim() || !newPath.trim() || adding}
                  onClick={handleSubmitAdd}
                >
                  {t('addStartupBtn')}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      <ConfirmModal
        open={Boolean(confirmDeleteItem)}
        title={t('startupDeleteTitle')}
        description={
          confirmDeleteItem
            ? lang === 'en'
              ? `Remove "${confirmDeleteItem.name}" from Windows startup? The application itself will remain installed.`
              : `"${confirmDeleteItem.name}" Windows başlangıç listesinden kaldırılsın mı? Uygulama bilgisayarda kurulu kalmaya devam eder.`
            : undefined
        }
        confirmLabel={lang === 'en' ? 'Remove' : 'Kaldır'}
        cancelLabel={t('cancelBtn')}
        variant="danger"
        busy={Boolean(confirmDeleteItem && busyId === confirmDeleteItem.id)}
        confirmIcon={<Trash2 size={13} />}
        onConfirm={() => {
          if (!confirmDeleteItem) return;
          const target = confirmDeleteItem;
          setConfirmDeleteItem(null);
          void handleDelete(target);
        }}
        onCancel={() => setConfirmDeleteItem(null)}
      />
    </div>
  );
}
