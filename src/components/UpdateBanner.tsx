import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppLanguage, UpdateState } from '@shared/types';
import { getLocaleTag, useI18n } from '../i18n';
import { formatBytes } from '../utils/format';
import { MarkdownNotes } from './MarkdownNotes';

const UI: Record<
  AppLanguage,
  {
    updateInStore: string;
    storeVersionNote: string;
  }
> = {
  tr: {
    updateInStore: "Microsoft Store'da Güncelle",
    storeVersionNote:
      'Microsoft Store sürümünü kullanıyorsun. Güncellemeler Microsoft Store üzerinden güvenle kurulur.',
  },
  en: {
    updateInStore: 'Update in Microsoft Store',
    storeVersionNote:
      'You are using the Microsoft Store version. Updates install safely through Microsoft Store.',
  },
  de: {
    updateInStore: 'Im Microsoft Store aktualisieren',
    storeVersionNote:
      'Sie verwenden die Microsoft Store-Version. Updates werden sicher über den Microsoft Store installiert.',
  },
  es: {
    updateInStore: 'Actualizar en Microsoft Store',
    storeVersionNote:
      'Estás usando la versión de Microsoft Store. Las actualizaciones se instalan de forma segura desde Microsoft Store.',
  },
  fr: {
    updateInStore: 'Mettre à jour dans le Microsoft Store',
    storeVersionNote:
      'Vous utilisez la version Microsoft Store. Les mises à jour s’installent en toute sécurité via le Microsoft Store.',
  },
  pt: {
    updateInStore: 'Atualizar na Microsoft Store',
    storeVersionNote:
      'Você está usando a versão da Microsoft Store. As atualizações são instaladas com segurança pela Microsoft Store.',
  },
};

interface UpdateBannerProps {
  state: UpdateState;
  dismissed: boolean;
  onDismiss: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onOpenModal: () => void;
}

const STORE_PDP_URI = 'ms-windows-store://pdp/?productid=9NHKP673L85Z';

export function UpdateBanner({
  state,
  dismissed,
  onDismiss,
  onDownload,
  onCancelDownload,
  onInstall,
  onOpenModal,
}: UpdateBannerProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const release = state.release;
  if (!release) return null;

  const isStoreMode = state.installMode === 'store';

  const isActiveTransfer = !isStoreMode && (state.status === 'downloading' || state.status === 'installing');
  const isDismissableReady = !isStoreMode && state.status === 'downloaded';
  const isSkipped =
    state.status === 'available' &&
    Boolean(state.skippedVersion && state.skippedVersion === release.version);

  if (state.status !== 'available' && !isActiveTransfer && !isDismissableReady) return null;
  if (!isActiveTransfer && (dismissed || isSkipped)) return null;

  const isReady = state.status === 'downloaded';

  return (
    <div className={`update-banner ${isReady ? 'ready' : ''}`} role="region" aria-label={t('updateModalTitle')}>
      <div className="update-banner-left">
        <div className="update-banner-icon">
          {isReady ? (
            <CheckCircle2 size={17} />
          ) : state.status === 'downloading' || state.status === 'installing' ? (
            <RefreshCw size={16} className="spin" />
          ) : (
            <Sparkles size={16} />
          )}
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13.5, color: 'var(--ink-primary)' }}>
              {isReady
                ? t('updateBannerReadyTitle')
                : state.status === 'installing'
                  ? t('updateStatusInstalling')
                  : state.status === 'downloading'
                    ? t('updateStatusDownloading')
                    : t('updateBannerTitle')}
            </strong>
            <span className="pattern-tag mono">
              v{state.currentVersion} → v{release.version}
            </span>
          </div>

          {state.status === 'downloading' ? (
            <div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 3 }}>
                {state.percent}% · {formatBytes(state.downloadedBytes)}
                {state.totalBytes > 0 ? ` / ${formatBytes(state.totalBytes)}` : ''}
                {state.bytesPerSec > 0 ? ` · ${formatBytes(state.bytesPerSec)}/s` : ''}
              </div>
              <div className="update-progress-track">
                <div className="update-progress-fill" style={{ width: `${state.percent}%` }} />
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
              {isReady && state.verifiedSha256
                ? `${t('updateSha256Verified')} · ${t('updateBannerOptionalNote')}`
                : t('updateBannerOptionalNote')}
            </div>
          )}
        </div>
      </div>

      <div className="update-banner-actions">
        {state.status === 'available' && (
          <>
            {isStoreMode ? (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => void window.kapsul.system.openExternal(STORE_PDP_URI)}
              >
                <ExternalLink size={13} />
                {ui.updateInStore}
              </button>
            ) : release.downloadUrl ? (
              <button className="btn btn-sm btn-primary" onClick={onDownload}>
                <Download size={13} />
                {t('updateNowBtn')}
              </button>
            ) : (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => void window.kapsul.system.openExternal(release.releaseUrl)}
              >
                <ExternalLink size={13} />
                {t('updateOpenReleaseBtn')}
              </button>
            )}
            <button className="btn btn-sm" onClick={onOpenModal}>
              <FileText size={13} />
              {t('updateDetailsBtn')}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={onDismiss}>
              {t('updateLaterBtn')}
            </button>
          </>
        )}

        {!isStoreMode && state.status === 'downloading' && (
          <button className="btn btn-sm btn-danger" onClick={onCancelDownload}>
            <X size={13} />
            {t('updateCancelDownloadBtn')}
          </button>
        )}

        {!isStoreMode && state.status === 'downloaded' && (
          <>
            <button className="btn btn-sm btn-primary" onClick={onInstall}>
              <RotateCcw size={13} />
              {t('updateInstallRestartBtn')}
            </button>
            <button className="btn btn-sm" onClick={onOpenModal}>
              <FileText size={13} />
              {t('updateDetailsBtn')}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={onDismiss}>
              {t('updateLaterBtn')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

interface UpdateModalProps {
  open: boolean;
  state: UpdateState;
  onClose: () => void;
  onCheck: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstall: () => void;
  onSkipVersion: (version: string) => void;
}

export function UpdateModal({
  open,
  state,
  onClose,
  onCheck,
  onDownload,
  onCancelDownload,
  onInstall,
  onSkipVersion,
}: UpdateModalProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const isStoreMode = state.installMode === 'store';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const release = state.release;
  const isSkipped = Boolean(release && state.skippedVersion === release.version);

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-box"
        role="dialog"
        aria-modal="true"
        aria-label={t('updateModalTitle')}
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Sparkles size={18} color="var(--accent-amber)" />
            <h3 style={{ margin: 0 }}>{t('updateModalTitle')}</h3>
          </div>
          <button className="icon-btn" onClick={onClose} title={t('winClose')}>
            <X size={15} />
          </button>
        </div>

        <div className="update-meta-grid">
          <div className="update-meta-cell">
            <span>{t('updateCurrentLabel')}</span>
            <strong>v{state.currentVersion}</strong>
          </div>
          <div className="update-meta-cell">
            <span>{t('updateLatestLabel')}</span>
            <strong style={{ color: release ? 'var(--accent-amber-bright)' : 'var(--ink-primary)' }}>
              {release ? `v${release.version}` : `v${state.currentVersion}`}
            </strong>
          </div>
          <div className="update-meta-cell">
            <span>{t('updatePackageLabel')}</span>
            <strong style={{ fontSize: 11.5 }}>
              {state.installMode === 'store'
                ? 'Microsoft Store'
                : state.installMode === 'portable'
                  ? t('updateModePortable')
                  : t('updateModeInstaller')}
            </strong>
          </div>
        </div>

        {isStoreMode && state.pendingStoreVersion && state.status === 'up-to-date' && (
          <div className="crit-alert-box warning" style={{ marginBottom: 12, fontSize: 12 }}>
            <strong>v{state.pendingStoreVersion}</strong> — {t('updateStorePendingNote')}
          </div>
        )}

        {isSkipped && state.status === 'available' && (
          <div className="crit-alert-box warning" style={{ marginBottom: 12, fontSize: 12 }}>
            {t('updateSkippedNotice')}
          </div>
        )}

        {state.status === 'error' && state.errorMessage && (
          <div className="crit-alert-box critical" style={{ marginBottom: 12, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, marginBottom: 3 }}>
              <AlertCircle size={14} />
              {t('updateStatusError')}
            </div>
            <div className="mono" style={{ fontSize: 11 }}>{state.errorMessage}</div>
          </div>
        )}

        {release && (
          <div style={{ marginBottom: 12 }}>
            <div
              className="mono"
              style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginBottom: 6, letterSpacing: '0.06em' }}
            >
              {t('updateNotesLabel').toLocaleUpperCase(getLocaleTag(lang))}
              {release.assetSize > 0 ? ` · ${formatBytes(release.assetSize)}` : ''}
            </div>
            <div className="update-notes-box">
              {release.notes ? (
                <MarkdownNotes markdown={release.notes} />
              ) : (
                <p className="md-p">{t('updateNoNotes')}</p>
              )}
            </div>
          </div>
        )}

        {state.status === 'downloading' && (
          <div style={{ marginBottom: 12 }}>
            <div
              className="mono"
              style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--ink-secondary)' }}
            >
              <span>
                {state.percent}% · {formatBytes(state.downloadedBytes)}
                {state.totalBytes > 0 ? ` / ${formatBytes(state.totalBytes)}` : ''}
              </span>
              <span>{state.bytesPerSec > 0 ? `${formatBytes(state.bytesPerSec)}/s` : ''}</span>
            </div>
            <div className="update-progress-track">
              <div className="update-progress-fill" style={{ width: `${state.percent}%` }} />
            </div>
          </div>
        )}

        <p style={{ margin: '0 0 14px', fontSize: 12, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
          {state.installMode === 'store'
            ? ui.storeVersionNote
            : state.installMode === 'portable'
              ? t('updatePortableNote')
              : t('updateInstallerNote')}{' '}
          {t('updateBannerOptionalNote')}
        </p>

        <div className="modal-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {release && state.status === 'available' && !isSkipped && (
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  onSkipVersion(release.version);
                  onClose();
                }}
              >
                {t('updateSkipVersionBtn')}
              </button>
            )}
            {release && !isStoreMode && (
              <button
                className="btn btn-sm"
                onClick={() => void window.kapsul.system.openExternal(release.releaseUrl)}
              >
                <ExternalLink size={13} />
                GitHub
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" onClick={onClose}>
              {t('updateLaterBtn')}
            </button>

            {state.status === 'available' && isStoreMode && (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => void window.kapsul.system.openExternal(STORE_PDP_URI)}
              >
                <ExternalLink size={13} />
                {ui.updateInStore}
              </button>
            )}

            {state.status === 'available' && !isStoreMode && (
              release?.downloadUrl ? (
                <button className="btn btn-sm btn-primary" onClick={onDownload}>
                  <Download size={13} />
                  {t('updateNowBtn')}
                </button>
              ) : release ? (
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => void window.kapsul.system.openExternal(release.releaseUrl)}
                >
                  <ExternalLink size={13} />
                  {t('updateOpenReleaseBtn')}
                </button>
              ) : null
            )}

            {!isStoreMode && state.status === 'downloading' && (
              <button className="btn btn-sm btn-danger" onClick={onCancelDownload}>
                <X size={13} />
                {t('updateCancelDownloadBtn')}
              </button>
            )}

            {!isStoreMode && state.status === 'downloaded' && (
              <button className="btn btn-sm btn-primary" onClick={onInstall}>
                <RotateCcw size={13} />
                {t('updateInstallRestartBtn')}
              </button>
            )}

            {(state.status === 'error' || state.status === 'idle' || state.status === 'up-to-date') && (
              <button
                className="btn btn-sm btn-primary"
                onClick={
                  state.status === 'error' && !isStoreMode && state.release?.downloadUrl
                    ? onDownload
                    : onCheck
                }
              >
                <RefreshCw size={13} />
                {state.status === 'error' ? t('updateRetryBtn') : t('updateCheckBtn')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
