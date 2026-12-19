import type {
  AppLanguage,
  DesktopWeatherConfig,
  WeatherCityMatch,
  WeatherData,
} from '../../shared/types';

interface CachedWeather {
  data: WeatherData;
  expiresAt: number;
}

interface CachedIpGeo {
  city: string;
  country: string;
  latitude: number;
  longitude: number;
  expiresAt: number;
}

const WEATHER_TTL_MS = 15 * 60_000;
const IP_GEO_TTL_MS = 6 * 60 * 60_000;

const weatherCache = new Map<string, CachedWeather>();
let ipGeoCache: CachedIpGeo | null = null;

export function clearWeatherCaches(): void {
  weatherCache.clear();
  ipGeoCache = null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Kapsul-Desktop',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function detectLocationByIp(): Promise<{
  city: string;
  country: string;
  latitude: number;
  longitude: number;
} | null> {
  if (ipGeoCache && ipGeoCache.expiresAt > Date.now()) {
    return {
      city: ipGeoCache.city,
      country: ipGeoCache.country,
      latitude: ipGeoCache.latitude,
      longitude: ipGeoCache.longitude,
    };
  }

  // Primary: ipwho.is (HTTPS, keyless, reliable)
  try {
    const data = await fetchJsonWithTimeout<{
      success?: boolean;
      city?: string;
      country?: string;
      latitude?: number;
      longitude?: number;
    }>('https://ipwho.is/', 7000);
    if (
      data.success !== false &&
      typeof data.latitude === 'number' &&
      typeof data.longitude === 'number'
    ) {
      ipGeoCache = {
        city: data.city?.trim() || 'Local',
        country: data.country?.trim() || '',
        latitude: data.latitude,
        longitude: data.longitude,
        expiresAt: Date.now() + IP_GEO_TTL_MS,
      };
      return {
        city: ipGeoCache.city,
        country: ipGeoCache.country,
        latitude: ipGeoCache.latitude,
        longitude: ipGeoCache.longitude,
      };
    }
  } catch {
    // try fallback
  }

  // Fallback: geojs.io (HTTPS, keyless)
  try {
    const data = await fetchJsonWithTimeout<{
      city?: string;
      country?: string;
      latitude?: string;
      longitude?: string;
    }>('https://get.geojs.io/v1/ip/geo.json', 7000);
    const lat = Number(data.latitude);
    const lon = Number(data.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      ipGeoCache = {
        city: data.city?.trim() || 'Local',
        country: data.country?.trim() || '',
        latitude: lat,
        longitude: lon,
        expiresAt: Date.now() + IP_GEO_TTL_MS,
      };
      return {
        city: ipGeoCache.city,
        country: ipGeoCache.country,
        latitude: ipGeoCache.latitude,
        longitude: ipGeoCache.longitude,
      };
    }
  } catch {
    // offline or blocked
  }

  return null;
}

export async function searchWeatherCities(
  query: string,
  lang: AppLanguage = 'tr'
): Promise<WeatherCityMatch[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const apiLang = ['tr', 'en', 'de', 'es', 'fr', 'pt'].includes(lang) ? lang : 'en';
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=${apiLang}&format=json`;
  try {
    const data = await fetchJsonWithTimeout<{
      results?: Array<{
        name?: string;
        country?: string;
        admin1?: string;
        latitude?: number;
        longitude?: number;
      }>;
    }>(url, 8000);
    if (!Array.isArray(data.results)) return [];
    return data.results
      .filter(
        (r) =>
          typeof r.name === 'string' &&
          typeof r.latitude === 'number' &&
          typeof r.longitude === 'number'
      )
      .map((r) => ({
        name: r.name!,
        country: r.country || '',
        admin1: r.admin1 || undefined,
        latitude: r.latitude!,
        longitude: r.longitude!,
      }));
  } catch {
    return [];
  }
}

export async function fetchWeatherForConfig(
  config: DesktopWeatherConfig,
  options?: { forceRefresh?: boolean; lang?: AppLanguage }
): Promise<WeatherData> {
  const lang = options?.lang ?? 'en';
  let city = config.city?.trim() || '';
  let country = config.country?.trim() || '';
  let lat = config.latitude;
  let lon = config.longitude;

  if (config.mode === 'auto') {
    if (config.autoLocationConsent !== true) {
      const consentErrors: Record<AppLanguage, string> = {
        tr: 'Otomatik IP konumu açık onay gerektirir. Şehir seçebilir veya ayarlardan IP konumunu onaylayabilirsin.',
        en: 'Automatic IP location requires explicit consent. Choose a city manually or approve IP location in widget settings.',
        de: 'Die automatische IP-Standorterkennung erfordert eine ausdrückliche Zustimmung. Wähle eine Stadt manuell oder bestätige den IP-Standort in den Widget-Einstellungen.',
        es: 'La ubicación automática por IP requiere consentimiento explícito. Elige una ciudad manualmente o aprueba la ubicación por IP en los ajustes del widget.',
        fr: 'La localisation automatique par IP nécessite un consentement explicite. Choisissez une ville manuellement ou autorisez la localisation IP dans les réglages du widget.',
        pt: 'A localização automática por IP exige consentimento explícito. Escolha uma cidade manualmente ou aprove a localização por IP nas configurações do widget.',
      };
      throw new Error(consentErrors[lang] ?? consentErrors.en);
    }

    const detected = await detectLocationByIp();
    if (detected) {
      city = detected.city;
      country = detected.country;
      lat = detected.latitude;
      lon = detected.longitude;
    }
  } else {
    // Manual mode never sends IP to third-party geolocation services
    if ((lat === undefined || lon === undefined) && city) {
      const matches = await searchWeatherCities(city, lang);
      if (matches.length > 0) {
        city = matches[0].name;
        country = matches[0].country;
        lat = matches[0].latitude;
        lon = matches[0].longitude;
      }
    }
  }

  if (lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    const locationErrors: Record<AppLanguage, string> =
      config.mode === 'manual'
        ? {
            tr: 'Hava durumunu görmek için bir şehir seç.',
            en: 'Select a city to view the weather.',
            de: 'Wähle eine Stadt aus, um das Wetter anzuzeigen.',
            es: 'Selecciona una ciudad para ver el clima.',
            fr: 'Sélectionnez une ville pour afficher la météo.',
            pt: 'Selecione uma cidade para ver o clima.',
          }
        : {
            tr: 'Konum algılanamadı. Şehir adını manuel olarak seçebilirsin.',
            en: 'Could not determine location. Choose a city manually.',
            de: 'Standort konnte nicht ermittelt werden. Wähle eine Stadt manuell aus.',
            es: 'No se pudo determinar la ubicación. Selecciona una ciudad manualmente.',
            fr: 'Impossible de déterminer la position. Sélectionnez une ville manuellement.',
            pt: 'Não foi possível determinar a localização. Selecione uma cidade manualmente.',
          };
    throw new Error(locationErrors[lang] ?? locationErrors.en);
  }

  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = weatherCache.get(cacheKey);
  if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      city: city || cached.data.city,
      country: country || cached.data.country,
    };
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4';

  const raw = await fetchJsonWithTimeout<{
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      apparent_temperature?: number;
      is_day?: number;
      weather_code?: number;
      wind_speed_10m?: number;
    };
    daily?: {
      time?: string[];
      weather_code?: number[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
    };
  }>(url, 8000);

  if (!raw.current || typeof raw.current.temperature_2m !== 'number') {
    const weatherErrors: Record<AppLanguage, string> = {
      tr: 'Hava durumu verisi alınamadı.',
      en: 'Weather data unavailable.',
      de: 'Wetterdaten nicht verfügbar.',
      es: 'Datos meteorológicos no disponibles.',
      fr: 'Données météo indisponibles.',
      pt: 'Dados meteorológicos indisponíveis.',
    };
    throw new Error(weatherErrors[options?.lang ?? 'tr'] ?? weatherErrors.en);
  }

  const times = raw.daily?.time ?? [];
  const codes = raw.daily?.weather_code ?? [];
  const maxs = raw.daily?.temperature_2m_max ?? [];
  const mins = raw.daily?.temperature_2m_min ?? [];

  const daily = times.slice(0, 4).map((date, idx) => ({
    date,
    weatherCode: Number(codes[idx] ?? 0),
    tempMaxC: Math.round(Number(maxs[idx] ?? raw.current!.temperature_2m!)),
    tempMinC: Math.round(Number(mins[idx] ?? raw.current!.temperature_2m!)),
  }));

  const data: WeatherData = {
    city: city || `${lat.toFixed(1)}, ${lon.toFixed(1)}`,
    country,
    latitude: lat,
    longitude: lon,
    temperatureC: Math.round(raw.current.temperature_2m),
    feelsLikeC: Math.round(raw.current.apparent_temperature ?? raw.current.temperature_2m),
    humidity: Math.round(raw.current.relative_humidity_2m ?? 0),
    windKmh: Math.round(raw.current.wind_speed_10m ?? 0),
    weatherCode: Number(raw.current.weather_code ?? 0),
    isDay: raw.current.is_day !== 0,
    daily,
    fetchedAt: new Date().toISOString(),
  };

  weatherCache.set(cacheKey, { data, expiresAt: Date.now() + WEATHER_TTL_MS });
  return data;
}
