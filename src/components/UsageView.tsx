import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  AppLanguage,
  AppUsageSummary,
  PcHealthSummary,
  UsageRange,
  UsageSnapshot,
  UsageTimelinePoint,
} from '@shared/types';
import { CATEGORY_I18N, getLocaleTag, useI18n } from '../i18n';
import { formatBytes, formatDuration, getInitials, normalizeTurkishSearch } from '../utils/format';
import { ConfirmModal } from './ConfirmModal';
import { PcHealthSummaryCard } from './PcHealthSummaryCard';

interface UsageUI {
  telemetryReadFailed: string;
  statsResetToast: string;
  activePeriodToday: string;
  activePeriod7d: string;
  activePeriodAll: string;
  chartTitleToday: string;
  chartTitle7d: string;
  chartTitle14d: string;
  liveSectionAria: string;
  liveNow: string;
  liveNote: string;
  liveRam: string;
  liveCpu: string;
  liveGpu: string;
  openApps: string;
  usageSummary: string;
  timePeriodAria: string;
  appsUsedSuffix: string;
  foregroundDefinition: string;
  mostUsedInPeriod: string;
  foregroundWord: string;
  openWord: string;
  collectingSamples: string;
  chartSubtitle: string;
  jumpToPeak: string;
  peakPrefix: string;
  prevSlotAria: string;
  prevTitle: string;
  nextSlotAria: string;
  nextTitle: string;
  nowPill: string;
  peakPill: string;
  noForegroundInSlot: string;
  distEmpty: string;
  distNoDataWindow: string;
  sortByResourceAria: string;
  tabActiveTime: string;
  diskSpaceOccupied: string;
  searchAppsPlaceholder: string;
  colForegroundActive: string;
  runningNowTitle: string;
  openBadge: string;
  totalOpenTimeTitle: string;
  liveTag: string;
  resetModalTitle: string;
  resetModalDesc: string;
}

const UI: Record<AppLanguage, UsageUI> = {
  tr: {
    telemetryReadFailed: 'Kullanım verisi okunamadı.',
    statsResetToast: 'Kullanım istatistikleri sıfırlandı.',
    activePeriodToday: 'Bugünkü aktif kullanım',
    activePeriod7d: 'Aktif kullanım (son 7 gün)',
    activePeriodAll: 'Toplam aktif kullanım',
    chartTitleToday: 'Gün İçi Kullanım Dağılımı (Saatlik)',
    chartTitle7d: 'Günlük Kullanım Dağılımı (Son 7 Gün)',
    chartTitle14d: 'Günlük Kullanım Dağılımı (Son 14 Gün)',
    liveSectionAria: 'Anlık kaynak kullanımı',
    liveNow: 'Anlık durum',
    liveNote: 'Anlık ölçüm · dönem filtresinden bağımsız',
    liveRam: 'Anlık RAM',
    liveCpu: 'Anlık CPU',
    liveGpu: 'Anlık GPU',
    openApps: 'Açık uygulama',
    usageSummary: 'Kullanım Özeti',
    timePeriodAria: 'Zaman aralığı',
    appsUsedSuffix: 'uygulama kullanıldı',
    foregroundDefinition:
      'Ön planda odaklanılan pencere süresini ölçer; arka planda açık kalma hariçtir.',
    mostUsedInPeriod: 'Dönemde en çok kullanılan',
    foregroundWord: 'ön plan',
    openWord: 'açık',
    collectingSamples: 'Kullanım verisi toplanıyor...',
    chartSubtitle: 'Zaman dilimlerine göre ön plan kullanım dağılımı',
    jumpToPeak: 'Zirve zaman dilimine git',
    peakPrefix: 'Zirve:',
    prevSlotAria: 'Önceki zaman dilimi',
    prevTitle: 'Önceki',
    nextSlotAria: 'Sonraki zaman dilimi',
    nextTitle: 'Sonraki',
    nowPill: 'Şu an',
    peakPill: 'Zirve',
    noForegroundInSlot: '0 dk · Ön plan kaydı yok',
    distEmpty: 'Kapsül ön plan kullanımını kaydettikçe dağılım grafiği burada oluşur.',
    distNoDataWindow: 'Bu aralıkta henüz ön plan kullanım kaydı oluşmadı.',
    sortByResourceAria: 'Kaynağa göre sırala',
    tabActiveTime: 'Aktif Süre',
    diskSpaceOccupied: 'Kapladığı disk alanı',
    searchAppsPlaceholder: 'Uygulama ara...',
    colForegroundActive: 'Ön Plan Aktif',
    runningNowTitle: 'Şu an çalışıyor',
    openBadge: 'Açık',
    totalOpenTimeTitle: 'Toplam açık kalma süresi (arka plan dahil)',
    liveTag: 'anlık',
    resetModalTitle: 'Kullanım İstatistiklerini Sıfırla',
    resetModalDesc: 'Kaydedilen tüm uygulama kullanım süreleri ve geçmiş ortalamalar temizlenecek.',
  },
  en: {
    telemetryReadFailed: 'Telemetry read failed.',
    statsResetToast: 'Usage statistics reset.',
    activePeriodToday: 'Active usage today',
    activePeriod7d: 'Active usage (last 7 days)',
    activePeriodAll: 'Total active usage',
    chartTitleToday: 'Usage Distribution Today (Hourly)',
    chartTitle7d: 'Daily Usage Distribution (Last 7 Days)',
    chartTitle14d: 'Daily Usage Distribution (Last 14 Days)',
    liveSectionAria: 'Real-time resource usage',
    liveNow: 'Live now',
    liveNote: 'Current snapshot · independent of period filter',
    liveRam: 'Live RAM',
    liveCpu: 'Live CPU',
    liveGpu: 'Live GPU',
    openApps: 'Open apps',
    usageSummary: 'Usage Summary',
    timePeriodAria: 'Time period',
    appsUsedSuffix: 'applications used',
    foregroundDefinition: 'Measures foreground window focus time, excluding background open time.',
    mostUsedInPeriod: 'Most used in period',
    foregroundWord: 'foreground',
    openWord: 'open',
    collectingSamples: 'Collecting activity samples...',
    chartSubtitle: 'Foreground focus distribution across time',
    jumpToPeak: 'Jump to peak slot',
    peakPrefix: 'Peak:',
    prevSlotAria: 'Previous time slot',
    prevTitle: 'Previous',
    nextSlotAria: 'Next time slot',
    nextTitle: 'Next',
    nowPill: 'Now',
    peakPill: 'Peak',
    noForegroundInSlot: '0m · No foreground activity',
    distEmpty: 'Activity distribution will appear as Kapsül records foreground usage.',
    distNoDataWindow: 'No foreground activity recorded yet in this window.',
    sortByResourceAria: 'Sort by resource',
    tabActiveTime: 'Active Time',
    diskSpaceOccupied: 'Disk space occupied',
    searchAppsPlaceholder: 'Search apps...',
    colForegroundActive: 'Foreground Active',
    runningNowTitle: 'Running right now',
    openBadge: 'Open',
    totalOpenTimeTitle: 'Total time open (including background)',
    liveTag: 'live',
    resetModalTitle: 'Reset Usage Statistics',
    resetModalDesc: 'All tracked app usage durations and historical averages will be cleared.',
  },
  de: {
    telemetryReadFailed: 'Nutzungsdaten konnten nicht gelesen werden.',
    statsResetToast: 'Nutzungsstatistiken zurückgesetzt.',
    activePeriodToday: 'Aktive Nutzung heute',
    activePeriod7d: 'Aktive Nutzung (letzte 7 Tage)',
    activePeriodAll: 'Gesamte aktive Nutzung',
    chartTitleToday: 'Heutige Nutzungsverteilung (Stündlich)',
    chartTitle7d: 'Tägliche Nutzungsverteilung (Letzte 7 Tage)',
    chartTitle14d: 'Tägliche Nutzungsverteilung (Letzte 14 Tage)',
    liveSectionAria: 'Ressourcennutzung in Echtzeit',
    liveNow: 'Live',
    liveNote: 'Aktuelle Momentaufnahme · unabhängig vom Zeitraumfilter',
    liveRam: 'Live-RAM',
    liveCpu: 'Live-CPU',
    liveGpu: 'Live-GPU',
    openApps: 'Offene Apps',
    usageSummary: 'Nutzungsübersicht',
    timePeriodAria: 'Zeitraum',
    appsUsedSuffix: 'Anwendungen genutzt',
    foregroundDefinition:
      'Misst die Fokuszeit im Vordergrund; Hintergrundzeit wird nicht mitgezählt.',
    mostUsedInPeriod: 'Meistgenutzt im Zeitraum',
    foregroundWord: 'Vordergrund',
    openWord: 'offen',
    collectingSamples: 'Aktivitätsdaten werden gesammelt...',
    chartSubtitle: 'Verteilung der Vordergrund-Fokuszeit im Zeitverlauf',
    jumpToPeak: 'Zum Spitzenzeitraum springen',
    peakPrefix: 'Spitze:',
    prevSlotAria: 'Vorheriger Zeitabschnitt',
    prevTitle: 'Zurück',
    nextSlotAria: 'Nächster Zeitabschnitt',
    nextTitle: 'Weiter',
    nowPill: 'Jetzt',
    peakPill: 'Spitze',
    noForegroundInSlot: '0 Min. · Keine Vordergrundaktivität',
    distEmpty: 'Die Aktivitätsverteilung erscheint, sobald Kapsül die Vordergrundnutzung erfasst.',
    distNoDataWindow: 'In diesem Zeitraum wurde noch keine Vordergrundaktivität erfasst.',
    sortByResourceAria: 'Nach Ressource sortieren',
    tabActiveTime: 'Aktive Zeit',
    diskSpaceOccupied: 'Belegter Speicherplatz',
    searchAppsPlaceholder: 'Apps durchsuchen...',
    colForegroundActive: 'Vordergrund aktiv',
    runningNowTitle: 'Wird gerade ausgeführt',
    openBadge: 'Offen',
    totalOpenTimeTitle: 'Gesamte Öffnungszeit (inkl. Hintergrund)',
    liveTag: 'live',
    resetModalTitle: 'Nutzungsstatistiken zurücksetzen',
    resetModalDesc:
      'Alle erfassten Nutzungsdauern und historischen Durchschnittswerte werden gelöscht.',
  },
  es: {
    telemetryReadFailed: 'No se pudieron leer los datos de uso.',
    statsResetToast: 'Estadísticas de uso restablecidas.',
    activePeriodToday: 'Uso activo hoy',
    activePeriod7d: 'Uso activo (últimos 7 días)',
    activePeriodAll: 'Uso activo total',
    chartTitleToday: 'Distribución de uso hoy (por hora)',
    chartTitle7d: 'Distribución diaria de uso (últimos 7 días)',
    chartTitle14d: 'Distribución diaria de uso (últimos 14 días)',
    liveSectionAria: 'Uso de recursos en tiempo real',
    liveNow: 'En vivo',
    liveNote: 'Medición actual · independiente del filtro de período',
    liveRam: 'RAM actual',
    liveCpu: 'CPU actual',
    liveGpu: 'GPU actual',
    openApps: 'Apps abiertas',
    usageSummary: 'Resumen de uso',
    timePeriodAria: 'Período de tiempo',
    appsUsedSuffix: 'aplicaciones usadas',
    foregroundDefinition:
      'Mide el tiempo de enfoque en primer plano; excluye el tiempo en segundo plano.',
    mostUsedInPeriod: 'Más usada en el período',
    foregroundWord: 'primer plano',
    openWord: 'abierta',
    collectingSamples: 'Recopilando muestras de actividad...',
    chartSubtitle: 'Distribución del enfoque en primer plano en el tiempo',
    jumpToPeak: 'Ir al pico de actividad',
    peakPrefix: 'Pico:',
    prevSlotAria: 'Franja anterior',
    prevTitle: 'Anterior',
    nextSlotAria: 'Franja siguiente',
    nextTitle: 'Siguiente',
    nowPill: 'Ahora',
    peakPill: 'Pico',
    noForegroundInSlot: '0 min · Sin actividad en primer plano',
    distEmpty: 'La distribución aparecerá a medida que Kapsül registre el uso en primer plano.',
    distNoDataWindow: 'Aún no se registró actividad en primer plano en este período.',
    sortByResourceAria: 'Ordenar por recurso',
    tabActiveTime: 'Tiempo activo',
    diskSpaceOccupied: 'Espacio en disco',
    searchAppsPlaceholder: 'Buscar apps...',
    colForegroundActive: 'Activo en 1.er plano',
    runningNowTitle: 'En ejecución ahora',
    openBadge: 'Abierta',
    totalOpenTimeTitle: 'Tiempo total abierta (incl. segundo plano)',
    liveTag: 'actual',
    resetModalTitle: 'Restablecer estadísticas de uso',
    resetModalDesc:
      'Se borrarán todas las duraciones de uso registradas y los promedios históricos.',
  },
  fr: {
    telemetryReadFailed: 'Échec de la lecture des données d’utilisation.',
    statsResetToast: 'Statistiques d’utilisation réinitialisées.',
    activePeriodToday: 'Utilisation active aujourd’hui',
    activePeriod7d: 'Utilisation active (7 derniers jours)',
    activePeriodAll: 'Utilisation active totale',
    chartTitleToday: 'Répartition d’utilisation du jour (par heure)',
    chartTitle7d: 'Répartition quotidienne (7 derniers jours)',
    chartTitle14d: 'Répartition quotidienne (14 derniers jours)',
    liveSectionAria: 'Utilisation des ressources en temps réel',
    liveNow: 'En direct',
    liveNote: 'Instantané actuel · indépendant du filtre de période',
    liveRam: 'RAM en direct',
    liveCpu: 'CPU en direct',
    liveGpu: 'GPU en direct',
    openApps: 'Apps ouvertes',
    usageSummary: 'Résumé d’utilisation',
    timePeriodAria: 'Période',
    appsUsedSuffix: 'applications utilisées',
    foregroundDefinition:
      'Mesure le temps de focus au premier plan, hors temps en arrière-plan.',
    mostUsedInPeriod: 'La plus utilisée sur la période',
    foregroundWord: 'premier plan',
    openWord: 'ouverte',
    collectingSamples: 'Collecte des données d’activité...',
    chartSubtitle: 'Répartition du focus au premier plan dans le temps',
    jumpToPeak: 'Aller au pic d’activité',
    peakPrefix: 'Pic :',
    prevSlotAria: 'Créneau précédent',
    prevTitle: 'Précédent',
    nextSlotAria: 'Créneau suivant',
    nextTitle: 'Suivant',
    nowPill: 'Maintenant',
    peakPill: 'Pic',
    noForegroundInSlot: '0 min · Aucune activité au premier plan',
    distEmpty:
      'La répartition apparaîtra dès que Kapsül enregistrera l’utilisation au premier plan.',
    distNoDataWindow: 'Aucune activité au premier plan enregistrée sur cette période.',
    sortByResourceAria: 'Trier par ressource',
    tabActiveTime: 'Temps actif',
    diskSpaceOccupied: 'Espace disque occupé',
    searchAppsPlaceholder: 'Rechercher des apps...',
    colForegroundActive: 'Actif au 1er plan',
    runningNowTitle: 'En cours d’exécution',
    openBadge: 'Ouverte',
    totalOpenTimeTitle: 'Temps total ouvert (arrière-plan inclus)',
    liveTag: 'direct',
    resetModalTitle: 'Réinitialiser les statistiques',
    resetModalDesc:
      'Toutes les durées d’utilisation enregistrées et moyennes historiques seront effacées.',
  },
  pt: {
    telemetryReadFailed: 'Falha ao ler os dados de uso.',
    statsResetToast: 'Estatísticas de uso redefinidas.',
    activePeriodToday: 'Uso ativo hoje',
    activePeriod7d: 'Uso ativo (últimos 7 dias)',
    activePeriodAll: 'Uso ativo total',
    chartTitleToday: 'Distribuição de uso hoje (por hora)',
    chartTitle7d: 'Distribuição diária de uso (últimos 7 dias)',
    chartTitle14d: 'Distribuição diária de uso (últimos 14 dias)',
    liveSectionAria: 'Uso de recursos em tempo real',
    liveNow: 'Ao vivo',
    liveNote: 'Medição atual · independente do filtro de período',
    liveRam: 'RAM ao vivo',
    liveCpu: 'CPU ao vivo',
    liveGpu: 'GPU ao vivo',
    openApps: 'Apps abertos',
    usageSummary: 'Resumo de uso',
    timePeriodAria: 'Período',
    appsUsedSuffix: 'aplicativos usados',
    foregroundDefinition:
      'Mede o tempo de foco em primeiro plano, excluindo o tempo em segundo plano.',
    mostUsedInPeriod: 'Mais usado no período',
    foregroundWord: 'primeiro plano',
    openWord: 'aberto',
    collectingSamples: 'Coletando amostras de atividade...',
    chartSubtitle: 'Distribuição do foco em primeiro plano ao longo do tempo',
    jumpToPeak: 'Ir para o horário de pico',
    peakPrefix: 'Pico:',
    prevSlotAria: 'Intervalo anterior',
    prevTitle: 'Anterior',
    nextSlotAria: 'Próximo intervalo',
    nextTitle: 'Próximo',
    nowPill: 'Agora',
    peakPill: 'Pico',
    noForegroundInSlot: '0 min · Sem atividade em primeiro plano',
    distEmpty: 'A distribuição aparecerá conforme o Kapsül registrar o uso em primeiro plano.',
    distNoDataWindow: 'Nenhuma atividade em primeiro plano registrada neste período ainda.',
    sortByResourceAria: 'Ordenar por recurso',
    tabActiveTime: 'Tempo ativo',
    diskSpaceOccupied: 'Espaço em disco',
    searchAppsPlaceholder: 'Buscar apps...',
    colForegroundActive: 'Ativo em 1º plano',
    runningNowTitle: 'Em execução agora',
    openBadge: 'Aberto',
    totalOpenTimeTitle: 'Tempo total aberto (incl. segundo plano)',
    liveTag: 'ao vivo',
    resetModalTitle: 'Redefinir estatísticas de uso',
    resetModalDesc:
      'Todas as durações de uso registradas e médias históricas serão apagadas.',
  },
};

type SortMetric = 'active' | 'ram' | 'cpu' | 'gpu' | 'storage';

interface UsageViewProps {
  onToast: (msg: string, isError?: boolean) => void;
  healthSummary: PcHealthSummary | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  onOpenApps: (filterUnusedHeavy: boolean) => void;
  onOpenStartup: () => void;
  onOpenCleaner: () => void;
}

export function UsageView({
  onToast,
  healthSummary,
  healthLoading,
  onRefreshHealth,
  onOpenApps,
  onOpenStartup,
  onOpenCleaner,
}: UsageViewProps) {
  const { lang, t } = useI18n();
  const ui = UI[lang];
  const locale = getLocaleTag(lang);
  const catText = CATEGORY_I18N[lang];

  const [range, setRange] = useState<UsageRange>('today');
  const [sortBy, setSortBy] = useState<SortMetric>('active');
  const [search, setSearch] = useState('');
  const [snapshot, setSnapshot] = useState<UsageSnapshot | null>(null);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const fetchedIconKeysRef = useRef<Set<string>>(new Set());
  const snapshotReqRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);

  const loadSnapshot = useCallback(
    async (r: UsageRange, silent = false) => {
      const reqId = ++snapshotReqRef.current;
      if (!silent) setLoading(true);
      try {
        const snap = await window.kapsul.usage.snapshot(r, true);
        if (reqId !== snapshotReqRef.current) return;
        setSnapshot(snap);
        const targets = snap.items
          .filter((i) => i.iconPath && !fetchedIconKeysRef.current.has(i.key))
          .slice(0, 60)
          .map((i) => ({ id: i.key, iconPath: i.iconPath! }));
        if (targets.length > 0) {
          for (const tgt of targets) fetchedIconKeysRef.current.add(tgt.id);
          const loaded = await window.kapsul.apps.getIcons(targets);
          if (reqId !== snapshotReqRef.current) return;
          if (Object.keys(loaded).length > 0) {
            setIcons((prev) => ({ ...prev, ...loaded }));
          }
        }
      } catch (err) {
        if (!silent && reqId === snapshotReqRef.current) {
          onToast(
            err instanceof Error ? err.message : ui.telemetryReadFailed,
            true
          );
        }
      } finally {
        if (!silent && reqId === snapshotReqRef.current) setLoading(false);
      }
    },
    [ui, onToast]
  );

  useEffect(() => {
    void loadSnapshot(range, false);
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void loadSnapshot(range, true);
      }
    }, 10000);
    return () => {
      snapshotReqRef.current++;
      window.clearInterval(id);
    };
  }, [range, loadSnapshot]);

  const handleReset = async () => {
    try {
      await window.kapsul.usage.reset();
      setConfirmReset(false);
      onToast(ui.statsResetToast);
      await loadSnapshot(range, false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : ui.telemetryReadFailed, true);
    }
  };

  const getRamValue = (item: AppUsageSummary) => (item.liveRamBytes > 0 ? item.liveRamBytes : item.avgRamBytes);
  const getCpuValue = (item: AppUsageSummary) => (item.isRunningNow ? item.liveCpuPct : item.avgCpuPct);
  const getGpuValue = (item: AppUsageSummary) => (item.isRunningNow ? item.liveGpuPct : item.avgGpuPct);

  const filtered = useMemo(() => {
    const items = snapshot?.items ?? [];
    const q = normalizeTurkishSearch(search.trim());
    const list = q
      ? items.filter(
          (i) =>
            normalizeTurkishSearch(i.displayName).includes(q) ||
            normalizeTurkishSearch(i.processName).includes(q)
        )
      : [...items];

    list.sort((a, b) => {
      if (sortBy === 'ram') {
        const diff = getRamValue(b) - getRamValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'cpu') {
        const diff = getCpuValue(b) - getCpuValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'gpu') {
        const diff = getGpuValue(b) - getGpuValue(a);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (sortBy === 'storage') {
        const diff = (b.storageBytes || 0) - (a.storageBytes || 0);
        return diff !== 0 ? diff : b.activeSeconds - a.activeSeconds;
      }
      if (b.activeSeconds !== a.activeSeconds) return b.activeSeconds - a.activeSeconds;
      return b.runningSeconds - a.runningSeconds;
    });
    return list;
  }, [snapshot, search, sortBy]);

  const maxActiveInTable = useMemo(
    () => Math.max(1, ...filtered.map((i) => i.activeSeconds)),
    [filtered]
  );

  const runningNowCount = useMemo(
    () => (snapshot?.items ?? []).filter((i) => i.isRunningNow).length,
    [snapshot]
  );

  const usedAppCount = useMemo(
    () => (snapshot?.items ?? []).filter((i) => i.activeSeconds > 0 || i.runningSeconds > 0).length,
    [snapshot]
  );

  const topActiveApp = useMemo(() => {
    const list = [...(snapshot?.items ?? [])].sort((a, b) => b.activeSeconds - a.activeSeconds);
    return list[0] ?? null;
  }, [snapshot]);

  const timeline: UsageTimelinePoint[] = useMemo(() => {
    if (snapshot?.timeline && snapshot.timeline.length > 0) {
      return snapshot.timeline;
    }
    return [];
  }, [snapshot]);

  const maxTimelineActive = useMemo(
    () => Math.max(60, ...timeline.map((p) => p.activeSeconds)),
    [timeline]
  );

  const timelineHasData = useMemo(
    () => timeline.some((p) => p.activeSeconds > 0),
    [timeline]
  );

  useEffect(() => {
    setSelectedPointKey(null);
  }, [range]);

  const peakPoint = useMemo(() => {
    let best: UsageTimelinePoint | null = null;
    for (const pt of timeline) {
      if (pt.activeSeconds > 0 && (!best || pt.activeSeconds > best.activeSeconds)) {
        best = pt;
      }
    }
    return best;
  }, [timeline]);

  const timelineTotalSeconds = useMemo(
    () => timeline.reduce((sum, pt) => sum + Math.max(0, pt.activeSeconds), 0),
    [timeline]
  );

  const activePointIndex = useMemo(() => {
    if (timeline.length === 0) return -1;
    if (selectedPointKey) {
      const idx = timeline.findIndex((p) => p.key === selectedPointKey);
      if (idx >= 0) return idx;
    }
    if (peakPoint) {
      const peakIdx = timeline.findIndex((p) => p.key === peakPoint.key);
      if (peakIdx >= 0) return peakIdx;
    }
    const curIdx = timeline.findIndex((p) => p.isCurrent);
    return curIdx >= 0 ? curIdx : timeline.length - 1;
  }, [peakPoint, selectedPointKey, timeline]);

  const activePoint = activePointIndex >= 0 ? timeline[activePointIndex] : null;

  const stepSelectedPoint = useCallback(
    (delta: -1 | 1) => {
      if (timeline.length === 0) return;
      const base = activePointIndex >= 0 ? activePointIndex : 0;
      const nextIdx = Math.max(0, Math.min(timeline.length - 1, base + delta));
      setSelectedPointKey(timeline[nextIdx].key);
    },
    [activePointIndex, timeline]
  );

  const formatHourlyRangeLabel = (pt: UsageTimelinePoint): string => {
    const m = /^(\d{2}):00$/.exec(pt.label);
    if (!m) return pt.label;
    const h = Number(m[1]);
    const nextH = String((h + 1) % 24).padStart(2, '0');
    return `${m[1]}:00 – ${nextH}:00`;
  };

  const formatTimelineDetailLabel = (pt: UsageTimelinePoint): string => {
    if (range === 'today') return formatHourlyRangeLabel(pt);
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    return d.toLocaleDateString(locale, {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
  };

  const formatTimelineTick = (pt: UsageTimelinePoint, index: number, total: number): string => {
    if (range === 'today') {
      // Show every 3rd hour (00, 03, 06, 09, 12, 15, 18, 21) + 23
      if (index % 3 === 0 || index === total - 1) return pt.label.slice(0, 2);
      return '';
    }
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    if (range === '7d') {
      return d.toLocaleDateString(locale, { weekday: 'short' });
    }
    // 14-day view: show every 2nd date
    if (index % 2 === 0 || index === total - 1) {
      return d.toLocaleDateString(locale, { day: '2-digit', month: 'short' });
    }
    return '';
  };

  const formatTimelineTooltipLabel = (pt: UsageTimelinePoint): string => {
    if (range === 'today') return pt.label;
    const d = new Date(`${pt.key}T00:00:00`);
    if (Number.isNaN(d.getTime())) return pt.label;
    return d.toLocaleDateString(locale, {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
  };

  const activePeriodHeading =
    range === 'today'
      ? ui.activePeriodToday
      : range === '7d'
        ? ui.activePeriod7d
        : ui.activePeriodAll;

  const chartTitle =
    range === 'today'
      ? ui.chartTitleToday
      : range === '7d'
        ? ui.chartTitle7d
        : ui.chartTitle14d;

  const rangeLabel =
    range === 'today' ? t('usageRangeToday') : range === '7d' ? t('usageRange7d') : t('usageRangeAll');

  return (
    <div className="usage-view-v2">
      <div className="page-header">
        <div className="page-title-block">
          <h1>{t('titleUsage')}</h1>
          <p>{t('usageDesc')}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={() => void loadSnapshot(range, false)} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            {t('usageRefreshBtn')}
          </button>
          <button type="button" className="btn" onClick={() => setConfirmReset(true)}>
            <RotateCcw size={14} />
            {t('usageResetBtn')}
          </button>
        </div>
      </div>

      {/* 1. Condensed Single-Line PC Health Summary (Expandable on Click) */}
      <PcHealthSummaryCard
        summary={healthSummary}
        loading={healthLoading}
        onRefresh={onRefreshHealth}
        onOpenApps={onOpenApps}
        onOpenStartup={onOpenStartup}
        onOpenCleaner={onOpenCleaner}
      />

      {/* 2. Separate Real-Time Section (Clearly Independent of Period Filter) */}
      <section className="usage-live-strip" aria-label={ui.liveSectionAria}>
        <div className="usage-live-head">
          <span className="usage-live-badge">
            <span className="usage-live-dot" />
            {ui.liveNow}
          </span>
          <span className="usage-live-note">{ui.liveNote}</span>
        </div>

        <div className="usage-live-metrics">
          <div className="usage-live-item">
            <MemoryStick size={13} />
            <span className="usage-live-label">{ui.liveRam}</span>
            <strong className="mono">{formatBytes(snapshot?.liveTotalRamBytes ?? 0)}</strong>
          </div>
          <div className="usage-live-item">
            <Cpu size={13} />
            <span className="usage-live-label">{ui.liveCpu}</span>
            <strong className="mono">{(snapshot?.liveTotalCpuPct ?? 0).toFixed(1)}%</strong>
          </div>
          <div className="usage-live-item">
            <Gauge size={13} />
            <span className="usage-live-label">{ui.liveGpu}</span>
            <strong className="mono">{(snapshot?.liveTotalGpuPct ?? 0).toFixed(1)}%</strong>
          </div>
          <div className="usage-live-item">
            <Activity size={13} />
            <span className="usage-live-label">{ui.openApps}</span>
            <strong className="mono">{runningNowCount}</strong>
          </div>
        </div>
      </section>

      {/* 3. Period-Based Usage Section (Period Filter Governs Cards, Distribution Chart & Table) */}
      <section className="usage-period-section">
        <div className="usage-period-bar">
          <div className="usage-period-heading">
            <Clock size={14} />
            <span>{ui.usageSummary}</span>
            <span className="usage-period-tag">{rangeLabel}</span>
          </div>
          <div className="segmented" role="group" aria-label={ui.timePeriodAria}>
            <button type="button" className={range === 'today' ? 'active' : ''} onClick={() => setRange('today')}>
              {t('usageRangeToday')}
            </button>
            <button type="button" className={range === '7d' ? 'active' : ''} onClick={() => setRange('7d')}>
              {t('usageRange7d')}
            </button>
            <button type="button" className={range === 'all' ? 'active' : ''} onClick={() => setRange('all')}>
              {t('usageRangeAll')}
            </button>
          </div>
        </div>

        {/* Period Cards + Usage Distribution Over Time (Zero Redundancy with App Table) */}
        <div className="usage-period-grid">
          <div className="usage-period-cards">
            <div className="usage-period-card primary">
              <div className="usage-period-card-label">{activePeriodHeading}</div>
              <div className="usage-period-card-val mono">
                {formatDuration(snapshot?.totalActiveSeconds ?? 0, lang)}
              </div>
              <div className="usage-period-card-sub">
                <strong>
                  {usedAppCount} {ui.appsUsedSuffix}
                </strong>
                <span className="usage-period-definition">{ui.foregroundDefinition}</span>
              </div>
            </div>

            <div className="usage-period-card">
              <div className="usage-period-card-label">{ui.mostUsedInPeriod}</div>
              <div className="usage-period-card-val" style={{ fontSize: 18 }}>
                {topActiveApp ? topActiveApp.displayName : '—'}
              </div>
              <div className="usage-period-card-sub">
                {topActiveApp && topActiveApp.activeSeconds > 0 ? (
                  <span className="mono">
                    {formatDuration(topActiveApp.activeSeconds, lang)} {ui.foregroundWord}
                    {topActiveApp.runningSeconds > topActiveApp.activeSeconds
                      ? ` · ${formatDuration(topActiveApp.runningSeconds, lang)} ${ui.openWord}`
                      : ''}
                  </span>
                ) : (
                  <span>{ui.collectingSamples}</span>
                )}
              </div>
            </div>
          </div>

          {/* Time Distribution Bar Chart (Hourly for Today, Daily for 7d/All) */}
          <div className="panel usage-dist-panel">
            <div className="usage-dist-head">
              <div>
                <h3>{chartTitle}</h3>
                <span className="usage-dist-sub">{ui.chartSubtitle}</span>
              </div>
              {peakPoint && (
                <button
                  type="button"
                  className={`usage-dist-peak mono ${activePoint?.key === peakPoint.key ? 'active' : ''}`}
                  onClick={() => setSelectedPointKey(peakPoint.key)}
                  title={ui.jumpToPeak}
                >
                  {ui.peakPrefix} {formatTimelineTooltipLabel(peakPoint)} ·{' '}
                  {formatDuration(peakPoint.activeSeconds, lang)}
                </button>
              )}
            </div>

            {timeline.length > 0 ? (
              <>
                <div
                  className={`usage-dist-chart ${range === 'today' ? 'hourly' : 'daily'}`}
                  role="listbox"
                  aria-label={chartTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      stepSelectedPoint(-1);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      stepSelectedPoint(1);
                    } else if (e.key === 'Home' && timeline.length > 0) {
                      e.preventDefault();
                      setSelectedPointKey(timeline[0].key);
                    } else if (e.key === 'End' && timeline.length > 0) {
                      e.preventDefault();
                      setSelectedPointKey(timeline[timeline.length - 1].key);
                    }
                  }}
                >
                  {timeline.map((pt, idx) => {
                    const pct =
                      pt.activeSeconds > 0
                        ? Math.max(8, Math.round((pt.activeSeconds / maxTimelineActive) * 100))
                        : 0;
                    const tick = formatTimelineTick(pt, idx, timeline.length);
                    const isSelected = activePoint?.key === pt.key;
                    const tip = `${formatTimelineDetailLabel(pt)} · ${formatDuration(pt.activeSeconds, lang)} ${ui.foregroundWord}`;
                    return (
                      <button
                        key={pt.key}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`usage-dist-col ${pt.isCurrent ? 'current' : ''} ${
                          pt.activeSeconds > 0 ? 'has-val' : ''
                        } ${isSelected ? 'selected' : ''}`}
                        title={tip}
                        onClick={() => setSelectedPointKey(pt.key)}
                      >
                        <div className="usage-dist-bar-wrap">
                          <div
                            className="usage-dist-bar"
                            style={{ height: pt.activeSeconds > 0 ? `${pct}%` : '2px' }}
                          />
                        </div>
                        <span className="usage-dist-tick mono">{tick}</span>
                      </button>
                    );
                  })}
                </div>

                {activePoint && (
                  <div className="usage-dist-inspector" aria-live="polite">
                    <div className="usage-dist-inspector-nav">
                      <button
                        type="button"
                        className="usage-dist-nav-btn"
                        disabled={activePointIndex <= 0}
                        onClick={() => stepSelectedPoint(-1)}
                        aria-label={ui.prevSlotAria}
                        title={ui.prevTitle}
                      >
                        <ChevronLeft size={14} />
                      </button>
                      <button
                        type="button"
                        className="usage-dist-nav-btn"
                        disabled={activePointIndex >= timeline.length - 1}
                        onClick={() => stepSelectedPoint(1)}
                        aria-label={ui.nextSlotAria}
                        title={ui.nextTitle}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <div className="usage-dist-inspector-meta">
                      <strong className="mono">{formatTimelineDetailLabel(activePoint)}</strong>
                      {activePoint.isCurrent && (
                        <span className="usage-dist-pill">{ui.nowPill}</span>
                      )}
                      {peakPoint && peakPoint.key === activePoint.key && (
                        <span className="usage-dist-pill">{ui.peakPill}</span>
                      )}
                    </div>
                    <div className="usage-dist-inspector-val mono">
                      {activePoint.activeSeconds > 0 ? (
                        <>
                          <span>{formatDuration(activePoint.activeSeconds, lang)}</span>
                          {timelineTotalSeconds > 0 && (
                            <span className="usage-dist-share">
                              · {Math.round((activePoint.activeSeconds / timelineTotalSeconds) * 100)}%
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="usage-dist-share">{ui.noForegroundInSlot}</span>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="usage-dist-empty">{ui.distEmpty}</div>
            )}

            {!timelineHasData && timeline.length > 0 && (
              <div className="usage-dist-footnote">{ui.distNoDataWindow}</div>
            )}
          </div>
        </div>
      </section>

      {/* 4. App Comparison Table with Clear Resource Sort Tabs & Highlighted Column */}
      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="usage-table-toolbar">
          <div className="segmented" role="tablist" aria-label={ui.sortByResourceAria}>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'active'}
              className={sortBy === 'active' ? 'active' : ''}
              onClick={() => setSortBy('active')}
            >
              <Clock size={12} />
              <span>{ui.tabActiveTime}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'ram'}
              className={sortBy === 'ram' ? 'active' : ''}
              onClick={() => setSortBy('ram')}
            >
              <MemoryStick size={12} />
              <span>RAM</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'cpu'}
              className={sortBy === 'cpu' ? 'active' : ''}
              onClick={() => setSortBy('cpu')}
            >
              <Cpu size={12} />
              <span>CPU</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'gpu'}
              className={sortBy === 'gpu' ? 'active' : ''}
              onClick={() => setSortBy('gpu')}
            >
              <Gauge size={12} />
              <span>GPU</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === 'storage'}
              className={sortBy === 'storage' ? 'active' : ''}
              onClick={() => setSortBy('storage')}
            >
              <HardDrive size={12} />
              <span>{ui.diskSpaceOccupied}</span>
            </button>
          </div>

          <div className="apps-search-wrap">
            <Search size={13} className="apps-search-ico" />
            <input
              className="text-input apps-search-input"
              style={{ width: 210 }}
              placeholder={ui.searchAppsPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state" style={{ margin: 16 }}>
            <Activity size={24} />
            <div>{t('usageEmptyMsg')}</div>
          </div>
        ) : (
          <div className="usage-table">
            <div className="usage-table-head">
              <div>{t('colApp')}</div>
              <button
                type="button"
                className={`usage-th-btn ${sortBy === 'active' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('active')}
              >
                <span>{ui.colForegroundActive}</span>
                {sortBy === 'active' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'ram' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('ram')}
              >
                <span>RAM</span>
                {sortBy === 'ram' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'cpu' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('cpu')}
              >
                <span>CPU</span>
                {sortBy === 'cpu' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'gpu' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('gpu')}
              >
                <span>GPU</span>
                {sortBy === 'gpu' && <ArrowDown size={11} />}
              </button>
              <button
                type="button"
                className={`usage-th-btn right ${sortBy === 'storage' ? 'col-sorted' : ''}`}
                onClick={() => setSortBy('storage')}
              >
                <span>{ui.diskSpaceOccupied}</span>
                {sortBy === 'storage' && <ArrowDown size={11} />}
              </button>
            </div>

            {filtered.map((item) => {
              const iconSrc = icons[item.key];
              const ramVal = getRamValue(item);
              const cpuVal = getCpuValue(item);
              const gpuVal = getGpuValue(item);
              const barPct =
                item.activeSeconds > 0
                  ? Math.max(4, Math.round((item.activeSeconds / maxActiveInTable) * 100))
                  : 0;

              return (
                <div key={item.key} className="usage-table-row">
                  <div className="usage-app-cell">
                    <div className="app-row-icon" style={{ width: 32, height: 32, borderRadius: 8 }}>
                      {iconSrc ? (
                        <img src={iconSrc} alt={item.displayName} style={{ width: 20, height: 20 }} />
                      ) : (
                        <span style={{ fontSize: 11 }}>{getInitials(item.displayName)}</span>
                      )}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <strong className="usage-app-name" title={item.displayName}>
                          {item.displayName}
                        </strong>
                        {item.isRunningNow && (
                          <span className="usage-live-pill" title={ui.runningNowTitle}>
                            {ui.openBadge}
                          </span>
                        )}
                      </div>
                      <div className="usage-app-cat">
                        {catText[item.category]?.shortLabel ?? item.category}
                      </div>
                    </div>
                  </div>

                  {/* Foreground Active Cell */}
                  <div className={`usage-cell usage-active-cell ${sortBy === 'active' ? 'col-sorted' : ''}`}>
                    <div className="usage-active-top">
                      <strong className="mono">{formatDuration(item.activeSeconds, lang)}</strong>
                      {item.runningSeconds > item.activeSeconds && (
                        <span className="usage-open-sub mono" title={ui.totalOpenTimeTitle}>
                          / {formatDuration(item.runningSeconds, lang)} {ui.openWord}
                        </span>
                      )}
                    </div>
                    <div className="meter-track" style={{ height: 4 }}>
                      <div className="meter-fill" style={{ width: `${barPct}%` }} />
                    </div>
                  </div>

                  {/* RAM Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'ram' ? 'col-sorted' : ''}`}>
                    <span>{ramVal > 0 ? formatBytes(ramVal) : '—'}</span>
                    {item.isRunningNow && item.liveRamBytes > 0 && (
                      <span className="usage-cell-tag">{ui.liveTag}</span>
                    )}
                  </div>

                  {/* CPU Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'cpu' ? 'col-sorted' : ''}`}>
                    <span>{cpuVal > 0 ? `${cpuVal.toFixed(1)}%` : '0.0%'}</span>
                  </div>

                  {/* GPU Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'gpu' ? 'col-sorted' : ''}`}>
                    <span>{gpuVal > 0 ? `${gpuVal.toFixed(1)}%` : '—'}</span>
                  </div>

                  {/* Disk Space Occupied Cell */}
                  <div className={`usage-cell right mono ${sortBy === 'storage' ? 'col-sorted' : ''}`}>
                    <span>{item.storageBytes > 0 ? formatBytes(item.storageBytes) : '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmReset}
        title={ui.resetModalTitle}
        description={ui.resetModalDesc}
        variant="danger"
        confirmLabel={t('usageResetBtn')}
        cancelLabel={t('cancelBtn')}
        confirmIcon={<RotateCcw size={13} />}
        onConfirm={() => void handleReset()}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
