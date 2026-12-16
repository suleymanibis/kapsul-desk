import { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  HardDrive,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppLanguage, PcHealthSummary } from '@shared/types';
import { hasHealthSuggestions } from '@shared/appHelpers';
import { useI18n } from '../i18n';
import { formatBytes, formatRelativeTime } from '../utils/format';

interface HealthCardUI {
  statusSuggestions: string;
  statusHealthy: string;
  reviewable: (size: string) => string;
  noLargeIdleApps: string;
  startupNormal: string;
  heavyStartupApps: (count: number) => string;
  tempFilesSize: (size: string) => string;
  tempFilesClean: string;
  ariaSummary: string;
  scanningSummary: string;
  hide: string;
  details: string;
  refreshSummary: string;
  infrequentLargeApps: string;
  appsCount: (count: number) => string;
  noneFound: string;
  noAppsOver500Desc: string;
  idleThresholdFoot: string;
  reviewBtn: string;
  startupImpact: string;
  heavyCount: (count: number) => string;
  normal: string;
  noHighImpactStartupDesc: string;
  bootItemsFoot: string;
  manageBtn: string;
  tempFilesTitle: string;
  cleanStatus: string;
  filesCount: (count: number) => string;
  lastCleaned: (rel: string) => string;
  safeCacheReady: string;
  noTempClutter: string;
  safeCacheFoot: string;
  cleanBtn: string;
}

const UI: Record<AppLanguage, HealthCardUI> = {
  tr: {
    statusSuggestions: 'Alan açmak için öneriler',
    statusHealthy: 'Sistem sağlıklı',
    reviewable: (size) => `${size} incelenebilir`,
    noLargeIdleApps: 'Büyük bekleyen uygulama yok',
    startupNormal: 'Başlangıç normal',
    heavyStartupApps: (count) => `${count} ağır başlangıç uygulaması`,
    tempFilesSize: (size) => `${size} geçici dosya`,
    tempFilesClean: 'Geçici dosyalar temiz',
    ariaSummary: 'PC Sağlık Özeti',
    scanningSummary: 'Sistem özeti taranıyor...',
    hide: 'Gizle',
    details: 'Detaylar',
    refreshSummary: 'Özeti yenile',
    infrequentLargeApps: 'Seyrek Kullanılan Büyük Uygulamalar',
    appsCount: (count) => `${count} uygulama`,
    noneFound: 'Bulunmadı',
    noAppsOver500Desc: '60+ gündür açılmayan 500 MB üstü uygulama yok',
    idleThresholdFoot: '60+ gün · 500 MB+',
    reviewBtn: 'İncele',
    startupImpact: 'Başlangıç Etkisi',
    heavyCount: (count) => `${count} ağır`,
    normal: 'Normal',
    noHighImpactStartupDesc: 'Yüksek etkili başlangıç uygulaması etkin değil',
    bootItemsFoot: 'Açılış öğeleri',
    manageBtn: 'Yönet',
    tempFilesTitle: 'Geçici Dosyalar',
    cleanStatus: 'Temiz',
    filesCount: (count) => `${count} dosya`,
    lastCleaned: (rel) => `Son temizlik: ${rel}`,
    safeCacheReady: 'Güvenle temizlenebilir önbellek ve geçici dosyalar',
    noTempClutter: 'Birikmiş geçici dosya bulunmadı',
    safeCacheFoot: 'Önbellek ve geçici',
    cleanBtn: 'Temizle',
  },
  en: {
    statusSuggestions: 'Suggestions to free up space',
    statusHealthy: 'System healthy',
    reviewable: (size) => `${size} reviewable`,
    noLargeIdleApps: 'No large idle apps',
    startupNormal: 'Startup normal',
    heavyStartupApps: (count) => (count === 1 ? '1 heavy startup app' : `${count} heavy startup apps`),
    tempFilesSize: (size) => `${size} temporary files`,
    tempFilesClean: 'Temporary files clean',
    ariaSummary: 'PC Health Summary',
    scanningSummary: 'Scanning system summary...',
    hide: 'Hide',
    details: 'Details',
    refreshSummary: 'Refresh summary',
    infrequentLargeApps: 'Infrequently Used Large Apps',
    appsCount: (count) => `${count} apps`,
    noneFound: 'None found',
    noAppsOver500Desc: 'No apps over 500 MB idle for 60+ days',
    idleThresholdFoot: '60+ days idle · 500 MB+',
    reviewBtn: 'Review',
    startupImpact: 'Startup Impact',
    heavyCount: (count) => `${count} heavy`,
    normal: 'Normal',
    noHighImpactStartupDesc: 'No high-impact startup apps enabled',
    bootItemsFoot: 'Windows boot items',
    manageBtn: 'Manage',
    tempFilesTitle: 'Temporary Files',
    cleanStatus: 'Clean',
    filesCount: (count) => `${count} files`,
    lastCleaned: (rel) => `Last cleaned ${rel}`,
    safeCacheReady: 'Safe cache & temp files ready to clear',
    noTempClutter: 'No temporary clutter detected',
    safeCacheFoot: 'Safe cache & temp',
    cleanBtn: 'Clean',
  },
  de: {
    statusSuggestions: 'Vorschläge zum Freigeben von Speicher',
    statusHealthy: 'System in Ordnung',
    reviewable: (size) => `${size} prüfbar`,
    noLargeIdleApps: 'Keine großen ungenutzten Apps',
    startupNormal: 'Autostart normal',
    heavyStartupApps: (count) => (count === 1 ? '1 schwere Autostart-App' : `${count} schwere Autostart-Apps`),
    tempFilesSize: (size) => `${size} temporäre Dateien`,
    tempFilesClean: 'Temporäre Dateien sauber',
    ariaSummary: 'PC-Zustandsübersicht',
    scanningSummary: 'Systemübersicht wird gescannt...',
    hide: 'Ausblenden',
    details: 'Details',
    refreshSummary: 'Übersicht aktualisieren',
    infrequentLargeApps: 'Selten genutzte große Apps',
    appsCount: (count) => `${count} Apps`,
    noneFound: 'Keine gefunden',
    noAppsOver500Desc: 'Keine Apps über 500 MB seit 60+ Tagen ungenutzt',
    idleThresholdFoot: '60+ Tage inaktiv · 500 MB+',
    reviewBtn: 'Prüfen',
    startupImpact: 'Autostart-Auswirkung',
    heavyCount: (count) => `${count} schwer`,
    normal: 'Normal',
    noHighImpactStartupDesc: 'Keine Autostart-Apps mit hoher Auswirkung aktiv',
    bootItemsFoot: 'Windows-Startobjekte',
    manageBtn: 'Verwalten',
    tempFilesTitle: 'Temporäre Dateien',
    cleanStatus: 'Sauber',
    filesCount: (count) => `${count} Dateien`,
    lastCleaned: (rel) => `Zuletzt bereinigt: ${rel}`,
    safeCacheReady: 'Sicherer Cache & temporäre Dateien zur Bereinigung bereit',
    noTempClutter: 'Keine temporären Datenreste gefunden',
    safeCacheFoot: 'Cache & Temporär',
    cleanBtn: 'Bereinigen',
  },
  es: {
    statusSuggestions: 'Sugerencias para liberar espacio',
    statusHealthy: 'Sistema saludable',
    reviewable: (size) => `${size} revisables`,
    noLargeIdleApps: 'Sin apps grandes inactivas',
    startupNormal: 'Inicio normal',
    heavyStartupApps: (count) => (count === 1 ? '1 app pesada al inicio' : `${count} apps pesadas al inicio`),
    tempFilesSize: (size) => `${size} en archivos temporales`,
    tempFilesClean: 'Archivos temporales limpios',
    ariaSummary: 'Resumen de estado del PC',
    scanningSummary: 'Escaneando resumen del sistema...',
    hide: 'Ocultar',
    details: 'Detalles',
    refreshSummary: 'Actualizar resumen',
    infrequentLargeApps: 'Apps grandes poco usadas',
    appsCount: (count) => `${count} apps`,
    noneFound: 'Ninguna encontrada',
    noAppsOver500Desc: 'Sin apps de más de 500 MB inactivas por 60+ días',
    idleThresholdFoot: '60+ días inactivo · 500 MB+',
    reviewBtn: 'Revisar',
    startupImpact: 'Impacto al inicio',
    heavyCount: (count) => (count === 1 ? '1 pesada' : `${count} pesadas`),
    normal: 'Normal',
    noHighImpactStartupDesc: 'No hay apps de inicio de alto impacto activas',
    bootItemsFoot: 'Elementos de inicio',
    manageBtn: 'Gestionar',
    tempFilesTitle: 'Archivos temporales',
    cleanStatus: 'Limpio',
    filesCount: (count) => `${count} archivos`,
    lastCleaned: (rel) => `Última limpieza: ${rel}`,
    safeCacheReady: 'Caché y temporales seguros listos para limpiar',
    noTempClutter: 'No se detectaron archivos temporales acumulados',
    safeCacheFoot: 'Caché y temporales',
    cleanBtn: 'Limpiar',
  },
  fr: {
    statusSuggestions: 'Suggestions pour libérer de l’espace',
    statusHealthy: 'Système sain',
    reviewable: (size) => `${size} à vérifier`,
    noLargeIdleApps: 'Aucune grande app inactive',
    startupNormal: 'Démarrage normal',
    heavyStartupApps: (count) => (count === 1 ? '1 app lourde au démarrage' : `${count} apps lourdes au démarrage`),
    tempFilesSize: (size) => `${size} de fichiers temporaires`,
    tempFilesClean: 'Fichiers temporaires propres',
    ariaSummary: 'Résumé de santé du PC',
    scanningSummary: 'Analyse du résumé système...',
    hide: 'Masquer',
    details: 'Détails',
    refreshSummary: 'Actualiser le résumé',
    infrequentLargeApps: 'Grandes apps peu utilisées',
    appsCount: (count) => `${count} apps`,
    noneFound: 'Aucune trouvée',
    noAppsOver500Desc: 'Aucune app de plus de 500 Mo inactive depuis 60+ jours',
    idleThresholdFoot: '60+ jours inactif · 500 Mo+',
    reviewBtn: 'Examiner',
    startupImpact: 'Impact au démarrage',
    heavyCount: (count) => (count === 1 ? '1 lourde' : `${count} lourdes`),
    normal: 'Normal',
    noHighImpactStartupDesc: 'Aucune app à fort impact activée au démarrage',
    bootItemsFoot: 'Éléments de démarrage',
    manageBtn: 'Gérer',
    tempFilesTitle: 'Fichiers temporaires',
    cleanStatus: 'Propre',
    filesCount: (count) => `${count} fichiers`,
    lastCleaned: (rel) => `Dernier nettoyage : ${rel}`,
    safeCacheReady: 'Cache et fichiers temporaires sûrs prêts à nettoyer',
    noTempClutter: 'Aucun fichier temporaire superflu détecté',
    safeCacheFoot: 'Cache et temporaires',
    cleanBtn: 'Nettoyer',
  },
  pt: {
    statusSuggestions: 'Sugestões para liberar espaço',
    statusHealthy: 'Sistema saudável',
    reviewable: (size) => `${size} revisáveis`,
    noLargeIdleApps: 'Sem apps grandes inativos',
    startupNormal: 'Inicialização normal',
    heavyStartupApps: (count) => (count === 1 ? '1 app pesado na inicialização' : `${count} apps pesados na inicialização`),
    tempFilesSize: (size) => `${size} em arquivos temporários`,
    tempFilesClean: 'Arquivos temporários limpos',
    ariaSummary: 'Resumo de saúde do PC',
    scanningSummary: 'Verificando resumo do sistema...',
    hide: 'Ocultar',
    details: 'Detalhes',
    refreshSummary: 'Atualizar resumo',
    infrequentLargeApps: 'Apps grandes pouco usados',
    appsCount: (count) => `${count} apps`,
    noneFound: 'Nenhum encontrado',
    noAppsOver500Desc: 'Nenhum app acima de 500 MB inativo há 60+ dias',
    idleThresholdFoot: '60+ dias inativo · 500 MB+',
    reviewBtn: 'Revisar',
    startupImpact: 'Impacto na inicialização',
    heavyCount: (count) => (count === 1 ? '1 pesado' : `${count} pesados`),
    normal: 'Normal',
    noHighImpactStartupDesc: 'Nenhum app de alto impacto ativo na inicialização',
    bootItemsFoot: 'Itens de inicialização',
    manageBtn: 'Gerenciar',
    tempFilesTitle: 'Arquivos temporários',
    cleanStatus: 'Limpo',
    filesCount: (count) => `${count} arquivos`,
    lastCleaned: (rel) => `Última limpeza: ${rel}`,
    safeCacheReady: 'Cache e temporários seguros prontos para limpar',
    noTempClutter: 'Nenhum arquivo temporário acumulado detectado',
    safeCacheFoot: 'Cache e temporários',
    cleanBtn: 'Limpar',
  },
};

interface PcHealthSummaryCardProps {
  summary: PcHealthSummary | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenApps: (filterUnusedHeavy: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
}

export function PcHealthSummaryCard({
  summary,
  loading,
  onRefresh,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
}: PcHealthSummaryCardProps) {
  const { lang } = useI18n();
  const ui = UI[lang];
  const [expanded, setExpanded] = useState(false);

  const unusedCount = summary?.unusedHeavyApps.length ?? 0;
  const unusedTotalBytes = summary?.unusedHeavyTotalBytes ?? 0;
  const highImpactCount = summary?.highImpactStartupApps.length ?? 0;
  const pendingBytes = summary?.pendingJunkBytes ?? 0;
  const pendingFiles = summary?.pendingJunkFiles ?? 0;

  const hasSuggestions = hasHealthSuggestions(summary);

  const statusBadgeText = hasSuggestions ? ui.statusSuggestions : ui.statusHealthy;

  const reviewablePart =
    unusedTotalBytes > 0 ? ui.reviewable(formatBytes(unusedTotalBytes)) : ui.noLargeIdleApps;

  const startupPart =
    highImpactCount === 0 ? ui.startupNormal : ui.heavyStartupApps(highImpactCount);

  const tempPart =
    pendingBytes > 0 ? ui.tempFilesSize(formatBytes(pendingBytes)) : ui.tempFilesClean;

  const unusedTopNames = (summary?.unusedHeavyApps ?? [])
    .slice(0, 3)
    .map((a) => a.name)
    .join(', ');

  const highImpactNames = (summary?.highImpactStartupApps ?? [])
    .slice(0, 3)
    .map((a) => a.name)
    .join(', ');

  const lastCleanedText = summary?.lastJunkCleanedAt
    ? formatRelativeTime(summary.lastJunkCleanedAt, lang)
    : null;

  return (
    <section
      className={`pc-health-bar ${expanded ? 'expanded' : ''}`}
      aria-label={ui.ariaSummary}
    >
      {/* Single Compact Summary Line — Click to Expand Details */}
      <div className="pc-health-bar-head">
        <button
          type="button"
          className="pc-health-bar-trigger"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className={`pc-health-pill ${hasSuggestions ? 'suggestions' : 'good'}`}>
            {hasSuggestions ? <Sparkles size={12} /> : <ShieldCheck size={12} />}
            <span>{statusBadgeText}</span>
          </span>

          <span className="pc-health-inline-summary">
            {loading && !summary ? (
              <span>{ui.scanningSummary}</span>
            ) : (
              <>
                <span className="pc-health-inline-item">{reviewablePart}</span>
                <span className="pc-health-inline-sep" aria-hidden="true">·</span>
                <span className="pc-health-inline-item">{startupPart}</span>
                <span className="pc-health-inline-sep" aria-hidden="true">·</span>
                <span className="pc-health-inline-item">{tempPart}</span>
              </>
            )}
          </span>

          <span className="pc-health-expand-hint">
            <span>{expanded ? ui.hide : ui.details}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>

        <button
          type="button"
          className="icon-btn pc-health-refresh-btn"
          onClick={onRefresh}
          disabled={loading}
          title={ui.refreshSummary}
          aria-label={ui.refreshSummary}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
        </button>
      </div>

      {/* Expandable 3-Tile Breakdown */}
      {expanded && (
        <div className="pc-health-details-grid">
          {/* Tile 1: Large Apps Not Opened Recently (neutral, non-judgmental) */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <HardDrive size={13} />
                <span>{ui.infrequentLargeApps}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {unusedCount > 0 ? ui.appsCount(unusedCount) : ui.noneFound}
                </strong>
                {unusedCount > 0 && unusedTotalBytes > 0 && (
                  <span className="mono pc-health-tile-subval">{formatBytes(unusedTotalBytes)}</span>
                )}
              </div>
              <div className="pc-health-tile-desc" title={unusedTopNames || undefined}>
                {unusedCount > 0 ? unusedTopNames : ui.noAppsOver500Desc}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{ui.idleThresholdFoot}</span>
              <button type="button" className="btn btn-sm" onClick={() => onOpenApps(unusedCount > 0)}>
                {ui.reviewBtn}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 2: High-Impact Startup */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <Rocket size={13} />
                <span>{ui.startupImpact}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {highImpactCount > 0 ? ui.heavyCount(highImpactCount) : ui.normal}
                </strong>
              </div>
              <div className="pc-health-tile-desc" title={highImpactNames || undefined}>
                {highImpactCount > 0 ? highImpactNames : ui.noHighImpactStartupDesc}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{ui.bootItemsFoot}</span>
              <button type="button" className="btn btn-sm" onClick={onOpenStartup}>
                {ui.manageBtn}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Tile 3: Temporary Files */}
          <div className="pc-health-tile">
            <div>
              <div className="pc-health-tile-head">
                <Trash2 size={13} />
                <span>{ui.tempFilesTitle}</span>
              </div>
              <div className="pc-health-tile-val">
                <strong>
                  {pendingBytes > 0 ? formatBytes(pendingBytes) : ui.cleanStatus}
                </strong>
                {pendingFiles > 0 && (
                  <span className="mono pc-health-tile-subval">
                    {ui.filesCount(pendingFiles)}
                  </span>
                )}
              </div>
              <div className="pc-health-tile-desc">
                {lastCleanedText
                  ? ui.lastCleaned(lastCleanedText)
                  : pendingBytes > 0
                    ? ui.safeCacheReady
                    : ui.noTempClutter}
              </div>
            </div>
            <div className="pc-health-tile-foot">
              <span>{ui.safeCacheFoot}</span>
              <button type="button" className="btn btn-sm" onClick={onOpenCleaner}>
                {ui.cleanBtn}
                <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
