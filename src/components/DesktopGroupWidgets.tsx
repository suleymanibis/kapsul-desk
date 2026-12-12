import { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  LANGUAGE_META,
  type AppLanguage,
  type DesktopGroupWindow,
  type DesktopWeatherConfig,
  type WeatherCityMatch,
  type WeatherData,
} from '@shared/types';

function formatLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const TODO_LABELS: Record<AppLanguage, { all: string; today: string; tomorrow: string; later: string }> = {
  tr: { all: 'Tümü', today: 'Bugün', tomorrow: 'Yarın', later: 'İleri' },
  en: { all: 'All', today: 'Today', tomorrow: 'Tomorrow', later: 'Later' },
  de: { all: 'Alle', today: 'Heute', tomorrow: 'Morgen', later: 'Später' },
  es: { all: 'Todo', today: 'Hoy', tomorrow: 'Mañana', later: 'Después' },
  fr: { all: 'Tout', today: "Aujourd'hui", tomorrow: 'Demain', later: 'Plus tard' },
  pt: { all: 'Tudo', today: 'Hoje', tomorrow: 'Amanhã', later: 'Depois' },
};

function formatDueBadge(dueDate: string, todayIso: string, tomorrowIso: string, lang: AppLanguage): string {
  const lbl = TODO_LABELS[lang] ?? TODO_LABELS.en;
  if (dueDate === todayIso) return lbl.today;
  if (dueDate === tomorrowIso) return lbl.tomorrow;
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
  const isEn = lang !== 'tr';
  const todoLbl = TODO_LABELS[lang] ?? TODO_LABELS.en;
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
            { id: 'all', label: todoLbl.all },
            { id: 'today', label: todoLbl.today },
            { id: 'tomorrow', label: todoLbl.tomorrow },
            { id: 'future', label: todoLbl.later },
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
            placeholder={isEn ? 'Add a task...' : 'Görev ekle...'}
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
            title={isEn ? 'Add task' : 'Görev ekle'}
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
            {isEn ? 'Today' : 'Bugün'}
          </button>
          <button
            type="button"
            className={`dg-todo-date-pill ${dueDate === tomorrowIso ? 'active' : ''}`}
            onClick={() => setDueDate(tomorrowIso)}
          >
            {isEn ? 'Tomorrow' : 'Yarın'}
          </button>
          <label className="dg-todo-date-picker" title={isEn ? 'Pick future date' : 'İleri tarih seç'}>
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
          {isEn ? 'No tasks scheduled for this view.' : 'Bu görünüm için planlı görev yok.'}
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
                  aria-label={isEn ? 'Toggle task' : 'Görevi işaretle'}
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
                  title={isEn ? 'Delete task' : 'Görevi sil'}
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
    return dt.toLocaleDateString(LANGUAGE_META[lang]?.locale ?? 'en-US', { weekday: 'short' });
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
  const isEn = lang !== 'tr';
  const cfg: DesktopWeatherConfig = group.weatherConfig ?? {
    mode: 'auto',
    city: '',
    unit: 'c',
  };
  const [data, setData] = useState<WeatherData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<WeatherCityMatch[]>([]);
  const [searching, setSearching] = useState(false);

  const loadWeather = useCallback(
    async (force = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await window.kapsul.groups.weatherFetch(cfg, force);
        setData(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Could not load weather.'
              : 'Hava durumu alınamadı.'
        );
      } finally {
        setLoading(false);
      }
    },
    [cfg.mode, cfg.city, cfg.latitude, cfg.longitude, isEn]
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
          <span>{isEn ? 'Location & Units' : 'Konum ve Birim'}</span>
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
              {isEn ? 'Done' : 'Tamam'}
            </button>
          </div>
        </div>

        <button
          type="button"
          className={`dg-weather-auto-btn ${cfg.mode === 'auto' ? 'active' : ''}`}
          onClick={async () => {
            await window.kapsul.groups.weatherUpdateConfig(group.id, {
              mode: 'auto',
              city: '',
            });
            setConfigOpen(false);
            window.kapsul.groups.setFocusable(false);
          }}
        >
          <MapPin size={12} />
          <span>{isEn ? 'Use automatic location (IP)' : 'Otomatik konum kullan (IP)'}</span>
        </button>

        <div className="dg-todo-input-row">
          <input
            className="dg-pwd-input"
            placeholder={isEn ? 'Search city (e.g. Istanbul)...' : 'Şehir ara (ör. İstanbul)...'}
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
                    city: c.name,
                    country: c.country,
                    latitude: c.latitude,
                    longitude: c.longitude,
                  });
                  setCityResults([]);
                  setCityQuery('');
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
      </div>
    );
  }

  return (
    <div className="dg-widget-body dg-weather-body">
      <div className="dg-weather-top">
        <div className="dg-weather-loc">
          <MapPin size={11} />
          <span title={data ? `${data.city}${data.country ? `, ${data.country}` : ''}` : ''}>
            {data ? data.city : cfg.city || (isEn ? 'Detecting...' : 'Algılanıyor...')}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 3 }}>
          <button
            type="button"
            className="dg-icon-btn"
            onClick={() => void loadWeather(true)}
            title={isEn ? 'Refresh weather' : 'Hava durumunu yenile'}
          >
            <RefreshCw size={11} className={loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="dg-icon-btn"
            onClick={() => setConfigOpen(true)}
            title={isEn ? 'Change city or unit' : 'Şehir veya birimi değiştir'}
          >
            <Settings2 size={11} />
          </button>
        </div>
      </div>

      {error && !data ? (
        <div className="dg-widget-empty" style={{ gap: 6 }}>
          <span>{error}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="dg-pwd-btn" onClick={() => void loadWeather(true)}>
              {isEn ? 'Retry' : 'Tekrar Dene'}
            </button>
            <button type="button" className="dg-pwd-btn ghost" onClick={() => setConfigOpen(true)}>
              {isEn ? 'Set City' : 'Şehir Seç'}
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
                {isEn ? 'Feels' : 'Hissedilen'} {formatTemp(data.feelsLikeC, cfg.unit)}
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
