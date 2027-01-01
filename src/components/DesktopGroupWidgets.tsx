import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sun,
  Trash2,
  Wind,
} from 'lucide-react';
import type {
  AppLanguage,
  DesktopGroupWindow,
  DesktopWeatherConfig,
  WeatherCityMatch,
  WeatherData,
} from '@shared/types';
import { getLocaleTag } from '../i18n';

function formatLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const UI: Record<
  AppLanguage,
  {
    all: string;
    today: string;
    tomorrow: string;
    later: string;
    addTaskPlaceholder: string;
    addTaskTitle: string;
    pickFutureDateTitle: string;
    noTasksEmpty: string;
    toggleTaskAria: string;
    deleteTaskTitle: string;
    weatherLoadError: string;
    locationAndUnits: string;
    done: string;
    useAutoLocation: string;
    searchCityPlaceholder: string;
    detecting: string;
    refreshWeatherTitle: string;
    changeCityOrUnitTitle: string;
    retry: string;
    setCity: string;
    feelsLike: string;
    selectCityPrompt: string;
    autoConsentTitle: string;
    autoConsentDesc: string;
    autoConsentAllow: string;
    autoConsentCancel: string;
  }
> = {
  tr: {
    all: 'Tümü',
    today: 'Bugün',
    tomorrow: 'Yarın',
    later: 'İleri',
    addTaskPlaceholder: 'Görev ekle...',
    addTaskTitle: 'Görev ekle',
    pickFutureDateTitle: 'İleri tarih seç',
    noTasksEmpty: 'Bu görünüm için planlı görev yok.',
    toggleTaskAria: 'Görevi işaretle',
    deleteTaskTitle: 'Görevi sil',
    weatherLoadError: 'Hava durumu alınamadı.',
    locationAndUnits: 'Konum ve Birim',
    done: 'Tamam',
    useAutoLocation: 'Otomatik konum kullan (IP)',
    searchCityPlaceholder: 'Şehir ara (ör. İstanbul)...',
    detecting: 'Algılanıyor...',
    refreshWeatherTitle: 'Hava durumunu yenile',
    changeCityOrUnitTitle: 'Şehir veya birimi değiştir',
    retry: 'Tekrar Dene',
    setCity: 'Şehir Seç',
    feelsLike: 'Hissedilen',
    selectCityPrompt: 'Hava durumunu görmek için bir şehir seç.',
    autoConsentTitle: 'IP ile otomatik konum onayı',
    autoConsentDesc: 'Açıldığında IP adresin şehir tahmini için ipwho.is (yedek: geojs.io) servisine gönderilir. Manuel şehir aramasında IP paylaşılmaz.',
    autoConsentAllow: 'Onayla ve Kullan',
    autoConsentCancel: 'Vazgeç',
  },
  en: {
    all: 'All',
    today: 'Today',
    tomorrow: 'Tomorrow',
    later: 'Later',
    addTaskPlaceholder: 'Add a task...',
    addTaskTitle: 'Add task',
    pickFutureDateTitle: 'Pick future date',
    noTasksEmpty: 'No tasks scheduled for this view.',
    toggleTaskAria: 'Toggle task',
    deleteTaskTitle: 'Delete task',
    weatherLoadError: 'Could not load weather.',
    locationAndUnits: 'Location & Units',
    done: 'Done',
    useAutoLocation: 'Use automatic location (IP)',
    searchCityPlaceholder: 'Search city (e.g. Istanbul)...',
    detecting: 'Detecting...',
    refreshWeatherTitle: 'Refresh weather',
    changeCityOrUnitTitle: 'Change city or unit',
    retry: 'Retry',
    setCity: 'Set City',
    feelsLike: 'Feels',
    selectCityPrompt: 'Choose a city to show local weather.',
    autoConsentTitle: 'IP location consent',
    autoConsentDesc: 'Enabling this sends your IP address to ipwho.is (fallback: geojs.io) to estimate your city. Manual city selection does not use IP lookup.',
    autoConsentAllow: 'Allow IP Location',
    autoConsentCancel: 'Cancel',
  },
  de: {
    all: 'Alle',
    today: 'Heute',
    tomorrow: 'Morgen',
    later: 'Später',
    addTaskPlaceholder: 'Aufgabe hinzufügen...',
    addTaskTitle: 'Aufgabe hinzufügen',
    pickFutureDateTitle: 'Späteres Datum wählen',
    noTasksEmpty: 'Keine Aufgaben für diese Ansicht geplant.',
    toggleTaskAria: 'Aufgabe umschalten',
    deleteTaskTitle: 'Aufgabe löschen',
    weatherLoadError: 'Wetterdaten konnten nicht geladen werden.',
    locationAndUnits: 'Standort & Einheiten',
    done: 'Fertig',
    useAutoLocation: 'Automatischen Standort nutzen (IP)',
    searchCityPlaceholder: 'Stadt suchen (z. B. Istanbul)...',
    detecting: 'Wird erkannt...',
    refreshWeatherTitle: 'Wetter aktualisieren',
    changeCityOrUnitTitle: 'Stadt oder Einheit ändern',
    retry: 'Erneut versuchen',
    setCity: 'Stadt wählen',
    feelsLike: 'Gefühlt',
    selectCityPrompt: 'Wähle eine Stadt, um das Wetter anzuzeigen.',
    autoConsentTitle: 'Zustimmung für IP-Standort',
    autoConsentDesc: 'Bei Aktivierung wird deine IP-Adresse zur Stadterkennung an ipwho.is (Fallback: geojs.io) gesendet. Die manuelle Stadtsuche nutzt keine IP-Abfrage.',
    autoConsentAllow: 'IP-Standort erlauben',
    autoConsentCancel: 'Abbrechen',
  },
  es: {
    all: 'Todo',
    today: 'Hoy',
    tomorrow: 'Mañana',
    later: 'Después',
    addTaskPlaceholder: 'Añadir una tarea...',
    addTaskTitle: 'Añadir tarea',
    pickFutureDateTitle: 'Elegir fecha futura',
    noTasksEmpty: 'No hay tareas programadas para esta vista.',
    toggleTaskAria: 'Marcar o desmarcar tarea',
    deleteTaskTitle: 'Eliminar tarea',
    weatherLoadError: 'No se pudo cargar el clima.',
    locationAndUnits: 'Ubicación y unidades',
    done: 'Listo',
    useAutoLocation: 'Usar ubicación automática (IP)',
    searchCityPlaceholder: 'Buscar ciudad (p. ej., Estambul)...',
    detecting: 'Detectando...',
    refreshWeatherTitle: 'Actualizar clima',
    changeCityOrUnitTitle: 'Cambiar ciudad o unidad',
    retry: 'Reintentar',
    setCity: 'Elegir ciudad',
    feelsLike: 'Sensación',
    selectCityPrompt: 'Elige una ciudad para ver el clima.',
    autoConsentTitle: 'Consentimiento de ubicación por IP',
    autoConsentDesc: 'Al activarlo, tu dirección IP se envía a ipwho.is (respaldo: geojs.io) para estimar tu ciudad. La búsqueda manual no usa tu IP.',
    autoConsentAllow: 'Permitir ubicación IP',
    autoConsentCancel: 'Cancelar',
  },
  fr: {
    all: 'Tout',
    today: "Aujourd'hui",
    tomorrow: 'Demain',
    later: 'Plus tard',
    addTaskPlaceholder: 'Ajouter une tâche...',
    addTaskTitle: 'Ajouter une tâche',
    pickFutureDateTitle: 'Choisir une date ultérieure',
    noTasksEmpty: 'Aucune tâche prévue pour cette vue.',
    toggleTaskAria: 'Basculer la tâche',
    deleteTaskTitle: 'Supprimer la tâche',
    weatherLoadError: 'Impossible de charger la météo.',
    locationAndUnits: 'Lieu et unités',
    done: 'Terminé',
    useAutoLocation: 'Utiliser la localisation automatique (IP)',
    searchCityPlaceholder: 'Rechercher une ville (ex. Istanbul)...',
    detecting: 'Détection...',
    refreshWeatherTitle: 'Actualiser la météo',
    changeCityOrUnitTitle: "Changer de ville ou d'unité",
    retry: 'Réessayer',
    setCity: 'Choisir la ville',
    feelsLike: 'Ressenti',
    selectCityPrompt: 'Choisissez une ville pour afficher la météo.',
    autoConsentTitle: 'Consentement de localisation IP',
    autoConsentDesc: 'L’activation envoie votre adresse IP à ipwho.is (secours : geojs.io) pour estimer votre ville. La sélection manuelle n’utilise pas votre IP.',
    autoConsentAllow: 'Autoriser par IP',
    autoConsentCancel: 'Annuler',
  },
  pt: {
    all: 'Tudo',
    today: 'Hoje',
    tomorrow: 'Amanhã',
    later: 'Depois',
    addTaskPlaceholder: 'Adicionar uma tarefa...',
    addTaskTitle: 'Adicionar tarefa',
    pickFutureDateTitle: 'Escolher data futura',
    noTasksEmpty: 'Nenhuma tarefa agendada para esta visualização.',
    toggleTaskAria: 'Marcar ou desmarcar tarefa',
    deleteTaskTitle: 'Excluir tarefa',
    weatherLoadError: 'Não foi possível carregar o clima.',
    locationAndUnits: 'Local e unidades',
    done: 'Concluído',
    useAutoLocation: 'Usar localização automática (IP)',
    searchCityPlaceholder: 'Buscar cidade (ex.: Istambul)...',
    detecting: 'Detectando...',
    refreshWeatherTitle: 'Atualizar clima',
    changeCityOrUnitTitle: 'Alterar cidade ou unidade',
    retry: 'Tentar novamente',
    setCity: 'Definir cidade',
    feelsLike: 'Sensação',
    selectCityPrompt: 'Escolha uma cidade para ver o clima.',
    autoConsentTitle: 'Consentimento de localização por IP',
    autoConsentDesc: 'Ao ativar, seu endereço IP é enviado para ipwho.is (alternativa: geojs.io) para estimar sua cidade. A seleção manual não usa seu IP.',
    autoConsentAllow: 'Permitir localização IP',
    autoConsentCancel: 'Cancelar',
  },
};

function formatDueBadge(dueDate: string, todayIso: string, tomorrowIso: string, lang: AppLanguage): string {
  const ui = UI[lang] ?? UI.en;
  if (dueDate === todayIso) return ui.today;
  if (dueDate === tomorrowIso) return ui.tomorrow;
  const parts = dueDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}.${parts[1]}`;
  }
  return dueDate;
}

export function TodoWidgetBody({
  group,
  lang,
}: {
  group: DesktopGroupWindow;
  lang: AppLanguage;
}) {
  const ui = UI[lang];
  const todayIso = formatLocalIsoDate(0);
  const tomorrowIso = formatLocalIsoDate(1);
  const [filter, setFilter] = useState<'today' | 'tomorrow' | 'future' | 'all'>('all');
  const [text, setText] = useState('');
  const [dueDate, setDueDate] = useState(todayIso);

  const items = group.todoItems ?? [];

  const filtered = useMemo(() => {
    const list = items.filter((item) => {
      if (filter === 'today') return item.dueDate <= todayIso;
      if (filter === 'tomorrow') return item.dueDate === tomorrowIso;
      if (filter === 'future') return item.dueDate > tomorrowIso;
      return true;
    });
    return [...list].sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      return a.dueDate.localeCompare(b.dueDate);
    });
  }, [items, filter, todayIso, tomorrowIso]);

  const handleAdd = async () => {
    const clean = text.trim();
    if (!clean) return;
    setText('');
    await window.kapsul.groups.todoAdd(group.id, { text: clean, dueDate });
  };

  return (
    <div className="dg-widget-body dg-todo-body">
      <div className="dg-todo-tabs">
        {(
          [
            { id: 'all', label: ui.all },
            { id: 'today', label: ui.today },
            { id: 'tomorrow', label: ui.tomorrow },
            { id: 'future', label: ui.later },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`dg-todo-tab ${filter === tab.id ? 'active' : ''}`}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="dg-todo-composer">
        <div className="dg-todo-input-row">
          <input
            className="dg-pwd-input"
            placeholder={ui.addTaskPlaceholder}
            value={text}
            maxLength={140}
            onFocus={() => window.kapsul.groups.setFocusable(true)}
            onBlur={() => window.kapsul.groups.setFocusable(false)}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleAdd();
            }}
          />
          <button
            type="button"
            className="dg-pwd-btn"
            style={{ padding: '4px 8px' }}
            disabled={!text.trim()}
            onClick={() => void handleAdd()}
            title={ui.addTaskTitle}
          >
            <Plus size={12} />
          </button>
        </div>

        <div className="dg-todo-date-row">
          <button
            type="button"
            className={`dg-todo-date-pill ${dueDate === todayIso ? 'active' : ''}`}
            onClick={() => setDueDate(todayIso)}
          >
            {ui.today}
          </button>
          <button
            type="button"
            className={`dg-todo-date-pill ${dueDate === tomorrowIso ? 'active' : ''}`}
            onClick={() => setDueDate(tomorrowIso)}
          >
            {ui.tomorrow}
          </button>
          <label className="dg-todo-date-picker" title={ui.pickFutureDateTitle}>
            <Calendar size={10.5} />
            <input
              type="date"
              min={todayIso}
              value={dueDate}
              onFocus={() => window.kapsul.groups.setFocusable(true)}
              onBlur={() => window.kapsul.groups.setFocusable(false)}
              onChange={(e) => {
                if (e.target.value) setDueDate(e.target.value);
              }}
            />
          </label>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="dg-widget-empty">
          {ui.noTasksEmpty}
        </div>
      ) : (
        <div className="dg-todo-list">
          {filtered.map((item) => {
            const isOverdue = !item.completed && item.dueDate < todayIso;
            return (
              <div
                key={item.id}
                className={`dg-todo-row ${item.completed ? 'done' : ''}`}
              >
                <button
                  type="button"
                  className={`dg-todo-check ${item.completed ? 'checked' : ''}`}
                  onClick={() => void window.kapsul.groups.todoToggle(group.id, item.id)}
                  aria-label={ui.toggleTaskAria}
                >
                  {item.completed && <Check size={10} />}
                </button>
                <span className="dg-todo-text" title={item.text}>
                  {item.text}
                </span>
                <span className={`dg-todo-due ${isOverdue ? 'overdue' : ''}`}>
                  {formatDueBadge(item.dueDate, todayIso, tomorrowIso, lang)}
                </span>
                <button
                  type="button"
                  className="dg-todo-del"
                  onClick={() => void window.kapsul.groups.todoDelete(group.id, item.id)}
                  title={ui.deleteTaskTitle}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function WeatherGlyph({ code, isDay, size = 26 }: { code: number; isDay: boolean; size?: number }) {
  if (code === 0) {
    return isDay ? <Sun size={size} color="#e5c07b" /> : <Moon size={size} color="#cbd5e1" />;
  }
  if (code === 1 || code === 2) {
    return <CloudSun size={size} color="#e5c07b" />;
  }
  if (code === 3) {
    return <Cloud size={size} color="#cbd5e1" />;
  }
  if (code === 45 || code === 48) {
    return <CloudFog size={size} color="#94a3b8" />;
  }
  if (code >= 51 && code <= 57) {
    return <CloudDrizzle size={size} color="#7dd3fc" />;
  }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain size={size} color="#60a5fa" />;
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return <CloudSnow size={size} color="#e2e8f0" />;
  }
  if (code >= 95) {
    return <CloudLightning size={size} color="#fbbf24" />;
  }
  return <Cloud size={size} color="#cbd5e1" />;
}

function weatherDescription(code: number, lang: AppLanguage): string {
  const map: Record<string, Record<AppLanguage, string>> = {
    clear: { tr: 'Açık', en: 'Clear', de: 'Klar', es: 'Despejado', fr: 'Dégagé', pt: 'Limpo' },
    partly: { tr: 'Parçalı bulutlu', en: 'Partly cloudy', de: 'Teilweise bewölkt', es: 'Parcialmente nublado', fr: 'Partiellement nuageux', pt: 'Parcialmente nublado' },
    overcast: { tr: 'Kapalı', en: 'Overcast', de: 'Bedeckt', es: 'Nublado', fr: 'Couvert', pt: 'Encoberto' },
    fog: { tr: 'Sisli', en: 'Fog', de: 'Nebel', es: 'Niebla', fr: 'Brouillard', pt: 'Nevoeiro' },
    drizzle: { tr: 'Çiseleyen yağmur', en: 'Drizzle', de: 'Nieselregen', es: 'Llovizna', fr: 'Bruine', pt: 'Chuvisco' },
    rain: { tr: 'Yağmurlu', en: 'Rain', de: 'Regen', es: 'Lluvia', fr: 'Pluie', pt: 'Chuva' },
    snow: { tr: 'Karlı', en: 'Snow', de: 'Schnee', es: 'Nieve', fr: 'Neige', pt: 'Neve' },
    storm: { tr: 'Gök gürültülü fırtına', en: 'Thunderstorm', de: 'Gewitter', es: 'Tormenta', fr: 'Orage', pt: 'Tempestade' },
    cloudy: { tr: 'Bulutlu', en: 'Cloudy', de: 'Bewölkt', es: 'Nublado', fr: 'Nuageux', pt: 'Nublado' },
  };
  const key =
    code === 0 ? 'clear'
    : code === 1 || code === 2 ? 'partly'
    : code === 3 ? 'overcast'
    : code === 45 || code === 48 ? 'fog'
    : code >= 51 && code <= 57 ? 'drizzle'
    : (code >= 61 && code <= 67) || (code >= 80 && code <= 82) ? 'rain'
    : (code >= 71 && code <= 77) || code === 85 || code === 86 ? 'snow'
    : code >= 95 ? 'storm'
    : 'cloudy';
  return map[key][lang] ?? map[key].en;
}

function formatTemp(c: number, unit: 'c' | 'f'): string {
  const v = unit === 'f' ? Math.round((c * 9) / 5 + 32) : Math.round(c);
  return `${v}°`;
}

function formatShortDay(isoDate: string, lang: AppLanguage): string {
  try {
    const dt = new Date(`${isoDate}T12:00:00`);
    return dt.toLocaleDateString(getLocaleTag(lang), { weekday: 'short' });
  } catch {
    return isoDate.slice(5);
  }
}

export function WeatherWidgetBody({
  group,
  lang,
}: {
  group: DesktopGroupWindow;
  lang: AppLanguage;
}) {
  const ui = UI[lang];
  const cfg: DesktopWeatherConfig = group.weatherConfig ?? {
    mode: 'manual',
    autoLocationConsent: false,
    city: '',
    unit: 'c',
  };
  const hasConfiguredLocation =
    (cfg.mode === 'auto' && cfg.autoLocationConsent === true) ||
    Boolean(cfg.city?.trim()) ||
    (typeof cfg.latitude === 'number' && typeof cfg.longitude === 'number');
  const [data, setData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [autoConsentConfirmOpen, setAutoConsentConfirmOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<WeatherCityMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const weatherReqRef = useRef(0);

  const loadWeather = useCallback(
    async (force = false) => {
      const reqId = ++weatherReqRef.current;
      if (!hasConfiguredLocation) {
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await window.kapsul.groups.weatherFetch(cfg, force);
        if (reqId !== weatherReqRef.current) return;
        setData(res);
      } catch (err) {
        if (reqId !== weatherReqRef.current) return;
        setError(err instanceof Error ? err.message : ui.weatherLoadError);
      } finally {
        if (reqId === weatherReqRef.current) {
          setLoading(false);
        }
      }
    },
    [hasConfiguredLocation, cfg.mode, cfg.autoLocationConsent, cfg.city, cfg.latitude, cfg.longitude, ui.weatherLoadError]
  );

  useEffect(() => {
    void loadWeather(false);
    const interval = window.setInterval(() => {
      void loadWeather(false);
    }, 30 * 60_000);
    return () => window.clearInterval(interval);
  }, [loadWeather]);

  const handleSearchCity = async () => {
    const q = cityQuery.trim();
    if (q.length < 2) return;
    setSearching(true);
    try {
      const list = await window.kapsul.groups.weatherSearchCities(q);
      setCityResults(list);
    } finally {
      setSearching(false);
    }
  };

  if (configOpen) {
    return (
      <div className="dg-widget-body dg-weather-config">
        <div className="dg-weather-cfg-head">
          <span>{ui.locationAndUnits}</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className={`dg-todo-date-pill ${cfg.unit === 'c' ? 'active' : ''}`}
              onClick={() => void window.kapsul.groups.weatherUpdateConfig(group.id, { unit: 'c' })}
            >
              °C
            </button>
            <button
              type="button"
              className={`dg-todo-date-pill ${cfg.unit === 'f' ? 'active' : ''}`}
              onClick={() => void window.kapsul.groups.weatherUpdateConfig(group.id, { unit: 'f' })}
            >
              °F
            </button>
            <button
              type="button"
              className="dg-todo-date-pill"
              onClick={() => {
                setConfigOpen(false);
                window.kapsul.groups.setFocusable(false);
              }}
            >
              {ui.done}
            </button>
          </div>
        </div>

        <div className="dg-todo-input-row">
          <input
            className="dg-pwd-input"
            placeholder={ui.searchCityPlaceholder}
            value={cityQuery}
            onFocus={() => window.kapsul.groups.setFocusable(true)}
            onBlur={() => window.kapsul.groups.setFocusable(false)}
            onChange={(e) => setCityQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSearchCity();
            }}
          />
          <button
            type="button"
            className="dg-pwd-btn"
            style={{ padding: '4px 8px' }}
            disabled={searching}
            onClick={() => void handleSearchCity()}
          >
            <Search size={12} />
          </button>
        </div>

        {cityResults.length > 0 && (
          <div className="dg-weather-results">
            {cityResults.map((c, idx) => (
              <button
                key={`${c.name}-${c.latitude}-${idx}`}
                type="button"
                className="dg-weather-result-btn"
                onClick={async () => {
                  await window.kapsul.groups.weatherUpdateConfig(group.id, {
                    mode: 'manual',
                    autoLocationConsent: false,
                    city: c.name,
                    country: c.country,
                    latitude: c.latitude,
                    longitude: c.longitude,
                  });
                  setCityResults([]);
                  setCityQuery('');
                  setAutoConsentConfirmOpen(false);
                  setConfigOpen(false);
                  window.kapsul.groups.setFocusable(false);
                }}
              >
                <span>{c.name}</span>
                <span className="dg-weather-result-sub">
                  {[c.admin1, c.country].filter(Boolean).join(', ')}
                </span>
              </button>
            ))}
          </div>
        )}

        {autoConsentConfirmOpen ? (
          <div
            style={{
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 8,
              padding: '8px 9px',
              background: 'rgba(255,255,255,0.05)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <strong style={{ fontSize: 11 }}>{ui.autoConsentTitle}</strong>
            <span style={{ fontSize: 10.5, opacity: 0.85, lineHeight: 1.4 }}>{ui.autoConsentDesc}</span>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="dg-pwd-btn ghost"
                onClick={() => setAutoConsentConfirmOpen(false)}
              >
                {ui.autoConsentCancel}
              </button>
              <button
                type="button"
                className="dg-pwd-btn"
                onClick={async () => {
                  await window.kapsul.groups.weatherUpdateConfig(group.id, {
                    mode: 'auto',
                    autoLocationConsent: true,
                    city: '',
                  });
                  setAutoConsentConfirmOpen(false);
                  setConfigOpen(false);
                  window.kapsul.groups.setFocusable(false);
                }}
              >
                {ui.autoConsentAllow}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={`dg-weather-auto-btn ${cfg.mode === 'auto' && cfg.autoLocationConsent ? 'active' : ''}`}
            onClick={() => {
              if (cfg.mode === 'auto' && cfg.autoLocationConsent) {
                setConfigOpen(false);
                window.kapsul.groups.setFocusable(false);
                return;
              }
              setAutoConsentConfirmOpen(true);
            }}
          >
            <MapPin size={12} />
            <span>{ui.useAutoLocation}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="dg-widget-body dg-weather-body">
      <div className="dg-weather-top">
        <div className="dg-weather-loc">
          <MapPin size={11} />
          <span title={data ? `${data.city}${data.country ? `, ${data.country}` : ''}` : ''}>
            {data ? data.city : cfg.city || (hasConfiguredLocation ? ui.detecting : ui.setCity)}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 3 }}>
          <button
            type="button"
            className="dg-icon-btn"
            onClick={() => void loadWeather(true)}
            title={ui.refreshWeatherTitle}
          >
            <RefreshCw size={11} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="dg-icon-btn"
            onClick={() => setConfigOpen(true)}
            title={ui.changeCityOrUnitTitle}
          >
            <Settings2 size={11} />
          </button>
        </div>
      </div>

      {!hasConfiguredLocation ? (
        <div className="dg-widget-empty" style={{ gap: 8 }}>
          <span>{ui.selectCityPrompt}</span>
          <button type="button" className="dg-pwd-btn" onClick={() => setConfigOpen(true)}>
            {ui.setCity}
          </button>
        </div>
      ) : error && !data ? (
        <div className="dg-widget-empty" style={{ gap: 6 }}>
          <span>{error}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="dg-pwd-btn" onClick={() => void loadWeather(true)}>
              {ui.retry}
            </button>
            <button type="button" className="dg-pwd-btn ghost" onClick={() => setConfigOpen(true)}>
              {ui.setCity}
            </button>
          </div>
        </div>
      ) : data ? (
        <>
          <div className="dg-weather-hero">
            <WeatherGlyph code={data.weatherCode} isDay={data.isDay} size={32} />
            <div className="dg-weather-temp">{formatTemp(data.temperatureC, cfg.unit)}</div>
            <div className="dg-weather-meta">
              <span className="dg-weather-cond">{weatherDescription(data.weatherCode, lang)}</span>
              <span className="dg-weather-sub">
                {ui.feelsLike} {formatTemp(data.feelsLikeC, cfg.unit)}
              </span>
            </div>
          </div>

          <div className="dg-weather-stats">
            <span>
              <Droplets size={11} />
              {data.humidity}%
            </span>
            <span>
              <Wind size={11} />
              {data.windKmh} km/h
            </span>
          </div>

          {data.daily.length > 0 && (
            <div className="dg-weather-forecast">
              {(data.daily.length >= 4 ? data.daily.slice(1, 4) : data.daily.slice(0, 3)).map((d) => (
                <div key={d.date} className="dg-weather-day">
                  <span className="dg-weather-day-name">{formatShortDay(d.date, lang)}</span>
                  <WeatherGlyph code={d.weatherCode} isDay={true} size={14} />
                  <span className="dg-weather-day-range">
                    {formatTemp(d.tempMaxC, cfg.unit)} / {formatTemp(d.tempMinC, cfg.unit)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="dg-widget-empty">
          <RefreshCw size={14} className="spin" />
        </div>
      )}
    </div>
  );
}
